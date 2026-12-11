/**
 * 《碎砖大裂变》 — 微信端 Canvas HUD 渲染器单测
 *
 * 覆盖 Milestone 6 的 HUD 契约：
 *   1. **零 arc / 零渐变**（与 Canvas2DRenderer 同一条铁律，微信端同样不能破）；
 *   2. 顶部状态栏 / Fever 条 / 技能按钮角标 / READY_AIM 提示都要真的画出来；
 *   3. 弹窗与皮肤商店的文案齐全；
 *   4. 脏值缓存生效：数值不变时不重建文本（每帧 fillText 次数稳定）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DropSnapshot, FeverSnapshot, GamePhase } from '../../core/types.js';
import {
  computeHudLayout,
  dropBadgeRect,
  feverBarRect,
  hudBottomEdge,
  hudMaxBottom,
} from '../../platform/CanvasHitTester.js';
import { CanvasHudRenderer, type CanvasHudModel } from '../CanvasHudRenderer.js';
import { makeMockAdapter, makeMockCanvas, type Mock2DCtx } from './mocks.js';

function makeFever(overrides: Partial<FeverSnapshot> = {}): FeverSnapshot {
  return {
    energy: 0,
    maxEnergy: 100,
    active: false,
    remainingSec: 0,
    durationSec: 6,
    damageMultiplier: 1,
    ...overrides,
  };
}

/** 构造一份掉落快照（效果槽按目录顺序摆放，未生效的层数为 0）。 */
function makeDrops(effects: DropSnapshot['effects']): DropSnapshot {
  let active = 0;
  for (const effect of effects) if (effect.stacks > 0) active += 1;
  return {
    enabled: true,
    capsules: [],
    activeCapsuleCount: 0,
    effects,
    activeEffectCount: active,
    version: 1,
  };
}

function makeModel(overrides: Partial<CanvasHudModel> = {}): CanvasHudModel {
  return {
    screen: 'game',
    phase: 'PLAYING',
    levelNo: 3,
    levelName: '钻洞',
    remainingBreakable: 120,
    totalBreakable: 340,
    coins: 88,
    speedMultiplier: 2,
    muted: false,
    paused: false,
    fever: makeFever(),
    boss: null,
    rogue: null,
    aimHint: '',
    tutorialHint: '',
    mechanics: { laserCharge: 0, laserEvery: 0, netCharges: 0, netMaxCharges: 0, regen: false },
    title: null,
    settings: null,
    info: null,
    result: null,
    modal: null,
    shop: null,
    levelSelect: null,
    ...overrides,
  };
}

function makeRenderer(): { renderer: CanvasHudRenderer; ctx: Mock2DCtx } {
  const canvas = makeMockCanvas(720, 1280);
  const renderer = new CanvasHudRenderer({ layout: computeHudLayout({ safeAreaTop: 100 }) });
  return { renderer, ctx: canvas.ctx };
}

/** 预留了「效果徽章行」的渲染器（开启局内掉落的关卡用）。 */
function makeRendererWithBadges(): { renderer: CanvasHudRenderer; ctx: Mock2DCtx; layout: ReturnType<typeof computeHudLayout> } {
  const canvas = makeMockCanvas(720, 1280);
  const layout = computeHudLayout({ safeAreaTop: 100, dropBadges: true });
  const renderer = new CanvasHudRenderer({ layout });
  return { renderer, ctx: canvas.ctx, layout };
}

function textOf(ctx: Mock2DCtx): string[] {
  return ctx.textCalls.map((c) => c.text);
}

test('Canvas HUD · 绘制过程零 arc / 零渐变（微信端同守铁律）', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel());
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
  assert.equal(ctx.counters.createRadialGradient, 0);
  assert.ok(ctx.counters.fillRect > 0);
});

