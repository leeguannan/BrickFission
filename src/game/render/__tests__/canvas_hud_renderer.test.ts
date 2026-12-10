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
import type { FeverSnapshot, GamePhase } from '../../core/types.js';
import {
  computeHudLayout,
  feverBarRect,
  hudBottomEdge,
  hudMaxBottom,
  sideButtonRect,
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

function makeModel(overrides: Partial<CanvasHudModel> = {}): CanvasHudModel {
  return {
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
    multiLaunchCount: 2,
    tripleSplitCount: 1,
    aimHint: '',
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

test('Canvas HUD · 顶部只保留一处静音开关（图标），不再有「有声 / 静音」裸文字', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel({ muted: true }));
  const texts = textOf(ctx);
  assert.equal(texts.includes('有声'), false);
  assert.equal(texts.includes('静音'), false);
  assert.equal(texts.includes('静'), false);
  assert.equal(texts.includes('声'), false);
  // 右下角音响按钮确实画了底板
  const side = sideButtonRect(computeHudLayout({ safeAreaTop: 100 }));
  assert.ok(
    ctx.fillRects.some(
      (r) =>
        r.x >= side.x &&
        r.x <= side.x + side.width &&
        r.y >= side.y &&
        r.y <= side.y + side.height,
    ),
    '右下角音响图标键未绘制',
  );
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

test('Canvas HUD · 技能按键绘制图标 + 小字（连发 / 分裂）与余量角标', () => {
  const { renderer, ctx } = makeRenderer();
  renderer.draw(ctx as unknown as CanvasRenderingContext2D, makeModel({ multiLaunchCount: 4, tripleSplitCount: 7 }));
  const texts = textOf(ctx);
  assert.ok(texts.includes('4'));
  assert.ok(texts.includes('7'));
  assert.ok(texts.includes('连发'));
  assert.ok(texts.includes('分裂'));
  // 不再只写「蓝」「橙」两个大字
  assert.equal(texts.includes('蓝'), false);
  assert.equal(texts.includes('橙'), false);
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
        tab: 'classic',
        currentName: '钻洞',
        currentNo: 3,
        currentUnlocked: true,
        currentCleared: true,
        currentBestTimeSec: 42.5,
        tiles: [
          { index: 0, no: 1, name: '新手', unlocked: true, cleared: true, bestTimeSec: 30, current: false },
          { index: 1, no: 2, name: '钻洞', unlocked: true, cleared: false, bestTimeSec: null, current: false },
          { index: 2, no: 3, name: '高难', unlocked: false, cleared: false, bestTimeSec: null, current: false },
        ],
      },
    }),
  );
  const texts = textOf(ctx);
  assert.ok(texts.includes('选择关卡'));
  assert.ok(texts.includes('经典 20 关'));
  assert.ok(texts.includes('Step 3 挑战关'));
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
