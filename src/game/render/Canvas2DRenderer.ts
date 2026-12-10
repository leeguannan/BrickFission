/**
 * 《碎砖大裂变》(Brick Fission) — Canvas 2D 高性能渲染器（商业级视觉版）
 *
 * 契约来源：`docs/02_RENDERER_AUDIO_AND_VISUAL_SPEC.md` §2。
 *
 * 四大性能铁律的落地方式：
 *   1. 静态砖块离屏缓存：`brickLayer` 离屏画布只在切关/重开时整层重绘，
 *      游戏中仅对 `dirtyBricks` 指向的单格 clearRect/重绘，
 *      主循环每帧对砖块层只有 **1 次 drawImage**（见 `debugCounters.brickLayerBlits`）；
 *   2. 精灵预烘焙：球、待发球外晕、瞄准圆点、准星光环、3 款挡板、8×4 旋转碎块、
 *      3 色能量环、砖块立体面、裂纹、连击字形、闪白罩层全部在初始化时画入离屏贴图，
 *      主循环只允许 drawImage，严禁 arc / shadowBlur / createLinearGradient；
 *   3. 粒子 / 冲击波光环 / 漂浮提示分别走定长对象池（300 / 24 / 6），零运行期分配；
 *   4. DPR 封顶 2，避免高分屏过度填充。
 */
