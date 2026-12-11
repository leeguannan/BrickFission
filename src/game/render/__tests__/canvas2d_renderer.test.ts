/**
 * 《碎砖大裂变》(Brick Fission) — Canvas2DRenderer 性能铁律单测
 *
 * 验证 docs/02 §2.2 / §4.1：
 *   1. 砖块离屏层：切关整层重建、进行中仅 dirty 单格重绘，主画布每帧恰 1 次砖层 blit；
 *   2. 主循环零 arc / 零渐变创建（精灵全部预烘焙）；
 *   3. 球按 active 过滤、高能倍率切换贴图不改变绘制次数；
 *   4. DPR 封顶 2；粒子颜色映射与数量夹取；调试计数可重置。
 *
 * 另外覆盖局内掉落道具系统（奖励 / 惩罚）：
 *   5. 掉落胶囊按快照绘制，非活跃槽位不画；
 *   6. 惩罚「间歇隐身」时挡板整块不画；
 *   7. 奖励「磁力护板」时挡板上方多一层吸附光晕；
 *   8. 接取 / 漏接掉落道具的反馈走既有定长池；
 *   9. 掉落「激光挡板」复用 `LASER_FIRED` 事件的同一套光柱绘制路径。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BALL_RADIUS,
  DEFAULT_BRICK_COLORS,
  PADDLE_HEIGHT,
  PADDLE_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../core/constants.js';
import { BrickGrid, makeNormalCell, makeSteelCell } from '../../core/BrickGrid.js';
import { DROP_CATALOG } from '../../core/DropSystem.js';
import type {
  AimPrediction,
  Ball,
  BrickCell,
  DropCapsule,
  DropEffectState,
  DropId,
  DropKind,
  DropSnapshot,
  LevelRuntimeConfig,
  Paddle,
} from '../../core/types.js';
import { TEST_COLS, TEST_ROWS, emptyLevel, levelWith } from '../../core/__tests__/testkit.js';
import { Canvas2DRenderer } from '../Canvas2DRenderer.js';
import { DROP_SPRITE_SIZE } from '../DropSpriteCache.js';
import type { GameSnapshot, RenderContextData } from '../IRenderer.js';
import { makeMockAdapter, makeMockCanvas, type MockCanvas, type Mock2DCtx } from './mocks.js';

const PADDLE_Y = 1090;

function makePaddle(): Paddle {
  return {
    x: WORLD_WIDTH * 0.5,
    y: PADDLE_Y,
    width: PADDLE_WIDTH,
    height: PADDLE_HEIGHT,
    targetX: WORLD_WIDTH * 0.5,
  };
}

function makeBall(id: number, active: boolean, x = 360, y = 600): Ball {
  return {
    id,
    active,
    x,
    y,
    vx: 0,
    vy: -600,
    radius: BALL_RADIUS,
    pierceCount: 0,
    bouncesSinceBrick: 0,
  };
}

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    phase: 'PLAYING',
    levelId: 'test-level',
    levelNo: 1,
    paddle: makePaddle(),
    balls: [],
    activeBallCount: 0,
    aim: null,
    combo: 0,
    remainingBreakable: 0,
    totalBreakable: 0,
    speedMultiplier: 1,
    damageMultiplier: 1,
    endgameAssist: false,
    paddleSkinId: 'capsule_blue',
    muted: false,
    ...overrides,
  };
}

function makeAim(firstCount: number, secondCount: number): AimPrediction {
  const dot = (i: number) => ({ x: 100 + i * 20, y: 400 + i * 10, alpha: 1 });
  const firstSegment = Array.from({ length: 160 }, (_, i) => dot(i));
  const secondSegment = Array.from({ length: 160 }, (_, i) => dot(i + 50));
  return {
    originX: 360,
    originY: 1080,
    angleDeg: 0,
    firstSegment,
    firstSegmentCount: firstCount,
    hitPoint: { x: 360, y: 200 },
    secondSegment,
    secondSegmentCount: secondCount,
  };
}

/** 胶囊池容量（与内核 `MAX_ACTIVE_DROPS` 一致）。 */
const DROP_POOL_SIZE = 16;

/**
 * 造一份掉落快照（与内核 `DropSystem` 的结构一致）。
 *
 * 胶囊池 / 效果槽都按定长铺满，测试只把需要的那几项置为活跃。
 */