test('Canvas HUD · 顶部胶囊条绘制关卡徽标 / 剩余砖数 / 金币数值', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel());
  const texts = textOf(ctx);
  assert.ok(texts.includes('第 03 关 · 钻洞'), `缺少关卡徽标：${texts.join('|')}`);
  assert.ok(texts.includes('120/340'));
  // 金币只画数值（硬币是预烘焙图标），不再写「币 88」
  assert.ok(texts.includes('88'));
  assert.equal(texts.some((t) => t.includes('币 ')), false);
});

test('Canvas HUD · 局内不再绘制静音开关（只在设置面板里），也没有「有声 / 静音」裸文字', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel({ muted: true }));
  const texts = textOf(ctx);
  assert.equal(texts.includes('有声'), false);
  assert.equal(texts.includes('静音'), false);
  assert.equal(texts.includes('静'), false);
  assert.equal(texts.includes('声'), false);
  // 技能键（连发 / 分裂）已彻底移除：道具只能局内从天上获得。
  assert.equal(texts.includes('连发'), false);
  assert.equal(texts.includes('分裂'), false);
});

test('Canvas HUD · 倍速按钮显示倍率短标签，暂停 / 皮肤为图标按钮', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel({ speedMultiplier: 3 }));
  const texts = textOf(ctx);
  assert.ok(texts.includes('3×'));
  // 暂停 / 商店不再是纯文字按钮
  assert.equal(texts.includes('暂停'), false);
  assert.equal(texts.includes('商店'), false);
});

test('Canvas HUD · 顶栏下沿永不压到砖区', () => {
  for (const safeAreaTop of [0, 100, 200]) {
    const layout = computeHudLayout({ safeAreaTop });
    assert.ok(hudBottomEdge(layout) <= hudMaxBottom() + 1e-6);
  }
});

test('Canvas HUD · READY_AIM 提示条落在挡板上方安全空白区（不遮砖阵）', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({ phase: 'READY_AIM' as GamePhase, aimHint: '拖动瞄准，松手发球' }),
  );
  const call = ctx.textCalls.find((c) => c.text === '拖动瞄准，松手发球');
  assert.ok(call);
  assert.ok(call.y >= 950 && call.y <= 990, `提示条 y=${call.y} 不在挡板上方安全区`);
});

test('Canvas HUD · Fever 能量条随能量填充宽度变化', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const bar = feverBarRect(layout);
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel({ fever: makeFever({ energy: 50 }) }));
  // 半能量：能量条上应出现一段宽度为一半的填充
  assert.ok(
    ctx.fillRects.some((r) => r.y === bar.y && r.width === Math.round(bar.width * 0.5)),
    '半能量时缺少 50% 宽度的填充段',
  );
  const { renderer: r2, ctx: c2 } = makeRenderer();
  r2.draw(c2 as unknown as CanvasRenderingContext2D, makeModel({ fever: makeFever({ energy: 100 }) }));
  // 满能量：填充段铺满整条
  assert.ok(
    c2.fillRects.some((r) => r.y === bar.y && r.width === bar.width),
    '满能量时缺少铺满的填充段',
  );
});

test('Canvas HUD · Fever 激活时显示剩余时间文案', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({ fever: makeFever({ energy: 100, active: true, remainingSec: 3.24 }) }),
  );
  assert.ok(textOf(ctx).some((t) => t.startsWith('FEVER') && t.includes('3.2')));
});

