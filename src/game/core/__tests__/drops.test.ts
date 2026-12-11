/**
 * 局内掉落道具系统（奖励 / 惩罚）单测。
 *
 * 覆盖：
 *   - 掉落管线：概率 / 冷却 / 池上限 / 接取 / 漏接；
 *   - 叠加规则：同类刷新时长并 +1 层（封顶）、异类独立计时、到期失效；
 *   - 引擎派生：挡板宽度、球速、球半径、伤害倍率、反向控制、打滑、护网、爆裂球、穿透力场。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BALL_RADIUS,
  BASE_BALL_SPEED,
  DROP_HALF_SIZE,
  DROP_PADDLE_SHORT_PER_STACK,
  DROP_PADDLE_WIDE_PER_STACK,
  FIXED_DT,
  MAX_ACTIVE_DROPS,
  PADDLE_HEIGHT,
  PADDLE_WIDTH,
  PADDLE_Y,
  WALL_LEFT,
  WALL_RIGHT,
} from '../constants.js';
import { DROP_CATALOG, DropSystem, findDrop } from '../DropSystem.js';
import { GameEngine } from '../GameEngine.js';
import { makeNormalCell } from '../BrickGrid.js';
import type { DropId, DropKind, GameEvent, Paddle } from '../types.js';
import { levelWith } from './testkit.js';

/* ------------------------------------------------------------------ */
/* 夹具                                                                */
/* ------------------------------------------------------------------ */

function makePaddle(overrides?: Partial<Paddle>): Paddle {
  return {
    x: (WALL_LEFT + WALL_RIGHT) * 0.5,
    y: PADDLE_Y,
    width: PADDLE_WIDTH,
    height: PADDLE_HEIGHT,
    targetX: (WALL_LEFT + WALL_RIGHT) * 0.5,
    ...overrides,
  };
}

interface Harness {
  readonly drops: DropSystem;
  readonly events: GameEvent[];
  readonly instants: DropId[];
}

function makeDrops(
  config:
    | { chance: number; penaltyRatio: number; cooldownSec?: number; maxIdleSec?: number }
    | undefined,
  rng: () => number,
): Harness {
  const events: GameEvent[] = [];
  const instants: DropId[] = [];
  const drops = new DropSystem(config, rng, {
    emit: (event) => events.push(event),
    applyInstant: (drop) => instants.push(drop),
  });
  return { drops, events, instants };
}

/** 把胶囊直接放到挡板正上方并推进一帧，使其被接住。 */
function catchNext(harness: Harness, paddle: Paddle): void {
  harness.drops.update(FIXED_DT, paddle);
}

function buildEngineWithDrops(
  drops: { chance: number; penaltyRatio: number; cooldownSec?: number },
  rng: () => number = () => 0.5,
): GameEngine {
  const level = levelWith(
    [
      [10, 10, makeNormalCell(1, 0)],
      [11, 10, makeNormalCell(1, 0)],
      [12, 10, makeNormalCell(1, 0)],
      [13, 10, makeNormalCell(1, 0)],
    ],
    'drops-level',
  );
  level.mechanics = { drops };
  return new GameEngine({ level, rng });
}

/** 直接操作内部掉落系统（测试专用，避免依赖随机飞行）。 */
function dropsOf(engine: GameEngine): DropSystem {
  return (engine as unknown as { drops: DropSystem }).drops;
}

/** 接住一个指定道具：把胶囊放到挡板正上方再推进一帧。 */
function catchDrop(engine: GameEngine, id: DropId): void {
  const drops = dropsOf(engine);
  assert.ok(drops.forceSpawn(engine.paddle.x, engine.paddle.y - 4, findDrop(id)!.kind));
  const capsule = drops.state.capsules[0]!;
  capsule.drop = id;
  drops.update(FIXED_DT, engine.paddle);
}

/* ------------------------------------------------------------------ */
/* 目录                                                                */
/* ------------------------------------------------------------------ */

test('drops：目录包含奖励与惩罚两类，且每个道具都有名字与描述', () => {
  const rewards = DROP_CATALOG.filter((d) => d.kind === 'REWARD');
  const penalties = DROP_CATALOG.filter((d) => d.kind === 'PENALTY');
  assert.ok(rewards.length >= 10, `奖励数量应 ≥ 10，实际 ${rewards.length}`);
  assert.ok(penalties.length >= 6, `惩罚数量应 ≥ 6，实际 ${penalties.length}`);
  for (const def of DROP_CATALOG) {
    assert.ok(def.name.length > 0);
    assert.ok(def.description.length > 0);
    assert.ok(def.weight > 0);
    assert.ok(def.maxStacks >= 1);
    assert.ok(findDrop(def.id)?.id === def.id);
  }
});

