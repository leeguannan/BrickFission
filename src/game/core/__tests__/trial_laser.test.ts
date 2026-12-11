/**
 * 裂变试炼（Step 4）— 激光挡板 单测
 *
 * 覆盖：
 *   - 默认关闭（未配置 `mechanics.laserEvery` 的关卡 100% 不发射、砖块不掉血）；
 *   - 开启后的正常路径（累计接球到阈值 → 发射 → 光束下的砖掉血）；
 *   - 边界：光束正下方是钢墙 → 不掉血；挡板贴墙时激光仍合法；
 *   - 激光不增加连击、不增加 Fever 能量；
 *   - 重开后计数复位。
 *
 * 纯 TypeScript：不含任何宿主环境 API。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { FIXED_DT, PADDLE_HEIGHT, PADDLE_WIDTH, WALL_LEFT, WALL_RIGHT } from '../constants.js';
import { GameEngine } from '../GameEngine.js';
import { makeEmptyCell, makeNormalCell, makeSteelCell } from '../BrickGrid.js';
import type { BrickCell, GameEvent, LevelRuntimeConfig } from '../types.js';
import { TEST_COLS, TEST_ROWS } from './testkit.js';

/* ------------------------------------------------------------------ */
/* 夹具                                                                */
/* ------------------------------------------------------------------ */

/** 构造带 mechanics 的测试关卡。 */
function levelWithMechanics(
  specs: Array<[col: number, row: number, cell: BrickCell]>,
  mechanics: LevelRuntimeConfig['mechanics'],
  id = 'trial-laser',
): LevelRuntimeConfig {
  const cells: BrickCell[] = new Array<BrickCell>(TEST_COLS * TEST_ROWS);
  for (let i = 0; i < cells.length; i++) cells[i] = makeEmptyCell();
  for (const [col, row, cell] of specs) {
    cells[row * TEST_COLS + col] = cell;
  }
  return { id, cols: TEST_COLS, rows: TEST_ROWS, cells, mechanics };
}

/**
 * 垫一批「不会被测试球碰到」的砖。
 *
 * 目的：把关卡挡在「残局软追踪」的触发区间之外。
 * 引擎在「剩余可破坏砖 ≤ 12 块」且「连续 5 秒没打碎砖」时会启动软追踪，
 * 把球强制导向最近的剩余砖 —— 那会让测试球的往返路径不再确定。
 *
 * 垫砖放在顶排（第 2~3 行）、列 26~40：
 *   - 既不在测试球的球道（第 20~21 列）上，也不在两束激光的列上；
 *   - 位置高于所有被测砖，激光自下而上扫描时先命中的仍是被测砖。
 */
function decoyBricks(): Array<[number, number, BrickCell]> {
  const specs: Array<[number, number, BrickCell]> = [];
  for (let i = 0; i < 30; i += 1) {
    const col = 26 + (i % 15);
    const row = 2 + Math.floor(i / 15);
    specs.push([col, row, makeNormalCell(3, 0)]);
  }
  return specs;
}

/** 默认挡板中心 X（引擎构造时的初始位置）。 */
const PADDLE_X = (WALL_LEFT + WALL_RIGHT) * 0.5;
/** 默认挡板下两束激光的 X（= 挡板中心 ± 挡板宽 × 0.25）。 */
const LEFT_BEAM_X = PADDLE_X - PADDLE_WIDTH * 0.25;
const RIGHT_BEAM_X = PADDLE_X + PADDLE_WIDTH * 0.25;
/** 默认挡板下左光束命中的列（网格 cellSize = 16、originX = 24）。 */
const LEFT_BEAM_COL = 19;
/** 默认挡板下右光束命中的列。 */
const RIGHT_BEAM_COL = 22;
/** 被测砖所在行（远离挡板，保证测试球上下往返时不会误伤）。 */
const BRICK_ROW = 30;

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

/**
 * 推进引擎，直到累计到 `targetHits` 次挡板碰撞（或达到帧数上限）。
 *
 * 球以瞄准角 0 垂直上抛 → 撞顶墙后垂直落回挡板，往返路径完全确定，
 * 因此接球次数可复现。
 */
function drivePaddleHits(engine: GameEngine, targetHits: number, maxFrames = 2400): GameEvent[] {
  const events: GameEvent[] = [];
  let hits = 0;
  for (let i = 0; i < maxFrames; i++) {
    const drained = step(engine);
    for (const event of drained) {
      events.push(event);
      if (event.type === 'PADDLE_HIT') hits += 1;
    }
    if (hits >= targetHits) break;
  }
  return events;
}

