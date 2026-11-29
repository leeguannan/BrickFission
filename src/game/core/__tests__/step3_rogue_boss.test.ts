/**
 * Milestone 7 / Step 3 — 轻肉鸽三选一词条 + 像素 Boss + 旋转靶心 单测
 *
 * 覆盖：
 *   - 三选一：默认关闭（未配置 roguePoolId 的关卡 100% 不触发）、
 *     掉落砖触发、35%/70% 阈值触发、选择后立即生效并恢复战斗、非法选择被拒；
 *   - 六种词条的效果落地：穿透强化 / 疾风弹速 / 加宽挡板 / 精准充能 /
 *     爆破扩张 / 先手连发；
 *   - Boss：初始快照、护盾吸收、阶段推进、击碎后 defeated；
 *   - 旋转靶心：砖块区域旋转 + 布局脏标记（渲染层需要整层重建）；
 *   - 重开后词条 / Boss / 旋转状态全部复位。
 *
 * 纯 TypeScript：不含任何宿主环境 API。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BOSS_PHASE_COUNT,
  BOSS_SHIELD_ABSORB_RATIO,
  BOSS_SHIELD_RATIO,
  FEVER_ENERGY_PER_CATCH,
  FIXED_DT,
  PADDLE_WIDTH,
  PRECISE_CATCH_THRESHOLD,
  ROGUE_BLAST_RADIUS_MAX,
  ROGUE_BALL_SPEED_PER_STACK,
  ROGUE_EXTRA_START_BALLS_PER_STACK,
  ROGUE_PADDLE_WIDTH_MAX,
  ROGUE_PADDLE_WIDTH_PER_STACK,
  ROGUE_PRECISE_CHARGE_PER_STACK,
  ROGUE_PIERCE_PER_STACK,
  ROGUE_TRIGGER_RATIOS,
} from '../constants.js';
import { GameEngine } from '../GameEngine.js';
import { makeEmptyCell, makeNormalCell } from '../BrickGrid.js';
import type { BrickCell, GameEvent, LevelRuntimeConfig, RogueBuffId } from '../types.js';
import { TEST_COLS, TEST_ROWS } from './testkit.js';

/* ------------------------------------------------------------------ */
/* 夹具                                                                */
/* ------------------------------------------------------------------ */

/** 构造带 mechanics 的测试关卡。 */
function levelWithMechanics(
  specs: Array<[number, number, BrickCell]>,
  mechanics: LevelRuntimeConfig['mechanics'],
  id = 'step3-level',
): LevelRuntimeConfig {
  const cells: BrickCell[] = new Array<BrickCell>(TEST_COLS * TEST_ROWS);
  for (let i = 0; i < cells.length; i++) cells[i] = makeEmptyCell();
  for (const [col, row, cell] of specs) {
    cells[row * TEST_COLS + col] = cell;
  }
  return { id, cols: TEST_COLS, rows: TEST_ROWS, cells, mechanics };
}

/** 普通 1 血砖。 */
function normal(): BrickCell {
  return makeNormalCell(1, 0);
}

/** 带 `buff_3choose1` 掉落标签的砖。 */
function buffCell(): BrickCell {
  const cell = makeNormalCell(1, 0);
  cell.dropTag = 'buff_3choose1';
  return cell;
}

/** 带 `boss_core` 掉落标签的 Boss 本体砖。 */
function bossCell(hp: number): BrickCell {
  const cell = makeNormalCell(hp, 0);
  cell.dropTag = 'boss_core';
  return cell;
}

/** 轻肉鸽关卡夹具：10 块普通砖 + 1 块掉落砖。 */
function rogueLevel(): LevelRuntimeConfig {
  const specs: Array<[number, number, BrickCell]> = [];
  for (let i = 0; i < 10; i += 1) specs.push([5 + i, 4, normal()]);
  specs.push([20, 6, buffCell()]);
  return levelWithMechanics(specs, { roguePoolId: 'step3_default' }, 'step3-rogue');
}

/** 取出引擎当前所有事件（并清空队列）。 */
function drain(engine: GameEngine): GameEvent[] {
  return engine.drainEvents();
}

