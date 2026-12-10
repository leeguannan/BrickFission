/**
 * 《碎砖大裂变》 — 微信端 Canvas 命中区检测单测
 *
 * 覆盖 Milestone 6 的硬约束：
 *   1. HUD / 弹窗 / 商店的所有热区**两两不重叠**（点 A 不会误触 B）；
 *   2. 热区**不落入微信右上角胶囊区**（避免与原生按钮抢点击）；
 *   3. 热区**不落入底部 Banner 禁区**（避免诱导点击违规）；
 *   4. 命中检测区分「UI 点击消费」与「战场拖动」——未命中返回 null。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_TOP } from '../../core/constants.js';
import {
  CAPSULE_CLEARANCE,
  CAPSULE_ZONE_HEIGHT,
  CAPSULE_ZONE_WIDTH,
  CanvasHitTester,
  buildHudRegions,
  buildModalRegions,
  buildLevelSelectRegions,
  buildRogueRegions,
  buildShopRegions,
  bossBarRect,
  computeContainViewport,
  computeHudLayout,
  feverBarRect,
  hudActionRowTop,
  hudBottomEdge,
  hudMaxBottom,
  hudTopBar,
  mapDeviceLengthToLogical,
  mapDeviceRectToLogical,
  mapDeviceYToLogical,
  rectsOverlap,
  skillButtonCenterY,
  skillButtonRects,
  type HudHitRegion,
} from '../CanvasHitTester.js';

const WIDTH = 720;
const HEIGHT = 1280;

function ids(regions: readonly HudHitRegion[]): string[] {
  return regions.map((r) => r.id);
}

test('命中区 · HUD 常驻区数量与 id 稳定', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  assert.deepEqual(ids(tester.hud), [
    'hud.pause',
    'hud.speed',
    'hud.shop',
    'hud.skill.multi',
    'hud.skill.triple',
    'hud.sound',
  ]);
});

test('命中区 · HUD 热区两两不重叠', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  const result = tester.validate();
  assert.deepEqual(result.overlaps, []);
});

test('命中区 · HUD 热区不落入右上角胶囊区', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  const capsule = tester.capsule;
  assert.ok(capsule.x > 0 && capsule.y > 0);
  for (const region of tester.hud) {
    const overlaps =
      region.x < capsule.x + capsule.width &&
      capsule.x < region.x + region.width &&
      region.y < capsule.y + capsule.height &&
      capsule.y < region.y + region.height;
    assert.equal(overlaps, false, `${region.id} 压到了胶囊区`);
  }
  assert.deepEqual(tester.validate().forbidden, []);
});

test('命中区 · Banner 可见时技能按钮上移且不落入 Banner 禁区', () => {
  const withoutBanner = computeHudLayout({ safeAreaTop: 100, bannerVisible: false });
  const withBanner = computeHudLayout({ safeAreaTop: 100, bannerVisible: true });
  assert.ok(skillButtonCenterY(withBanner) < skillButtonCenterY(withoutBanner));
  // Banner 顶 = 高度 - 100，热区底必须在其上方 80px 以上
  const rects = skillButtonRects(withBanner);
  const multiBottom = rects.multi.y + rects.multi.height;
  assert.ok(multiBottom <= HEIGHT - 100 - 80, `技能按钮底 ${multiBottom} 侵入了 Banner 禁区`);

  const tester = new CanvasHitTester({ safeAreaTop: 100, bannerVisible: true });
  assert.ok(tester.banner);
  assert.deepEqual(tester.validate().forbidden, []);
});

test('命中区 · Banner 不可见时不存在底部禁区', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100, bannerVisible: false });
  assert.equal(tester.banner, null);
  assert.equal(tester.isInBannerZone(360, HEIGHT - 10), false);
});

test('命中区 · 命中测试返回区域，未命中返回 null（交战场拖动）', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  const pause = tester.hud.find((r) => r.id === 'hud.pause');
  assert.ok(pause);
  const hit = tester.hitTest(pause.x + pause.width / 2, pause.y + pause.height / 2);
  assert.ok(hit);
  assert.equal(hit.id, 'hud.pause');
  // 战场中部没有任何 UI
  assert.equal(tester.hitTest(360, 600), null);
});

test('命中区 · 弹窗覆盖层打开后屏蔽 HUD', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  const modal = buildModalRegions(tester.layout, 2);
  tester.setOverlay(modal);
  const pause = tester.hud.find((r) => r.id === 'hud.pause');
  assert.ok(pause);
  // 暂停按钮此刻点不到（弹窗是模态）
  assert.equal(tester.hitTest(pause.x + 5, pause.y + 5), null);
  const action = modal.find((r) => r.id === 'modal.action.0');
  assert.ok(action);
  const hit = tester.hitTest(action.x + 4, action.y + 4);
  assert.ok(hit);
  assert.equal(hit.id, 'modal.action.0');
  assert.deepEqual(tester.validate().overlaps, []);
});

test('命中区 · 关闭弹窗后恢复 HUD 命中', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  tester.setOverlay(buildModalRegions(tester.layout, 1));
  tester.setOverlay(null);
  const pause = tester.hud.find((r) => r.id === 'hud.pause');
  assert.ok(pause);
  const hit = tester.hitTest(pause.x + 2, pause.y + 2);
  assert.ok(hit);
  assert.equal(hit.id, 'hud.pause');
});

test('命中区 · 弹窗动作按钮最多 3 个且互不重叠', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const modal = buildModalRegions(layout, 5);
  const actions = modal.filter((r) => r.id.startsWith('modal.action.'));
  assert.equal(actions.length, 3);
  for (let i = 0; i < actions.length; i += 1) {
    for (let j = i + 1; j < actions.length; j += 1) {
      const a = actions[i]!;
      const b = actions[j]!;
      const overlap =
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      assert.equal(overlap, false, `${a.id} 与 ${b.id} 重叠`);
    }
  }
});

test('命中区 · 皮肤商店 3 行各自一个动作按钮且互不重叠', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const shop = buildShopRegions(layout, [
    { id: 'capsule_blue', action: 'equip' },
    { id: 'bamboo_green', action: 'unlock' },
    { id: 'minimal_white', action: 'trial' },
  ]);
  const actions = shop.filter((r) => r.id.startsWith('shop.') && !r.id.endsWith('close'));
  assert.equal(actions.length, 3);
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  tester.setOverlay(shop);
  const result = tester.validate();
  assert.deepEqual(result.overlaps, []);
  assert.deepEqual(result.forbidden, []);
});

test('命中区 · 顶栏永不压砖区：安全区再大，下沿也停在 ARENA_TOP 之上', () => {
  for (const safeAreaTop of [0, 60, 90, 110, 200]) {
    const layout = computeHudLayout({ safeAreaTop });
    assert.ok(
      hudBottomEdge(layout) <= hudMaxBottom() + 1e-6,
      `safeAreaTop=${safeAreaTop} 时顶栏下沿 ${hudBottomEdge(layout)} 压到了砖区`,
    );
    assert.ok(feverBarRect(layout).y + feverBarRect(layout).height <= hudMaxBottom() + 1e-6);
  }
  // 安全区很小的时候顶栏贴舞台顶部（不越出画布）
  assert.ok(hudActionRowTop(computeHudLayout({ safeAreaTop: 0 })) >= 0);
  // 真实胶囊把安全区抬高后，顶栏依然被夹在砖区之上
  const capsule = { x: 560, y: 60, width: 150, height: 56 };
  const layout = computeHudLayout({ safeAreaTop: 40, capsuleRect: capsule });
  assert.ok(hudBottomEdge(layout) <= hudMaxBottom() + 1e-6);
  assert.deepEqual(new CanvasHitTester(layout).validate().forbidden, []);
});

test('命中区 · 顶栏按钮组右对齐到胶囊左侧，绝不压胶囊', () => {
  const capsule = { x: 560, y: 20, width: 150, height: 60 };
  const layout = computeHudLayout({ safeAreaTop: 30, capsuleRect: capsule });
  const bar = hudTopBar(layout);
  assert.ok(bar.shop.x + bar.shop.width <= capsule.x, '商店按钮压到了胶囊');
  assert.ok(bar.pause.x >= bar.info.x);
  const tester = new CanvasHitTester(layout);
  assert.deepEqual(tester.validate().forbidden, []);
  assert.deepEqual(tester.validate().overlaps, []);
});

test('命中区 · 底部安全区越大，技能按钮越靠上', () => {
  const none = computeHudLayout({ safeAreaTop: 100, safeAreaBottom: 0 });
  const inset = computeHudLayout({ safeAreaTop: 100, safeAreaBottom: 40 });
  assert.ok(skillButtonCenterY(inset) < skillButtonCenterY(none));
});

test('命中区 · buildHudRegions 产出的区域与检测器内部一致', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const regions = buildHudRegions(layout);
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  assert.deepEqual(ids(regions), ids(tester.hud));
  assert.equal(layout.width, WIDTH);
  assert.equal(layout.height, HEIGHT);
});

/* ------------------------------------------------------------------ */
/* 真机前瞻加固：真实胶囊按钮坐标避让                                  */
/* ------------------------------------------------------------------ */