function makeDropSnapshot(
  capsules: Array<{
    id: number;
    x: number;
    y: number;
    drop: DropId;
    kind: DropKind;
    age?: number;
  }>,
  effects: Array<{ id: DropId; kind: DropKind; stacks: number }> = [],
): DropSnapshot {
  const capsulePool: DropCapsule[] = [];
  for (let i = 0; i < DROP_POOL_SIZE; i++) {
    capsulePool.push({
      id: 0,
      active: false,
      x: 0,
      y: 0,
      vy: 0,
      drop: 'PADDLE_WIDE',
      kind: 'REWARD',
      age: 0,
    });
  }
  for (let i = 0; i < capsules.length && i < DROP_POOL_SIZE; i++) {
    const src = capsules[i]!;
    const slot = capsulePool[i]!;
    slot.id = src.id;
    slot.active = true;
    slot.x = src.x;
    slot.y = src.y;
    slot.vy = 0;
    slot.drop = src.drop;
    slot.kind = src.kind;
    slot.age = src.age ?? 0;
  }

  const effectPool: DropEffectState[] = [];
  for (const def of DROP_CATALOG) {
    effectPool.push({
      id: def.id,
      kind: def.kind,
      stacks: 0,
      remainingSec: 0,
      durationSec: def.durationSec,
    });
  }
  for (const src of effects) {
    const slot = effectPool.find((item) => item.id === src.id);
    if (!slot) continue;
    slot.stacks = src.stacks;
    slot.remainingSec = src.stacks > 0 ? 10 : 0;
  }

  return {
    enabled: true,
    capsules: capsulePool,
    activeCapsuleCount: capsules.length,
    effects: effectPool,
    activeEffectCount: effects.length,
    version: 1,
  };
}

interface Harness {
  adapter: ReturnType<typeof makeMockAdapter> & { canvases: MockCanvas[] };
  mainCanvas: MockCanvas;
  mainCtx: Mock2DCtx;
  renderer: Canvas2DRenderer;
  grid: BrickGrid;
  renderFrame: (overrides?: {
    dirty?: RenderContextData['dirtyBricks'];
    fullRebuild?: boolean;
    snapshot?: Partial<GameSnapshot>;
  }) => void;
}

function createHarness(cells: Array<[number, number, BrickCell]> = []): Harness {
  const adapter = makeMockAdapter() as ReturnType<typeof makeMockAdapter> & { canvases: MockCanvas[] };
  // holder 让 gridProvider 闭包能感知测试中的网格替换（模拟切关/重开）
  const holder = { grid: new BrickGrid(cells.length ? levelWith(cells) : emptyLevel()) };
  const renderer = new Canvas2DRenderer({ adapter, gridProvider: () => holder.grid, rng: () => 0.5 });
  const mainCanvas = makeMockCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  renderer.init(mainCanvas, WORLD_WIDTH, WORLD_HEIGHT, 1);
  const mainCtx = mainCanvas.ctx;

  const renderFrame: Harness['renderFrame'] = (overrides = {}) => {
    const data: RenderContextData = {
      engineState: makeSnapshot(overrides.snapshot),
      dirtyBricks: overrides.dirty ?? [],
      fullRebuildBricks: overrides.fullRebuild ?? false,
    };
    renderer.render(data, 1 / 60);
  };
  return {
    adapter,
    mainCanvas,
    mainCtx,
    renderer,
    get grid(): BrickGrid {
      return holder.grid;
    },
    set grid(value: BrickGrid) {
      holder.grid = value;
    },
    renderFrame,
  };
}

test('首帧触发砖块整层重建，且每帧砖层 blit 恰 1 次', () => {
  const h = createHarness([
    [10, 5, makeNormalCell(1, 0)],
    [20, 6, makeSteelCell()],
  ]);
  h.renderFrame();
  const counters = h.renderer.getDebugCounters();
  assert.equal(counters.frameCount, 1);
  assert.equal(counters.brickLayerRebuilds, 1);
  assert.equal(counters.brickLayerBlits, 1);
  assert.equal(counters.dirtyCellRepaints, 0);

  // 连续两帧无 dirty、同 grid 引用：不再重建，每帧仍恰 1 次砖层 blit
  h.renderFrame();
  h.renderFrame();
  const c2 = h.renderer.getDebugCounters();
  assert.equal(c2.frameCount, 3);
  assert.equal(c2.brickLayerRebuilds, 1);
  assert.equal(c2.brickLayerBlits, 3);
  assert.equal(c2.dirtyCellRepaints, 0);
});