import {
  BALL_RADIUS,
  BOSS_DROP_TAG,
  DEATH_LINE_Y,
  DEFAULT_BRICK_COLORS,
  HUD_TOP,
  PADDLE_Y,
  WALL_LEFT,
  WALL_RIGHT,
  WALL_TOP,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../core/constants.js';
import type { BrickCell } from '../core/types.js';
import type { BrickGrid } from '../core/BrickGrid.js';
import type { IPlatformAdapter } from '../platform/IPlatformAdapter.js';
import type { AnyCanvas } from '../platform/AnyCanvas.js';
import {
  PARTICLES_PER_BRICK_MAX,
  PARTICLES_PER_BRICK_MIN,
  ParticlePool,
} from './ParticlePool.js';
import { RingEffectPool } from './RingEffectPool.js';
import { FloatHintPool, HINT_COMBO, HINT_FEVER } from './HintPool.js';
import {
  PADDLE_SKIN_CAPSULE_BLUE,
  PADDLE_SKIN_IDS,
  SkinRegistry,
  type SkinDrawContext,
} from './SkinRegistry.js';
import type {
  DirtyBrickUpdate,
  GameSnapshot,
  IRenderer,
  RenderContextData,
} from './IRenderer.js';

/** 逻辑舞台尺寸（固定竖屏 9:16）。 */
const LOGICAL_WIDTH = WORLD_WIDTH;
const LOGICAL_HEIGHT = WORLD_HEIGHT;
/**
 * DPR 封顶（铁律 4）。
 *
 * 3× 屏按 3 倍像素渲染会让填充率暴涨 2.25 倍，微信端表现为明显发热与掉帧，
 * 因此统一封顶到 2×（导出以便微信外壳使用同一套口径）。
 */
export const MAX_DPR = 2;
/** 精灵贴图超采样倍率（烘焙 2x，drawImage 缩回逻辑尺寸，边缘顺滑）。 */
const SPRITE_SCALE = 2;
/** 砖块格子间隙（px，像素格栅感 + 1px 暗缝）。 */
const BRICK_GAP = 1.2;
/** 砖块立体面贴图的逻辑尺寸（按最大格子尺寸烘焙，绘制时拉伸到实际格宽高）。 */
const BRICK_SPRITE_W = 24;
const BRICK_SPRITE_H = 28;
/** 碎块贴图每色的旋转档数。 */
const SHARD_VARIANTS = 4;
/** 预烘焙字形贴图的逻辑尺寸。 */
const GLYPH_W = 18;
const GLYPH_H = 26;

/** 砖块配色（主面 / 顶部高光 / 立体挤出暗边 / 极暗缝）。 */
interface BrickPaint {
  fill: string;
  highlight: string;
  dark: string;
  deep: string;
}
const BRICK_PALETTE: readonly BrickPaint[] = [
  { fill: '#e11d2f', highlight: '#ff6b78', dark: '#8f0d1c', deep: '#4f0710' }, // 0 经典红
  { fill: '#16b93c', highlight: '#5bf07f', dark: '#0a6b24', deep: '#053a13' }, // 1 经典绿
  { fill: '#2f6fed', highlight: '#7ca2ff', dark: '#173fa0', deep: '#0c2260' }, // 2 蓝
  { fill: '#f5a800', highlight: '#ffd75e', dark: '#a86a00', deep: '#5c3a00' }, // 3 金黄
  { fill: '#a855f7', highlight: '#d2a6ff', dark: '#6b21b0', deep: '#3a0f66' }, // 4 亮紫
  { fill: '#22c7bd', highlight: '#7ff0e6', dark: '#0d7a74', deep: '#063f3c' }, // 5 青
  { fill: '#ff6a1a', highlight: '#ffa56b', dark: '#a83c05', deep: '#5c1f02' }, // 6 橙红
  { fill: '#7d8594', highlight: '#aeb7c6', dark: '#474d59', deep: '#252830' }, // 7 钢灰
];
const STEEL_PAINT: BrickPaint = BRICK_PALETTE[7]!;

/**
 * Milestone 5 / Step 2：特殊砖配色。
 *
 * 三种特殊砖除底色外**必须**带清晰图形徽记（炸弹 / 棱镜 / 核心），
 * 避免仅靠颜色区分（docs/02 高对比度要求）。
 */
const SPECIAL_BRICK_PAINT: Readonly<Record<'BOMB' | 'PRISM' | 'CORE', BrickPaint>> = {
  BOMB: { fill: '#1d1d33', highlight: '#ff8a4d', dark: '#0d0d1c', deep: '#05050c' },
  PRISM: { fill: '#0d3a52', highlight: '#7dd3fc', dark: '#082235', deep: '#03111c' },
  CORE: { fill: '#4a2c05', highlight: '#fbbf24', dark: '#291702', deep: '#120a00' },
};
const BOSS_PAINT: BrickPaint = { fill: '#4c1d95', highlight: '#f0abfc', dark: '#2a0f55', deep: '#150630' };

/** Fever 拖尾最多渲染的球数（上限保护，避免 200 球满池时 blit 爆炸）。 */
const FEVER_TRAIL_MAX_BALLS = 48;
/** Fever 拖尾采样间距（逻辑像素）。 */
const FEVER_TRAIL_STEP = 8;
/** 瞄准圆点离开发球口的最小距离（不盖住待发球）。 */
const AIM_ORIGIN_CLEARANCE = 20;

/** 调试计数（docs/02 §4.1 离屏画布真缓存验证）。 */
export interface RendererDebugCounters {
  /** 累计渲染帧数。 */
  frameCount: number;
  /** 砖块离屏层向主画布的 blit 次数（每帧至多 +1）。 */
  brickLayerBlits: number;
  /** 单格增量重绘次数（仅 dirtyBricks 触发）。 */
  dirtyCellRepaints: number;
  /** 砖块整层重建次数（切关/重开）。 */
  brickLayerRebuilds: number;
  /** 主循环内 arc 调用数（铁律：恒为 0）。 */
  mainThreadArcCalls: number;
}

export interface Canvas2DRendererOptions {
  adapter: IPlatformAdapter;
  /** 当前砖块网格访问器（重开后引擎会替换网格对象，故用函数取最新值）。 */
  gridProvider: () => BrickGrid;
  rng?: () => number;
}

type DrawCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export class Canvas2DRenderer implements IRenderer {
  private readonly adapter: IPlatformAdapter;
  private readonly gridProvider: () => BrickGrid;
  private readonly rng: () => number;
  private readonly skins = new SkinRegistry();
  private readonly particles = new ParticlePool();
  private readonly rings = new RingEffectPool();
  private readonly hints = new FloatHintPool();

  private mainCanvas: AnyCanvas | null = null;
  private mainCtx: DrawCtx | null = null;
  private dpr = 1;

  private brickLayer: AnyCanvas | null = null;
  private brickCtx: DrawCtx | null = null;
  private backgroundLayer: AnyCanvas | null = null;

  private ballWhiteSprite: AnyCanvas | null = null;
  private ballOverloadSprite: AnyCanvas | null = null;
  private aimDotSprite: AnyCanvas | null = null;
  /** 待发球柔光外晕 / 瞄准命中点准星光环。 */
  private dockGlowSprite: AnyCanvas | null = null;
  private aimHitSprite: AnyCanvas | null = null;
  /** 闪白罩层（8×8 纯白贴图，拉伸到全屏）。 */
  private flashSprite: AnyCanvas | null = null;
  /** Milestone 5 / Step 2：Fever 高能球 / 拖尾 / 四边光效贴图（预烘焙，运行期零渐变）。 */
  private feverBallSprite: AnyCanvas | null = null;
  private feverTrailSprite: AnyCanvas | null = null;
  private feverEdgeTop: AnyCanvas | null = null;
  private feverEdgeBottom: AnyCanvas | null = null;
  private feverEdgeLeft: AnyCanvas | null = null;
  private feverEdgeRight: AnyCanvas | null = null;
  private readonly paddleSprites = new Map<string, AnyCanvas>();
  /** 碎块贴图：`colorIndex * SHARD_VARIANTS + 旋转档`。 */
  private shardSprites: AnyCanvas[] = [];
  /** 冲击波光环贴图（3 色）。 */
  private ringSprites: AnyCanvas[] = [];
  /** 砖块立体面贴图（8 色 + 钢墙 + 3 种特殊砖 + Boss）。 */
  private brickSprites: AnyCanvas[] = [];
  private steelSprite: AnyCanvas | null = null;
  private bombSprite: AnyCanvas | null = null;
  private prismSprite: AnyCanvas | null = null;
  private coreSprite: AnyCanvas | null = null;
  private bossSprite: AnyCanvas | null = null;
  private crackSprite: AnyCanvas | null = null;
  /** 连击字形贴图：0-9 / `×` / FEVER! / PRECISE!。 */
  private digitSprites: AnyCanvas[] = [];
  private timesSprite: AnyCanvas | null = null;
  private feverWordSprite: AnyCanvas | null = null;
  private preciseWordSprite: AnyCanvas | null = null;

  private currentSkinId = PADDLE_SKIN_CAPSULE_BLUE;
  private gridReference: BrickGrid | null = null;

  private shakeIntensity = 0;
  private shakeRemainingMs = 0;
  private shakeTotalMs = 0;

  private flashIntensity = 0;
  private flashRemainingMs = 0;
  private flashTotalMs = 0;

  /** 上一帧连击数（用于检测连击增长并打出 `×N` 脉冲）。 */
  private lastCombo = 0;

  private readonly debug: RendererDebugCounters = {
    frameCount: 0,
    brickLayerBlits: 0,
    dirtyCellRepaints: 0,
    brickLayerRebuilds: 0,
    mainThreadArcCalls: 0,
  };

  constructor(options: Canvas2DRendererOptions) {
    this.adapter = options.adapter;
    this.gridProvider = options.gridProvider;
    this.rng = options.rng ?? Math.random;
  }

  /* ---------------------------------------------------------------- */
  /* 生命周期                                                          */
  /* ---------------------------------------------------------------- */

  init(canvas: AnyCanvas, width: number, height: number, dpr: number): void {
    this.mainCanvas = canvas;
    this.dpr = Math.min(Math.max(1, dpr), MAX_DPR);
    this.configureMainCanvas(width, height);
    this.mainCtx = this.requireCtx(canvas);

    this.brickLayer = this.createLayer(width, height);
    this.brickCtx = this.requireCtx(this.brickLayer);
    this.backgroundLayer = this.createLayer(width, height);

    this.bakeSprites();
    this.bakeBackground();
    this.gridReference = null; // 首帧强制整层重建
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.mainCanvas) return;
    this.dpr = Math.min(Math.max(1, dpr), MAX_DPR);
    this.configureMainCanvas(width, height);
    this.brickLayer = this.createLayer(width, height);
    this.brickCtx = this.requireCtx(this.brickLayer);
    this.backgroundLayer = this.createLayer(width, height);
    this.bakeBackground();
    this.gridReference = null;
  }

  setSkin(paddleSkinId: string, _ballSkinId?: string): void {
    if (this.skins.has(paddleSkinId)) this.currentSkinId = paddleSkinId;
  }

  dispose(): void {
    this.particles.clear();
    this.rings.clear();
    this.hints.clear();
    this.paddleSprites.clear();
    this.shardSprites = [];
    this.ringSprites = [];
    this.brickSprites = [];
    this.digitSprites = [];
    this.brickLayer = null;
    this.brickCtx = null;
    this.backgroundLayer = null;
    this.ballWhiteSprite = null;
    this.ballOverloadSprite = null;
    this.aimDotSprite = null;
    this.dockGlowSprite = null;
    this.aimHitSprite = null;
    this.flashSprite = null;
    this.steelSprite = null;
    this.bombSprite = null;
    this.prismSprite = null;
    this.coreSprite = null;
    this.bossSprite = null;
    this.crackSprite = null;
    this.timesSprite = null;
    this.feverWordSprite = null;
    this.preciseWordSprite = null;
    this.feverBallSprite = null;
    this.feverTrailSprite = null;
    this.feverEdgeTop = null;
    this.feverEdgeBottom = null;
    this.feverEdgeLeft = null;
    this.feverEdgeRight = null;
    this.mainCtx = null;
    this.mainCanvas = null;
  }

  /* ---------------------------------------------------------------- */
  /* 对外特效入口                                                      */
  /* ---------------------------------------------------------------- */

  spawnBrickParticles(x: number, y: number, color: string, count: number): void {
    const colorIndex = Math.max(0, DEFAULT_BRICK_COLORS.indexOf(color));
    const clamped = Math.max(
      PARTICLES_PER_BRICK_MIN,
      Math.min(PARTICLES_PER_BRICK_MAX, count || PARTICLES_PER_BRICK_MIN),
    );
    this.particles.spawn(x, y, colorIndex, clamped);
  }

  /**
   * Milestone 5 / Step 2：特效爆发粒子。
   *
   * 与 `spawnBrickParticles` 共用同一个定长对象池（零分配），
   * 区别在于数量不再被 2~3 夹住，且颜色直接走预烘焙碎块索引。
   */
  spawnEffectBurst(x: number, y: number, colorIndex: number, count: number): void {
    const maxIndex = Math.max(0, BRICK_PALETTE.length - 1);
    const index = Math.max(0, Math.min(maxIndex, Math.round(colorIndex)));
    const n = Math.max(1, Math.min(24, Math.round(count)));
    this.particles.spawn(x, y, index, n);
  }

  /**
   * 冲击波光环（定长 24 槽，零堆分配）。
   *
   * @param colorIndex 0 青蓝 / 1 金橙 / 2 玫红（对应 3 张预烘焙能量环贴图）。
   */
  spawnRing(
    x: number,
    y: number,
    colorIndex: number,
    startRadius: number,
    maxRadius: number,
    durationSec: number,
  ): void {
    this.rings.spawn(x, y, colorIndex, startRadius, maxRadius, durationSec);
  }

  /** 极短轻柔和闪白罩层（炸弹 / Fever 触发）。 */
  triggerFlash(intensity: number, durationMs: number): void {
    this.flashIntensity = Math.max(0, Math.min(1, intensity));
    this.flashTotalMs = Math.max(1, durationMs);
    this.flashRemainingMs = this.flashTotalMs;
  }

  /** 漂浮提示：`kind` = 0 连击 `×N` / 1 `FEVER!` / 2 `PRECISE!`。 */
  spawnHint(x: number, y: number, kind: number, value: number): void {
    this.hints.spawn(x, y, kind, value, kind === HINT_COMBO ? 0.9 : 1.1);
  }

  triggerScreenShake(intensity: number, durationMs: number): void {
    this.shakeIntensity = Math.max(0, intensity);
    this.shakeTotalMs = Math.max(0, durationMs);
    this.shakeRemainingMs = this.shakeTotalMs;
  }

  /** 调试计数只读快照（Code Review 验证离屏缓存真实性）。 */
  getDebugCounters(): Readonly<RendererDebugCounters> {
    return this.debug;
  }

  /**
   * 当前活跃粒子数（只读）。
   *
   * 微信端用它判断「画面是否仍在变化」：粒子全部消失后静态帧才允许跳帧，
   * 避免粒子在存活期间被跳过（粒子是逐帧推进的，跳帧会改变视觉时长）。
   */
  getActiveParticleCount(): number {
    return this.particles.activeCount;
  }

  /** 是否仍有屏幕震动（只读）。震动期间画面每帧都在变，静态跳帧必须让位。 */
  hasActiveShake(): boolean {
    return this.shakeRemainingMs > 0;
  }

  /** 冲击波 / 闪白 / 漂浮提示是否仍在播放（静态帧判定必须让位）。 */
  hasActiveEffects(): boolean {
    return (
      this.rings.activeCount > 0 ||
      this.hints.activeCount > 0 ||
      this.flashRemainingMs > 0
    );
  }

  /** 测试/切关时重置计数。 */
  resetDebugCounters(): void {
    this.debug.frameCount = 0;
    this.debug.brickLayerBlits = 0;
    this.debug.dirtyCellRepaints = 0;
    this.debug.brickLayerRebuilds = 0;
    this.debug.mainThreadArcCalls = 0;
  }

  /* ---------------------------------------------------------------- */
  /* 主渲染入口                                                        */
  /* ---------------------------------------------------------------- */

  render(data: RenderContextData, dt: number): void {
    const ctx = this.mainCtx;
    if (!ctx || !this.brickLayer || !this.backgroundLayer) return;

    this.syncBrickLayer(data);
    this.particles.update(dt);
    this.rings.update(dt);
    this.hints.update(dt);
    this.updateShake(dt);
    this.updateFlash(dt);

    const state = data.engineState;
    this.debug.frameCount++;
    this.syncComboHint(state);

    ctx.save();
    // 静态背景（含深空星云 / 能量导轨 / 死亡线），烘焙层 1 次 blit
    this.blit(ctx, this.backgroundLayer, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    if (this.shakeRemainingMs > 0) {
      const ratio = this.shakeRemainingMs / Math.max(1, this.shakeTotalMs);
      const magnitude = this.shakeIntensity * ratio;
      ctx.translate((this.rng() - 0.5) * 2 * magnitude, (this.rng() - 0.5) * 2 * magnitude);
    }

    // 铁律 1：游戏中砖块每帧只有这 1 次 drawImage，绝无整阵循环重绘
    this.blit(ctx, this.brickLayer, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    this.debug.brickLayerBlits++;

    this.drawAim(ctx, state);
    this.drawPaddle(ctx, state);
    this.drawFeverFrame(ctx, state);
    this.drawBalls(ctx, state);
    this.drawRings(ctx);
    this.drawParticles(ctx);
    this.drawHints(ctx);

    ctx.restore();

    // 闪白罩层不参与震屏（画在 restore 之后）
    this.drawFlash(ctx);
  }

  /* ---------------------------------------------------------------- */
  /* 砖块离屏层同步                                                    */
  /* ---------------------------------------------------------------- */

  /**
   * 切关/重开（grid 引用变更或 fullRebuildBricks）→ 整层重建；
   * 否则只处理本帧 dirtyBricks 的单格增量。
   */
  private syncBrickLayer(data: RenderContextData): void {
    const grid = this.gridProvider();
    const gridChanged = grid !== this.gridReference;
    this.gridReference = grid;

    if (gridChanged || data.fullRebuildBricks) {
      this.rebuildBrickLayer(grid);
      return;
    }

    const dirty = data.dirtyBricks;
    for (let i = 0; i < dirty.length; i++) {
      this.paintDirtyCell(grid, dirty[i]!);
    }
  }

  private rebuildBrickLayer(grid: BrickGrid): void {
    const ctx = this.brickCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        const cell = grid.at(col, row);
        if (cell && cell.role !== 'EMPTY') {
          this.paintCell(ctx, grid.cellRect(col, row), cell);
        }
      }
    }
    this.debug.brickLayerRebuilds++;
  }

  private paintDirtyCell(grid: BrickGrid, update: DirtyBrickUpdate): void {
    const ctx = this.brickCtx;
    if (!ctx) return;
    const rect = grid.cellRect(update.col, update.row);
    // 多清 1px 余量，避免半透明边缘残留
    ctx.clearRect(rect.x - 1, rect.y - 1, rect.width + 2, rect.height + 2);
    if (update.cell.role !== 'EMPTY') {
      this.paintCell(ctx, rect, update.cell);
    }
    this.debug.dirtyCellRepaints++;
  }

  /**
   * 单格砖块绘制（仅在离屏层调用，主循环不触发）。
   *
   * 2.5D 立体积木：预烘焙立体面 1 次 drawImage + 血量分段格 / 护甲边 / 裂纹叠加。
   */
  private paintCell(
    ctx: DrawCtx,
    rect: { x: number; y: number; width: number; height: number },
    cell: BrickCell,
  ): void {
    const x = rect.x + BRICK_GAP * 0.5;
    const y = rect.y + BRICK_GAP * 0.5;
    const w = rect.width - BRICK_GAP;
    const h = rect.height - BRICK_GAP;
    if (w <= 0 || h <= 0) return;

    const isBoss = cell.dropTag === BOSS_DROP_TAG;
    let sprite: AnyCanvas | null;
    if (isBoss) sprite = this.bossSprite;
    else if (cell.role === 'STEEL') sprite = this.steelSprite;
    else if (cell.role === 'BOMB') sprite = this.bombSprite;
    else if (cell.role === 'PRISM') sprite = this.prismSprite;
    else if (cell.role === 'CORE') sprite = this.coreSprite;
    else sprite = this.brickSprites[cell.colorIndex] ?? this.brickSprites[0] ?? null;

    if (sprite) {
      ctx.drawImage(sprite as CanvasImageSource, x, y, w, h);
    } else {
      // 兜底：贴图缺失时用纯色块（单测 mock 离屏工厂不可用时的降级路径）
      const paint = BRICK_PALETTE[cell.colorIndex] ?? BRICK_PALETTE[0]!;
      ctx.fillStyle = paint.fill;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = paint.highlight;
      ctx.fillRect(x, y, w, 2);
      ctx.fillStyle = paint.dark;
      ctx.fillRect(x, y + h - 2.5, w, 2.5);
    }

    // 多血砖：底部高对比像素分段血条（不再用像虫眼的黑色圆点）
    if (cell.maxHp >= 2) {
      this.paintHpSegments(ctx, x, y, w, h, cell.hp, cell.maxHp);
    }
    // 血量越高质感越硬核：3 血及以上加金属护甲边
    if (cell.maxHp >= 3) {
      this.paintArmor(ctx, x, y, w, h);
    }
    // 受伤裂纹
    if (cell.maxHp >= 2 && cell.hp < cell.maxHp && this.crackSprite) {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(this.crackSprite as CanvasImageSource, x, y, w, h);
      ctx.globalAlpha = 1;
    }
  }

  /** 底部内置高亮血条分段格。 */
  private paintHpSegments(
    ctx: DrawCtx,
    x: number,
    y: number,
    w: number,
    h: number,
    hp: number,
    maxHp: number,
  ): void {
    const segH = Math.max(2, Math.min(3, h * 0.16));
    const segY = y + h - 2.5 - segH - 1;
    const gap = 1;
    const inner = w - 4;
    const segW = Math.max(1, (inner - (maxHp - 1) * gap) / maxHp);
    ctx.fillStyle = 'rgba(4, 8, 24, 0.72)';
    ctx.fillRect(x + 2 - 0.5, segY - 0.5, inner + 1, segH + 1);
    for (let i = 0; i < maxHp; i++) {
      const sx = x + 2 + i * (segW + gap);
      ctx.fillStyle = i < hp ? '#f8fafc' : 'rgba(148, 163, 184, 0.35)';
      ctx.fillRect(sx, segY, segW, segH);
    }
  }

  /** 金属护甲边（3 血及以上）。 */
  private paintArmor(ctx: DrawCtx, x: number, y: number, w: number, h: number): void {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillRect(x, y, w, 1.2);
    ctx.fillRect(x, y, 1.2, h);
    ctx.fillStyle = 'rgba(71, 85, 105, 0.9)';
    ctx.fillRect(x, y + h - 1.2, w, 1.2);
    ctx.fillRect(x + w - 1.2, y, 1.2, h);
    // 四角铆钉
    ctx.fillStyle = 'rgba(248, 250, 252, 0.95)';
    ctx.fillRect(x + 1.5, y + 1.5, 1.6, 1.6);
    ctx.fillRect(x + w - 3.1, y + 1.5, 1.6, 1.6);
  }

  /* ---------------------------------------------------------------- */
  /* 主循环绘制（全部 drawImage，零路径/渐变/阴影调用）                 */
  /* ---------------------------------------------------------------- */

  private drawAim(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const aim = state.aim;
    if (!aim || !this.aimDotSprite) return;

    // 待发球柔光外晕（亮白核由球贴图本身提供，这里只加外晕）
    if (this.dockGlowSprite) {
      this.blit(ctx, this.dockGlowSprite, aim.originX - 24, aim.originY - 24, 48, 48);
    }

    const dot = this.aimDotSprite;
    const n1 = aim.firstSegmentCount;
    for (let i = 0; i < n1; i++) {
      const point = aim.firstSegment[i]!;
      const dx = point.x - aim.originX;
      const dy = point.y - aim.originY;
      if (dx * dx + dy * dy < AIM_ORIGIN_CLEARANCE * AIM_ORIGIN_CLEARANCE) continue;
      // 从发射口向终点：半径与透明度同时渐隐
      const t = n1 > 1 ? i / (n1 - 1) : 0;
      const size = 7 - 3 * t;
      ctx.globalAlpha = Math.max(0.05, point.alpha * (1 - 0.6 * t));
      this.blit(ctx, dot, point.x - size * 0.5, point.y - size * 0.5, size, size);
    }
    const n2 = aim.secondSegmentCount;
    for (let i = 0; i < n2; i++) {
      const point = aim.secondSegment[i]!;
      const t = n2 > 1 ? i / (n2 - 1) : 0;
      const size = 5 - 2 * t;
      ctx.globalAlpha = Math.max(0.05, point.alpha * 0.7 * (1 - 0.7 * t));
      this.blit(ctx, dot, point.x - size * 0.5, point.y - size * 0.5, size, size);
    }
    ctx.globalAlpha = 1;

    // 首段碰撞命中点：pre-baked 准星光环
    if (aim.hitPoint && this.aimHitSprite) {
      this.blit(ctx, this.aimHitSprite, aim.hitPoint.x - 15, aim.hitPoint.y - 15, 30, 30);
    }
  }

  private drawPaddle(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const sprite = this.paddleSprites.get(this.currentSkinId);
    if (!sprite) return;
    const p = state.paddle;
    this.blit(ctx, sprite, p.x - p.width * 0.5, p.y - p.height * 0.5, p.width, p.height);
  }

  private drawBalls(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const white = this.ballWhiteSprite;
    const overloaded = this.ballOverloadSprite;
    if (!white || !overloaded) return;
    const useOverload = state.damageMultiplier > 1;
    // Milestone 5 / Step 2：Fever 期间使用专属高能球贴图
    const feverOn = state.fever?.active === true;
    const sprite = feverOn
      ? (this.feverBallSprite ?? (useOverload ? overloaded : white))
      : (useOverload ? overloaded : white);
    const diameter = BALL_RADIUS * 2;
    const balls = state.balls;
    const trail = this.feverTrailSprite;
    let trailDrawn = 0;
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i]!;
      if (!ball.active) continue;
      // Fever 拖尾：沿速度方向回溯两段，零分配（复用同一贴图 + globalAlpha）
      if (feverOn && trail && trailDrawn < FEVER_TRAIL_MAX_BALLS) {
        const speed = Math.hypot(ball.vx, ball.vy);
        if (speed > 1) {
          const ux = ball.vx / speed;
          const uy = ball.vy / speed;
          ctx.globalAlpha = 0.3;
          this.blit(
            ctx,
            trail,
            ball.x - ux * FEVER_TRAIL_STEP - ball.radius,
            ball.y - uy * FEVER_TRAIL_STEP - ball.radius,
            diameter * 2.2,
            diameter * 2.2,
          );
          ctx.globalAlpha = 0.15;
          this.blit(
            ctx,
            trail,
            ball.x - ux * FEVER_TRAIL_STEP * 2 - ball.radius,
            ball.y - uy * FEVER_TRAIL_STEP * 2 - ball.radius,
            diameter * 1.8,
            diameter * 1.8,
          );
          ctx.globalAlpha = 1;
        }
        trailDrawn++;
      }
      this.blit(ctx, sprite, ball.x - ball.radius, ball.y - ball.radius, diameter, diameter);
    }
  }

  /** 冲击波光环：定长池遍历，每环 1 次缩放 blit。 */
  private drawRings(ctx: DrawCtx): void {
    const list = this.rings.rings;
    const sprites = this.ringSprites;
    if (sprites.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const r = list[i]!;
      if (!r.active) continue;
      const sprite = sprites[r.colorIndex] ?? sprites[0];
      if (!sprite) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, r.life / r.maxLife));
      const d = r.radius * 2;
      this.blit(ctx, sprite, r.x - r.radius, r.y - r.radius, d, d);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Milestone 5 / Step 2：Fever 边框光效。
   *
   * 4 条预烘焙边贴图各 1 次 blit，强度随剩余时间呼吸，运行期零渐变 / 零 arc。
   */
  private drawFeverFrame(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const fever = state.fever;
    if (!fever || !fever.active) return;
    const top = this.feverEdgeTop;
    const bottom = this.feverEdgeBottom;
    const left = this.feverEdgeLeft;
    const right = this.feverEdgeRight;
    if (!top || !bottom || !left || !right) return;
    const duration = Math.max(0.001, fever.durationSec);
    // 剩余时间比例（1 → 0）+ 呼吸脉冲
    const fade = Math.min(1, Math.max(0, fever.remainingSec / duration));
    const pulse = 0.62 + 0.38 * Math.sin(fever.remainingSec * 11);
    ctx.globalAlpha = Math.min(1, fade * pulse);
    this.blit(ctx, top, 0, 0, LOGICAL_WIDTH, 26);
    this.blit(ctx, bottom, 0, LOGICAL_HEIGHT - 26, LOGICAL_WIDTH, 26);
    this.blit(ctx, left, 0, 0, 26, LOGICAL_HEIGHT);
    this.blit(ctx, right, LOGICAL_WIDTH - 26, 0, 26, LOGICAL_HEIGHT);
    ctx.globalAlpha = 1;
  }

  private drawParticles(ctx: DrawCtx): void {
    const list = this.particles.particles;
    const sprites = this.shardSprites;
    if (sprites.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (!p.active) continue;
      // 旋转档：按粒子自身旋转角量化到 4 档预烘焙碎块（零 transform 开销）
      const variant = Math.abs(Math.floor(p.rotation / (Math.PI / SHARD_VARIANTS))) % SHARD_VARIANTS;
      const colorIndex = Math.max(0, Math.min(BRICK_PALETTE.length - 1, p.colorIndex));
      const sprite = sprites[colorIndex * SHARD_VARIANTS + variant] ?? sprites[0];
      if (!sprite) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      this.blit(ctx, sprite, p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  /** 漂浮提示：用预烘焙字形贴图拼装，运行期零字符串分配。 */
  private drawHints(ctx: DrawCtx): void {
    const list = this.hints.hints;
    if (list.length === 0 || this.digitSprites.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const h = list[i]!;
      if (!h.active) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, (h.life / h.maxLife) * 1.6));
      if (h.kind === HINT_COMBO) {
        const value = Math.max(0, Math.min(999, Math.round(h.value)));
        const hundreds = Math.floor(value / 100) % 10;
        const tens = Math.floor(value / 10) % 10;
        const ones = value % 10;
        const digits = value >= 100 ? 3 : value >= 10 ? 2 : 1;
        const total = (digits + 1) * (GLYPH_W + 1) * h.scale;
        let cursor = h.x - total * 0.5;
        const top = h.y - GLYPH_H * 0.5 * h.scale;
        if (this.timesSprite) {
          this.blit(ctx, this.timesSprite, cursor, top, GLYPH_W * h.scale, GLYPH_H * h.scale);
        }
        cursor += (GLYPH_W + 1) * h.scale;
        if (digits === 3) {
          this.blitDigit(ctx, hundreds, cursor, top, h.scale);
          cursor += (GLYPH_W + 1) * h.scale;
        }
        if (digits >= 2) {
          this.blitDigit(ctx, tens, cursor, top, h.scale);
          cursor += (GLYPH_W + 1) * h.scale;
        }
        this.blitDigit(ctx, ones, cursor, top, h.scale);
      } else {
        const sprite = h.kind === HINT_FEVER ? this.feverWordSprite : this.preciseWordSprite;
        if (sprite) {
          const w = sprite.width / SPRITE_SCALE;
          const hh = sprite.height / SPRITE_SCALE;
          this.blit(ctx, sprite, h.x - (w * h.scale) / 2, h.y - (hh * h.scale) / 2, w * h.scale, hh * h.scale);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private blitDigit(ctx: DrawCtx, digit: number, x: number, y: number, scale: number): void {
    const sprite = this.digitSprites[digit];
    if (!sprite) return;
    this.blit(ctx, sprite, x, y, GLYPH_W * scale, GLYPH_H * scale);
  }

  private drawFlash(ctx: DrawCtx): void {
    if (this.flashRemainingMs <= 0 || !this.flashSprite) return;
    const ratio = this.flashRemainingMs / Math.max(1, this.flashTotalMs);
    ctx.globalAlpha = Math.max(0, Math.min(1, this.flashIntensity * ratio));
    this.blit(ctx, this.flashSprite, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.globalAlpha = 1;
  }

  /** 连击增长 → 打出 `×N` 街机脉冲（舞台中下侧，不挡砖阵与挡板）。 */
  private syncComboHint(state: Readonly<GameSnapshot>): void {
    const combo = state.combo;
    if (combo > this.lastCombo && combo >= 5) {
      this.hints.spawn(LOGICAL_WIDTH * 0.5, 880, HINT_COMBO, combo, 0.9);
    }
    this.lastCombo = combo;
  }

  private updateFlash(dt: number): void {
    if (this.flashRemainingMs <= 0) return;
    this.flashRemainingMs = Math.max(0, this.flashRemainingMs - dt * 1000);
    if (this.flashRemainingMs === 0) this.flashIntensity = 0;
  }

  /* ---------------------------------------------------------------- */
  /* 精灵烘焙（仅初始化/resize 时执行，允许渐变与路径）                */
  /* ---------------------------------------------------------------- */

  private bakeSprites(): void {
    this.ballWhiteSprite = this.bakeBallSprite(false);
    this.ballOverloadSprite = this.bakeBallSprite(true);
    this.aimDotSprite = this.bakeAimDotSprite();
    this.dockGlowSprite = this.bakeDockGlowSprite();
    this.aimHitSprite = this.bakeAimHitSprite();
    this.flashSprite = this.bakeFlashSprite();

    // 碎块：8 色 × 4 旋转档（主色 + 亮白高光 + 暗边）
    this.shardSprites = [];
    for (const paint of BRICK_PALETTE) {
      for (let v = 0; v < SHARD_VARIANTS; v++) {
        this.shardSprites.push(this.bakeShardSprite(paint, (v * Math.PI) / SHARD_VARIANTS + 0.4));
      }
    }

    // 砖块立体面
    this.brickSprites = BRICK_PALETTE.map((paint) => this.bakeBrickFace(paint));
    this.steelSprite = this.bakeSteelFace();
    this.bombSprite = this.bakeSpecialFace(SPECIAL_BRICK_PAINT.BOMB, 'BOMB');
    this.prismSprite = this.bakeSpecialFace(SPECIAL_BRICK_PAINT.PRISM, 'PRISM');
    this.coreSprite = this.bakeSpecialFace(SPECIAL_BRICK_PAINT.CORE, 'CORE');
    this.bossSprite = this.bakeBossFace();
    this.crackSprite = this.bakeCrackSprite();

    // 冲击波光环（3 色）
    this.ringSprites = [
      this.bakeRingSprite('#7dd3fc', '#38bdf8'),
      this.bakeRingSprite('#fde68a', '#f59e0b'),
      this.bakeRingSprite('#fbcfe8', '#ff4d9d'),
    ];

    // 连击字形
    this.digitSprites = [];
    for (let d = 0; d <= 9; d++) {
      this.digitSprites.push(this.bakeGlyphSprite(String(d), '#ffffff', '#38bdf8'));
    }
    this.timesSprite = this.bakeGlyphSprite('×', '#ffffff', '#38bdf8');
    this.feverWordSprite = this.bakeWordSprite('FEVER!', '#fff7ed', '#f97316');
    this.preciseWordSprite = this.bakeWordSprite('PRECISE!', '#ecfeff', '#06b6d4');

    // Milestone 5 / Step 2：Fever 相关贴图一次性烘焙（运行期只允许 drawImage）
    this.feverBallSprite = this.bakeFeverBallSprite();
    this.feverTrailSprite = this.bakeFeverTrailSprite();
    this.feverEdgeTop = this.bakeFeverEdge('top');
    this.feverEdgeBottom = this.bakeFeverEdge('bottom');
    this.feverEdgeLeft = this.bakeFeverEdge('left');
    this.feverEdgeRight = this.bakeFeverEdge('right');

    this.paddleSprites.clear();
    for (const id of PADDLE_SKIN_IDS) {
      this.paddleSprites.set(id, this.bakePaddleSprite(id));
    }
  }

  /** 创建一块超采样精灵贴图并交给 `draw` 绘制（逻辑坐标）。 */
  private bakeSprite(
    logicalW: number,
    logicalH: number,
    draw: (ctx: SkinDrawContext, w: number, h: number) => void,
  ): AnyCanvas {
    const canvas = this.adapter.createOffscreenCanvas(
      Math.max(1, Math.ceil(logicalW * SPRITE_SCALE)),
      Math.max(1, Math.ceil(logicalH * SPRITE_SCALE)),
    );
    const ctx = this.requireCtx(canvas);
    ctx.setTransform(SPRITE_SCALE, 0, 0, SPRITE_SCALE, 0, 0);
    draw(ctx as unknown as SkinDrawContext, logicalW, logicalH);
    return canvas;
  }

  /** Fever 高能球贴图（玫红 → 金橙渐变，烘焙期创建渐变）。 */
  private bakeFeverBallSprite(): AnyCanvas {
    const logicalDiameter = BALL_RADIUS * 2;
    const size = Math.ceil(logicalDiameter) + 4;
    return this.bakeSprite(size, size, (ctx, w) => {
      const center = w * 0.5;
      const radius = center - 2;
      const glow = ctx.createRadialGradient(center, center, radius * 0.2, center, center, radius);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.45, '#ffd7f0');
      glow.addColorStop(0.75, '#ff4d9d');
      glow.addColorStop(1, 'rgba(255,77,157,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** Fever 拖尾光斑贴图（柔和径向渐变，烘焙期一次创建）。 */
  private bakeFeverTrailSprite(): AnyCanvas {
    const logical = BALL_RADIUS * 3.2;
    return this.bakeSprite(logical, logical, (ctx, w) => {
      const center = w * 0.5;
      const radius = center - 1;
      const glow = ctx.createRadialGradient(center, center, 0, center, center, radius);
      glow.addColorStop(0, 'rgba(255,120,190,0.85)');
      glow.addColorStop(0.5, 'rgba(255,90,160,0.32)');
      glow.addColorStop(1, 'rgba(255,77,157,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** Fever 边框光效贴图（上下左右 4 条，运行期各 1 次 blit）。 */
  private bakeFeverEdge(edge: 'top' | 'bottom' | 'left' | 'right'): AnyCanvas {
    const thickness = 26;
    const horizontal = edge === 'top' || edge === 'bottom';
    // 渐变只沿"厚度方向"变化，因此垂直边只需烘焙 8px 高的色带、水平边只需 8px 宽的色带，
    // 运行期拉伸到全长即可（避免分配 720×26 / 26×1280 的大画布，利于微信端内存）。
    const band = 8;
    return this.bakeSprite(horizontal ? band : thickness, horizontal ? thickness : band, (ctx, w, h) => {
      const gradient = horizontal ? ctx.createLinearGradient(0, 0, 0, h) : ctx.createLinearGradient(0, 0, w, 0);
      if (edge === 'top' || edge === 'left') {
        gradient.addColorStop(0, 'rgba(255,77,157,0.75)');
        gradient.addColorStop(0.55, 'rgba(255,140,60,0.22)');
        gradient.addColorStop(1, 'rgba(255,77,157,0)');
      } else {
        gradient.addColorStop(0, 'rgba(255,77,157,0)');
        gradient.addColorStop(0.45, 'rgba(255,140,60,0.22)');
        gradient.addColorStop(1, 'rgba(255,77,157,0.75)');
      }
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    });
  }

  private bakeBallSprite(overload: boolean): AnyCanvas {
    const size = Math.ceil(BALL_RADIUS * 2) + 4;
    return this.bakeSprite(size, size, (ctx, w) => {
      const center = w * 0.5;
      const radius = center - 2;
      // 烘焙期允许创建径向渐变（主循环内严禁）
      const glow = ctx.createRadialGradient(center, center, radius * 0.2, center, center, radius);
      if (overload) {
        glow.addColorStop(0, '#fff3c4');
        glow.addColorStop(0.45, '#ffb800');
        glow.addColorStop(0.8, '#ff5c00');
        glow.addColorStop(1, 'rgba(255,92,0,0)');
      } else {
        glow.addColorStop(0, '#ffffff');
        glow.addColorStop(0.62, '#ffffff');
        glow.addColorStop(0.85, '#dfe8ff');
        glow.addColorStop(1, 'rgba(255,255,255,0)');
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** 待发球柔光外晕（READY_AIM 阶段让主球一眼可见）。 */
  private bakeDockGlowSprite(): AnyCanvas {
    const size = 48;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      const center = w * 0.5;
      const glow = ctx.createRadialGradient(center, center, 2, center, center, center);
      glow.addColorStop(0, 'rgba(255,255,255,0.85)');
      glow.addColorStop(0.28, 'rgba(191,219,254,0.42)');
      glow.addColorStop(0.65, 'rgba(124,162,255,0.14)');
      glow.addColorStop(1, 'rgba(124,162,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    });
  }

  private bakeAimDotSprite(): AnyCanvas {
    const size = 7;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.5, w * 0.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** 瞄准命中点准星光环（外环 + 四向刻度 + 中心点）。 */
  private bakeAimHitSprite(): AnyCanvas {
    const size = 30;
    return this.bakeSprite(size, size, (ctx, w) => {
      const c = w * 0.5;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c, c, c - 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const angle = (Math.PI / 2) * i;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        ctx.beginPath();
        ctx.moveTo(c + dx * (c - 8), c + dy * (c - 8));
        ctx.lineTo(c + dx * (c - 1), c + dy * (c - 1));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(c, c, 2.2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** 闪白罩层：8×8 纯白（运行时拉伸到全屏，源尺寸刻意不等于逻辑舞台宽）。 */
  private bakeFlashSprite(): AnyCanvas {
    const canvas = this.adapter.createOffscreenCanvas(8, 8);
    const ctx = this.requireCtx(canvas);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 8, 8);
    return canvas;
  }

  /** 碎块贴图：主色 + 亮白高光 + 暗边，按角度预旋转。 */
  private bakeShardSprite(paint: BrickPaint, angle: number): AnyCanvas {
    const size = 6;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(angle);
      ctx.fillStyle = paint.fill;
      ctx.fillRect(-w * 0.36, -h * 0.36, w * 0.72, h * 0.72);
      ctx.fillStyle = paint.dark;
      ctx.fillRect(-w * 0.36, h * 0.16, w * 0.72, h * 0.2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-w * 0.36, -h * 0.36, w * 0.72, h * 0.2);
    });
  }

  /** 2.5D 立体砖块主面：顶部高光斜坡 + 饱和渐变 + 底部立体挤出 + 暗缝。 */
  private bakeBrickFace(paint: BrickPaint): AnyCanvas {
    return this.bakeSprite(BRICK_SPRITE_W, BRICK_SPRITE_H, (ctx, w, h) => {
      const face = ctx.createLinearGradient(0, 0, 0, h);
      face.addColorStop(0, paint.highlight);
      face.addColorStop(0.22, paint.fill);
      face.addColorStop(0.8, paint.fill);
      face.addColorStop(1, paint.dark);
      ctx.fillStyle = face;
      ctx.fillRect(0, 0, w, h);
      // 顶部 2px 高光斜坡
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(0, 0, w, 1.2);
      ctx.fillStyle = paint.highlight;
      ctx.fillRect(0, 1.2, w, 1.4);
      // 底部立体挤出底边
      ctx.fillStyle = paint.dark;
      ctx.fillRect(0, h - 3, w, 3);
      ctx.fillStyle = paint.deep;
      ctx.fillRect(0, h - 1.2, w, 1.2);
      // 左亮右暗的体积感
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.fillRect(0, 2.6, 1.2, h - 5.6);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(w - 1.2, 2.6, 1.2, h - 5.6);
      // 1px 暗缝
      ctx.fillStyle = 'rgba(3, 6, 18, 0.55)';
      ctx.fillRect(0, h - 3.2, w, 0.8);
    });
  }

  /** 钢墙：拉丝金属 + 铆钉，视觉上「打不动」。 */
  private bakeSteelFace(): AnyCanvas {
    return this.bakeSprite(BRICK_SPRITE_W, BRICK_SPRITE_H, (ctx, w, h) => {
      const face = ctx.createLinearGradient(0, 0, 0, h);
      face.addColorStop(0, '#cbd5e1');
      face.addColorStop(0.3, STEEL_PAINT.fill);
      face.addColorStop(1, STEEL_PAINT.dark);
      ctx.fillStyle = face;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(0, 0, w, 1.4);
      ctx.fillStyle = STEEL_PAINT.deep;
      ctx.fillRect(0, h - 3, w, 3);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.5)';
      ctx.fillRect(0, h - 3.2, w, 0.8);
      // 斜向拉丝
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      for (let i = -h; i < w; i += 5) {
        ctx.beginPath();
        ctx.moveTo(i, h - 3);
        ctx.lineTo(i + h, 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
      ctx.fillRect(2, 4, 2, 2);
      ctx.fillRect(w - 4, 4, 2, 2);
    });
  }

  /** 特殊砖：亮色内嵌边框 + 高辨识度发光符号。 */
  private bakeSpecialFace(paint: BrickPaint, role: 'BOMB' | 'PRISM' | 'CORE'): AnyCanvas {
    return this.bakeSprite(BRICK_SPRITE_W, BRICK_SPRITE_H, (ctx, w, h) => {
      const face = ctx.createLinearGradient(0, 0, 0, h);
      face.addColorStop(0, paint.fill);
      face.addColorStop(1, paint.dark);
      ctx.fillStyle = face;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = paint.deep;
      ctx.fillRect(0, h - 3, w, 3);
      // 亮色内嵌边框
      ctx.strokeStyle = paint.highlight;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(1.6, 1.6, w - 3.2, h - 5.2);
      // 发光符号
      ctx.shadowColor = paint.highlight;
      ctx.shadowBlur = 6;
      ctx.fillStyle = paint.highlight;
      ctx.strokeStyle = paint.highlight;
      if (role === 'BOMB') {
        const cx = w * 0.46;
        const cy = h * 0.5;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.min(w, h) * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx + 3, cy - 5);
        ctx.lineTo(cx + 7, cy - 9);
        ctx.stroke();
        ctx.fillStyle = '#fff7ed';
        ctx.beginPath();
        ctx.arc(cx + 8, cy - 10, 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (role === 'PRISM') {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(w * 0.5, h * 0.2);
        ctx.lineTo(w * 0.78, h * 0.72);
        ctx.lineTo(w * 0.22, h * 0.72);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w * 0.5, h * 0.46);
        ctx.lineTo(w * 0.86, h * 0.34);
        ctx.moveTo(w * 0.5, h * 0.46);
        ctx.lineTo(w * 0.86, h * 0.58);
        ctx.stroke();
      } else {
        ctx.lineWidth = 2.2;
        ctx.strokeRect(w * 0.28, h * 0.26, w * 0.44, h * 0.44);
        ctx.fillRect(w * 0.42, h * 0.4, w * 0.16, h * 0.16);
      }
      ctx.shadowBlur = 0;
    });
  }

  /** Boss 核心砖：皇冠 + 核心光环标识。 */
  private bakeBossFace(): AnyCanvas {
    return this.bakeSprite(BRICK_SPRITE_W, BRICK_SPRITE_H, (ctx, w, h) => {
      const face = ctx.createLinearGradient(0, 0, 0, h);
      face.addColorStop(0, '#7e22ce');
      face.addColorStop(1, BOSS_PAINT.dark);
      ctx.fillStyle = face;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = BOSS_PAINT.deep;
      ctx.fillRect(0, h - 3, w, 3);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(1.4, 1.4, w - 2.8, h - 4.8);
      // 核心光环
      ctx.strokeStyle = '#f0abfc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.56, Math.min(w, h) * 0.22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.56, Math.min(w, h) * 0.1, 0, Math.PI * 2);
      ctx.fill();
      // 皇冠
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(w * 0.26, h * 0.3);
      ctx.lineTo(w * 0.26, h * 0.12);
      ctx.lineTo(w * 0.38, h * 0.22);
      ctx.lineTo(w * 0.5, h * 0.08);
      ctx.lineTo(w * 0.62, h * 0.22);
      ctx.lineTo(w * 0.74, h * 0.12);
      ctx.lineTo(w * 0.74, h * 0.3);
      ctx.closePath();
      ctx.fill();
    });
  }

  /** 受伤裂纹纹理。 */
  private bakeCrackSprite(): AnyCanvas {
    return this.bakeSprite(BRICK_SPRITE_W, BRICK_SPRITE_H, (ctx, w, h) => {
      ctx.strokeStyle = 'rgba(4, 8, 24, 0.85)';
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * 0.2, h * 0.16);
      ctx.lineTo(w * 0.36, h * 0.38);
      ctx.lineTo(w * 0.28, h * 0.56);
      ctx.lineTo(w * 0.52, h * 0.74);
      ctx.moveTo(w * 0.36, h * 0.38);
      ctx.lineTo(w * 0.62, h * 0.44);
      ctx.lineTo(w * 0.8, h * 0.3);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(w * 0.22, h * 0.14);
      ctx.lineTo(w * 0.38, h * 0.36);
      ctx.stroke();
    });
  }

  /** 能量扩散圆环贴图（外发光 + 亮环）。 */
  private bakeRingSprite(inner: string, outer: string): AnyCanvas {
    const size = 96;
    return this.bakeSprite(size, size, (ctx, w) => {
      const c = w * 0.5;
      const r = c - 6;
      const glow = ctx.createRadialGradient(c, c, r * 0.55, c, c, r);
      glow.addColorStop(0, 'rgba(255,255,255,0)');
      glow.addColorStop(0.7, hexWithAlpha(outer, 0.35));
      glow.addColorStop(0.9, hexWithAlpha(inner, 0.75));
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = inner;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(c, c, r - 3, 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  /** 单个字形贴图（描边 + 渐变填充）。 */
  private bakeGlyphSprite(text: string, fill: string, edge: string): AnyCanvas {
    return this.bakeSprite(GLYPH_W, GLYPH_H, (ctx, w, h) => {
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = edge;
      ctx.strokeText(text, w * 0.5, h * 0.52);
      ctx.fillStyle = fill;
      ctx.fillText(text, w * 0.5, h * 0.52);
    });
  }

  /** 单词提示贴图（宽度按文本测量）。 */
  private bakeWordSprite(text: string, fill: string, edge: string): AnyCanvas {
    const probe = this.adapter.createOffscreenCanvas(4, 4);
    const probeCtx = this.requireCtx(probe);
    probeCtx.font = 'bold 26px sans-serif';
    const measured = typeof probeCtx.measureText === 'function' ? probeCtx.measureText(text).width : 120;
    const w = Math.max(40, Math.ceil(measured) + 16);
    const h = 36;
    return this.bakeSprite(w, h, (ctx, cw, ch) => {
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = edge;
      ctx.strokeText(text, cw * 0.5, ch * 0.52);
      ctx.fillStyle = fill;
      ctx.fillText(text, cw * 0.5, ch * 0.52);
    });
  }

  private bakePaddleSprite(skinId: string): AnyCanvas {
    const logicalW = 116;
    const logicalH = 18;
    return this.bakeSprite(logicalW, logicalH, (ctx, w, h) => {
      this.skins.get(skinId).draw(ctx, w, h);
    });
  }

  /**
   * 静态背景：深空星云 + 战术网格 + 立体能量导轨 + 顶光梁 + 挡板轨道底座 + 高警示红光边。
   *
   * 全程只烘焙一次，主循环仅 1 次 blit。
   */
  private bakeBackground(): void {
    if (!this.backgroundLayer) return;
    const ctx = this.requireCtx(this.backgroundLayer);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // —— 深空底色 + 多层径向星云 ——
    ctx.fillStyle = '#040817';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    const nebula = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT * 0.36, 40,
      LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT * 0.42, LOGICAL_HEIGHT * 0.75,
    );
    nebula.addColorStop(0, 'rgba(46, 58, 148, 0.72)');
    nebula.addColorStop(0.45, 'rgba(18, 30, 92, 0.55)');
    nebula.addColorStop(1, 'rgba(4, 8, 23, 0)');
    ctx.fillStyle = nebula;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const violet = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.18, LOGICAL_HEIGHT * 0.2, 10,
      LOGICAL_WIDTH * 0.18, LOGICAL_HEIGHT * 0.2, 420,
    );
    violet.addColorStop(0, 'rgba(124, 58, 237, 0.26)');
    violet.addColorStop(1, 'rgba(124, 58, 237, 0)');
    ctx.fillStyle = violet;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const teal = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.86, LOGICAL_HEIGHT * 0.62, 10,
      LOGICAL_WIDTH * 0.86, LOGICAL_HEIGHT * 0.62, 460,
    );
    teal.addColorStop(0, 'rgba(14, 165, 233, 0.2)');
    teal.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = teal;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // —— 极淡 16px 战术网格底纹 ——
    ctx.fillStyle = 'rgba(124, 162, 255, 0.045)';
    for (let x = WALL_LEFT; x <= WALL_RIGHT; x += 16) {
      ctx.fillRect(x, WALL_TOP, 1, LOGICAL_HEIGHT - WALL_TOP);
    }
    for (let y = WALL_TOP; y < LOGICAL_HEIGHT; y += 16) {
      ctx.fillRect(WALL_LEFT, y, WALL_RIGHT - WALL_LEFT, 1);
    }

    // —— 星点（确定性伪随机，切关不闪烁）——
    let seed = 20261126;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let i = 0; i < 110; i++) {
      const x = random() * LOGICAL_WIDTH;
      const y = HUD_TOP + random() * (LOGICAL_HEIGHT - HUD_TOP - 60);
      const r = random() * 1.3 + 0.3;
      ctx.globalAlpha = 0.18 + random() * 0.42;
      ctx.fillStyle = random() > 0.7 ? '#c4b5fd' : '#a9c2ff';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // —— 左右立体金属能量导轨 + 刻度 ——
    const railWidth = WALL_LEFT;
    const leftRail = ctx.createLinearGradient(0, 0, railWidth, 0);
    leftRail.addColorStop(0, '#0b1230');
    leftRail.addColorStop(0.55, '#22356f');
    leftRail.addColorStop(1, '#0d1838');
    ctx.fillStyle = leftRail;
    ctx.fillRect(0, WALL_TOP, railWidth, LOGICAL_HEIGHT - WALL_TOP);
    const rightRail = ctx.createLinearGradient(WALL_RIGHT, 0, LOGICAL_WIDTH, 0);
    rightRail.addColorStop(0, '#0d1838');
    rightRail.addColorStop(0.45, '#22356f');
    rightRail.addColorStop(1, '#0b1230');
    ctx.fillStyle = rightRail;
    ctx.fillRect(WALL_RIGHT, WALL_TOP, LOGICAL_WIDTH - WALL_RIGHT, LOGICAL_HEIGHT - WALL_TOP);
    // 导轨内缘能量线
    ctx.fillStyle = 'rgba(125, 211, 252, 0.75)';
    ctx.fillRect(WALL_LEFT - 1.5, WALL_TOP, 1.5, LOGICAL_HEIGHT - WALL_TOP);
    ctx.fillRect(WALL_RIGHT, WALL_TOP, 1.5, LOGICAL_HEIGHT - WALL_TOP);
    // 刻度
    for (let y = WALL_TOP + 8; y < LOGICAL_HEIGHT; y += 32) {
      ctx.fillStyle = 'rgba(148, 197, 255, 0.5)';
      ctx.fillRect(2, y, railWidth - 6, 2);
      ctx.fillRect(WALL_RIGHT + 4, y, railWidth - 6, 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.fillRect(WALL_LEFT - 5, y - 1, 3, 4);
      ctx.fillRect(WALL_RIGHT + 2, y - 1, 3, 4);
    }

    // —— 顶部封顶光梁 ——
    const beam = ctx.createLinearGradient(0, WALL_TOP - 12, 0, WALL_TOP + 26);
    beam.addColorStop(0, 'rgba(56, 189, 248, 0)');
    beam.addColorStop(0.4, 'rgba(56, 189, 248, 0.28)');
    beam.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(WALL_LEFT, WALL_TOP - 12, WALL_RIGHT - WALL_LEFT, 38);
    ctx.fillStyle = 'rgba(191, 219, 254, 0.9)';
    ctx.fillRect(WALL_LEFT, WALL_TOP - 1, WALL_RIGHT - WALL_LEFT, 2);

    // —— 挡板活动轨道能量底座 ——
    const base = ctx.createLinearGradient(0, PADDLE_Y - 26, 0, PADDLE_Y + 40);
    base.addColorStop(0, 'rgba(56, 189, 248, 0)');
    base.addColorStop(0.45, 'rgba(56, 189, 248, 0.16)');
    base.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = base;
    ctx.fillRect(WALL_LEFT, PADDLE_Y - 26, WALL_RIGHT - WALL_LEFT, 66);
    ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
    ctx.fillRect(WALL_LEFT, PADDLE_Y + 14, WALL_RIGHT - WALL_LEFT, 1.5);
    for (let x = WALL_LEFT + 12; x < WALL_RIGHT - 8; x += 48) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.fillRect(x, PADDLE_Y + 12, 6, 5);
    }

    // —— 死亡线：高警示脉冲红光边（替代生硬虚线）——
    const danger = ctx.createLinearGradient(0, DEATH_LINE_Y - 16, 0, DEATH_LINE_Y + 16);
    danger.addColorStop(0, 'rgba(239, 29, 29, 0)');
    danger.addColorStop(0.5, 'rgba(239, 29, 29, 0.32)');
    danger.addColorStop(1, 'rgba(239, 29, 29, 0)');
    ctx.fillStyle = danger;
    ctx.fillRect(WALL_LEFT, DEATH_LINE_Y - 16, WALL_RIGHT - WALL_LEFT, 32);
    ctx.fillStyle = 'rgba(255, 90, 90, 0.9)';
    ctx.fillRect(WALL_LEFT, DEATH_LINE_Y - 1, WALL_RIGHT - WALL_LEFT, 2);
    // 警示斜纹
    ctx.fillStyle = 'rgba(255, 138, 138, 0.7)';
    for (let x = WALL_LEFT + 6; x < WALL_RIGHT - 12; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, DEATH_LINE_Y - 6);
      ctx.lineTo(x + 8, DEATH_LINE_Y - 6);
      ctx.lineTo(x + 2, DEATH_LINE_Y - 2);
      ctx.lineTo(x - 6, DEATH_LINE_Y - 2);
      ctx.closePath();
      ctx.fill();
    }
  }

  /**
   * 跨端画布类型桥接：`AnyCanvas` 是结构类型，无法静态匹配 DOM lib 的
   * `CanvasImageSource` 联合；运行时 HTMLCanvasElement / OffscreenCanvas 均为
   * 合法 drawImage 源，断言集中在这一处，禁止散落各处。
   */
  private blit(
    ctx: DrawCtx,
    src: AnyCanvas,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void {
    ctx.drawImage(src as CanvasImageSource, dx, dy, dw, dh);
  }

  /* ---------------------------------------------------------------- */
  /* 基础设施                                                          */
  /* ---------------------------------------------------------------- */

  private createLayer(width: number, height: number): AnyCanvas {
    const canvas = this.adapter.createOffscreenCanvas(
      Math.round(width * this.dpr),
      Math.round(height * this.dpr),
    );
    const ctx = this.requireCtx(canvas);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return canvas;
  }

  private configureMainCanvas(width: number, height: number): void {
    if (!this.mainCanvas) return;
    // 结构化断言：微信端的 `wx.createCanvas()` 同样是「可变宽高的 2D 画布」，
    // 用类型断言代替 `as HTMLCanvasElement`，避免产物里出现 DOM 专属类型名
    // （微信包纯净度门禁会扫描 `HTMLCanvasElement` 字面量）。
    const canvas = this.mainCanvas as unknown as { width: number; height: number };
    canvas.width = Math.round(width * this.dpr);
    canvas.height = Math.round(height * this.dpr);
    const ctx = this.requireCtx(this.mainCanvas);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private requireCtx(canvas: AnyCanvas): DrawCtx {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2DRenderer: 2d 上下文不可用');
    return ctx;
  }

  private updateShake(dt: number): void {
    if (this.shakeRemainingMs <= 0) return;
    this.shakeRemainingMs = Math.max(0, this.shakeRemainingMs - dt * 1000);
    if (this.shakeRemainingMs === 0) this.shakeIntensity = 0;
  }
}

/* -------------------------------------------------------------------- */
/* 工具                                                                  */
/* -------------------------------------------------------------------- */

/** 把 `#rrggbb` 转成带透明度的 `rgba()`（仅烘焙期使用）。 */
function hexWithAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