/* ------------------------------------------------------------------ */
/* 掉落管线                                                            */
/* ------------------------------------------------------------------ */

test('drops：未配置掉落时，击碎砖块不产生任何胶囊', () => {
  const harness = makeDrops(undefined, () => 0);
  harness.drops.notifyBrickDestroyed(100, 100);
  assert.equal(harness.drops.state.activeCapsuleCount, 0);
  assert.equal(harness.drops.enabled, false);
  assert.equal(harness.events.length, 0);
});

test('drops：概率为 1 时每次击碎都掉，冷却期内不重复掉', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0, cooldownSec: 0.5 }, () => 0);
  harness.drops.notifyBrickDestroyed(100, 100);
  harness.drops.notifyBrickDestroyed(120, 100);
  assert.equal(harness.drops.state.activeCapsuleCount, 1, '冷却期内不应再掉');

  // 推进 0.6 秒让冷却走完（胶囊同时下落到挡板下方之外，测试只看冷却）。
  const paddle = makePaddle({ x: 0 });
  for (let i = 0; i < 40; i++) harness.drops.update(FIXED_DT, paddle);
  harness.drops.notifyBrickDestroyed(140, 100);
  assert.equal(harness.drops.state.activeCapsuleCount, 2, '冷却结束后应再掉一个（原胶囊仍在下落）');
});

test('drops：久未掉落保底 —— 概率为 0 时，超过 maxIdleSec 后的下一次击碎必掉', () => {
  const harness = makeDrops({ chance: 0.0001, penaltyRatio: 0, maxIdleSec: 2 }, () => 0.9);
  const paddle = makePaddle({ x: 0 });

  // 开局未达保底：概率几乎为 0，不掉。
  harness.drops.notifyBrickDestroyed(100, 100);
  assert.equal(harness.drops.state.activeCapsuleCount, 0);

  // 推进 2.5 秒（胶囊不会落到挡板：挡板在 x=0，胶囊在 x=100）。
  for (let i = 0; i < 150; i++) harness.drops.update(FIXED_DT, paddle);
  harness.drops.notifyBrickDestroyed(100, 100);
  assert.equal(harness.drops.state.activeCapsuleCount, 1, '超过保底间隔后应必掉');

  // 立刻再击碎：不应连掉（保底计时已重置）。
  harness.drops.notifyBrickDestroyed(120, 100);
  assert.equal(harness.drops.state.activeCapsuleCount, 1);
});

test('drops：同屏胶囊数不超过池上限', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0, cooldownSec: 0 }, () => 0);
  for (let i = 0; i < MAX_ACTIVE_DROPS + 10; i++) {
    harness.drops.forceSpawn(100 + i, 200, 'REWARD');
  }
  assert.equal(harness.drops.state.activeCapsuleCount, MAX_ACTIVE_DROPS);
});

test('drops：胶囊落到挡板上被接住 → 效果生效并派发 DROP_CAUGHT', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0 }, () => 0);
  harness.drops.forceSpawn(360, PADDLE_Y - PADDLE_HEIGHT * 0.5 - DROP_HALF_SIZE + 2, 'REWARD');
  const paddle = makePaddle({ x: 360 });
  catchNext(harness, paddle);

  const caught = harness.events.filter((e) => e.type === 'DROP_CAUGHT');
  assert.equal(caught.length, 1);
  assert.equal(harness.drops.state.activeCapsuleCount, 0);
  assert.equal(harness.drops.state.activeEffectCount, 1);
});

test('drops：没接住的胶囊掉出底线 → DROP_MISSED 且不生效', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0 }, () => 0);
  harness.drops.forceSpawn(100, PADDLE_Y - 40, 'REWARD');
  const paddle = makePaddle({ x: 600 }); // 挡板在另一侧
  for (let i = 0; i < 120; i++) harness.drops.update(FIXED_DT, paddle);

  assert.equal(harness.events.filter((e) => e.type === 'DROP_MISSED').length, 1);
  assert.equal(harness.drops.state.activeCapsuleCount, 0);
  assert.equal(harness.drops.state.activeEffectCount, 0);
});

