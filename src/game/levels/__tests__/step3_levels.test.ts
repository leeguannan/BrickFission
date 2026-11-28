/**
 * Milestone 7 / Step 3 — 轻肉鸽 / Boss / 旋转演示关 单测
 *
 * 覆盖：
 *   - 演示关导出契约（3 关、独立于内置 20 关）；
 *   - mechanics 配置映射到运行时配置（roguePoolId / bossMode / rotation*）；
 *   - 掉落砖（buff_3choose1 / boss_core）在 cells 路径无损保留 dropTag；
 *   - 关卡定义校验无错误；
 *   - 演示关不进入 BUILTIN_LEVELS（不影响 V1 回归基线与关卡编号）。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { validateDefinition } from '../LevelSchema.js';
import {
  STEP3_DEMO_LEVEL_COUNT,
  STEP3_DEMO_LEVELS,
  countStep3DropBricks,
  getStep3Level,
  getStep3RuntimeConfig,
} from '../step3Levels.js';
import { BUILTIN_LEVELS, BUILTIN_LEVEL_COUNT, getBuiltinLevel } from '../builtinLevels.js';

test('Step 3 · 演示关导出 3 关且 id 前缀为 step3_', () => {
  assert.equal(STEP3_DEMO_LEVEL_COUNT, 3);
  assert.equal(STEP3_DEMO_LEVELS.length, 3);
  for (const def of STEP3_DEMO_LEVELS) {
    assert.ok(def.id.startsWith('step3_'));
    assert.equal(def.version, 1);
    assert.ok(def.name.length > 0);
  }
});

test('Step 3 · 演示关定义校验无错误', () => {
  for (const def of STEP3_DEMO_LEVELS) {
    const result = validateDefinition(def);
    assert.deepEqual(result.errors, [], `${def.id} 不应有校验错误`);
  }
});

test('Step 3 · 运行时配置正确映射 mechanics', () => {
  const rogue = getStep3RuntimeConfig(0);
  assert.equal(rogue.mechanics?.roguePoolId, 'step3_default');

  const boss = getStep3RuntimeConfig(1);
  assert.equal(boss.mechanics?.bossMode, true);

  const rotation = getStep3RuntimeConfig(2);
  assert.equal(rotation.mechanics?.rotationSpeedDegPerSec, 18);
  assert.equal(rotation.mechanics?.rotationSize, 6);
});

test('Step 3 · 运行时配置走 cells 路径并保留 dropTag', () => {
  for (let i = 0; i < STEP3_DEMO_LEVEL_COUNT; i += 1) {
    const config = getStep3RuntimeConfig(i);
    assert.ok(Array.isArray(config.cells));
    assert.ok(config.cells.length > 0);
  }
  // 轻肉鸽关卡必须存在 buff_3choose1 掉落砖
  const rogueConfig = getStep3RuntimeConfig(0);
  const buffCells = rogueConfig.cells!.filter((c) => c.dropTag === 'buff_3choose1');
  assert.ok(buffCells.length >= 1, '轻肉鸽演示关应至少含 1 块 buff_3choose1 砖');
  // Boss 关卡必须存在 boss_core 砖
  const bossConfig = getStep3RuntimeConfig(1);
  const bossCells = bossConfig.cells!.filter((c) => c.dropTag === 'boss_core');
  assert.equal(bossCells.length, 1);
  assert.ok(bossCells[0]!.hp > 5, 'Boss 本体应有较高血量');
});

test('Step 3 · countStep3DropBricks 统计掉落砖数量', () => {
  const rogue = countStep3DropBricks(0);
  assert.ok(rogue.buff >= 1);
  assert.equal(rogue.boss, 0);
  const boss = countStep3DropBricks(1);
  assert.equal(boss.boss, 1);
  assert.equal(boss.buff, 0);
});

test('Step 3 · getStep3Level 越界回退到第 0 关', () => {
  assert.equal(getStep3Level(-1).id, STEP3_DEMO_LEVELS[0]!.id);
  assert.equal(getStep3Level(99).id, STEP3_DEMO_LEVELS[0]!.id);
});

test('Step 3 · 演示关不进入 BUILTIN_LEVELS（不影响 V1 基线与关卡编号）', () => {
  const builtinIds = new Set(BUILTIN_LEVELS.map((d) => d.id));
  for (const def of STEP3_DEMO_LEVELS) {
    assert.equal(builtinIds.has(def.id), false);
  }
  assert.equal(BUILTIN_LEVEL_COUNT, 20);
  // 内置关卡 id 与顺序保持不变
  assert.equal(getBuiltinLevel(0).id, BUILTIN_LEVELS[0]!.id);
  assert.equal(getBuiltinLevel(19).id, BUILTIN_LEVELS[19]!.id);
});
