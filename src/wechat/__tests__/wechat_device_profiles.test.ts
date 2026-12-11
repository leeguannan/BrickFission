/**
 * 微信端**多机型布局回归**（纯逻辑，不依赖真机）。
 *
 * 目的：真机验证无法在 CI 里做，但「顶栏不压砖阵 / 热区不压右上角胶囊 /
 * 热区不落进底部 Banner 禁区」这三条红线可以在多个机型参数下用伪宿主反复验证。
 *
 * 覆盖机型参数（宽高为设备 px，dpr 为像素比，safeArea 为设备 px）：
 *   - 小屏 iPhone SE（320×568@2）
 *   - 主流 Android（360×780@3）
 *   - 主流 iPhone（390×844@3）
 *   - 大屏 iPhone Pro Max（430×932@3）
 *   - 折叠屏 / 平板竖屏（768×1024@2）
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { ARENA_TOP, WORLD_HEIGHT, WORLD_WIDTH } from '../../game/core/constants.js';
import {
  bannerZone,
  buildHudRegions,
  buildTitleRegions,
  capsuleZone,
  computeContainViewport,
  computeHudLayout,
  hudActionRowTop,
  hudMaxBottom,
  hudTopBlockHeight,
  mapDeviceLengthToLogical,
  mapDeviceRectToLogical,
  type HudHitRegion,
  type HudLayout,
  type HudRect,
} from '../../game/platform/CanvasHitTester.js';

/** 机型参数。 */
interface DeviceProfile {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  /** 顶部安全区（设备 px）。 */
  readonly safeTop: number;
  /** 底部安全区（设备 px）。 */
  readonly safeBottom: number;
  /** 右上角胶囊矩形（设备 px）；null 表示宿主不提供。 */
  readonly capsule: HudRect | null;
}

const PROFILES: readonly DeviceProfile[] = [
  { name: 'iPhone SE', width: 320, height: 568, dpr: 2, safeTop: 20, safeBottom: 0, capsule: null },
  {
    name: 'Android 360×780',
    width: 360,
    height: 780,
    dpr: 3,
    safeTop: 28,
    safeBottom: 16,
    capsule: { x: 264, y: 40, width: 87, height: 32 },
  },
  {
    name: 'iPhone 390×844',
    width: 390,
    height: 844,
    dpr: 3,
    safeTop: 47,
    safeBottom: 34,
    capsule: { x: 293, y: 50, width: 87, height: 32 },
  },
  {
    name: 'iPhone Pro Max 430×932',
    width: 430,
    height: 932,
    dpr: 3,
    safeTop: 59,
    safeBottom: 34,
    capsule: { x: 333, y: 62, width: 87, height: 32 },
  },
  {
    name: '平板竖屏 768×1024',
    width: 768,
    height: 1024,
    dpr: 2,
    safeTop: 24,
    safeBottom: 20,
    capsule: { x: 670, y: 32, width: 87, height: 32 },
  },
];

/** 设备 px → 逻辑坐标：直接复用外壳同一套映射，避免测试里另写一份换算。 */
function toLogicalRect(
  rect: HudRect,
  viewport: { scale: number; offsetX: number; offsetY: number },
): HudRect {
  return mapDeviceRectToLogical(
    { left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height },
    viewport,
  );
}

function toLogicalLength(px: number, viewport: { scale: number; offsetX: number; offsetY: number }): number {
  return mapDeviceLengthToLogical(px, viewport);
}

