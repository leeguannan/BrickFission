/**
 * 裂变试炼（Step 4）— 激光回廊 / 护网深渊 / 再生矩阵 / 裂变终章 单测
 *
 * 覆盖：
 *   - 4 个试炼关能正常构建（定义校验无错误、可桥接到 core 运行时配置）；
 *   - mechanics 正确映射到运行时配置（laserEvery / laserDamage / safetyNet /
 *     regenSec / bossMode / roguePoolId）；
 *   - 每关可破坏砖 ≥ 100（关卡体量足以支撑玩法）；
 *   - 护网深渊有 ≥ 3 条竖井（球可直接贯穿到底部的高风险通道）；
 *   - 裂变终章存在 `boss_core` 标签砖且开启 bossMode；
 *   - 试炼关不进入 BUILTIN_LEVELS（不改动 V1 回归基线与关卡编号）。
 *
 * 纯 TypeScript：不含任何宿主环境 API。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { validateDefinition } from '../LevelSchema.js';
import {
  STEP4_TRIAL_LEVELS,
  STEP4_TRIAL_LEVEL_COUNT,
  getStep4Level,
  getStep4RuntimeConfig,
} from '../step4Levels.js';
import { BUILTIN_LEVELS, BUILTIN_LEVEL_COUNT } from '../builtinLevels.js';
import type { BrickCell, LevelRuntimeConfig } from '../../core/types.js';

/** 每关可破坏砖数量下限（关卡体量门禁）。 */
const MIN_BREAKABLE = 100;
/** 护网深渊的竖井数量下限。 */
const MIN_SHAFTS = 3;

/** 关卡 id（按 STEP4_TRIAL_LEVELS 顺序）。 */
const LASER_ID = 'step4_laser';
const NET_ID = 'step4_net';
const REGEN_ID = 'step4_regen';
const FISSION_ID = 'step4_fission';

/** 统计可破坏砖数量（EMPTY / STEEL 不计入）。 */
function countBreakable(cells: readonly BrickCell[]): number {
  let count = 0;
  for (const cell of cells) {
    if (cell.role === 'EMPTY' || cell.role === 'STEEL') continue;
    count += 1;
  }
  return count;
}

/**
 * 统计「竖井」数量：整列在给定行区间内全为空。
 *
 * 竖井 = 球可以从砖塔顶部一路贯穿到底部的高风险通道。
 */
function countShafts(config: LevelRuntimeConfig, fromRow: number, toRow: number): number {
  const cells = config.cells;
  if (!cells) return 0;
  let count = 0;
  for (let col = 0; col < config.cols; col += 1) {
    let empty = true;
    for (let row = fromRow; row <= toRow; row += 1) {
      const cell = cells[row * config.cols + col];
      if (!cell || cell.role !== 'EMPTY') {
        empty = false;
        break;
      }
    }
    if (empty) count += 1;
  }
  return count;
}

/** 取某个 id 的关卡定义索引。 */
function indexOf(id: string): number {
  const index = STEP4_TRIAL_LEVELS.findIndex((def) => def.id === id);
  assert.ok(index >= 0, `关卡 ${id} 应存在`);
  return index;
}

test('Step 4 · 试炼关导出 4 关且 id 前缀为 step4_', () => {
  assert.equal(STEP4_TRIAL_LEVEL_COUNT, 4);
  assert.equal(STEP4_TRIAL_LEVELS.length, 4);
  for (const def of STEP4_TRIAL_LEVELS) {
    assert.ok(def.id.startsWith('step4_'));
    assert.equal(def.version, 1);
    assert.ok(def.name.length > 0);
    assert.ok(def.cols >= 28 && def.cols <= 48);
    assert.ok(def.rows >= 24 && def.rows <= 42);
  }
});

test('Step 4 · 试炼关定义校验无错误', () => {
  for (const def of STEP4_TRIAL_LEVELS) {
    const result = validateDefinition(def);
    assert.deepEqual(result.errors, [], `${def.id} 不应有校验错误`);
  }
});

