/**
 * 裂变试炼（Step 4）— 再生护盾 单测
 *
 * 覆盖：
 *   - 默认关闭（未配置 `mechanics.regenSec` 的关卡 100% 不回血）；
 *   - 开启后的正常路径（受伤砖在 regenSec 秒后恢复 1 点血并派发 BRICK_REGEN）；
 *   - 边界：再次被击中重置计时；回满血后停止；STEEL 不再生；被击碎的砖不再生；
 *   - 再生只派发 BRICK_REGEN（不伪装成 BRICK_HIT），外壳据此重绘该格。
 *
 * 纯 TypeScript：不含任何宿主环境 API。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { FIXED_DT } from '../constants.js';
import { GameEngine } from '../GameEngine.js';
import { makeEmptyCell, makeNormalCell } from '../BrickGrid.js';
import type { BrickCell, GameEvent, LevelRuntimeConfig } from '../types.js';
import { TEST_COLS, TEST_ROWS } from './testkit.js';

/* ------------------------------------------------------------------ */
/* 夹具                                                                */
/* ------------------------------------------------------------------ */

/** 被测砖所在列（远离测试球的球道，第 20~21 列）。 */
const TEST_COL = 30;
/** 被测砖所在行。 */
const TEST_ROW = 20;

/**
 * 构造带 mechanics 的测试关卡。
 *
 * 除被测砖外还在顶排垫了一批砖：
 *   - 数量 > 12 → 关卡不落入「残局软追踪」区间（那会把球强制导向砖，路径不确定）；
 *   - 列 26~40 且不含第 21 列 → 测试球（垂直上抛）不会误伤它们。
 */
function levelWithMechanics(
  mechanics: LevelRuntimeConfig['mechanics'],
  id = 'trial-regen',
): LevelRuntimeConfig {
  const cells: BrickCell[] = new Array<BrickCell>(TEST_COLS * TEST_ROWS);
  for (let i = 0; i < cells.length; i++) cells[i] = makeEmptyCell();
  for (let row = 2; row <= 3; row += 1) {
    for (let col = 26; col <= 40; col += 1) {
      if (col === TEST_COL) continue;
      cells[row * TEST_COLS + col] = makeNormalCell(3, 0);
    }
  }
  return { id, cols: TEST_COLS, rows: TEST_ROWS, cells, mechanics };
}

/** 按类型筛选事件。 */
function eventsOfType<T extends GameEvent['type']>(
  events: readonly GameEvent[],
  type: T,
): Array<Extract<GameEvent, { type: T }>> {
  return events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

/** 推进固定帧数并收集事件。 */
function stepFrames(engine: GameEngine, frames: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < frames; i += 1) {
    engine.update(FIXED_DT);
    for (const event of engine.drainEvents()) events.push(event);
  }
  return events;
}

/**
 * 模拟一次「砖块被球击中」（与物理层的调用序列完全一致）。
 *
 * 物理层做的是 `grid.damage(...)` → `onBrickDamaged(...)`，
 * 这里照搬同一条通路，避免测试走「后门」绕过再生计时。
 */
function hitBrick(engine: GameEngine, col: number, row: number, amount = 1): boolean {
  const result = engine.grid.damage(col, row, amount);
  if (!result.damaged) return false;
  engine.onBrickDamaged(col, row, amount, result.hp, result.destroyed);
  return true;
}

/** 在被测位置放一块指定血量的砖。 */
function placeTestBrick(engine: GameEngine, hp: number): void {
  const cell = engine.grid.at(TEST_COL, TEST_ROW);
  assert.ok(cell, '被测砖应存在');
  cell.role = 'NORMAL';
  cell.hp = hp;
  cell.maxHp = hp;
  cell.colorIndex = 0;
}

/* ------------------------------------------------------------------ */
/* 默认关闭                                                            */
/* ------------------------------------------------------------------ */

test('Step 4 · 再生默认关闭：未配置 regenSec 的关卡砖块不回血', () => {
  const engine = new GameEngine({ level: levelWithMechanics(undefined, 'regen-off') });
  engine.releaseBall();
  placeTestBrick(engine, 3);

  assert.equal(hitBrick(engine, TEST_COL, TEST_ROW, 1), true);
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 2);

  const events = stepFrames(engine, 180);
  assert.equal(eventsOfType(events, 'BRICK_REGEN').length, 0, '未开启时不应有 BRICK_REGEN');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 2, '未开启时血量不应恢复');
});

/* ------------------------------------------------------------------ */
/* 正常路径                                                            */
/* ------------------------------------------------------------------ */

test('Step 4 · 再生开启：受伤砖在 regenSec 秒后恢复 1 点血并派发 BRICK_REGEN', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ regenSec: 1 }, 'regen-on') });
  engine.releaseBall();
  placeTestBrick(engine, 3);

  assert.equal(hitBrick(engine, TEST_COL, TEST_ROW, 1), true);
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 2);

  // 未到时间：血量不变。
  const early = stepFrames(engine, 30);
  assert.equal(eventsOfType(early, 'BRICK_REGEN').length, 0, '未到 regenSec 不应回血');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 2);

  // 时间到：恢复 1 点血。
  const late = stepFrames(engine, 45);
  const regen = eventsOfType(late, 'BRICK_REGEN');
  assert.equal(regen.length, 1, '应派发一次 BRICK_REGEN');
  assert.equal(regen[0]!.col, TEST_COL);
  assert.equal(regen[0]!.row, TEST_ROW);
  assert.equal(regen[0]!.hp, 3);
  assert.equal(regen[0]!.maxHp, 3);
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 3);

  // 再生不是受击：不应再派发 BRICK_HIT（否则外壳会播放打击音与受击闪白），
  // 外壳改为按 BRICK_REGEN 重绘该格。
  assert.equal(eventsOfType(late, 'BRICK_HIT').length, 0);
});