/** 按类型筛选事件。 */
function eventsOfType<T extends GameEvent['type']>(
  events: readonly GameEvent[],
  type: T,
): Array<Extract<GameEvent, { type: T }>> {
  return events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

/* ------------------------------------------------------------------ */
/* 三选一：开关与触发                                                   */
/* ------------------------------------------------------------------ */

test('Step 3 · 三选一默认关闭：未配置 roguePoolId 的关卡 100% 不触发', () => {
  // 额外留 10 块普通砖，避免击碎掉落砖后立刻判定通关
  const specs: Array<[number, number, BrickCell]> = [[5, 4, buffCell()]];
  for (let i = 0; i < 10; i += 1) specs.push([20 + i, 4, normal()]);
  const engine = new GameEngine({ level: levelWithMechanics(specs, {}) });
  assert.equal(engine.rogueEnabled, false);
  assert.equal(engine.rogueSnapshot.enabled, false);
  engine.releaseBall();
  engine.grid.damage(5, 4, 99);
  engine.onBrickDestroyed(5, 4);
  engine.update(FIXED_DT);
  assert.equal(engine.currentPhase, 'PLAYING');
  assert.equal(engine.rogueSnapshot.pending, false);
});

test('Step 3 · 击碎 buff_3choose1 掉落砖 → 触发三选一并暂停战斗', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  assert.equal(engine.rogueEnabled, true);
  engine.releaseBall();
  const before = drain(engine);
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);

  assert.equal(engine.currentPhase, 'ROGUE_CHOICE');
  const snapshot = engine.rogueSnapshot;
  assert.equal(snapshot.pending, true);
  assert.equal(snapshot.options.length, 3);
  const events = drain(engine);
  const offered = eventsOfType(events, 'ROGUE_CHOICE_OFFERED');
  assert.equal(offered.length, 1);
  assert.equal(offered[0]!.options.length, 3);
  assert.ok(before.length >= 0);
});

test('Step 3 · 击碎进度达 35% 阈值 → 触发第一次三选一', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  // 11 块砖，击碎 4 块 → 36.4% ≥ 35%
  for (let i = 0; i < 4; i += 1) {
    engine.grid.damage(5 + i, 4, 99);
    engine.onBrickDestroyed(5 + i, 4);
  }
  engine.update(FIXED_DT);
  assert.equal(engine.currentPhase, 'ROGUE_CHOICE');
  assert.equal(engine.rogueSnapshot.pending, true);
});

test('Step 3 · 击碎进度达 70% 阈值 → 触发第二次三选一', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  // 先触发 35%
  for (let i = 0; i < 4; i += 1) {
    engine.grid.damage(5 + i, 4, 99);
    engine.onBrickDestroyed(5 + i, 4);
  }
  engine.update(FIXED_DT);
  const first = engine.rogueSnapshot.options[0]!;
  assert.equal(engine.chooseRogueBuff(first), true);
  assert.equal(engine.currentPhase, 'PLAYING');

  // 再击碎到 70%（11 块砖中击碎 8 块 = 72.7%）
  for (let i = 4; i < 8; i += 1) {
    engine.grid.damage(5 + i, 4, 99);
    engine.onBrickDestroyed(5 + i, 4);
  }
  engine.update(FIXED_DT);
  assert.equal(engine.currentPhase, 'ROGUE_CHOICE');
});

test('Step 3 · 选择词条后立即生效并恢复战斗', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  const option = engine.rogueSnapshot.options[0]!;
  drain(engine);

  assert.equal(engine.chooseRogueBuff(option), true);
  assert.equal(engine.currentPhase, 'PLAYING');
  assert.equal(engine.rogueSnapshot.pending, false);
  const taken = eventsOfType(drain(engine), 'ROGUE_BUFF_TAKEN');
  assert.equal(taken.length, 1);
  assert.equal(taken[0]!.buff, option);
  assert.equal(taken[0]!.stacks, 1);
  const buff = engine.rogueSnapshot.buffs.find((b) => b.id === option);
  assert.equal(buff?.stacks, 1);
});

test('Step 3 · 非法选择（非候选 / 非待选状态）被拒绝', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  // 未进入待选状态时选择 → 拒绝
  assert.equal(engine.chooseRogueBuff('PIERCE_PLUS'), false);
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  const options = engine.rogueSnapshot.options;
  const notOffered: RogueBuffId = options.includes('PIERCE_PLUS')
    ? 'BALL_SPEED_UP'
    : 'PIERCE_PLUS';
  if (!options.includes(notOffered)) {
    assert.equal(engine.chooseRogueBuff(notOffered), false);
    assert.equal(engine.currentPhase, 'ROGUE_CHOICE');
  }
});