test('drops：penaltyRatio = 1 时只掉惩罚，= 0 时只掉奖励', () => {
  const onlyPenalty = makeDrops({ chance: 1, penaltyRatio: 1 }, () => 0.3);
  for (let i = 0; i < 20; i++) {
    onlyPenalty.drops.notifyBrickDestroyed(100, 100);
    onlyPenalty.drops.update(FIXED_DT, makePaddle({ x: 0 }));
  }
  const kinds = new Set(
    onlyPenalty.events
      .filter((e) => e.type === 'DROP_SPAWNED')
      .map((e) => (e.type === 'DROP_SPAWNED' ? e.kind : 'REWARD')),
  );
  assert.deepEqual([...kinds], ['PENALTY']);

  const onlyReward = makeDrops({ chance: 1, penaltyRatio: 0 }, () => 0.3);
  for (let i = 0; i < 20; i++) {
    onlyReward.drops.notifyBrickDestroyed(100, 100);
    onlyReward.drops.update(FIXED_DT, makePaddle({ x: 0 }));
  }
  const rewardKinds = new Set(
    onlyReward.events
      .filter((e) => e.type === 'DROP_SPAWNED')
      .map((e) => (e.type === 'DROP_SPAWNED' ? e.kind : 'PENALTY')),
  );
  assert.deepEqual([...rewardKinds], ['REWARD']);
});

/* ------------------------------------------------------------------ */
/* 叠加与计时                                                          */
/* ------------------------------------------------------------------ */

test('drops：同类接住刷新时长并 +1 层，封顶 maxStacks', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0 }, () => 0);
  const paddle = makePaddle({ x: 360 });
  const def = findDrop('PADDLE_WIDE')!;

  for (let i = 0; i < 5; i++) {
    harness.drops.forceSpawn(360, PADDLE_Y - PADDLE_HEIGHT * 0.5 - DROP_HALF_SIZE + 2, 'REWARD');
    harness.drops.update(FIXED_DT, paddle);
  }
  assert.equal(harness.drops.stacksOf('PADDLE_WIDE'), def.maxStacks, '层数应封顶');

  // 消耗一部分时长后再接一个：时长应被刷新回满。
  for (let i = 0; i < 60; i++) harness.drops.update(FIXED_DT, makePaddle({ x: 0 }));
  const before = harness.drops.state.effects.find((e) => e.id === 'PADDLE_WIDE')!.remainingSec;
  assert.ok(before < def.durationSec);

  harness.drops.forceSpawn(360, PADDLE_Y - PADDLE_HEIGHT * 0.5 - DROP_HALF_SIZE + 2, 'REWARD');
  harness.drops.update(FIXED_DT, paddle);
  const after = harness.drops.state.effects.find((e) => e.id === 'PADDLE_WIDE')!.remainingSec;
  assert.ok(after > def.durationSec - 0.1, `同类接住应把时长刷新回满：${after}`);
});

test('drops：不同类各自独立计时，到期后层数归零并派发 DROP_EXPIRED', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0 }, () => 0);
  const paddle = makePaddle({ x: 360 });
  const y = PADDLE_Y - PADDLE_HEIGHT * 0.5 - DROP_HALF_SIZE + 2;

  harness.drops.forceSpawn(360, y, 'REWARD');
  harness.drops.update(FIXED_DT, paddle);
  const first = harness.drops.state.effects.find((e) => e.stacks > 0)!.id;

  // 换一种道具（用另一个类别强制生成，再手动改 id 以便确定性）。
  harness.drops.forceSpawn(360, y, 'PENALTY');
  const capsule = harness.drops.state.capsules[harness.drops.state.activeCapsuleCount - 1]!;
  capsule.drop = 'BALL_FAST';
  harness.drops.update(FIXED_DT, paddle);

  assert.equal(harness.drops.state.activeEffectCount, 2, '两个效果应同时生效');
  assert.equal(harness.drops.stacksOf(first), 1);
  assert.equal(harness.drops.stacksOf('BALL_FAST'), 1);

  // 走完最长时长：全部到期。
  for (let i = 0; i < 60 * 15; i++) harness.drops.update(FIXED_DT, makePaddle({ x: 0 }));
  assert.equal(harness.drops.state.activeEffectCount, 0);
  assert.equal(harness.drops.stacksOf(first), 0);
  assert.equal(harness.drops.stacksOf('BALL_FAST'), 0);
  assert.ok(harness.events.some((e) => e.type === 'DROP_EXPIRED'));
});