/**
 * 设备 → 逻辑坐标的映射：与 `src/wechat/main.ts` 用的是同一套纯函数，
 * 因此这里验证的就是真机上真正生效的那套换算。
 */
function logicalCapsule(
  screen: { width: number; height: number },
  device: { left: number; top: number; right: number; bottom: number },
): { x: number; y: number; width: number; height: number } {
  const viewport = computeContainViewport(screen, WIDTH, HEIGHT);
  return mapDeviceRectToLogical(device, viewport);
}

test('胶囊避让 · 长屏机型（393×852）下顶部按钮行落在真实胶囊下方', () => {
  const screen = { width: 393, height: 852 };
  // iPhone 15 Pro 类长屏的典型胶囊位置（设备 CSS px）。
  const device = { left: 306, top: 51, right: 381, bottom: 83 };
  const capsule = logicalCapsule(screen, device);
  const layout = computeHudLayout({
    safeAreaTop: 59,
    safeAreaBottom: 0,
    capsuleRect: capsule,
  });
  const tester = new CanvasHitTester(layout);

  // 胶囊禁区用的是**真实矩形**而不是保守估计。
  assert.equal(tester.capsule.x, capsule.x);
  assert.equal(tester.capsule.width, capsule.width);

  // 顶部按钮行整体下移到胶囊底边 + 间隙之下。
  const rowTop = hudActionRowTop(layout);
  assert.ok(
    rowTop >= capsule.y + capsule.height + CAPSULE_CLEARANCE,
    `按钮行 top=${rowTop} 未避开胶囊底 ${capsule.y + capsule.height}`,
  );

  // 任何 HUD 热区都不得压到胶囊上。
  assert.deepEqual(tester.validate().forbidden, []);
  assert.deepEqual(tester.validate().overlaps, []);
});