test('主循环零 arc / 零渐变创建（精灵预烘焙铁律）', () => {
  const h = createHarness([[10, 5, makeNormalCell(1, 0)]]);
  for (let i = 0; i < 5; i++) h.renderFrame();
  assert.equal(h.mainCtx.counters.arc, 0);
  assert.equal(h.mainCtx.counters.createLinearGradient, 0);
  assert.equal(h.mainCtx.counters.createRadialGradient, 0);
  // 护栏字段保持恒 0
  assert.equal(h.renderer.getDebugCounters().mainThreadArcCalls, 0);
});

test('每帧全屏级 blit ≤ 16（背景 + 视差 2 层 + 砖层 + 暗角），砖层仍恰 1 次', () => {
  const h = createHarness();
  h.renderFrame();
  h.renderFrame();
  const fullScreenBlits = h.mainCtx.drawImageSources.filter((src) => src.width === WORLD_WIDTH);
  // 2 帧 × (背景 1 + 远景星云 1 + 近景能量尘 1 + 砖层 1) = 8
  assert.equal(fullScreenBlits.length, 8);
  const counters = h.renderer.getDebugCounters();
  // 全屏级 blit（目的地 ≥ 3/4 舞台）：背景 + 视差 2 + 砖层 + 暗角 = 5 / 帧
  assert.equal(counters.mainThreadFullScreenBlits, 10);
  assert.ok(counters.mainThreadFullScreenBlits <= 16, '全屏级 blit 超出上限');
});

test('dirtyBricks 走单格增量重绘，不触发整层重建', () => {
  const h = createHarness([[10, 5, makeNormalCell(1, 0)]]);
  h.renderFrame(); // 首帧整层
  // 注意：getDebugCounters() 返回内部活引用，必须当场拷贝原始数值
  const rebuildsBefore = h.renderer.getDebugCounters().brickLayerRebuilds;
  const blitsBefore = h.renderer.getDebugCounters().brickLayerBlits;

  const empty: BrickCell = { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 };
  h.renderFrame({ dirty: [{ col: 10, row: 5, cell: empty, destroyed: true }] });
  const after = h.renderer.getDebugCounters();
  assert.equal(after.brickLayerRebuilds, rebuildsBefore);
  assert.equal(after.dirtyCellRepaints, 1);
  assert.equal(after.brickLayerBlits, blitsBefore + 1);
});

test('grid 引用替换（切关/重开）自动触发整层重建', () => {
  const h = createHarness();
  h.renderFrame();
  const before = h.renderer.getDebugCounters().brickLayerRebuilds;

  const nextGrid = new BrickGrid(emptyLevel('next-level'));
  h.grid = nextGrid; // holder 赋值，gridProvider 下一帧读到新引用
  h.renderFrame();
  assert.equal(h.renderer.getDebugCounters().brickLayerRebuilds, before + 1);
});

test('球池按 active 过滤绘制，高能倍率只换贴图不换次数', () => {
  const h = createHarness();
  const balls = [makeBall(0, true, 300, 600), makeBall(1, false, 360, 700), makeBall(2, true, 400, 800)];
  // 先跑几帧让拖尾历史环形缓冲积累采样（拖尾按速度决定采样数）
  for (let i = 0; i < 4; i += 1) h.renderFrame({ snapshot: { balls, activeBallCount: 2 } });
  const baseline = h.mainCtx.counters.drawImage;

  h.renderFrame({ snapshot: { balls, activeBallCount: 2 } });
  // 基础 11（背景 1 + 视差 2 + 砖层 1 + 死亡线 1 + 挡板 5 + 暗角 1）
  // + 2 个活跃球 + 每个球 3 段彗星拖尾 = 11 + 2 + 6
  assert.equal(h.mainCtx.counters.drawImage - baseline, 19);

  const baseline2 = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { balls, activeBallCount: 2, damageMultiplier: 2 } });
  // 高能倍率只切换球 / 拖尾贴图来源，blit 次数不变
  assert.equal(h.mainCtx.counters.drawImage - baseline2, 19);
});

test('球速过低时不画拖尾（停靠球只有 1 次 blit）', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  const slow = [makeBall(0, true, 300, 600)];
  slow[0]!.vx = 0;
  slow[0]!.vy = 0;
  h.renderFrame({ snapshot: { balls: slow, activeBallCount: 1 } });
  assert.equal(h.mainCtx.counters.drawImage - baseline, 12); // 基础 11 + 1 球（低速无拖尾）
});