/* ------------------------------------------------------------------ */
/* 默认关闭                                                            */
/* ------------------------------------------------------------------ */

test('Step 4 · 激光默认关闭：未配置 laserEvery 的关卡不发射、砖块不掉血', () => {
  const engine = new GameEngine({
    level: levelWithMechanics(
      [...decoyBricks(), [LEFT_BEAM_COL, BRICK_ROW, makeNormalCell(2, 0)]],
      undefined,
      'laser-off',
    ),
  });
  assert.equal(engine.laserSnapshot.enabled, false);
  assert.equal(engine.laserSnapshot.every, 0);
  assert.equal(engine.laserSnapshot.charge, 0);
  assert.equal(engine.laserSnapshot.shots, 0);

  engine.releaseBall();
  const events = drivePaddleHits(engine, 3);

  assert.equal(eventsOfType(events, 'LASER_FIRED').length, 0, '未开启时不应有 LASER_FIRED');
  const brick = engine.grid.at(LEFT_BEAM_COL, BRICK_ROW);
  assert.equal(brick?.hp, 2, '未开启时砖块血量不应变化');
  assert.equal(engine.laserSnapshot.shots, 0);
});

/* ------------------------------------------------------------------ */
/* 正常路径                                                            */
/* ------------------------------------------------------------------ */

test('Step 4 · 激光开启：累计接球到阈值后发射双束激光并打穿砖块', () => {
  const engine = new GameEngine({
    level: levelWithMechanics(
      [
        ...decoyBricks(),
        [LEFT_BEAM_COL, BRICK_ROW, makeNormalCell(2, 0)],
        [RIGHT_BEAM_COL, BRICK_ROW, makeNormalCell(2, 0)],
      ],
      { laserEvery: 2, laserDamage: 1 },
    ),
  });
  assert.equal(engine.laserSnapshot.enabled, true);
  assert.equal(engine.laserSnapshot.every, 2);
  assert.equal(engine.laserSnapshot.damage, 1);

  engine.releaseBall();
  const events = drivePaddleHits(engine, 2);
  const fired = eventsOfType(events, 'LASER_FIRED');

  assert.equal(fired.length, 1, '第 2 次接球应触发一次激光');
  const shot = fired[0]!;
  assert.equal(shot.x, PADDLE_X);
  assert.equal(shot.y, 1090 - PADDLE_HEIGHT * 0.5);
  assert.equal(shot.leftX, LEFT_BEAM_X);
  assert.equal(shot.rightX, RIGHT_BEAM_X);
  assert.equal(shot.hitCount, 2, '两束各打中一块砖');

  // 两块砖各掉 1 血（2 血 → 1 血）。
  assert.equal(engine.grid.at(LEFT_BEAM_COL, BRICK_ROW)?.hp, 1);
  assert.equal(engine.grid.at(RIGHT_BEAM_COL, BRICK_ROW)?.hp, 1);

  // 光束终点 = 命中砖的底边。
  const rect = engine.grid.cellRect(LEFT_BEAM_COL, BRICK_ROW);
  assert.equal(shot.leftTopY, rect.y + rect.height);
  assert.equal(shot.rightTopY, rect.y + rect.height);

  // 计数复位、发射次数 +1。
  assert.equal(engine.laserSnapshot.shots, 1);
  assert.equal(engine.laserSnapshot.charge, 0);
});

test('Step 4 · 激光计数：每接球 +1，累计到 every 才发射并清零', () => {
  const engine = new GameEngine({
    level: levelWithMechanics(
      [...decoyBricks(), [LEFT_BEAM_COL, BRICK_ROW, makeNormalCell(5, 0)]],
      { laserEvery: 3 },
    ),
  });
  engine.releaseBall();

  const charges: number[] = [];
  const laserCounts: number[] = [];
  let hits = 0;
  let laserFired = 0;
  for (let i = 0; i < 2400 && hits < 3; i += 1) {
    const events = step(engine);
    let laserThisFrame = 0;
    let paddleThisFrame = 0;
    for (const event of events) {
      if (event.type === 'LASER_FIRED') laserThisFrame += 1;
      if (event.type === 'PADDLE_HIT') paddleThisFrame += 1;
    }
    // 激光在同一次接球的同一帧内发射（PADDLE_HIT 之后紧跟 LASER_FIRED），
    // 因此先统计整帧事件再记录接球时刻的状态。
    laserFired += laserThisFrame;
    if (paddleThisFrame === 0) continue;
    hits += 1;
    charges.push(engine.laserSnapshot.charge);
    laserCounts.push(laserFired);
  }

  assert.equal(hits, 3, '应完成 3 次接球');
  assert.deepEqual(charges, [1, 2, 0], '前两次累计计数，第三次发射后清零');
  assert.deepEqual(laserCounts, [0, 0, 1], '第 3 次接球才发射');
  assert.equal(engine.grid.at(LEFT_BEAM_COL, BRICK_ROW)?.hp, 4);
});