test('Step 4 · 4 个试炼关都能桥接到 core 运行时配置', () => {
  for (let i = 0; i < STEP4_TRIAL_LEVEL_COUNT; i += 1) {
    const config = getStep4RuntimeConfig(i);
    assert.equal(config.id, STEP4_TRIAL_LEVELS[i]!.id);
    assert.ok(Array.isArray(config.cells));
    assert.equal(config.cells!.length, config.cols * config.rows);
  }
});

test('Step 4 · mechanics 正确映射到运行时配置', () => {
  const laser = getStep4RuntimeConfig(indexOf(LASER_ID));
  assert.equal(laser.mechanics?.laserEvery, 3);
  assert.equal(laser.mechanics?.laserDamage, 1);
  assert.equal(laser.mechanics?.safetyNet, undefined);
  assert.equal(laser.mechanics?.regenSec, undefined);

  const net = getStep4RuntimeConfig(indexOf(NET_ID));
  assert.equal(net.mechanics?.safetyNet, 3);
  assert.equal(net.mechanics?.laserEvery, undefined);
  assert.equal(net.mechanics?.regenSec, undefined);

  const regen = getStep4RuntimeConfig(indexOf(REGEN_ID));
  assert.equal(regen.mechanics?.regenSec, 8);
  assert.equal(regen.mechanics?.laserEvery, undefined);
  assert.equal(regen.mechanics?.safetyNet, undefined);

  const fission = getStep4RuntimeConfig(indexOf(FISSION_ID));
  assert.equal(fission.mechanics?.laserEvery, 4);
  assert.equal(fission.mechanics?.laserDamage, 1);
  assert.equal(fission.mechanics?.safetyNet, 2);
  assert.equal(fission.mechanics?.regenSec, 10);
  assert.equal(fission.mechanics?.bossMode, true);
  assert.equal(fission.mechanics?.roguePoolId, 'step3_default');
});

test('Step 4 · 每关可破坏砖 ≥ 100', () => {
  for (let i = 0; i < STEP4_TRIAL_LEVEL_COUNT; i += 1) {
    const config = getStep4RuntimeConfig(i);
    const breakable = countBreakable(config.cells!);
    assert.ok(
      breakable >= MIN_BREAKABLE,
      `${config.id} 可破坏砖 ${breakable} 少于 ${MIN_BREAKABLE}`,
    );
  }
});

test('Step 4 · 护网深渊有 ≥ 3 条竖井', () => {
  const net = getStep4RuntimeConfig(indexOf(NET_ID));
  const shafts = countShafts(net, 1, 24);
  assert.ok(shafts >= MIN_SHAFTS, `护网深渊竖井 ${shafts} 少于 ${MIN_SHAFTS}`);
});

test('Step 4 · 裂变终章存在 boss_core 标签砖且开启 bossMode', () => {
  const fission = getStep4RuntimeConfig(indexOf(FISSION_ID));
  assert.equal(fission.mechanics?.bossMode, true);
  const bossCells = fission.cells!.filter((c) => c.dropTag === 'boss_core');
  assert.equal(bossCells.length, 1, '裂变终章应有 1 块 boss_core 砖');
  assert.ok(bossCells[0]!.hp >= 10, 'Boss 本体应有较高血量');
  assert.ok(bossCells[0]!.maxHp >= 10);
});

test('Step 4 · 试炼关不进入 BUILTIN_LEVELS（不影响 V1 回归基线）', () => {
  const builtinIds = new Set(BUILTIN_LEVELS.map((def) => def.id));
  for (const def of STEP4_TRIAL_LEVELS) {
    assert.equal(builtinIds.has(def.id), false, `${def.id} 不应进入内置 40 关`);
  }
  assert.equal(BUILTIN_LEVEL_COUNT, 40, '内置关卡数量为 40（4 章 × 10 关）');
});

test('Step 4 · getStep4Level / getStep4RuntimeConfig 越界回退到第 0 关', () => {
  assert.equal(getStep4Level(-1).id, LASER_ID);
  assert.equal(getStep4Level(999).id, LASER_ID);
  assert.equal(getStep4Level(Number.NaN).id, LASER_ID);
  assert.equal(getStep4RuntimeConfig(-1).id, LASER_ID);
  assert.equal(getStep4RuntimeConfig(999).id, LASER_ID);
});