test('drops：瞬发道具不占效果槽，接住即回调结算', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0 }, () => 0);
  const paddle = makePaddle({ x: 360 });
  harness.drops.forceSpawn(360, PADDLE_Y - PADDLE_HEIGHT * 0.5 - DROP_HALF_SIZE + 2, 'REWARD');
  const capsule = harness.drops.state.capsules[0]!;
  capsule.drop = 'MULTI_LAUNCH';
  harness.drops.update(FIXED_DT, paddle);

  assert.deepEqual(harness.instants, ['MULTI_LAUNCH']);
  assert.equal(harness.drops.state.activeEffectCount, 0);
});

test('drops：reset 清空胶囊与全部效果', () => {
  const harness = makeDrops({ chance: 1, penaltyRatio: 0 }, () => 0);
  const paddle = makePaddle({ x: 360 });
  harness.drops.forceSpawn(360, PADDLE_Y - PADDLE_HEIGHT * 0.5 - DROP_HALF_SIZE + 2, 'REWARD');
  harness.drops.update(FIXED_DT, paddle);
  harness.drops.forceSpawn(100, 100, 'REWARD');
  assert.equal(harness.drops.state.activeEffectCount, 1);

  harness.drops.reset();
  assert.equal(harness.drops.state.activeEffectCount, 0);
  assert.equal(harness.drops.state.activeCapsuleCount, 0);
  assert.equal(harness.drops.stacksOf('PADDLE_WIDE'), 0);
});

/* ------------------------------------------------------------------ */
/* 引擎派生效果                                                        */
/* ------------------------------------------------------------------ */

test('engine：护板加宽 / 变短按层数改变挡板宽度', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  catchDrop(engine, 'PADDLE_WIDE');
  engine.update(FIXED_DT);
  assert.equal(engine.paddle.width, PADDLE_WIDTH + DROP_PADDLE_WIDE_PER_STACK);

  catchDrop(engine, 'PADDLE_SHORT');
  engine.update(FIXED_DT);
  assert.equal(
    engine.paddle.width,
    PADDLE_WIDTH + DROP_PADDLE_WIDE_PER_STACK - DROP_PADDLE_SHORT_PER_STACK,
  );
});

test('engine：加速 / 减速按比例缩放场上球速，新球取当前倍率', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  engine.releaseBall();
  const ball = engine.physics.balls.find((b) => b.active)!;
  const before = Math.hypot(ball.vx, ball.vy);
  assert.ok(Math.abs(before - BASE_BALL_SPEED) < 1);

  catchDrop(engine, 'BALL_FAST');
  engine.update(FIXED_DT);
  const after = Math.hypot(ball.vx, ball.vy);
  assert.ok(after > before * 1.2, `加速后球速应提升：${before} → ${after}`);

  const spawned = engine.physics.spawnBall(360, 600, 0, -BASE_BALL_SPEED)!;
  const spawnedSpeed = Math.hypot(spawned.vx, spawned.vy);
  assert.ok(spawnedSpeed > BASE_BALL_SPEED * 1.2, '新球也应按当前倍率生成');
});

test('engine：巨型球 / 微型球改变球半径', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  engine.releaseBall();
  catchDrop(engine, 'BIG_BALL');
  engine.update(FIXED_DT);
  const ball = engine.physics.balls.find((b) => b.active)!;
  assert.ok(ball.radius > BALL_RADIUS * 1.2);
  assert.ok(engine.currentBallRadius > BALL_RADIUS);
});

test('engine：伤害道具提高全局伤害倍率，同类叠层 +1', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  assert.equal(engine.damageMultiplier(), 1);
  catchDrop(engine, 'DAMAGE_X2');
  assert.equal(engine.damageMultiplier(), 2);
  catchDrop(engine, 'DAMAGE_X2');
  assert.equal(engine.damageMultiplier(), 3, '同类第 2 层应 +1');
  catchDrop(engine, 'DAMAGE_X5');
  assert.equal(engine.damageMultiplier(), 5, '多种伤害道具取最强');
});

test('engine：反向控制镜像挡板目标位置', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  const center = (WALL_LEFT + WALL_RIGHT) * 0.5;
  engine.setPaddleTargetX(center + 100);
  assert.equal(engine.paddle.targetX, center + 100);

  catchDrop(engine, 'REVERSE_CONTROL');
  engine.setPaddleTargetX(center + 100);
  assert.equal(engine.paddle.targetX, center - 100, '应关于中线镜像');
});