test('Canvas HUD · 局内掉落道具：效果徽章绘制名称 / 层数 / 剩余时间进度条', () => {
  const { renderer, ctx, layout } = makeRendererWithBadges();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      drops: makeDrops([
        { id: 'PADDLE_WIDE', kind: 'REWARD', stacks: 2, remainingSec: 6, durationSec: 12 },
        { id: 'BALL_FAST', kind: 'PENALTY', stacks: 1, remainingSec: 3, durationSec: 10 },
      ]),
    }),
  );
  const texts = textOf(ctx);
  // 徽章名称来自道具目录。
  assert.ok(texts.includes('护板加宽'), `缺少奖励徽章名称：${texts.join('|')}`);
  assert.ok(texts.includes('加速'), `缺少惩罚徽章名称：${texts.join('|')}`);
  // 层数。
  assert.ok(texts.includes('×2'));
  assert.ok(texts.includes('×1'));
  // 剩余时间进度条：奖励 6/12 → 半宽；惩罚 3/10 → 三成宽。
  const reward = dropBadgeRect(layout, 0);
  const penalty = dropBadgeRect(layout, 1);
  const trackW = reward.width - 12;
  assert.ok(
    ctx.fillRects.some(
      (r) =>
        r.y === reward.y + reward.height - 7 &&
        r.x === reward.x + 6 &&
        r.width === Math.round(trackW * 0.5),
    ),
    '奖励徽章缺少 50% 剩余时间进度条',
  );
  assert.ok(
    ctx.fillRects.some(
      (r) =>
        r.y === penalty.y + penalty.height - 7 &&
        r.x === penalty.x + 6 &&
        r.width === Math.round(trackW * 0.3),
    ),
    '惩罚徽章缺少 30% 剩余时间进度条',
  );
  // 徽章不可点击：不产生任何命中区（绘制层只画，不注册热区）。
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
  assert.equal(ctx.counters.createRadialGradient, 0);
});

test('Canvas HUD · 没有生效的掉落效果时不画徽章', () => {
  const { renderer, ctx } = makeRendererWithBadges();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      drops: makeDrops([
        { id: 'PADDLE_WIDE', kind: 'REWARD', stacks: 0, remainingSec: 0, durationSec: 12 },
      ]),
    }),
  );
  const texts = textOf(ctx);
  assert.equal(texts.includes('护板加宽'), false);
  assert.equal(texts.includes('×0'), false);
});

test('Canvas HUD · 掉落效果过期后徽章自动消失', () => {
  const { renderer, ctx } = makeRendererWithBadges();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      drops: makeDrops([
        { id: 'PADDLE_WIDE', kind: 'REWARD', stacks: 1, remainingSec: 6, durationSec: 12 },
      ]),
    }),
  );
  assert.ok(textOf(ctx).includes('护板加宽'));
  // 过期：层数归零 → 徽章不再绘制。
  ctx.textCalls.length = 0;
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      drops: makeDrops([
        { id: 'PADDLE_WIDE', kind: 'REWARD', stacks: 0, remainingSec: 0, durationSec: 12 },
      ]),
    }),
  );
  assert.equal(textOf(ctx).includes('护板加宽'), false);
});

test('Canvas HUD · 未开启掉落的关卡不画效果徽章', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      drops: makeDrops([
        { id: 'PADDLE_WIDE', kind: 'REWARD', stacks: 2, remainingSec: 6, durationSec: 12 },
      ]),
    }),
  );
  assert.equal(textOf(ctx).includes('护板加宽'), false);
});

test('Canvas HUD · READY_AIM 阶段绘制瞄准提示，发球后立刻消失', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({ phase: 'READY_AIM' as GamePhase, aimHint: '拖动瞄准，松手发球' }),
  );
  assert.ok(textOf(ctx).includes('拖动瞄准，松手发球'));
  const { renderer: r2, ctx: c2 } = makeRenderer();
  r2.draw(c2 as unknown as CanvasRenderingContext2D, makeModel({ phase: 'PLAYING' as GamePhase, aimHint: '' }));
  assert.equal(textOf(c2).includes('拖动瞄准，松手发球'), false);
});

test('Canvas HUD · 弹窗绘制标题 / 正文 / 动作按钮', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      modal: {
        title: '通关！',
        body: '用时 42.0 秒',
        actions: [
          { id: 'double', label: '金币翻倍（观看激励）' },
          { id: 'restart', label: '重开本关' },
          { id: 'next', label: '下一关', primary: true },
        ],
      },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.includes('通关！'));
  assert.ok(texts.includes('用时 42.0 秒'));
  assert.ok(texts.includes('金币翻倍（观看激励）'));
  assert.ok(texts.includes('重开本关'));
  assert.ok(texts.includes('下一关'));
});

