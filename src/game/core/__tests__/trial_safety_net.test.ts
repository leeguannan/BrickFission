/**
 * 裂变试炼（Step 4）— 能量护网 单测
 *
 * 覆盖：
 *   - 默认关闭（未配置 `mechanics.safetyNet` 的关卡 100% 不拦球、球照常掉落）；
 *   - 开启后的正常路径（球越过护网 → 被弹回 → 充能 -1 → 派发 NET_SAVED）；
 *   - 边界：充能用尽后球照常掉落；近乎水平的球也会被弹回并遵守最小纵向比例；
 *   - 不影响「最后一颗球掉落后判负」与「复活续关（REVIVED）」流程；
 *   - 护网快照是缓存对象（每帧零分配）。
 *
 * 纯 TypeScript：不含任何宿主环境 API。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BALL_RADIUS,
  DEATH_LINE_Y,
  FIXED_DT,
  MIN_VERTICAL_RATIO,
  PADDLE_HEIGHT,
  PADDLE_WIDTH,
  SAFETY_NET_Y,
  WALL_LEFT,
  WALL_RIGHT,
} from '../constants.js';
import { GameEngine } from '../GameEngine.js';
import { makeEmptyCell, makeNormalCell } from '../BrickGrid.js';
import type { Ball, BrickCell, GameEvent, LevelRuntimeConfig } from '../types.js';
import { TEST_COLS, TEST_ROWS } from './testkit.js';

/* ------------------------------------------------------------------ */
/* 夹具                                                                */
/* ------------------------------------------------------------------ */

/**
 * 构造带 mechanics 的测试关卡。
 *
 * 砖块放在远离球道的第 5 列，避免测试球把砖打掉导致提前通关；
 * 砖块数量也刻意 > 12 块，让关卡不落入「残局软追踪」区间（那会把球强制导向砖）。
 */
function levelWithMechanics(
  mechanics: LevelRuntimeConfig['mechanics'],
  id = 'trial-net',
): LevelRuntimeConfig {
  const cells: BrickCell[] = new Array<BrickCell>(TEST_COLS * TEST_ROWS);
  for (let i = 0; i < cells.length; i++) cells[i] = makeEmptyCell();
  for (let i = 0; i < 20; i += 1) {
    cells[2 * TEST_COLS + (5 + i)] = makeNormalCell(3, 0);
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

/** 推进一帧并返回本帧事件。 */
function step(engine: GameEngine): GameEvent[] {
  engine.update(FIXED_DT);
  return engine.drainEvents();
}

/** 在挡板之外放一颗向下落的球（会越过护网线）。 */
function spawnFallingBall(engine: GameEngine, x: number, y: number, vy: number): Ball {
  const ball = engine.physics.spawnBall(x, y, 0, vy, BALL_RADIUS);
  if (!ball) throw new Error('球池已满，无法生成测试球');
  return ball;
}

/** 推进直到出现指定类型的事件（或达到帧数上限）。 */
function stepUntil<T extends GameEvent['type']>(
  engine: GameEngine,
  type: T,
  maxFrames = 900,
): { events: GameEvent[]; found: Extract<GameEvent, { type: T }> | null } {
  const events: GameEvent[] = [];
  for (let i = 0; i < maxFrames; i++) {
    const drained = step(engine);
    for (const event of drained) {
      events.push(event);
      if (event.type === type) {
        return { events, found: event as Extract<GameEvent, { type: T }> };
      }
    }
  }
  return { events, found: null };
}

/* ------------------------------------------------------------------ */
/* 默认关闭                                                            */
/* ------------------------------------------------------------------ */

test('Step 4 · 护网默认关闭：未配置 safetyNet 的关卡球照常掉落', () => {
  const engine = new GameEngine({ level: levelWithMechanics(undefined, 'net-off') });
  assert.equal(engine.safetyNetSnapshot.enabled, false);
  assert.equal(engine.safetyNetSnapshot.maxCharges, 0);
  assert.equal(engine.safetyNetSnapshot.charges, 0);
  assert.equal(engine.safetyNetSnapshot.y, SAFETY_NET_Y);

  engine.releaseBall();
  const ball = spawnFallingBall(engine, 100, 1100, 300);

  const { events, found } = stepUntil(engine, 'BALL_LOST');
  assert.ok(found, '球应照常出界');
  assert.equal(eventsOfType(events, 'NET_SAVED').length, 0, '未开启时不应有 NET_SAVED');
  assert.equal(ball.active, false, '球应被判定出界');
  assert.ok(ball.y - ball.radius > DEATH_LINE_Y);
});

/* ------------------------------------------------------------------ */
/* 正常路径                                                            */
/* ------------------------------------------------------------------ */

test('Step 4 · 护网开启：球越过护网被弹回，充能 -1 且不触发掉球', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 2 }, 'net-on') });
  assert.equal(engine.safetyNetSnapshot.enabled, true);
  assert.equal(engine.safetyNetSnapshot.maxCharges, 2);
  assert.equal(engine.safetyNetSnapshot.charges, 2);

  engine.releaseBall();
  const ball = spawnFallingBall(engine, 100, 1100, 300);

  const { events, found } = stepUntil(engine, 'NET_SAVED');
  assert.ok(found, '球应被护网接住');
  assert.equal(found.x, ball.x);
  assert.equal(found.y, SAFETY_NET_Y - ball.radius);
  assert.equal(found.charges, 1, '充能应减 1');
  assert.equal(eventsOfType(events, 'BALL_LOST').length, 0, '护网接住时不应触发掉球');

  // 球确实被弹回（向上）。
  assert.equal(ball.active, true, '球仍在场上');
  assert.ok(ball.vy < 0, '球应被弹向上方');
  assert.ok(
    ball.y <= SAFETY_NET_Y - ball.radius + 1e-6,
    '球应被夹在护网上方（接球瞬间恰好等于护网上沿，随后继续上弹）',
  );
  assert.equal(engine.safetyNetSnapshot.charges, 1);
});