test('engine：打滑降低挡板跟随速度', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  engine.setPaddleTargetX(engine.paddle.x + 300);
  engine.update(FIXED_DT);
  const normalStep = Math.abs(engine.paddle.x - (WALL_LEFT + WALL_RIGHT) * 0.5);

  const engine2 = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  catchDrop(engine2, 'PADDLE_SLIPPERY');
  engine2.setPaddleTargetX(engine2.paddle.x + 300);
  engine2.update(FIXED_DT);
  const slipStep = Math.abs(engine2.paddle.x - (WALL_LEFT + WALL_RIGHT) * 0.5);

  assert.ok(slipStep < normalStep, `打滑后单帧位移应更小：${normalStep} → ${slipStep}`);
});

test('engine：能量护网掉落物给护网充能，漏球被弹回', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  assert.equal(engine.safetyNetSnapshot.charges, 0);
  catchDrop(engine, 'SAFETY_NET');
  assert.equal(engine.safetyNetSnapshot.charges, 1);
  assert.equal(engine.safetyNetActive(), true);
});

test('engine：爆裂球击碎砖块时波及周围 3×3', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  catchDrop(engine, 'FIREBALL');
  assert.ok(engine.dropSnapshot.effects.some((e) => e.id === 'FIREBALL' && e.stacks === 1));

  const before = engine.remainingBreakable;
  // onBrickDestroyed 只触发回调（不扣血），爆裂球应把左右相邻砖各打掉 1 血。
  engine.onBrickDestroyed(11, 10);
  assert.ok(
    engine.remainingBreakable <= before - 2,
    `爆裂球应波及相邻砖：${before} → ${engine.remainingBreakable}`,
  );
});

test('engine：穿透力场让击碎砖块给场上球加穿透', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  engine.releaseBall();
  catchDrop(engine, 'PIERCE');
  const ball = engine.physics.balls.find((b) => b.active)!;
  const before = ball.pierceCount;
  engine.onBrickDestroyed(10, 10);
  assert.equal(ball.pierceCount, before + 1);
});

test('engine：瞬发掉落「连发」立即从挡板补发一波球', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  engine.releaseBall();
  const before = engine.activeBallCount;
  catchDrop(engine, 'MULTI_LAUNCH');
  assert.ok(engine.activeBallCount > before, '连发应增加球数');
});

test('engine：未开启掉落时行为与改动前一致（不掉落、不改挡板宽度）', () => {
  const level = levelWith([[10, 10, makeNormalCell(1, 0)]], 'no-drops');
  const engine = new GameEngine({ level, rng: () => 0 });
  engine.onBrickDestroyed(10, 10);
  assert.equal(engine.dropSnapshot.activeCapsuleCount, 0);
  engine.update(FIXED_DT);
  assert.equal(engine.paddle.width, PADDLE_WIDTH);
  assert.equal(engine.damageMultiplier(), 1);
});

test('engine：重开本关会清空胶囊与全部效果', () => {
  const engine = buildEngineWithDrops({ chance: 1, penaltyRatio: 0 });
  catchDrop(engine, 'PADDLE_WIDE');
  assert.equal(engine.dropSnapshot.activeEffectCount, 1);
  engine.restart();
  assert.equal(engine.dropSnapshot.activeEffectCount, 0);
  assert.equal(engine.dropSnapshot.activeCapsuleCount, 0);
  engine.update(FIXED_DT);
  assert.equal(engine.paddle.width, PADDLE_WIDTH);
});

test('engine：核心砖在掉落开启时必掉一个奖励胶囊', () => {
  const level = levelWith([[10, 10, { role: 'CORE', hp: 1, maxHp: 1, colorIndex: 0 }]], 'core-drops');
  level.mechanics = { drops: { chance: 0.0001, penaltyRatio: 0 } };
  const engine = new GameEngine({ level, rng: () => 0.5 });
  engine.onSpecialBrickDestroyed('CORE', 10, 10, 200, 200, 0, -1);
  const spawned = engine.drainEvents().filter((e) => e.type === 'DROP_SPAWNED');
  assert.equal(spawned.length, 1);
  const kind: DropKind = spawned[0]?.type === 'DROP_SPAWNED' ? spawned[0].kind : 'PENALTY';
  assert.equal(kind, 'REWARD');
});
