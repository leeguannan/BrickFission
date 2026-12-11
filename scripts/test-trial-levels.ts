/**
 * 《碎砖大裂变》— 裂变试炼关卡（Step 4）可通关性机器人（纯 Node 无头）
 *
 * 目的：验证 4 个「裂变试炼」关卡（激光回廊 / 护网深渊 / 再生矩阵 / 裂变终章）
 * **确实可通关**，并给出每关的用时（用于标定三星门槛）。
 *
 * 与 `scripts/test-levels-playthrough.ts`（内置 20 关回归）完全独立：
 *   - 不共用任何状态与参数，只复用 `GameEngine` 与 `BotBrain` 的公开 API；
 *   - 不修改 `scripts/test-levels-playthrough.ts`。
 *
 * 机器人策略（全部走公开 API，不使用任何测试后门）：
 *   - **发球**：瞄准「直线可达且夹角最大」的可破坏砖（`findReachableTarget`），
 *     逐帧按接触点重算出射角（`computePaddleTargetX` 的同一套物理模型）；
 *   - **接球**：球下落时把挡板移到球的预测落点下方接球
 *     （`choosePaddleTarget` + `predictContactX`）；
 *   - **技能**：场上球不足时补蓝标连发，砖区里球够多时放橙标裂变；
 *   - **三选一**：裂变终章开启了轻肉鸽，机器人自动选第一个候选词条；
 *   - **失败**：漏光时走「复活续关」（与游戏内同一通路）继续打。
 *
 * 用法：`npx tsx scripts/test-trial-levels.ts`
 * 环境变量：
 *   BF_TRIAL_MAX_SECONDS  单关虚拟时长上限（默认 900）
 *   BF_TRIAL_MAX_BALLS    在场球数上限（默认 24）
 */
import { GameEngine } from '../src/game/core/GameEngine.js';
import {
  BALL_RADIUS,
  PADDLE_FOLLOW_SPEED,
  PADDLE_MAX_DEFLECT_DEG,
} from '../src/game/core/constants.js';
import {
  choosePaddleTarget,
  collectRemainingBricks,
  findDenseTarget,
  findGapTarget,
  findReachableTarget,
  predictContactX,
} from '../src/game/ai/BotBrain.js';
import type { TargetBrick } from '../src/game/ai/BotBrain.js';
import { STEP4_TRIAL_LEVELS } from '../src/game/levels/step4Levels.js';
import { toRuntimeConfig } from '../src/game/levels/LevelSchema.js';

/** 单关虚拟时长上限（秒）。 */
const MAX_LEVEL_SECONDS = Number(process.env['BF_TRIAL_MAX_SECONDS'] ?? 900);
/** 固定步长（与内核 `FIXED_DT` 一致）。 */
const FRAME_DT = 1 / 60;
/** 在场球数上限。 */
const MAX_BALLS = Number(process.env['BF_TRIAL_MAX_BALLS'] ?? 24);
/** 两次技能释放之间的最小帧数（0.3s）。 */
const SKILL_COOLDOWN_FRAMES = 18;
/** 目标重选间隔（帧）。 */
const RETARGET_FRAMES = 12;

/** mulberry32：确定性伪随机（与 `LevelGenerators` 同实现，便于复现）。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface TrialReport {
  id: string;
  name: string;
  won: boolean;
  lost: boolean;
  seconds: number;
  destroyed: number;
  total: number;
  peakBalls: number;
  laserShots: number;
  netSaves: number;
  regens: number;
  hasNaN: boolean;
}

/** 找出「直线可达」的目标砖；退化时用密集区 / 缝隙 / 任意剩余砖兜底。 */
function selectTarget(engine: GameEngine, originX: number, originY: number): TargetBrick | null {
  const grid = engine.grid;
  return (
    findReachableTarget(grid, originX, originY) ??
    findDenseTarget(grid, originX, originY) ??
    findGapTarget(grid, originX, originY) ??
    collectRemainingBricks(grid)[0] ??
    null
  );
}