test('瞄准预测：待发球外晕 + 渐隐圆点 + 命中点准星光环', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { aim: makeAim(3, 2), phase: 'READY_AIM' } });
  // 基础 11 + 待发球外晕 1 + 首段 3 圆点 + 次段 2 圆点 + 命中点准星 1
  assert.equal(h.mainCtx.counters.drawImage - baseline, 18);
  // 圆点不再盖住待发球：发球口 20px 内的采样点被跳过
  const aim = makeAim(3, 0);
  aim.firstSegment[0] = { x: aim.originX, y: aim.originY - 4, alpha: 1 };
  const before = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { aim, phase: 'READY_AIM' } });
  // 基础 11 + 外晕 1 + 圆点（3 个里跳过 1 个 → 2）+ 准星 1
  assert.equal(h.mainCtx.counters.drawImage - before, 15);
});

test('冲击波光环：定长池 1 环 1 次缩放 blit，消散后回到基线', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  h.renderer.spawnRing(360, 600, 0, 10, 120, 0.3);
  h.renderFrame();
  assert.equal(h.mainCtx.counters.drawImage - baseline, 12); // 基础 11 + 1 环
  assert.equal(h.renderer.hasActiveEffects(), true);
  // 推进 0.5s（30 帧）后光环消散
  for (let i = 0; i < 30; i += 1) {
    h.renderer.render({ engineState: makeSnapshot(), dirtyBricks: [], fullRebuildBricks: false }, 1 / 60);
  }
  const after = h.mainCtx.counters.drawImage;
  h.renderFrame();
  assert.equal(h.mainCtx.counters.drawImage - after, 11);
  assert.equal(h.renderer.hasActiveEffects(), false);
});

test('闪白罩层：8×8 纯白贴图拉伸到全屏，不改变全屏离屏层 blit 口径', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  h.renderer.triggerFlash(0.4, 200);
  h.renderFrame();
  assert.equal(h.mainCtx.counters.drawImage - baseline, 12); // 基础 11 + 闪白 1
  // 闪白贴图源宽 8（不是逻辑舞台宽），因此不污染「全屏离屏层恰 2 次 blit」的口径
  const flashSources = h.mainCtx.drawImageSources.filter((src) => src.width === 8 && src.height === 8);
  assert.equal(flashSources.length, 1);
  assert.equal(h.renderer.getDebugCounters().mainThreadArcCalls, 0);
});

test('连击脉冲：combo 增长时用预烘焙字形贴图拼出 ×N，零字符串分配', () => {
  const h = createHarness();
  h.renderFrame({ snapshot: { combo: 0 } });
  const baseline = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { combo: 15 } });
  // 基础 11 + 「×」1 + 两位数字 2 + 连击光晕 1
  assert.equal(h.mainCtx.counters.drawImage - baseline, 15);
  assert.equal(h.renderer.hasActiveEffects(), true);
  assert.equal(h.mainCtx.counters.arc, 0);
});

test('2.5D 立体砖块：多血砖在离屏砖层画血条分段 / 护甲，主画布 blit 口径不变', () => {
  const h = createHarness([
    [10, 5, makeNormalCell(1, 0)],
    [11, 5, { role: 'NORMAL', hp: 2, maxHp: 2, colorIndex: 2 }],
    [12, 5, { role: 'NORMAL', hp: 2, maxHp: 3, colorIndex: 3 }],
    [13, 5, makeSteelCell()],
  ]);
  h.renderFrame();
  const counters = h.renderer.getDebugCounters();
  assert.equal(counters.brickLayerBlits, 1);
  assert.equal(counters.brickLayerRebuilds, 1);
  assert.equal(h.mainCtx.counters.arc, 0);
  assert.equal(h.mainCtx.counters.createLinearGradient, 0);
  // 砖层（离屏）上确实画了立体面贴图 + 血条分段
  const brickCanvas = h.adapter.canvases.find((c) => c.width === WORLD_WIDTH && c.height === WORLD_HEIGHT);
  assert.ok(brickCanvas);
  assert.ok(brickCanvas.ctx.counters.drawImage >= 4, '砖块立体面贴图未绘制');
  assert.ok(brickCanvas.ctx.counters.fillRect > 0, '血条分段 / 护甲边未绘制');
});