test('Step 4 · 再生：每次被击中都会把计时重置为 regenSec', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ regenSec: 1 }, 'regen-reset') });
  engine.releaseBall();
  placeTestBrick(engine, 3);

  hitBrick(engine, TEST_COL, TEST_ROW, 1);
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 2);

  // 0.75 秒后再打一次 → 计时重置。
  stepFrames(engine, 45);
  hitBrick(engine, TEST_COL, TEST_ROW, 1);
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 1);

  // 距离第一次受击已过 1.17 秒，但距离第二次受击只过了 0.42 秒 → 不应回血。
  const early = stepFrames(engine, 25);
  assert.equal(eventsOfType(early, 'BRICK_REGEN').length, 0, '计时被重置后不应提前回血');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 1);

  // 距离第二次受击满 1 秒 → 回血。
  const late = stepFrames(engine, 45);
  assert.equal(eventsOfType(late, 'BRICK_REGEN').length, 1, '重置后的计时走完应回血');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 2);
});

test('Step 4 · 再生：血量回满后停止再生', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ regenSec: 1 }, 'regen-full') });
  engine.releaseBall();
  placeTestBrick(engine, 2);

  hitBrick(engine, TEST_COL, TEST_ROW, 1);
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 1);

  const regenEvents = stepFrames(engine, 75);
  const regen = eventsOfType(regenEvents, 'BRICK_REGEN');
  assert.equal(regen.length, 1);
  assert.equal(regen[0]!.hp, 2);
  assert.equal(regen[0]!.maxHp, 2);

  // 回满后再等 3 秒：不再回血，也不再派发事件。
  const after = stepFrames(engine, 180);
  assert.equal(eventsOfType(after, 'BRICK_REGEN').length, 0, '回满后应停止再生');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 2);
});

/* ------------------------------------------------------------------ */
/* 边界                                                                */
/* ------------------------------------------------------------------ */

test('Step 4 · 再生边界：STEEL 钢墙不参与再生', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ regenSec: 1 }, 'regen-steel') });
  engine.releaseBall();
  const cell = engine.grid.at(TEST_COL, TEST_ROW);
  assert.ok(cell);
  cell.role = 'STEEL';
  cell.hp = 9999;
  cell.maxHp = 9999;

  // 钢墙本来就打不动（网格拒伤）。
  assert.equal(hitBrick(engine, TEST_COL, TEST_ROW, 1), false);
  // 即使外部强行回调受击，也不会给钢墙启动再生计时。
  engine.onBrickDamaged(TEST_COL, TEST_ROW, 1, 9999, false);

  const events = stepFrames(engine, 180);
  assert.equal(eventsOfType(events, 'BRICK_REGEN').length, 0, '钢墙不应再生');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 9999);
});

test('Step 4 · 再生边界：被击碎的砖不再生', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ regenSec: 1 }, 'regen-destroyed') });
  engine.releaseBall();
  placeTestBrick(engine, 1);

  assert.equal(hitBrick(engine, TEST_COL, TEST_ROW, 1), true);
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.role, 'EMPTY');

  const events = stepFrames(engine, 180);
  assert.equal(eventsOfType(events, 'BRICK_REGEN').length, 0, '被击碎的砖不应再生');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.role, 'EMPTY');
});

test('Step 4 · 再生边界：空位砖不启动再生计时', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ regenSec: 1 }, 'regen-empty') });
  engine.releaseBall();
  engine.onBrickDamaged(TEST_COL, TEST_ROW, 1, 0, false);

  const events = stepFrames(engine, 180);
  assert.equal(eventsOfType(events, 'BRICK_REGEN').length, 0);
});

test('Step 4 · 再生：regenSec 非法值时不开启', () => {
  for (const value of [0, -3, Number.NaN]) {
    const engine = new GameEngine({ level: levelWithMechanics({ regenSec: value }, 'regen-bad') });
    engine.releaseBall();
    placeTestBrick(engine, 3);
    hitBrick(engine, TEST_COL, TEST_ROW, 1);
    const events = stepFrames(engine, 120);
    assert.equal(eventsOfType(events, 'BRICK_REGEN').length, 0, `regenSec=${value} 不应再生`);
  }
});

test('Step 4 · 再生：重开后计时复位（砖块恢复满血且不再回血）', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ regenSec: 1 }, 'regen-restart') });
  engine.releaseBall();
  placeTestBrick(engine, 3);
  hitBrick(engine, TEST_COL, TEST_ROW, 1);

  engine.restart();
  placeTestBrick(engine, 3);
  const events = stepFrames(engine, 120);
  assert.equal(eventsOfType(events, 'BRICK_REGEN').length, 0, '重开后不应残留再生计时');
  assert.equal(engine.grid.at(TEST_COL, TEST_ROW)?.hp, 3);
});