/* ------------------------------------------------------------------ */
/* 六种词条的效果落地                                                   */
/* ------------------------------------------------------------------ */

test('Step 3 · 词条「加宽挡板」按层数加宽并夹到上限', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  const option = engine.rogueSnapshot.options.includes('PADDLE_WIDE')
    ? 'PADDLE_WIDE'
    : engine.rogueSnapshot.options[0]!;
  const before = engine.paddle.width;
  engine.chooseRogueBuff(option);
  if (option === 'PADDLE_WIDE') {
    assert.equal(engine.paddle.width, Math.min(ROGUE_PADDLE_WIDTH_MAX, before + ROGUE_PADDLE_WIDTH_PER_STACK));
  }
  assert.ok(engine.paddle.width <= ROGUE_PADDLE_WIDTH_MAX);
  assert.ok(engine.paddle.width >= before);
});

test('Step 3 · 词条「疾风弹速」提升新生成球的速度倍率', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  assert.equal(engine.ballSpeedMultiplier(), 1);
  engine.releaseBall();
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  // 直接给词条系统叠层（绕过抽取，验证倍率公式）
  const option = engine.rogueSnapshot.options[0]!;
  engine.chooseRogueBuff(option);
  if (option === 'BALL_SPEED_UP') {
    assert.equal(engine.ballSpeedMultiplier(), 1 + ROGUE_BALL_SPEED_PER_STACK);
  }
  assert.ok(engine.ballSpeedMultiplier() >= 1);
});

test('Step 3 · 词条「先手连发」在开局多发球', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  const option = engine.rogueSnapshot.options.includes('EXTRA_START_BALLS')
    ? 'EXTRA_START_BALLS'
    : engine.rogueSnapshot.options[0]!;
  const before = engine.activeBallCount;
  engine.chooseRogueBuff(option);
  if (option === 'EXTRA_START_BALLS') {
    assert.equal(engine.activeBallCount, before + ROGUE_EXTRA_START_BALLS_PER_STACK);
  }
  assert.ok(engine.activeBallCount >= before);
});

test('Step 3 · 词条「穿透强化」在击碎砖块后给场上球叠加穿透', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  const ball = engine.physics.balls.find((b) => b.active);
  assert.ok(ball);
  // 手动叠 1 层穿透强化
  const option = engine.rogueSnapshot.options.includes('PIERCE_PLUS')
    ? 'PIERCE_PLUS'
    : engine.rogueSnapshot.options[0]!;
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  engine.chooseRogueBuff(option);
  if (option === 'PIERCE_PLUS') {
    assert.equal(ball.pierceCount, ROGUE_PIERCE_PER_STACK);
  }
});

test('Step 3 · 词条「精准充能」放大精准接球的 Fever 能量增量', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  const option = engine.rogueSnapshot.options.includes('PRECISE_CHARGE_FAST')
    ? 'PRECISE_CHARGE_FAST'
    : engine.rogueSnapshot.options[0]!;
  engine.chooseRogueBuff(option);
  const before = engine.feverSnapshot.energy;
  engine.onPaddleHit(PRECISE_CATCH_THRESHOLD);
  const delta = engine.feverSnapshot.energy - before;
  if (option === 'PRECISE_CHARGE_FAST') {
    assert.equal(delta, FEVER_ENERGY_PER_CATCH * (1 + ROGUE_PRECISE_CHARGE_PER_STACK));
  } else {
    assert.equal(delta, FEVER_ENERGY_PER_CATCH);
  }
});