test('粒子：未知颜色回退色板 0，数量夹在 2~3，生命周期结束自动停绘', () => {
  const h = createHarness();
  h.renderFrame(); // 静止基线帧：背景 1 + 砖层 1 + 挡板 1 = 3 blit
  const t1 = h.mainCtx.counters.drawImage;

  // count=99 被夹到 3；未知颜色字符串不抛错（内部回退 colorIndex 0）
  h.renderer.spawnBrickParticles(100, 100, '#not-a-real-color', 99);
  h.renderFrame();
  // 基础 11 + 3 个新生粒子
  assert.equal(h.mainCtx.counters.drawImage - t1, 14);
  const t2 = h.mainCtx.counters.drawImage;

  // 显式 count=1 同样夹到下限 2；上一批 3 个仍活跃，本帧共 5 个粒子
  h.renderer.spawnBrickParticles(1, 1, DEFAULT_BRICK_COLORS[0]!, 1);
  h.renderFrame();
  assert.equal(h.mainCtx.counters.drawImage - t2, 16); // 基础 11 + 粒子 5

  // 推进超过最大粒子寿命 0.55s（40 帧 ≈ 0.67s），全部失活
  for (let i = 0; i < 40; i++) {
    h.renderer.render({ engineState: makeSnapshot(), dirtyBricks: [], fullRebuildBricks: false }, 1 / 60);
  }
  const afterLife = h.mainCtx.counters.drawImage;
  h.renderFrame();
  // 粒子全失活后回到静止帧固定增量 11，不再有碎块 blit
  assert.equal(h.mainCtx.counters.drawImage - afterLife, 11);
});

test('DPR 封顶 2，低于 1 时抬到 1', () => {
  const adapter = makeMockAdapter() as ReturnType<typeof makeMockAdapter> & { canvases: MockCanvas[] };
  const grid = new BrickGrid(emptyLevel());
  const r3 = new Canvas2DRenderer({ adapter, gridProvider: () => grid });
  const c3 = makeMockCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  r3.init(c3, WORLD_WIDTH, WORLD_HEIGHT, 3);
  assert.equal(c3.width, WORLD_WIDTH * 2);
  assert.equal(c3.height, WORLD_HEIGHT * 2);

  const r1 = new Canvas2DRenderer({ adapter, gridProvider: () => grid });
  const c1 = makeMockCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  r1.init(c1, WORLD_WIDTH, WORLD_HEIGHT, 0.5);
  assert.equal(c1.width, WORLD_WIDTH);
  assert.equal(c1.height, WORLD_HEIGHT);
});

test('震屏不影响 blit 计数，resetDebugCounters 归零全部计数', () => {
  const h = createHarness();
  h.renderer.triggerScreenShake(8, 200);
  h.renderFrame();
  assert.doesNotThrow(() => h.renderFrame());
  assert.equal(h.renderer.getDebugCounters().brickLayerBlits, 2);

  h.renderer.resetDebugCounters();
  const c = h.renderer.getDebugCounters();
  assert.equal(c.frameCount, 0);
  assert.equal(c.brickLayerBlits, 0);
  assert.equal(c.dirtyCellRepaints, 0);
  assert.equal(c.brickLayerRebuilds, 0);
});

test('网格尺寸契约：42×38 网格的 cellRect 与逻辑舞台对齐', () => {
  const grid = new BrickGrid(emptyLevel());
  assert.equal(grid.cols, TEST_COLS);
  assert.equal(grid.rows, TEST_ROWS);
  const rect = grid.cellRect(0, 0);
  assert.ok(rect.width > 0 && rect.height > 0);
  const last = grid.cellRect(TEST_COLS - 1, TEST_ROWS - 1);
  assert.ok(last.x + last.width <= WORLD_WIDTH + 1e-6);
  assert.ok(last.y + last.height <= WORLD_HEIGHT + 1e-6);
});

test('打击反馈：受击格子打命中闪白，碎裂再迸火花，结束后回到基线', () => {
  const h = createHarness([[10, 5, makeNormalCell(1, 0)]]);
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;

  const empty: BrickCell = { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 };
  h.renderFrame({ dirty: [{ col: 10, row: 5, cell: empty, destroyed: true }] });
  // 基础 11 + 命中闪白 1 + 火花 5 + 碎裂冲击环 1
  assert.equal(h.mainCtx.counters.drawImage - baseline, 18);
  assert.equal(h.renderer.hasActiveEffects(), true);
  assert.equal(h.mainCtx.counters.arc, 0);

  // 闪白 0.12s、火花最长 0.42s：推进 0.6s 后全部消散
  for (let i = 0; i < 36; i++) {
    h.renderer.render({ engineState: makeSnapshot(), dirtyBricks: [], fullRebuildBricks: false }, 1 / 60);
  }
  const after = h.mainCtx.counters.drawImage;
  h.renderFrame();
  assert.equal(h.mainCtx.counters.drawImage - after, 11);
  assert.equal(h.renderer.hasActiveEffects(), false);
});

