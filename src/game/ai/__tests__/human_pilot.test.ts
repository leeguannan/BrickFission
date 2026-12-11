/**
 * 《碎砖大裂变》(Brick Fission) — 拟人驾驶单测
 *
 * 守住三条「像人」的硬指标（这些是录制素材的观感底线）：
 *   1. **可复现**：同 seed 的两局手指轨迹逐帧完全一致（否则没法重录同一条片子）；
 *   2. **手指不瞬移**：任何一帧的位移都不超过人类手指的合理速度上限；
 *   3. **不卡死**：从 READY_AIM 到 PLAYING 的完整流程能自己跑起来并持续推进。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { GameEngine } from '../../core/GameEngine.js';
import { getBuiltinRuntimeConfig } from '../../levels/builtinLevels.js';
import { HumanPilot } from '../HumanPilot.js';

const DT = 1 / 60;

/** 造一个真实引擎（与浏览器端同一套内核）。 */
function makeEngine(): GameEngine {
  const level = getBuiltinRuntimeConfig(0);
  return new GameEngine({
    level,
    initialSkills: {
      multiLaunchCount: level.initialSkills?.multiLaunchCount ?? 0,
      tripleSplitCount: level.initialSkills?.tripleSplitCount ?? 0,
    },
  });
}

/** 按外壳的真实输入路径把一帧手指状态喂给引擎。 */
function drive(engine: GameEngine, pilot: HumanPilot, lastX: number): number {
  const frame = pilot.update(engine, DT);
  const dx = frame.x - lastX;
  if (frame.action === 'release') engine.releaseBall();
  else if (frame.action === 'tap-multi') engine.useMultiLaunch();
  else if (frame.action === 'tap-triple') engine.useTripleSplit();
  if (engine.currentPhase === 'READY_AIM') {
    const docked = engine.dockedBallPosition;
    engine.setAimAngle((Math.atan2(frame.x - docked.x, -(frame.y - docked.y)) * 180) / Math.PI);
  } else if (dx !== 0) {
    engine.setPaddleTargetX(engine.paddle.targetX + dx);
  }
  engine.update(DT);
  return frame.x;
}

test('拟人驾驶 · 同 seed 的手指轨迹逐帧一致（可复现）', () => {
  const run = (): number[] => {
    const engine = makeEngine();
    const pilot = new HumanPilot({ seed: 42, human: 0.6, useSkills: true });
    const xs: number[] = [];
    let lastX = 360;
    for (let i = 0; i < 600; i += 1) {
      lastX = drive(engine, pilot, lastX);
      xs.push(lastX);
    }
    return xs;
  };
  const a = run();
  const b = run();
  assert.deepEqual(a, b);
  // 轨迹不能是「一条直线」：至少要动过。
  assert.ok(new Set(a).size > 10, '手指几乎没动');
});

test('拟人驾驶 · 手指速度始终在人类范围内（不瞬移）', () => {
  const engine = makeEngine();
  const pilot = new HumanPilot({
    seed: 7,
    human: 1,
    useSkills: true,
    anchors: { multi: { x: 60, y: 800 }, triple: { x: 60, y: 900 } },
  });
  let prevX = 360;
  let prevY = 1152;
  let maxSpeed = 0;
  for (let i = 0; i < 1800; i += 1) {
    const frame = pilot.update(engine, DT);
    maxSpeed = Math.max(maxSpeed, Math.hypot(frame.x - prevX, frame.y - prevY) / DT);
    const dx = frame.x - prevX;
    prevX = frame.x;
    prevY = frame.y;
    if (frame.action === 'release') engine.releaseBall();
    else if (frame.action === 'tap-multi') engine.useMultiLaunch();
    else if (frame.action === 'tap-triple') engine.useTripleSplit();
    if (engine.currentPhase === 'READY_AIM') {
      const docked = engine.dockedBallPosition;
      engine.setAimAngle((Math.atan2(frame.x - docked.x, -(frame.y - docked.y)) * 180) / Math.PI);
    } else if (dx !== 0) {
      engine.setPaddleTargetX(engine.paddle.targetX + dx);
    }
    engine.update(DT);
    if (engine.currentPhase === 'LOST') engine.revive();
  }
  // 人类手指划过 720 宽屏幕的合理上限：全速档（human=1）也不超过 1300px/s。
  assert.ok(maxSpeed <= 1300, `手指速度 ${Math.round(maxSpeed)}px/s 超出人类范围`);
});

test('拟人驾驶 · 能自己发球并持续推进关卡', () => {
  const engine = makeEngine();
  const pilot = new HumanPilot({
    seed: 7,
    human: 0.5,
    useSkills: true,
    anchors: { multi: { x: 60, y: 800 }, triple: { x: 60, y: 900 } },
    minGroupBalls: 8,
  });
  let lastX = 360;
  let released = false;
  for (let i = 0; i < 1800; i += 1) {
    const frame = pilot.update(engine, DT);
    const dx = frame.x - lastX;
    lastX = frame.x;
    if (frame.action === 'release') {
      released = true;
      engine.releaseBall();
    } else if (frame.action === 'tap-multi') engine.useMultiLaunch();
    else if (frame.action === 'tap-triple') engine.useTripleSplit();
    if (engine.currentPhase === 'READY_AIM') {
      const docked = engine.dockedBallPosition;
      engine.setAimAngle((Math.atan2(frame.x - docked.x, -(frame.y - docked.y)) * 180) / Math.PI);
    } else if (dx !== 0) {
      engine.setPaddleTargetX(engine.paddle.targetX + dx);
    }
    engine.update(DT);
    if (engine.currentPhase === 'LOST') engine.revive();
  }
  assert.ok(released, '30 秒内没有发球');
  const destroyed = engine.grid.totalBreakable - engine.remainingBreakable;
  assert.ok(destroyed > 20, `30 秒只打掉 ${destroyed} 块砖`);
});