test('Step 4 · 激光伤害走现有扣血管线：炸弹被激光打碎会引爆', () => {
  const bomb: BrickCell = { role: 'BOMB', hp: 1, maxHp: 1, colorIndex: 0 };
  const engine = new GameEngine({
    level: levelWithMechanics(
      [
        ...decoyBricks(),
        [LEFT_BEAM_COL, BRICK_ROW, bomb],
        [LEFT_BEAM_COL, BRICK_ROW - 1, makeNormalCell(2, 0)],
      ],
      { laserEvery: 1 },
    ),
  });
  engine.releaseBall();
  const events = drivePaddleHits(engine, 1);

  assert.equal(eventsOfType(events, 'BOMB_EXPLODED').length, 1, '炸弹砖应被激光引爆');
  assert.equal(eventsOfType(events, 'LASER_FIRED').length, 1);
  assert.equal(engine.grid.at(LEFT_BEAM_COL, BRICK_ROW)?.role, 'EMPTY');
});

/* ------------------------------------------------------------------ */
/* 边界                                                                */
/* ------------------------------------------------------------------ */

test('Step 4 · 激光边界：光束正下方是钢墙 → 不掉血、光束停在钢墙底边', () => {
  const steel = makeSteelCell(7);
  const engine = new GameEngine({
    level: levelWithMechanics(
      [
        ...decoyBricks(),
        [LEFT_BEAM_COL, BRICK_ROW, steel],
        [RIGHT_BEAM_COL, BRICK_ROW, makeNormalCell(2, 0)],
      ],
      { laserEvery: 1 },
    ),
  });
  engine.releaseBall();
  const events = drivePaddleHits(engine, 1);
  const fired = eventsOfType(events, 'LASER_FIRED');

  assert.equal(fired.length, 1);
  const shot = fired[0]!;
  const steelRect = engine.grid.cellRect(LEFT_BEAM_COL, BRICK_ROW);
  assert.equal(shot.leftTopY, steelRect.y + steelRect.height, '光束应停在钢墙底边');
  assert.equal(shot.hitCount, 1, '只有右束造成伤害');
  assert.equal(engine.grid.at(LEFT_BEAM_COL, BRICK_ROW)?.hp, steel.maxHp, '钢墙不掉血');
  assert.equal(engine.grid.at(RIGHT_BEAM_COL, BRICK_ROW)?.hp, 1);
});

test('Step 4 · 激光边界：挡板贴左墙时激光仍然合法', () => {
  const engine = new GameEngine({
    level: levelWithMechanics(
      [...decoyBricks(), [1, BRICK_ROW, makeNormalCell(2, 0)]],
      { laserEvery: 1 },
    ),
  });
  // 挡板贴到左墙（引擎会把 targetX 夹在墙内）。
  const halfWidth = PADDLE_WIDTH * 0.5;
  engine.setPaddleTargetX(WALL_LEFT + halfWidth);
  for (let i = 0; i < 60; i++) engine.update(FIXED_DT);
  assert.equal(engine.paddle.x, WALL_LEFT + halfWidth);

  engine.releaseBall();
  const events = drivePaddleHits(engine, 1);
  const fired = eventsOfType(events, 'LASER_FIRED');

  assert.equal(fired.length, 1, '贴墙时激光照常发射');
  const shot = fired[0]!;
  assert.ok(shot.leftX >= WALL_LEFT && shot.leftX <= WALL_RIGHT, '左光束 X 必须落在墙内');
  assert.ok(shot.rightX >= WALL_LEFT && shot.rightX <= WALL_RIGHT, '右光束 X 必须落在墙内');
  assert.equal(shot.leftX, engine.paddle.x - PADDLE_WIDTH * 0.25);
  assert.equal(engine.grid.at(1, BRICK_ROW)?.hp, 1, '贴墙时左光束仍能打中砖块');
});