test('开局揭示：砖层仍每帧 1 次 blit，结束后恢复整层绘制', () => {
  const h = createHarness([[10, 5, makeNormalCell(1, 0)]]);
  h.renderFrame();
  const before = h.renderer.getDebugCounters().brickLayerBlits;
  h.renderer.startIntro(0.5);
  assert.equal(h.renderer.hasActiveIntro(), true);
  h.renderFrame();
  h.renderFrame();
  // 揭示期间依旧每帧只 blit 砖层 1 次（只是套了裁剪矩形）
  assert.equal(h.renderer.getDebugCounters().brickLayerBlits, before + 2);
  assert.equal(h.renderer.hasActiveEffects(), true);
  // 全屏离屏层口径：背景 + 视差 2 层 + 砖层
  const fullScreenBlits = h.mainCtx.drawImageSources.filter((src) => src.width === WORLD_WIDTH);
  assert.equal(fullScreenBlits.length, 12); // 3 帧 × 4

  for (let i = 0; i < 40; i++) {
    h.renderer.render({ engineState: makeSnapshot(), dirtyBricks: [], fullRebuildBricks: false }, 1 / 60);
  }
  assert.equal(h.renderer.hasActiveIntro(), false);
});

test('砖面贴图按格宽缓存：28 列大砖（24px）与 42 列小砖（16px）是不同的一套贴图', () => {
  // 28 列 × 27 行 → cellSize = min(672/28, 660/27) = 24（大砖）
  const bigConfig: LevelRuntimeConfig = { id: 'big', cols: 28, rows: 27 };
  const bigGrid = new BrickGrid(bigConfig);
  assert.ok(Math.abs(bigGrid.cellSize - 24) < 1e-6, `大砖格宽应为 24，实际 ${bigGrid.cellSize}`);

  const adapter = makeMockAdapter() as ReturnType<typeof makeMockAdapter> & { canvases: MockCanvas[] };
  const holder = { grid: bigGrid };
  const renderer = new Canvas2DRenderer({ adapter, gridProvider: () => holder.grid, rng: () => 0.5 });
  const mainCanvas = makeMockCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  renderer.init(mainCanvas, WORLD_WIDTH, WORLD_HEIGHT, 1);

  const render = (grid: BrickGrid): void => {
    holder.grid = grid;
    renderer.render(
      {
        engineState: makeSnapshot(),
        dirtyBricks: [],
        fullRebuildBricks: false,
      },
      1 / 60,
    );
  };

  // 同一关卡内：格宽不变 → 贴图套复用（不重复烘焙）
  render(bigGrid); // 首次：烘焙 24px 那一套
  const afterSame = adapter.canvases.length;
  render(bigGrid);
  render(bigGrid);
  assert.equal(adapter.canvases.length, afterSame, '同格宽不应重复烘焙砖面贴图');

  // 换到 42 列小砖（16px）→ 必须重建一套贴图
  const smallGrid = new BrickGrid(emptyLevel());
  assert.ok(Math.abs(smallGrid.cellSize - 16) < 1e-6);
  render(smallGrid);
  assert.ok(adapter.canvases.length > afterSame, '格宽变化时未重建砖面贴图');

  // 大砖的砖面必须画在 cellRect 之内（不越界到相邻格）
  const rect = bigGrid.cellRect(3, 4);
  assert.ok(rect.width > 20, '大砖格宽应接近 24px');
});