function playTrial(index: number): TrialReport {
  const definition = STEP4_TRIAL_LEVELS[index]!;
  const level = toRuntimeConfig(definition);
  const rng = mulberry32(0x5eed1234 + index * 7919);
  const engine = new GameEngine({ level, rng, maxBalls: MAX_BALLS });

  const total = engine.grid.totalBreakable;
  const halfWidth = engine.paddle.width * 0.5;
  const paddleTop = engine.paddle.y - engine.paddle.height * 0.5;

  /** 射线的起点：球真正离开挡板的位置（不是挡板中心）。 */
  const rayOrigin = (): { x: number; y: number } => {
    let imminent: { ball: (typeof engine.physics.balls)[number]; t: number } | null = null;
    for (const ball of engine.physics.balls) {
      if (!ball.active || ball.vy <= 0) continue;
      const t = (paddleTop - ball.radius - ball.y) / ball.vy;
      if (!imminent || t < imminent.t) imminent = { ball, t };
    }
    if (!imminent) {
      const docked = engine.dockedBallPosition;
      return { x: docked.x, y: paddleTop - BALL_RADIUS };
    }
    return { x: predictContactX(imminent.ball, paddleTop), y: paddleTop - BALL_RADIUS };
  };

  /** 最紧迫的下落球（到达挡板顶面最快者）。 */
  const imminentBall = (): { ball: (typeof engine.physics.balls)[number]; t: number; contactX: number } | null => {
    let best: { ball: (typeof engine.physics.balls)[number]; t: number; contactX: number } | null = null;
    for (const ball of engine.physics.balls) {
      if (!ball.active || ball.vy <= 0) continue;
      const t = (paddleTop - ball.radius - ball.y) / ball.vy;
      if (!best || t < best.t) best = { ball, t, contactX: predictContactX(ball, paddleTop) };
    }
    return best;
  };

  /** 砖阵底沿 Y：球心越过这条线即算进入砖区。 */
  const brickZoneBottom = engine.grid.originY + engine.grid.rows * engine.grid.cellSize;
  const ballsInBrickZone = (): number => {
    let n = 0;
    for (const ball of engine.physics.balls) {
      if (ball.active && ball.y < brickZoneBottom) n += 1;
    }
    return n;
  };

  const initialOrigin = rayOrigin();
  let target = selectTarget(engine, initialOrigin.x, initialOrigin.y);
  if (target) {
    const deg = (Math.atan2(target.x - initialOrigin.x, initialOrigin.y - target.y) * 180) / Math.PI;
    engine.setAimAngle(Math.max(-70, Math.min(70, deg)));
  }
  engine.releaseBall();

  let frames = 0;
  let cooldown = 0;
  let peakBalls = engine.activeBallCount;
  let laserShots = 0;
  let netSaves = 0;
  let regens = 0;
  let hasNaN = false;
  let reviveCount = 0;

  while (engine.elapsedTimeSec < MAX_LEVEL_SECONDS) {
    // 三选一（裂变终章开启了轻肉鸽）：自动选第一个候选词条恢复战斗。
    if (engine.currentPhase === 'ROGUE_CHOICE') {
      const options = engine.rogueSnapshot.options;
      if (options.length > 0) engine.chooseRogueBuff(options[0]!);
      continue;
    }

    if (frames % RETARGET_FRAMES === 0) {
      const origin = rayOrigin();
      const next = selectTarget(engine, origin.x, origin.y);
      if (next) target = next;
    }

    // 接球 AI：球快落到挡板时按目标砖算偏转角，否则直接兜住落点。
    const imminent = imminentBall();
    if (imminent && imminent.t <= 0.35) {
      const locked = selectTarget(engine, imminent.contactX, paddleTop - BALL_RADIUS) ?? target;
      if (locked) {
        const deg =
          (Math.atan2(locked.x - imminent.contactX, paddleTop - BALL_RADIUS - locked.y) * 180) / Math.PI;
        const clamped = Math.max(-PADDLE_MAX_DEFLECT_DEG, Math.min(PADDLE_MAX_DEFLECT_DEG, deg));
        const offset = clamped / PADDLE_MAX_DEFLECT_DEG;
        engine.setPaddleTargetX(imminent.contactX - offset * halfWidth);
        engine.setAimAngle(clamped);
      } else {
        engine.setPaddleTargetX(imminent.contactX);
      }
    } else {
      engine.setPaddleTargetX(
        choosePaddleTarget({
          balls: engine.physics.balls,
          paddleX: engine.paddle.x,
          paddleTop,
          halfWidth,
          followSpeed: PADDLE_FOLLOW_SPEED,
          target,
          maxDeflectDeg: PADDLE_MAX_DEFLECT_DEG,
          aimWeight: 2,
        }),
      );
    }

    // 技能节奏：砖区里球够多 → 橙标裂变；场上球太少 → 蓝标连发。
    if (cooldown <= 0) {
      const inventory = engine.skillInventory;
      const count = engine.activeBallCount;
      const inZone = ballsInBrickZone();
      if (inZone > 0 && inventory.tripleSplitCount > 0 && count * 3 <= MAX_BALLS) {
        if (engine.useTripleSplit().used) cooldown = SKILL_COOLDOWN_FRAMES;
      } else if (count < 3 && inventory.multiLaunchCount > 0) {
        if (engine.useMultiLaunch().used) cooldown = SKILL_COOLDOWN_FRAMES;
      } else if (inZone === 0 && count < MAX_BALLS && inventory.multiLaunchCount > 0) {
        if (engine.useMultiLaunch().used) cooldown = SKILL_COOLDOWN_FRAMES;
      }
    }
    if (cooldown > 0) cooldown -= 1;

    engine.update(FRAME_DT);
    frames += 1;

    for (const event of engine.drainEvents()) {
      if (event.type === 'LASER_FIRED') laserShots += 1;
      else if (event.type === 'NET_SAVED') netSaves += 1;
      else if (event.type === 'BRICK_REGEN') regens += 1;
    }

    for (const ball of engine.physics.balls) {
      if (!ball.active) continue;
      if (
        !Number.isFinite(ball.x) ||
        !Number.isFinite(ball.y) ||
        !Number.isFinite(ball.vx) ||
        !Number.isFinite(ball.vy)
      ) {
        hasNaN = true;
      }
    }

    if (engine.activeBallCount > peakBalls) peakBalls = engine.activeBallCount;
    if (engine.currentPhase === 'WON') break;
    if (engine.currentPhase === 'LOST') {
      reviveCount += 1;
      if (!engine.revive(3)) break;
      engine.releaseBall();
      continue;
    }
    if (engine.currentPhase === 'READY_AIM') {
      engine.releaseBall();
    }
  }

  const destroyed = total - engine.remainingBreakable;
  return {
    id: definition.id,
    name: definition.name,
    won: engine.currentPhase === 'WON',
    lost: engine.currentPhase === 'LOST',
    seconds: Math.round(engine.elapsedTimeSec * 10) / 10,
    destroyed,
    total,
    peakBalls,
    laserShots,
    netSaves,
    regens,
    hasNaN,
  };
}