test('胶囊避让 · 安全区被自动抬高到胶囊底边之下，顶栏仍夹在砖区之上', () => {
  const capsule = { x: 520, y: 20, width: 160, height: 60 };
  const layout = computeHudLayout({ safeAreaTop: 30, capsuleRect: capsule });
  assert.equal(layout.safeAreaTop, capsule.y + capsule.height + CAPSULE_CLEARANCE);
  // 顶栏宁可与胶囊同高带（按钮排在胶囊左侧），也绝不压到砖区。
  assert.ok(hudBottomEdge(layout) <= hudMaxBottom() + 1e-6);
  assert.ok(hudMaxBottom() <= ARENA_TOP);
  assert.deepEqual(new CanvasHitTester(layout).validate().forbidden, []);
});

test('胶囊避让 · 未提供真实胶囊时回退到保守估计矩形', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  assert.equal(tester.layout.capsuleRect, null);
  assert.equal(tester.capsule.width, CAPSULE_ZONE_WIDTH);
  assert.equal(tester.capsule.height, CAPSULE_ZONE_HEIGHT);
  assert.deepEqual(tester.validate().forbidden, []);
});

test('胶囊避让 · 设备矩形映射到逻辑坐标（含黑边偏移）', () => {
  const screen = { width: 393, height: 852 };
  const viewport = computeContainViewport(screen, WIDTH, HEIGHT);
  // 393/720 = 0.5458 < 852/1280 = 0.6656 → 上下留黑边，横向铺满。
  assert.ok(viewport.scale > 0 && viewport.scale < 1);
  assert.ok(Math.abs(viewport.offsetX) < 0.001);
  assert.ok(viewport.offsetY > 0, '长屏应产生上下黑边偏移');

  const rect = mapDeviceRectToLogical({ left: 0, top: 0, right: 393, bottom: 852 }, viewport);
  assert.ok(Math.abs(rect.x - 0) < 0.001);
  assert.ok(Math.abs(rect.width - WIDTH) < 0.001);
  assert.ok(rect.y < 0, '屏幕顶部应映射到逻辑画布之外');
  // 整屏映射到逻辑后比逻辑画布更高（上下黑边各占一段）。
  assert.ok(Math.abs(rect.height - 852 / viewport.scale) < 0.001);
  assert.ok(rect.height > HEIGHT);

  // 长度映射不受黑边偏移影响。
  assert.ok(Math.abs(mapDeviceLengthToLogical(100, viewport) - 100 / viewport.scale) < 1e-9);
  // 纵坐标映射扣除偏移。
  assert.ok(Math.abs(mapDeviceYToLogical(viewport.offsetY, viewport)) < 1e-9);
});