test('Step 4 · 护网：球被夹回墙内（横向速度保持不变）', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 1 }, 'net-clamp') });
  engine.releaseBall();
  const ball = spawnFallingBall(engine, 100, 1100, 300);
  const vxBefore = ball.vx;

  stepUntil(engine, 'NET_SAVED');
  assert.equal(ball.vx, vxBefore, '横向速度不变');
  assert.ok(ball.x >= WALL_LEFT + ball.radius, '球仍在左墙内');
  assert.ok(ball.x <= WALL_RIGHT - ball.radius, '球仍在右墙内');
});

test('Step 4 · 护网：近乎水平的下落球也会被弹回并遵守最小纵向比例', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 1 }, 'net-flat') });
  engine.releaseBall();
  const ball = engine.physics.spawnBall(120, 1120, 600, 100, BALL_RADIUS);
  assert.ok(ball);

  stepUntil(engine, 'NET_SAVED');
  const speed = Math.hypot(ball.vx, ball.vy);
  assert.ok(ball.vy < 0, '球应被弹向上方');
  // 最小纵向比例规则：归一化后 |vy| / speed 仍不低于 MIN_VERTICAL_RATIO。
  assert.ok(
    Math.abs(ball.vy) >= speed * MIN_VERTICAL_RATIO - 1e-6,
    `|vy| 应不低于 speed × ${MIN_VERTICAL_RATIO}（实际 ${Math.abs(ball.vy)} / ${speed}）`,
  );
  assert.ok(speed > 500, '弹回不应把球速清零');
});

/* ------------------------------------------------------------------ */
/* 边界：充能耗尽                                                      */
/* ------------------------------------------------------------------ */