function main(): void {
  const reports: TrialReport[] = [];
  for (let i = 0; i < STEP4_TRIAL_LEVELS.length; i += 1) {
    const report = playTrial(i);
    reports.push(report);
    const status = report.won ? '✔ 通关' : report.lost ? '✘ 失败' : '· 未通关';
    const ratio = report.total > 0 ? report.destroyed / report.total : 0;
    process.stdout.write(
      `试炼 ${String(i + 1).padStart(2, ' ')} ${report.id.padEnd(14)} ${report.name.padEnd(6)} ${status}` +
        ` 用时 ${report.seconds.toString().padStart(6)}s` +
        ` 破砖 ${String(report.destroyed).padStart(4)}/${String(report.total).padStart(4)}` +
        ` (${(ratio * 100).toFixed(1)}%)` +
        ` 峰值球数 ${String(report.peakBalls).padStart(3)}` +
        ` 激光 ${String(report.laserShots).padStart(3)}` +
        ` 护网 ${String(report.netSaves).padStart(2)}` +
        ` 再生 ${String(report.regens).padStart(3)}` +
        '\n',
    );
  }

  const won = reports.filter((r) => r.won).length;
  const slowest = reports.reduce((max, r) => Math.max(max, r.seconds), 0);
  const worstRatio = reports.reduce(
    (min, r) => Math.min(min, r.total > 0 ? r.destroyed / r.total : 1),
    1,
  );
  process.stdout.write(
    `\n汇总：${won}/${reports.length} 关在 ${MAX_LEVEL_SECONDS}s 虚拟时长内通关，` +
      `最慢 ${slowest}s，最低破砖率 ${(worstRatio * 100).toFixed(1)}%\n`,
  );

  const failures: string[] = [];
  for (const report of reports) {
    if (report.hasNaN) failures.push(`${report.id} 出现 NaN 坐标/速度`);
    if (!report.won) {
      failures.push(`${report.id} 未在 ${MAX_LEVEL_SECONDS}s 内通关（破砖 ${report.destroyed}/${report.total}）`);
    }
  }
  if (failures.length > 0) {
    process.stderr.write(`\n未通过：\n- ${failures.join('\n- ')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('全部试炼关通过：可通关、无 NaN。\n');
}

main();