test('Canvas HUD · 皮肤商店绘制 3 款皮肤与状态', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      shop: {
        entries: [
          { id: 'capsule_blue', name: '经典蓝胶囊', price: 0, unlocked: true, equipped: true, canTrial: false },
          { id: 'bamboo_green', name: '翠竹节', price: 120, unlocked: false, equipped: false, canTrial: true },
          { id: 'minimal_white', name: '极简白', price: 200, unlocked: false, equipped: false, canTrial: true },
        ],
      },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.includes('皮肤商店'));
  assert.ok(texts.includes('经典蓝胶囊'));
  assert.ok(texts.includes('翠竹节'));
  assert.ok(texts.includes('极简白'));
  assert.ok(texts.includes('已装备'));
  assert.ok(texts.includes('120 金币'));
});

test('Canvas HUD · 脏值缓存：数值不变时不再重建文本', () => {
  const { renderer, ctx } = makeRenderer();
  const model = makeModel();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  const first = ctx.counters.fillText;
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  const second = ctx.counters.fillText;
  // 每帧固定绘制的文案数量应保持一致（缓存命中，不产生额外文本调用）
  assert.equal(second - first, first);
});

/* ------------------------------------------------------------------ */
/* Milestone 7 / Step 3：Boss 血条 + 三选一卡片                          */
/* ------------------------------------------------------------------ */

test('Step 3 Canvas HUD · Boss 血条绘制名称 / 阶段 / 血量文本', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      boss: {
        name: '像素核心',
        hp: 6,
        maxHp: 12,
        shieldHp: 2,
        shieldMaxHp: 4,
        phase: 2,
        active: true,
      },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.some((t) => t.includes('像素核心')));
  assert.ok(texts.some((t) => t.includes('P2')));
  assert.ok(texts.some((t) => t.includes('6/12')));
});

test('Step 3 Canvas HUD · 无 Boss 时不绘制 Boss 血条', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel({ boss: null }));
  const texts = textOf(ctx);
  assert.equal(texts.some((t) => t.includes('/12')), false);
});

test('Step 3 Canvas HUD · 三选一面板绘制标题与三张卡片的名称 / 描述', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      rogue: {
        options: [
          { id: 'PIERCE_PLUS', name: '穿透强化', description: '每次击碎砖块，场上球获得 +1 穿透' },
          { id: 'BALL_SPEED_UP', name: '疾风弹速', description: '全局球速提升，撞击更密集' },
          { id: 'PADDLE_WIDE', name: '加宽挡板', description: '挡板变宽，容错更高' },
        ],
      },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.some((t) => t.includes('选择一枚词条')));
  assert.ok(texts.some((t) => t.includes('穿透强化')));
  assert.ok(texts.some((t) => t.includes('疾风弹速')));
  assert.ok(texts.some((t) => t.includes('加宽挡板')));
});

test('Step 3 Canvas HUD · 三选一面板与 Boss 血条均为零 arc / 零渐变', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      boss: {
        name: '像素核心',
        hp: 6,
        maxHp: 12,
        shieldHp: 2,
        shieldMaxHp: 4,
        phase: 2,
        active: true,
      },
      rogue: {
        options: [{ id: 'PIERCE_PLUS', name: '穿透强化', description: '描述' }],
      },
    }),
  );
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
  assert.equal(ctx.counters.createRadialGradient, 0);
});

test('Step 3 Canvas HUD · 三选一面板优先于弹窗绘制', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      rogue: { options: [{ id: 'PIERCE_PLUS', name: '穿透强化', description: '描述' }] },
      modal: { title: '已暂停', body: '正文', actions: [{ id: 'resume', label: '继续游戏', primary: true }] },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.some((t) => t.includes('选择一枚词条')));
});

/* ------------------------------------------------------------------ */
/* 选关面板 + 预烘焙路径                                                */
/* ------------------------------------------------------------------ */