test('Step 4 · 护网边界：充能用尽后球照常掉落并触发掉球逻辑', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 1 }, 'net-drain') });
  engine.releaseBall();

  // 第 1 颗球：被接住，充能耗尽。
  const first = spawnFallingBall(engine, 100, 1100, 300);
  stepUntil(engine, 'NET_SAVED');
  assert.equal(engine.safetyNetSnapshot.charges, 0);
  assert.equal(first.active, true);

  // 第 2 颗球：没有充能可用 → 照常掉落。
  const second = spawnFallingBall(engine, 140, 1100, 300);
  const { events, found } = stepUntil(engine, 'BALL_LOST');
  assert.ok(found, '充能耗尽后球应出界');
  assert.equal(second.active, false);
  assert.equal(eventsOfType(events, 'NET_SAVED').length, 0, '充能耗尽后不应再产生 NET_SAVED');
});

test('Step 4 · 护网边界：safetyNet 为 0 或非法值时不开启', () => {
  for (const value of [0, -1, Number.NaN]) {
    const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: value }, 'net-zero') });
    assert.equal(engine.safetyNetSnapshot.enabled, false, `safetyNet=${value} 不应开启`);
    assert.equal(engine.safetyNetSnapshot.maxCharges, 0);
  }
});

/* ------------------------------------------------------------------ */
/* 与既有流程的兼容                                                    */
/* ------------------------------------------------------------------ */

test('Step 4 · 护网不影响「最后一颗球掉落后判负」与「复活续关」流程', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 1 }, 'net-revive') });
  engine.releaseBall();

  // 一颗球被护网接住（充能 1 → 0），另一颗球直接掉出界。
  const caught = spawnFallingBall(engine, 100, 1100, 300);
  stepUntil(engine, 'NET_SAVED');
  assert.equal(engine.safetyNetSnapshot.charges, 0);

  // 把挡板挪到最左，让挡板上的球也掉下去（此时护网已无充能）。
  engine.setPaddleTargetX(WALL_LEFT + PADDLE_WIDTH * 0.5);
  const { found } = stepUntil(engine, 'GAME_LOST', 1800);
  assert.ok(found, '所有球掉光后应判负');
  assert.equal(caught.active, false);
  assert.equal(engine.safetyNetSnapshot.charges, 0, '复活不应影响护网充能');

  // 复活续关：仍然沿用既有流程，护网不拦截补发的球。
  const revived = engine.revive(3);
  assert.equal(revived, true);
  assert.equal(engine.currentPhase, 'PLAYING');
  assert.equal(engine.activeBallCount, 3);
  const revivedEvents = engine.drainEvents();
  assert.equal(eventsOfType(revivedEvents, 'REVIVED').length, 1);
  assert.equal(engine.safetyNetSnapshot.charges, 0);
});

test('Step 4 · 护网快照是缓存对象（每帧零分配）', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 3 }, 'net-cache') });
  const first = engine.safetyNetSnapshot;
  const second = engine.safetyNetSnapshot;
  assert.equal(first, second, '快照应为同一个缓存实例');
  assert.equal(first.enabled, true);
  assert.equal(first.maxCharges, 3);
  assert.equal(first.y, SAFETY_NET_Y);
  assert.equal(first.charges, 3);
});

test('Step 4 · 护网重开后充能复位', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 2 }, 'net-reset') });
  engine.releaseBall();
  spawnFallingBall(engine, 100, 1100, 300);
  stepUntil(engine, 'NET_SAVED');
  assert.equal(engine.safetyNetSnapshot.charges, 1);

  engine.restart();
  assert.equal(engine.safetyNetSnapshot.charges, 2, '重开后充能回到初始值');
  assert.equal(engine.safetyNetSnapshot.enabled, true);
});

test('Step 4 · 护网开启时挡板下沿与死亡线之间的空间未被占用', () => {
  const engine = new GameEngine({ level: levelWithMechanics({ safetyNet: 1 }, 'net-geom') });
  const paddleBottom = engine.paddle.y + PADDLE_HEIGHT * 0.5;
  assert.ok(SAFETY_NET_Y > paddleBottom, '护网必须在挡板下方');
  assert.ok(SAFETY_NET_Y < DEATH_LINE_Y, '护网必须在死亡线上方');
});