/* ------------------------------------------------------------------ */
/* Milestone 7 / Step 3：三选一卡片命中区 + Boss 血条                     */
/* ------------------------------------------------------------------ */

test('Step 3 命中区 · 三选一卡片热区数量与 id 稳定', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const regions = buildRogueRegions(layout, ['PIERCE_PLUS', 'BALL_SPEED_UP', 'PADDLE_WIDE']);
  assert.deepEqual(ids(regions), ['rogue.card.0', 'rogue.card.1', 'rogue.card.2']);
});

test('Step 3 命中区 · 三选一卡片热区两两不重叠且不超过 3 张', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const regions = buildRogueRegions(layout, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(regions.length, 3);
  const result = new CanvasHitTester({ safeAreaTop: 100 });
  result.setOverlay(regions);
  assert.deepEqual(result.validate().overlaps, []);
});

test('Step 3 命中区 · 三选一卡片热区不落入胶囊区与底部 Banner 禁区', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100, bannerVisible: true });
  const regions = buildRogueRegions(tester.layout, ['A', 'B', 'C']);
  tester.setOverlay(regions);
  assert.deepEqual(tester.validate().forbidden, []);
});

test('Step 3 命中区 · 三选一卡片热区与 HUD 常驻区不重叠', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  const regions = buildRogueRegions(tester.layout, ['A', 'B', 'C']);
  tester.setOverlay(regions);
  const result = tester.validate();
  assert.deepEqual(result.overlaps, []);
});

test('Step 3 命中区 · Boss 血条与 Fever 轨共用槽位且不压砖区', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  const bar = bossBarRect(tester.layout);
  const fever = feverBarRect(tester.layout);
  // 同一槽位：Boss 关用它顶替 Fever 轨，绝不额外下探到砖区。
  assert.ok(Math.abs(bar.x - fever.x) < 1e-6);
  assert.equal(bar.y, fever.y);
  assert.ok(bar.y + bar.height <= hudMaxBottom() + 1e-6);
  assert.ok(bar.x > 0 && bar.width > 0);
  assert.ok(!rectsOverlap(bar, tester.capsule));
});

/* ------------------------------------------------------------------ */
/* 选关面板：分页 + 关卡瓷砖命中区                                      */
/* ------------------------------------------------------------------ */

test('选关 · 命中区含关闭 / 两个分页 / 每块关卡瓷砖', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const indexes = Array.from({ length: 20 }, (_, i) => i);
  const regions = buildLevelSelectRegions(layout, indexes);
  const ids = regions.map((r) => r.id);
  assert.ok(ids.includes('level.close'));
  assert.ok(ids.includes('level.tab.classic'));
  assert.ok(ids.includes('level.tab.step3'));
  assert.equal(ids.filter((id) => id.startsWith('level.pick.')).length, 20);
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  tester.setOverlay(regions);
  assert.deepEqual(tester.validate().overlaps, []);
  assert.deepEqual(tester.validate().forbidden, []);
});

test('选关 · 点击瓷砖返回对应 level.pick 命中区', () => {
  const layout = computeHudLayout({ safeAreaTop: 100 });
  const regions = buildLevelSelectRegions(layout, [0, 1, 2]);
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  tester.setOverlay(regions);
  const tile = regions.find((r) => r.id === 'level.pick.2');
  assert.ok(tile);
  assert.equal(tester.hitTest(tile.x + tile.width / 2, tile.y + tile.height / 2)?.id, 'level.pick.2');
});

test('Step 3 命中区 · 点击三选一卡片返回 rogue 热区，未命中返回 null', () => {
  const tester = new CanvasHitTester({ safeAreaTop: 100 });
  const regions = buildRogueRegions(tester.layout, ['A', 'B', 'C']);
  tester.setOverlay(regions);
  const card = regions[1]!;
  const hit = tester.hitTest(card.x + card.width / 2, card.y + card.height / 2);
  assert.equal(hit?.id, 'rogue.card.1');
  assert.equal(hit?.kind, 'rogue');
  assert.equal(tester.hitTest(2, HEIGHT - 2), null);
});