test('彗星拖尾长度随球速变化：慢球拖尾采样少，快球拖尾采样多', () => {
  const h = createHarness();
  const slow = [makeBall(0, true, 300, 600)];
  slow[0]!.vx = 0;
  slow[0]!.vy = 300; // 慢速：2 + floor(300/320) = 2 段
  const fast = [makeBall(0, true, 300, 600)];
  fast[0]!.vx = 0;
  fast[0]!.vy = 1200; // 快速：2 + floor(1200/320) = 5 段

  const measure = (ball: ReturnType<typeof makeBall>[]): number => {
    const frames = 6;
    for (let i = 0; i < frames; i += 1) {
      ball[0]!.y -= 4;
      h.renderFrame({ snapshot: { balls: ball, activeBallCount: 1 } });
    }
    const before = h.mainCtx.counters.drawImage;
    ball[0]!.y -= 4;
    h.renderFrame({ snapshot: { balls: ball, activeBallCount: 1 } });
    return h.mainCtx.counters.drawImage - before;
  };

  const slowDelta = measure(slow);
  const fastDelta = measure(fast);
  // 每次都含：基础 11 + 1 球 + N 段拖尾
  assert.equal(slowDelta, 11 + 1 + 2);
  assert.equal(fastDelta, 11 + 1 + 5);
  assert.ok(fastDelta > slowDelta, '快球拖尾应更长');
});

test('通关庆祝：碎块 + 火花 + 双光环 + 闪白，全部走定长池且零 arc', () => {
  const h = createHarness();
  h.renderFrame();
  h.renderer.celebrate();
  assert.equal(h.renderer.hasActiveEffects(), true);
  h.renderFrame();
  assert.equal(h.mainCtx.counters.arc, 0);
  assert.equal(h.mainCtx.counters.createLinearGradient, 0);
  assert.ok(h.renderer.getActiveParticleCount() > 0);
});

/* -------------------------------------------------------------------- */
/* 局内掉落道具系统（奖励 / 惩罚）                                       */
/* -------------------------------------------------------------------- */

test('掉落胶囊：按快照绘制活跃胶囊（非活跃槽位不画），每颗 1 次 blit', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  const drops = makeDropSnapshot([
    { id: 1, x: 200, y: 500, drop: 'PADDLE_WIDE', kind: 'REWARD', age: 0.2 },
    { id: 2, x: 420, y: 720, drop: 'PADDLE_SHORT', kind: 'PENALTY', age: 1.1 },
  ]);
  h.renderFrame({ snapshot: { drops } });
  // 基础 11 + 2 颗胶囊
  assert.equal(h.mainCtx.counters.drawImage - baseline, 13);

  // 胶囊贴图按 DropId 预烘焙：宽 = 逻辑边长 44 × 2 倍超采样 = 88
  const capsuleBlits = h.mainCtx.drawImageSources.filter((src) => src.width === DROP_SPRITE_SIZE * 2);
  assert.equal(capsuleBlits.length, 2);
  // 奖励 / 惩罚用的是两张不同的贴图（颜色与符号都不同）
  assert.notEqual(capsuleBlits[0], capsuleBlits[1]);
  // 胶囊是普通贴图，不污染「全屏级 blit」口径
  assert.ok(h.renderer.getDebugCounters().mainThreadFullScreenBlits <= 16);
  assert.equal(h.mainCtx.counters.arc, 0);
  assert.equal(h.mainCtx.counters.createRadialGradient, 0);
});

test('掉落胶囊：activeCapsuleCount 之外的槽位不绘制', () => {
  const h = createHarness();
  h.renderFrame();
  const drops = makeDropSnapshot([{ id: 1, x: 200, y: 500, drop: 'LASER', kind: 'REWARD' }]);
  // 快照里塞一颗「已激活但超出计数」的胶囊：渲染层只认计数区间
  const stray = drops.capsules[3];
  assert.ok(stray);
  stray.active = true;
  stray.x = 300;
  stray.y = 300;
  stray.drop = 'MAGNET';

  const baseline = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { drops } });
  assert.equal(h.mainCtx.counters.drawImage - baseline, 12); // 基础 11 + 1 颗胶囊
});

test('惩罚「间歇隐身」：paddleHidden 为真时挡板整块不画', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { paddleHidden: true } });
  // 基础 11 − 挡板 5（推进光 / 本体 / 能量核心 / 左右端帽）
  assert.equal(h.mainCtx.counters.drawImage - baseline, 6);

  // 恢复可见 → 回到基础 11
  const after = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { paddleHidden: false } });
  assert.equal(h.mainCtx.counters.drawImage - after, 11);
  assert.equal(h.mainCtx.counters.arc, 0);
});