/** 两个矩形是否相交。 */
function intersects(a: HudRect, b: HudRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** 构造某机型下的 HUD 布局（分别覆盖「有 / 无掉落徽章行」与「有 / 无 Banner」）。 */
function layoutsOf(profile: DeviceProfile): Array<{ label: string; layout: HudLayout; capsule: HudRect | null }> {
  const viewport = computeContainViewport({ width: profile.width, height: profile.height });
  const capsule = profile.capsule ? toLogicalRect(profile.capsule, viewport) : null;
  const safeAreaTop = Math.max(0, toLogicalLength(profile.safeTop, viewport));
  const safeAreaBottom = Math.max(0, toLogicalLength(profile.safeBottom, viewport));

  const result: Array<{ label: string; layout: HudLayout; capsule: HudRect | null }> = [];
  for (const dropBadges of [false, true]) {
    for (const bannerVisible of [false, true]) {
      result.push({
        label: `${profile.name} / 徽章行=${dropBadges ? '有' : '无'} / Banner=${bannerVisible ? '有' : '无'}`,
        layout: computeHudLayout({
          width: WORLD_WIDTH,
          height: WORLD_HEIGHT,
          safeAreaTop,
          safeAreaBottom,
          bannerVisible,
          capsuleRect: capsule,
          dropBadges,
        }),
        capsule,
      });
    }
  }
  return result;
}

test('多机型：顶栏（含效果徽章行）下沿永远不压第 1 排砖块', () => {
  for (const profile of PROFILES) {
    for (const { label, layout } of layoutsOf(profile)) {
      const bottom = hudActionRowTop(layout) + hudTopBlockHeight(layout);
      assert.ok(
        bottom <= hudMaxBottom(),
        `${label}：顶栏下沿 ${bottom.toFixed(1)} 超过上限 ${hudMaxBottom()}（ARENA_TOP=${ARENA_TOP}）`,
      );
    }
  }
});

test('多机型：HUD 热区不与右上角胶囊相交，也不越出舞台', () => {
  for (const profile of PROFILES) {
    for (const { label, layout } of layoutsOf(profile)) {
      const regions: HudHitRegion[] = buildHudRegions(layout);
      assert.ok(regions.length > 0, `${label}：应至少有一个 HUD 热区`);
      // 宿主没给真实胶囊矩形时，仍按命中器预留的默认胶囊区校验。
      const capsule = capsuleZone(layout);
      for (const region of regions) {
        assert.ok(
          region.x >= 0 && region.y >= 0 && region.x + region.width <= WORLD_WIDTH && region.y + region.height <= WORLD_HEIGHT,
          `${label}：热区 ${region.id} 越出舞台`,
        );
        assert.ok(!intersects(region, capsule), `${label}：热区 ${region.id} 压住了右上角胶囊`);
      }
    }
  }
});

test('多机型：标题页热区不压胶囊，也不落进底部 Banner 禁区', () => {
  for (const profile of PROFILES) {
    for (const { label, layout } of layoutsOf(profile)) {
      const capsule = capsuleZone(layout);
      const banner = bannerZone(layout);
      for (const region of buildTitleRegions(layout)) {
        assert.ok(!intersects(region, capsule), `${label}：标题热区 ${region.id} 压住了胶囊`);
        if (banner) {
          assert.ok(
            !intersects(region, banner),
            `${label}：标题热区 ${region.id} 落进底部 Banner 禁区（下沿 ${(
              region.y + region.height
            ).toFixed(1)} > ${banner.y}）`,
          );
        }
      }
    }
  }
});

test('多机型：contain 视口换算保持等比且完整落在屏幕内', () => {
  for (const profile of PROFILES) {
    const viewport = computeContainViewport({ width: profile.width, height: profile.height });
    assert.ok(viewport.scale > 0, `${profile.name}：缩放必须为正`);
    const drawWidth = WORLD_WIDTH * viewport.scale;
    const drawHeight = WORLD_HEIGHT * viewport.scale;
    assert.ok(drawWidth <= profile.width + 0.5, `${profile.name}：舞台宽度超出屏幕`);
    assert.ok(drawHeight <= profile.height + 0.5, `${profile.name}：舞台高度超出屏幕`);
    assert.ok(viewport.offsetX >= -0.5 && viewport.offsetY >= -0.5, `${profile.name}：偏移不应为负`);
    // 等比：两个方向的缩放必须一致（单一 scale）。
    assert.ok(Math.abs(drawWidth / WORLD_WIDTH - drawHeight / WORLD_HEIGHT) < 1e-9);
  }
});