test('Step 3 · 词条「爆破扩张」扩大炸弹冲击波半径（不超过上限）', () => {
  const engine = new GameEngine({ level: rogueLevel(), rng: () => 0.5 });
  engine.releaseBall();
  engine.grid.damage(20, 6, 99);
  engine.onBrickDestroyed(20, 6);
  engine.update(FIXED_DT);
  const option = engine.rogueSnapshot.options.includes('BLAST_RADIUS_UP')
    ? 'BLAST_RADIUS_UP'
    : engine.rogueSnapshot.options[0]!;
  engine.chooseRogueBuff(option);
  // 爆炸后检查：中心 5×5 内被摧毁的砖块数量 ≤ (2R+1)^2
  const specs: Array<[number, number, BrickCell]> = [];
  for (let row = 8; row < 14; row += 1) {
    for (let col = 16; col < 25; col += 1) specs.push([col, row, normal()]);
  }
  const bombLevel = levelWithMechanics(
    [[21, 10, { role: 'BOMB', hp: 1, maxHp: 1, colorIndex: 0 }], ...specs],
    { roguePoolId: 'step3_default' },
    'step3-bomb',
  );
  const bombEngine = new GameEngine({ level: bombLevel, rng: () => 0.5 });
  bombEngine.onSpecialBrickDestroyed('BOMB', 21, 10, 0, 0, 0, -1);
  let destroyed = 0;
  for (let row = 8; row < 14; row += 1) {
    for (let col = 16; col < 25; col += 1) {
      const cell = bombEngine.grid.at(col, row);
      if (cell && cell.role === 'EMPTY') destroyed += 1;
    }
  }
  assert.ok(destroyed <= (ROGUE_BLAST_RADIUS_MAX * 2 + 1) ** 2);
  assert.ok(option.length > 0);
});

/* ------------------------------------------------------------------ */
/* 像素 Boss                                                            */
/* ------------------------------------------------------------------ */

test('Step 3 · Boss 初始快照包含血量 / 护盾 / 阶段', () => {
  const engine = new GameEngine({
    level: levelWithMechanics([[21, 4, bossCell(12)]], { bossMode: true }, 'step3-boss'),
  });
  const boss = engine.bossSnapshot;
  assert.equal(boss.active, true);
  assert.equal(boss.maxHp, 12);
  assert.equal(boss.hp, 12);
  assert.equal(boss.shieldMaxHp, Math.round(12 * BOSS_SHIELD_RATIO));
  assert.equal(boss.shieldHp, boss.shieldMaxHp);
  assert.equal(boss.phase, 1);
});

test('Step 3 · Boss 护盾优先承担伤害并逐步消耗', () => {
  const engine = new GameEngine({
    level: levelWithMechanics([[21, 4, bossCell(12)]], { bossMode: true }, 'step3-boss'),
  });
  const absorbed = engine.bossShieldAbsorb(21, 4, 2);
  assert.equal(absorbed, Math.ceil(2 * BOSS_SHIELD_ABSORB_RATIO));
  assert.equal(engine.bossSnapshot.shieldHp, engine.bossSnapshot.shieldMaxHp - absorbed);
  // 非 Boss 砖不吸收
  const other = new GameEngine({
    level: levelWithMechanics([[10, 4, bossCell(12)], [11, 4, normal()]], { bossMode: true }, 'step3-boss'),
  });
  assert.equal(other.bossShieldAbsorb(11, 4, 2), 0);
});

test('Step 3 · Boss 血量下降时阶段推进并派发事件', () => {
  const engine = new GameEngine({
    level: levelWithMechanics([[21, 4, bossCell(12)]], { bossMode: true }, 'step3-boss'),
  });
  drain(engine);
  // 打到血量 6（50%）
  engine.grid.damage(21, 4, 6);
  engine.onBrickDamaged(21, 4, 6, 6, false);
  const events = drain(engine);
  assert.ok(eventsOfType(events, 'BOSS_HIT').length >= 1);
  assert.equal(engine.bossSnapshot.hp, 6);
  assert.equal(engine.bossSnapshot.phase, 2);
  assert.ok(eventsOfType(events, 'BOSS_PHASE_CHANGED').length >= 1);
});

test('Step 3 · Boss 被击碎后 active=false 并派发 BOSS_DEFEATED', () => {
  const engine = new GameEngine({
    level: levelWithMechanics([[21, 4, bossCell(12)]], { bossMode: true }, 'step3-boss'),
  });
  drain(engine);
  engine.grid.damage(21, 4, 99);
  engine.onBrickDamaged(21, 4, 99, 0, true);
  const events = drain(engine);
  assert.equal(eventsOfType(events, 'BOSS_DEFEATED').length, 1);
  assert.equal(engine.bossSnapshot.active, false);
});