test('惩罚「间歇隐身」生效时，磁力光晕一并隐藏（不暴露挡板位置）', () => {
  const h = createHarness();
  const drops = makeDropSnapshot([], [{ id: 'MAGNET', kind: 'REWARD', stacks: 1 }]);
  h.renderFrame({ snapshot: { drops } });
  // 可见时：基础 11（含挡板 5）+ 磁力光晕 1 = 12
  const visible = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { drops } });
  assert.equal(h.mainCtx.counters.drawImage - visible, 12);

  // 隐身时：基础 11 − 挡板 5 = 6（磁力光晕同样不画，否则会暴露挡板位置）
  const hidden = h.mainCtx.counters.drawImage;
  h.renderFrame({ snapshot: { drops, paddleHidden: true } });
  assert.equal(h.mainCtx.counters.drawImage - hidden, 6);
});

test('奖励「磁力护板」：生效时挡板上方多画一层吸附光晕', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  const drops = makeDropSnapshot([], [{ id: 'MAGNET', kind: 'REWARD', stacks: 1 }]);
  h.renderFrame({ snapshot: { drops } });
  assert.equal(h.mainCtx.counters.drawImage - baseline, 12); // 基础 11 + 磁力光晕 1

  // 层数为 0（未生效）→ 不画光晕
  const after = h.mainCtx.counters.drawImage;
  const idle = makeDropSnapshot([], [{ id: 'MAGNET', kind: 'REWARD', stacks: 0 }]);
  h.renderFrame({ snapshot: { drops: idle } });
  assert.equal(h.mainCtx.counters.drawImage - after, 11);
  assert.equal(h.mainCtx.counters.arc, 0);
  assert.equal(h.mainCtx.counters.createRadialGradient, 0);
});

test('接取掉落道具：奖励金色 / 惩罚红色冲击环 + 火花 + 碎块，全部走定长池', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  h.renderer.spawnDropCaught(360, 1000, 'REWARD', 1);
  h.renderFrame();
  // 基础 11 + 冲击环 1 + 火花 6 + 碎块 3
  assert.equal(h.mainCtx.counters.drawImage - baseline, 21);
  assert.equal(h.renderer.hasActiveEffects(), true);
  assert.equal(h.mainCtx.counters.arc, 0);
  assert.equal(h.mainCtx.counters.createLinearGradient, 0);

  // 叠到 3 层：环更大、火花碎块更多
  const after = h.mainCtx.counters.drawImage;
  h.renderer.spawnDropCaught(360, 1000, 'REWARD', 3);
  h.renderFrame();
  // 基础 11 + 冲击环 1 + 火花 10 + 碎块 5 + 上一轮仍在存活的效果
  assert.ok(h.mainCtx.counters.drawImage - after > 11);
});

test('漏接掉落道具：小范围消散环 + 两点暗淡火花', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  h.renderer.spawnDropMissed(300, 1150, 'PENALTY');
  h.renderFrame();
  // 基础 11 + 消散环 1 + 火花 2
  assert.equal(h.mainCtx.counters.drawImage - baseline, 14);
  assert.equal(h.renderer.hasActiveEffects(), true);
});

test('掉落「激光挡板」：LASER_FIRED 事件走同一条光柱绘制路径（左右各 1 束）', () => {
  const h = createHarness();
  h.renderFrame();
  const baseline = h.mainCtx.counters.drawImage;
  h.renderer.spawnLaserShot({
    type: 'LASER_FIRED',
    x: 360,
    y: 1080,
    leftX: 320,
    leftTopY: 400,
    rightX: 400,
    rightTopY: 300,
    hitCount: 2,
  });
  h.renderFrame();
  // 基础 11 + 2 束光柱
  assert.equal(h.mainCtx.counters.drawImage - baseline, 13);
  assert.equal(h.renderer.hasActiveEffects(), true);
  assert.equal(h.mainCtx.counters.arc, 0);
});

test('下落的胶囊让静态帧跳帧判定让位（微信端省电逻辑不能把胶囊冻住）', () => {
  const h = createHarness();
  h.renderFrame();
  assert.equal(h.renderer.hasActiveEffects(), false);

  const drops = makeDropSnapshot([{ id: 1, x: 200, y: 500, drop: 'LASER', kind: 'REWARD' }]);
  h.renderFrame({ snapshot: { drops } });
  assert.equal(h.renderer.hasActiveEffects(), true);

  // 胶囊被接走（快照里没有活跃胶囊）→ 回到静止态
  h.renderFrame({ snapshot: { drops: makeDropSnapshot([]) } });
  assert.equal(h.renderer.hasActiveEffects(), false);
});