test('Canvas HUD · 选关面板绘制分页 / 当前关卡信息 / 最佳用时 / 瓷砖', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      levelSelect: {
        tab: 0,
        chapterStarsEarned: 3,
        chapterStarsTotal: 30,
        currentName: '钻洞',
        currentNo: 3,
        currentUnlocked: true,
        currentCleared: true,
        currentBestTimeSec: 42.5,
        currentStars: 2,
        currentBadges: 0,
        tiles: [
          { index: 0, no: 1, name: '新手', unlocked: true, cleared: true, bestTimeSec: 30, current: false, stars: 3, badges: 0 },
          { index: 1, no: 2, name: '钻洞', unlocked: true, cleared: false, bestTimeSec: null, current: false, stars: 0, badges: 0 },
          { index: 2, no: 3, name: '高难', unlocked: false, cleared: false, bestTimeSec: null, current: false, stars: 0, badges: 0 },
        ],
      },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.some((t) => t.includes('选择关卡')));
  assert.ok(texts.some((t) => t.includes('星尘初裂')));
  assert.ok(texts.includes('一 · 星尘'));
  assert.ok(texts.includes('试炼'));
  assert.ok(texts.includes('第 03 关 · 钻洞'));
  assert.ok(texts.includes('已通关'));
  assert.ok(texts.some((t) => t.includes('42.5')));
  assert.ok(texts.includes('01'));
  assert.ok(texts.includes('03'));
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
  assert.equal(ctx.counters.createRadialGradient, 0);
});

test('Canvas HUD · 有离屏工厂时全部圆角底板 / 图标走预烘焙贴图，主画布仍零 arc / 零渐变', () => {
  const adapter = makeMockAdapter();
  const canvas = makeMockCanvas(720, 1280);
  const renderer = new CanvasHudRenderer({
    layout: computeHudLayout({ safeAreaTop: 100 }),
    createOffscreenCanvas: (w, h) => adapter.createOffscreenCanvas(w, h),
  });
  renderer.draw(canvas.ctx as unknown as CanvasRenderingContext2D, makeModel({
    shop: {
      entries: [
        { id: 'capsule_blue', name: '经典蓝胶囊', price: 0, unlocked: true, equipped: true, canTrial: false },
        { id: 'bamboo_green', name: '翠竹节', price: 120, unlocked: false, equipped: false, canTrial: true },
      ],
    },
  }));
  assert.equal(canvas.ctx.counters.arc, 0);
  assert.equal(canvas.ctx.counters.createLinearGradient, 0);
  assert.equal(canvas.ctx.counters.createRadialGradient, 0);
  assert.ok(canvas.ctx.counters.drawImage > 0, '预烘焙路径应走 drawImage');
  // 商店每行都画出了皮肤缩略预览
  assert.ok(canvas.ctx.drawImageSources.length >= 2);
});

test('Canvas HUD · 皮肤商店每行绘制皮肤缩略预览（预烘焙贴图）', () => {
  const adapter = makeMockAdapter();
  const canvas = makeMockCanvas(720, 1280);
  const renderer = new CanvasHudRenderer({
    layout: computeHudLayout({ safeAreaTop: 100 }),
    createOffscreenCanvas: (w, h) => adapter.createOffscreenCanvas(w, h),
  });
  renderer.draw(canvas.ctx as unknown as CanvasRenderingContext2D, makeModel({
    shop: {
      entries: [
        { id: 'capsule_blue', name: '经典蓝胶囊', price: 0, unlocked: true, equipped: true, canTrial: false },
        { id: 'bamboo_green', name: '翠竹节', price: 120, unlocked: false, equipped: false, canTrial: true },
        { id: 'minimal_white', name: '极简白', price: 200, unlocked: false, equipped: false, canTrial: true },
      ],
    },
  }));
  const texts = textOf(canvas.ctx);
  assert.ok(texts.includes('经典蓝胶囊'));
  assert.ok(texts.includes('翠竹节'));
  assert.ok(texts.includes('极简白'));
  // 3 行各 1 张皮肤预览（116×18 逻辑尺寸 → 232×36 贴图）
  const previews = canvas.ctx.drawImageSources.filter((src) => src.width === 232 && src.height === 36);
  assert.equal(previews.length, 3);
});