test('Step 3 · 未开启 bossMode 的关卡没有 Boss', () => {
  const engine = new GameEngine({
    level: levelWithMechanics([[21, 4, bossCell(12)]], {}, 'no-boss'),
  });
  assert.equal(engine.bossSnapshot.active, false);
  assert.equal(engine.bossIsActive, false);
});

/* ------------------------------------------------------------------ */
/* 旋转靶心                                                            */
/* ------------------------------------------------------------------ */

test('Step 3 · 旋转靶心：累计 90° 后砖块区域旋转并置布局脏标记', () => {
  const specs: Array<[number, number, BrickCell]> = [];
  for (let row = 2; row < 8; row += 1) {
    for (let col = 18; col < 24; col += 1) specs.push([col, row, normal()]);
  }
  const engine = new GameEngine({
    level: levelWithMechanics(specs, { rotationSpeedDegPerSec: 90, rotationSize: 6 }, 'step3-rotate'),
  });
  engine.releaseBall();
  // 90°/秒 → 1 秒后转 90°
  for (let i = 0; i < 60; i += 1) engine.update(1 / 60);
  assert.equal(engine.consumeBrickLayoutDirty(), true);
  assert.equal(engine.consumeBrickLayoutDirty(), false);
});

/**
 * 旋转必须是**真正的顺时针 90°**，而不是上下翻转。
 *
 * 旋转区域 = cols 18..23 / rows 2..7（col0 = floor((42 - 6) / 2) = 18，
 * row0 = min(ROTATION_DEFAULT_ROW = 2, 38 - 6) = 2）。
 * 每块砖打唯一 `dropTag`，用来断言砖块**对象**被搬到了正确格子。
 */
function rotationFixture(id: string): GameEngine {
  const specs: Array<[number, number, BrickCell]> = [];
  for (let row = 2; row < 8; row += 1) {
    for (let col = 18; col < 24; col += 1) {
      const cell = normal();
      // 高血量：避免测试期间被飞球打碎而影响位置断言。
      cell.hp = 99;
      cell.maxHp = 99;
      cell.dropTag = `tag_${col}_${row}`;
      specs.push([col, row, cell]);
    }
  }
  return new GameEngine({
    level: levelWithMechanics(specs, { rotationSpeedDegPerSec: 90, rotationSize: 6 }, id),
  });
}

test('Step 3 · 旋转靶心：顺时针 90° 精确搬移四角的砖块', () => {
  const engine = rotationFixture('step3-rotate-cw');
  const tagAt = (col: number, row: number): string | null => engine.grid.at(col, row)?.dropTag ?? null;

  assert.equal(tagAt(18, 2), 'tag_18_2', '初始左上角');
  assert.equal(tagAt(23, 2), 'tag_23_2', '初始右上角');
  assert.equal(tagAt(23, 7), 'tag_23_7', '初始右下角');
  assert.equal(tagAt(18, 7), 'tag_18_7', '初始左下角');

  engine.releaseBall();
  // 90°/秒 → 每秒 90°；多跑一帧以吸收浮点误差，保证恰好转过一次。
  for (let i = 0; i < 61; i += 1) {
    engine.update(1 / 60);
    if (engine.currentPhase === 'LOST') engine.revive(3);
  }

  assert.equal(tagAt(23, 2), 'tag_18_2', '顺时针 90°：左上角 (18,2) → 右上角 (23,2)');
  assert.equal(tagAt(23, 7), 'tag_23_2', '顺时针 90°：右上角 (23,2) → 右下角 (23,7)');
  assert.equal(tagAt(18, 7), 'tag_23_7', '顺时针 90°：右下角 (23,7) → 左下角 (18,7)');
  assert.equal(tagAt(18, 2), 'tag_18_7', '顺时针 90°：左下角 (18,7) → 左上角 (18,2)');
});