test('Step 4 · 激光不增加连击，也不增加 Fever 能量', () => {
  const engine = new GameEngine({
    level: levelWithMechanics(
      [...decoyBricks(), [LEFT_BEAM_COL, BRICK_ROW, makeNormalCell(1, 0)]],
      { laserEvery: 1 },
    ),
  });
  engine.releaseBall();
  const beforeCombo = engine.combo;
  const beforeFever = engine.feverSnapshot.energy;

  const events = drivePaddleHits(engine, 1);
  assert.equal(eventsOfType(events, 'LASER_FIRED').length, 1);
  // 激光把 1 血砖打碎了（若走球体伤害管线，连击会 +1）。
  assert.equal(engine.grid.at(LEFT_BEAM_COL, BRICK_ROW)?.role, 'EMPTY');
  assert.equal(engine.combo, beforeCombo, '激光伤害不应增加连击');
  assert.equal(engine.feverSnapshot.energy, beforeFever, '激光伤害不应增加 Fever 能量');
});

test('Step 4 · 激光伤害会被 Boss 护盾吸收（尊重既有护盾逻辑）', () => {
  const boss: BrickCell = { role: 'NORMAL', hp: 12, maxHp: 12, colorIndex: 2 };
  boss.dropTag = 'boss_core';
  const engine = new GameEngine({
    level: levelWithMechanics(
      [...decoyBricks(), [LEFT_BEAM_COL, BRICK_ROW, boss]],
      { laserEvery: 1, laserDamage: 1, bossMode: true },
    ),
  });
  engine.releaseBall();
  drivePaddleHits(engine, 1);
  const bossCell = engine.grid.at(LEFT_BEAM_COL, BRICK_ROW);
  // 护盾吸收 ceil(1 × 0.5) = 1 点伤害 → 本体不掉血。
  assert.equal(bossCell?.hp, 12, '护盾存续时激光伤害被护盾吸收');
  assert.equal(engine.bossSnapshot.shieldHp, engine.bossSnapshot.shieldMaxHp - 1);
});

/* ------------------------------------------------------------------ */
/* 复位                                                                */
/* ------------------------------------------------------------------ */

test('Step 4 · 重开后激光计数与发射次数复位', () => {
  const engine = new GameEngine({
    level: levelWithMechanics(
      [...decoyBricks(), [LEFT_BEAM_COL, BRICK_ROW, makeNormalCell(5, 0)]],
      { laserEvery: 1 },
    ),
  });
  engine.releaseBall();
  drivePaddleHits(engine, 1);
  assert.equal(engine.laserSnapshot.shots, 1);

  engine.restart();
  assert.equal(engine.laserSnapshot.shots, 0);
  assert.equal(engine.laserSnapshot.charge, 0);
  assert.equal(engine.laserSnapshot.enabled, true);
  assert.equal(engine.grid.at(LEFT_BEAM_COL, BRICK_ROW)?.hp, 5, '重开后砖块恢复满血');
});

test('Step 4 · 激光伤害参数夹到 1~5 的整数', () => {
  const build = (laserDamage: number | undefined): GameEngine =>
    new GameEngine({
      level: levelWithMechanics([...decoyBricks()], { laserEvery: 1, laserDamage }),
    });
  assert.equal(build(undefined).laserSnapshot.damage, 1, '缺省伤害为 1');
  assert.equal(build(0).laserSnapshot.damage, 1, '伤害下限为 1');
  assert.equal(build(99).laserSnapshot.damage, 5, '伤害上限为 5');
  assert.equal(build(2.6).laserSnapshot.damage, 3, '伤害取整');
});

test('Step 4 · 激光快照是缓存对象（每帧零分配）', () => {
  const engine = new GameEngine({
    level: levelWithMechanics([...decoyBricks()], { laserEvery: 2 }),
  });
  const first = engine.laserSnapshot;
  const second = engine.laserSnapshot;
  assert.equal(first, second, '快照应为同一个缓存实例');
  assert.equal(first.enabled, true);
  assert.equal(first.every, 2);
});

test('Step 4 · 未开启激光时不产生任何额外球（球数守恒）', () => {
  const engine = new GameEngine({
    level: levelWithMechanics(
      [...decoyBricks(), [LEFT_BEAM_COL, BRICK_ROW, makeNormalCell(1, 0)]],
      { laserEvery: 1 },
    ),
  });
  engine.releaseBall();
  assert.equal(engine.activeBallCount, 1);
  drivePaddleHits(engine, 1);
  assert.equal(engine.activeBallCount, 1, '激光本身不生成新球');
});