/* ------------------------------------------------------------------ */
/* 标题页 / 设置 / 结算星级 / 机制徽章 / 动效                            */
/* ------------------------------------------------------------------ */

test('Canvas HUD · 标题页绘制主按钮 / 次按钮 / 副文案 / 星级统计，且零 arc / 零渐变', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.update(1.2);
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      screen: 'title',
      title: { startSubLabel: '第 01 关 · 新手', starsEarned: 12, starsTotal: 81 },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.includes('开始游戏'));
  assert.ok(texts.includes('选择关卡'));
  assert.ok(texts.includes('皮肤商店'));
  assert.ok(texts.includes('一球裂变 · 碎尽星河'));
  assert.ok(texts.includes('第 01 关 · 新手'));
  assert.ok(texts.includes('12 / 81'));
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
  assert.equal(ctx.counters.createRadialGradient, 0);
  // 标题页有持续的悬浮 / 呼吸动效 → 外壳不得跳帧
  assert.equal(renderer.hasActiveMotion(), true);
});

test('Canvas HUD · 标题页不绘制局内顶栏 / 技能键 / 瞄准提示', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.update(1.2);
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      screen: 'title',
      title: { startSubLabel: '第 01 关 · 新手', starsEarned: 0, starsTotal: 81 },
      phase: 'READY_AIM' as GamePhase,
      aimHint: '拖动瞄准，松手发球',
    }),
  );
  const texts = textOf(ctx);
  assert.equal(texts.includes('连发'), false);
  assert.equal(texts.includes('分裂'), false);
  assert.equal(texts.includes('拖动瞄准，松手发球'), false);
});

test('Canvas HUD · 设置面板绘制三行开关与返回按钮', () => {
  const { renderer, ctx } = makeRenderer();
  const model = makeModel({
    settings: { sfxOn: true, musicOn: false, hapticsOn: true, backLabel: '继续游戏' },
  });
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  renderer.update(0.5);
  // 只统计第二帧（面板进场动画播完）的文本调用。
  ctx.textCalls.length = 0;
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  const texts = textOf(ctx);
  assert.ok(texts.includes('设置'));
  assert.ok(texts.includes('音效'));
  assert.ok(texts.includes('音乐'));
  assert.ok(texts.includes('震动'));
  assert.ok(texts.includes('继续游戏'));
  assert.equal(texts.filter((t) => t === '开').length, 2);
  assert.equal(texts.filter((t) => t === '关').length, 1);
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
});

test('Canvas HUD · 设置面板绘制三个入口行（隐私政策 / 联系客服 / 重看引导）', () => {
  const { renderer, ctx } = makeRenderer();
  const model = makeModel({
    settings: { sfxOn: true, musicOn: false, hapticsOn: true, backLabel: '继续游戏' },
  });
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  renderer.update(0.5);
  ctx.textCalls.length = 0;
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  const texts = textOf(ctx);
  assert.ok(texts.includes('隐私政策'), `缺少隐私政策入口：${texts.join('|')}`);
  assert.ok(texts.includes('联系客服'), `缺少联系客服入口：${texts.join('|')}`);
  assert.ok(texts.includes('重看引导'), `缺少重看引导入口：${texts.join('|')}`);
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
});

test('Canvas HUD · 新手引导提示条被绘制（提示落砖阵与挡板之间的空白带）', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({ phase: 'PLAYING' as GamePhase, tutorialHint: '接住金色胶囊获得强化' }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.includes('接住金色胶囊获得强化'), `没有画出引导提示：${texts.join('|')}`);
});