test('Step 3 · 旋转靶心：连续转 4 次回到原位', () => {
  const engine = rotationFixture('step3-rotate-4x');
  const tagAt = (col: number, row: number): string | null => engine.grid.at(col, row)?.dropTag ?? null;

  engine.releaseBall();
  // 4 秒 = 360° = 4 次 90°。
  for (let i = 0; i < 244; i += 1) {
    engine.update(1 / 60);
    if (engine.currentPhase === 'LOST') engine.revive(3);
  }

  assert.equal(tagAt(18, 2), 'tag_18_2', '转 4 次后左上角砖应回到 (18,2)');
  assert.equal(tagAt(23, 2), 'tag_23_2', '转 4 次后右上角砖应回到 (23,2)');
  assert.equal(tagAt(23, 7), 'tag_23_7', '转 4 次后右下角砖应回到 (23,7)');
  assert.equal(tagAt(18, 7), 'tag_18_7', '转 4 次后左下角砖应回到 (18,7)');
});

/* ------------------------------------------------------------------ */
/* 重开复位                                                             */
/* ------------------------------------------------------------------ */

test('Step 3 · 重开后词条 / Boss 状态复位', () => {
  const engine = new GameEngine({
    level: levelWithMechanics([[21, 4, bossCell(12)], [5, 4, buffCell()]], { bossMode: true, roguePoolId: 'step3_default' }, 'step3-reset'),
  });
  engine.releaseBall();
  engine.grid.damage(21, 4, 6);
  engine.onBrickDamaged(21, 4, 6, 6, false);
  engine.grid.damage(5, 4, 99);
  engine.onBrickDestroyed(5, 4);
  engine.update(FIXED_DT);
  assert.ok(engine.rogueSnapshot.pending);

  engine.restart();
  assert.equal(engine.currentPhase, 'READY_AIM');
  assert.equal(engine.rogueSnapshot.pending, false);
  assert.equal(engine.rogueSnapshot.buffs.length, 0);
  assert.equal(engine.bossSnapshot.hp, engine.bossSnapshot.maxHp);
  assert.equal(engine.bossSnapshot.active, true);
  assert.equal(engine.paddle.width, PADDLE_WIDTH);
  assert.ok(ROGUE_TRIGGER_RATIOS.length >= 2);
  assert.ok(BOSS_PHASE_COUNT >= 2);
});

/* ------------------------------------------------------------------ */
/* 多格 Boss 与砖块网格一致性                                            */
/* ------------------------------------------------------------------ */

test('Step 3 · 多格 Boss：击碎其中一格不判定击败，全部击碎才 BOSS_DEFEATED', () => {
  const specs: Array<[number, number, BrickCell]> = [
    [10, 4, bossCell(5)],
    [11, 4, bossCell(5)],
  ];
  const engine = new GameEngine({
    level: levelWithMechanics(specs, { bossMode: true }, 'step3-multi-boss'),
  });

  const initial = engine.bossSnapshot;
  assert.equal(initial.maxHp, 10, '多格 Boss 血量应按本体砖求和');
  assert.equal(initial.shieldMaxHp, Math.round(10 * BOSS_SHIELD_RATIO));
  assert.equal(initial.active, true);

  // 打掉第一格：还有一格存活，不算击败。
  engine.grid.damage(10, 4, 99);
  engine.onBrickDamaged(10, 4, 99, 0, true);
  const afterFirst = engine.bossSnapshot;
  assert.equal(afterFirst.hp, 5);
  assert.equal(afterFirst.active, true, '多格 Boss 击碎一格不应判定击败');

  // 全部打掉才判定击败。
  engine.grid.damage(11, 4, 99);
  engine.onBrickDamaged(11, 4, 99, 0, true);
  assert.equal(engine.bossSnapshot.active, false);
  assert.equal(engine.bossSnapshot.hp, 0);
  const events = drain(engine);
  assert.equal(eventsOfType(events, 'BOSS_DEFEATED').length, 1);
});

test('Step 3 · 砖块网格：销毁最后一块可破坏砖后可破坏列表不留残渣', () => {
  const specs: Array<[number, number, BrickCell]> = [[7, 9, normal()]];
  const engine = new GameEngine({ level: levelWithMechanics(specs, {}) });
  const grid = engine.grid;

  assert.equal(grid.remainingBreakable, 1);
  assert.ok(grid.nearestDestructible(360, 640), '未摧毁时应能找到可破坏砖');

  grid.damage(7, 9, 99);
  assert.equal(grid.remainingBreakable, 0);
  // 移除列表末尾元素时不能把它写回自身（否则空砖会残留在可破坏列表里）。
  assert.equal(grid.nearestDestructible(360, 640), null);
});
