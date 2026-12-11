/**
 * 《碎砖大裂变》(Brick Fission) — 掉落胶囊贴图缓存单测
 *
 * 验证：
 *   1. 道具目录里的**每一种**掉落都有预烘焙贴图（运行期不再创建画布）；
 *   2. 每种道具用的是**各自独立**的一张贴图（不会 21 种道具共用一张纯色块）；
 *   3. 每张贴图都真的画了**图形符号**（不是纯色圆盘）——
 *      胶囊本体的绘制指令数是固定基线，符号必然在其之上。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DROP_CATALOG } from '../../core/DropSystem.js';
import type { SpriteBaker } from '../BrickSpriteCache.js';
import { DROP_SPRITE_SIZE, DropSpriteCache } from '../DropSpriteCache.js';
import type { SkinDrawContext } from '../SkinRegistry.js';
import { makeMockAdapter, type MockCanvas } from './mocks.js';

/** 胶囊本体（外发光 + 球面 + 内盘 + 亮环 + 高光）的绘制指令基线。 */
const BODY_ONLY_OPS = 9;

/**
 * 造一个烘焙器：2 倍超采样 + mock 离屏画布（与渲染器 `bakeSprite` 口径一致）。
 */
function makeBaker(): { bake: SpriteBaker; canvases: MockCanvas[] } {
  const adapter = makeMockAdapter() as ReturnType<typeof makeMockAdapter> & { canvases: MockCanvas[] };
  const bake: SpriteBaker = (logicalW, logicalH, draw) => {
    const canvas = adapter.createOffscreenCanvas(logicalW * 2, logicalH * 2);
    const ctx = canvas.getContext('2d');
    assert.ok(ctx, 'mock 画布应能取到 2D 上下文');
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    draw(ctx as unknown as SkinDrawContext, logicalW, logicalH);
    return canvas;
  };
  return { bake, canvases: adapter.canvases };
}

/** 统计一张贴图上真正「画了东西」的指令数。 */
function countOps(canvas: MockCanvas): number {
  const c = canvas.ctx.counters;
  return c.arc + c.fill + c.stroke + c.fillText + c.fillRect;
}

test('掉落胶囊贴图：目录里的每一种道具都有独立贴图，且都画了图形符号', () => {
  const { bake } = makeBaker();
  const cache = new DropSpriteCache(bake);
  cache.build();

  // 目录全部烘焙（21 种）
  assert.equal(cache.size, DROP_CATALOG.length);

  const sprites = new Set<MockCanvas>();
  for (const def of DROP_CATALOG) {
    const sprite = cache.get(def.id);
    assert.ok(sprite, `道具 ${def.id} 缺少预烘焙贴图`);
    const mock = sprite as unknown as MockCanvas;
    // 贴图尺寸 = 逻辑边长 × 2 倍超采样
    assert.equal(mock.width, DROP_SPRITE_SIZE * 2, `道具 ${def.id} 贴图尺寸不对`);
    assert.equal(mock.height, DROP_SPRITE_SIZE * 2, `道具 ${def.id} 贴图尺寸不对`);
    // 符号必须存在（绘制指令数高于胶囊本体基线）
    assert.ok(
      countOps(mock) > BODY_ONLY_OPS,
      `道具 ${def.id} 只有一个纯色块，没有画图形符号`,
    );
    // 每种道具各用各的贴图
    assert.ok(!sprites.has(mock), `道具 ${def.id} 与其它道具共用了贴图`);
    sprites.add(mock);
  }
  assert.equal(sprites.size, DROP_CATALOG.length);
});

test('掉落胶囊贴图：伤害倍率道具用「×N」文字符号', () => {
  const { bake } = makeBaker();
  const cache = new DropSpriteCache(bake);
  cache.build();
  for (const id of ['DAMAGE_X2', 'DAMAGE_X3', 'DAMAGE_X5'] as const) {
    const sprite = cache.get(id) as unknown as MockCanvas;
    assert.ok(sprite, `道具 ${id} 缺少贴图`);
    assert.equal(sprite.ctx.counters.fillText, 1, `道具 ${id} 应绘制一次「×N」文字`);
    assert.equal(sprite.ctx.textCalls[0]?.text, `×${id.slice(-1)}`);
  }
});

test('掉落胶囊贴图：clear() 释放全部贴图（resize / dispose 用）', () => {
  const { bake } = makeBaker();
  const cache = new DropSpriteCache(bake);
  cache.build();
  assert.equal(cache.size, DROP_CATALOG.length);
  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(cache.get('LASER'), null);
});