test('Canvas HUD · 瞄准提示存在时不再画引导提示条（同一时间最多一条提示）', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      phase: 'READY_AIM' as GamePhase,
      aimHint: '拖动瞄准，松手发球',
      tutorialHint: '拖动瞄准，松手发球',
    }),
  );
  const texts = textOf(ctx);
  // 瞄准提示存在（只画一次），引导提示条被跳过 → 同一句文案只出现一次。
  assert.equal(texts.filter((t) => t === '拖动瞄准，松手发球').length, 1);
});

test('Canvas HUD · 长文本弹窗绘制标题 / 段落正文 / 一个「关闭」动作按钮', () => {
  const { renderer, ctx } = makeRenderer();
  const model = makeModel({
    info: { title: '隐私政策', paragraphs: ['第一段说明。', '第二段说明。'] },
  });
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  renderer.update(0.5);
  ctx.textCalls.length = 0;
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  const texts = textOf(ctx);
  assert.ok(texts.includes('隐私政策'), `缺少弹窗标题：${texts.join('|')}`);
  assert.ok(texts.includes('第一段说明。'), `缺少正文首段：${texts.join('|')}`);
  assert.ok(texts.includes('第二段说明。'), `缺少正文次段：${texts.join('|')}`);
  assert.ok(texts.includes('关闭'), `缺少关闭按钮：${texts.join('|')}`);
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
});

test('Canvas HUD · 没有长文本弹窗时不画正文（info 为 null 不产生多余文本）', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel());
  assert.equal(textOf(ctx).includes('隐私政策'), false);
});

test('Canvas HUD · 结算弹窗绘制星级 / 用时 / 金币明细 / 距下一星差值', () => {
  const { renderer, ctx } = makeRenderer();
  const model = makeModel({
    modal: {
      title: '通关！',
      body: '第 03 关 · 钻洞',
      actions: [{ id: 'next', label: '下一关', primary: true }],
    },
    result: {
      stars: 2,
      elapsedSec: 75.4,
      bestTimeSec: 70.2,
      newBestTime: false,
      baseCoins: 30,
      starCoins: 10,
      totalCoins: 40,
      doubled: false,
      nextStarGapSec: 12.5,
    },
  });
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  renderer.update(2);
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, model);
  const texts = textOf(ctx);
  assert.ok(texts.includes('通关！'));
  assert.ok(texts.includes('第 03 关 · 钻洞'));
  assert.ok(texts.some((t) => t.includes('用时 1:15.4')));
  assert.ok(texts.some((t) => t.includes('最佳 1:10.2')));
  assert.ok(texts.some((t) => t.includes('金币 +40')));
  assert.ok(texts.some((t) => t.includes('距 3 星还差 12.5 秒')));
  assert.ok(texts.includes('下一关'));
  assert.equal(ctx.counters.arc, 0);
  assert.equal(ctx.counters.createLinearGradient, 0);
  assert.equal(ctx.counters.createRadialGradient, 0);
});

test('Canvas HUD · 机制徽章只绘制本关开启的机制', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(
    ctx as unknown as CanvasRenderingContext2D,
    makeModel({
      mechanics: { laserCharge: 1, laserEvery: 3, netCharges: 2, netMaxCharges: 3, regen: true },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.includes('激光'));
  assert.ok(texts.includes('护网'));
  assert.ok(texts.includes('再生'));

  const { renderer: r2, ctx: c2 } = makeRenderer();
  r2.draw(c2 as unknown as CanvasRenderingContext2D, makeModel());
  assert.equal(textOf(c2).includes('激光'), false);
  assert.equal(textOf(c2).includes('护网'), false);
  assert.equal(textOf(c2).includes('再生'), false);
});

test('Canvas HUD · 按下反馈与动效计时：press / update / hasActiveMotion', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.update(1);
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel());
  assert.equal(renderer.hasActiveMotion(), false);
  renderer.press('hud.pause');
  assert.equal(renderer.hasActiveMotion(), true);
  renderer.update(0.5);
  assert.equal(renderer.hasActiveMotion(), false);
});
