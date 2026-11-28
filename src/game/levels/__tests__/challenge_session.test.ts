/**
 * Milestone 8 / Step 4 — 挑战会话（分享码 → 可玩挑战）单测
 *
 * 覆盖：
 *   - 内置关引用载荷 → 还原成运行时配置（关卡内容一致，ID 换成挑战 ID）；
 *   - 自定义网格载荷 → 还原成运行时配置（保留掉落标签）；
 *   - 分享码生成（内置关短码 / 自定义关带网格）；
 *   - 结算对比（挑战成功 / 未破纪录 / 刷新纪录）与差值。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import type { BrickCell } from '../../core/types.js';
import { getBuiltinRuntimeConfig } from '../builtinLevels.js';
import { decodeChallengeCode, encodeBuiltinChallengeCode, encodeCustomChallengeCode } from '../challengeCode.js';
import {
  buildChallengeLink,
  buildShareCode,
  evaluateChallenge,
  openChallenge,
} from '../challengeSession.js';

function normal(): BrickCell {
  return { role: 'NORMAL', hp: 1, maxHp: 1, colorIndex: 0 };
}

function buffBrick(): BrickCell {
  return { role: 'NORMAL', hp: 1, maxHp: 1, colorIndex: 0, dropTag: 'buff_3choose1' };
}

test('challengeSession: 内置关分享码还原出同一张图（仅挑战 ID 不同）', () => {
  const code = encodeBuiltinChallengeCode(2, 45);
  assert.ok(code);
  const session = openChallenge(code);
  assert.ok(session);
  assert.equal(session.payload.kind, 'BUILTIN');
  assert.equal(session.builtinLevelIndex, 2);
  assert.equal(session.referenceTimeSec, 45);
  assert.match(session.levelId, /^challenge-/);
  assert.equal(session.config.id, session.levelId);

  const builtin = getBuiltinRuntimeConfig(2);
  assert.equal(session.config.cols, builtin.cols);
  assert.equal(session.config.rows, builtin.rows);
  assert.equal(session.config.cells?.length, builtin.cells?.length);
});

test('challengeSession: 自定义关分享码还原出同一张网格（含掉落标签）', () => {
  const cells = [normal(), buffBrick(), normal()];
  const code = encodeCustomChallengeCode(cells, 3, 1, 12.5);
  assert.ok(code);
  const session = openChallenge(code);
  assert.ok(session);
  assert.equal(session.builtinLevelIndex, null);
  assert.equal(session.referenceTimeSec, 12.5);
  assert.equal(session.config.cols, 3);
  assert.equal(session.config.rows, 1);
  assert.equal(session.config.cells?.length, 3);
  assert.equal(session.config.cells?.[1]?.dropTag, 'buff_3choose1');
});

test('challengeSession: 非法分享码无法开启挑战', () => {
  assert.equal(openChallenge(''), null);
  assert.equal(openChallenge('not-a-real-code'), null);
  const code = encodeBuiltinChallengeCode(1);
  assert.ok(code);
  // 截断一位 → CRC 校验失败
  assert.equal(openChallenge(code.slice(0, code.length - 1)), null);
});

test('challengeSession: 内置关分享码保持短小且可再次解码', () => {
  const code = buildShareCode(getBuiltinRuntimeConfig(5), 5, 33);
  assert.ok(code);
  assert.ok(code.length < 40);
  const payload = decodeChallengeCode(code);
  assert.equal(payload?.kind, 'BUILTIN');
  assert.equal(payload?.levelIndex, 5);
  assert.equal(payload?.referenceTimeSec, 33);
});

test('challengeSession: 自定义关分享码带整张网格', () => {
  const cells = [normal(), normal(), buffBrick()];
  const code = buildShareCode({ id: 'x', cols: 3, rows: 1, cells }, null, 21);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.equal(payload?.kind, 'CUSTOM');
  assert.equal(payload?.cols, 3);
  assert.equal(payload?.cells?.length, 3);
  assert.equal(payload?.cells?.[2]?.dropTag, 'buff_3choose1');
  assert.equal(payload?.referenceTimeSec, 21);
});

test('challengeSession: 既没有内置关序号也没有 cells 时无法生成分享码', () => {
  assert.equal(buildShareCode({ id: 'x', cols: 2, rows: 2 }, null, 10), null);
});

test('challengeSession: 挑战链接带 challenge 查询参数', () => {
  const code = encodeBuiltinChallengeCode(3);
  assert.ok(code);
  const link = buildChallengeLink('https://example.com/game', code);
  assert.equal(link, `https://example.com/game?challenge=${code}`);
  const link2 = buildChallengeLink('https://example.com/game?x=1', code);
  assert.ok(link2.includes('&challenge='));
});

test('challengeSession: 结算对比 —— 挑战成功且刷新纪录', () => {
  const code = encodeBuiltinChallengeCode(1, 50);
  assert.ok(code);
  const session = openChallenge(code);
  assert.ok(session);
  const outcome = evaluateChallenge(session, 40, undefined);
  assert.equal(outcome.beaten, true);
  assert.equal(outcome.recordBroken, true);
  assert.equal(outcome.deltaSec, -10);
  assert.equal(outcome.title, '挑战成功！');
  assert.ok(outcome.body.includes('挑战成功'));
  assert.ok(outcome.body.includes('刷新纪录'));
});

test('challengeSession: 结算对比 —— 未破纪录', () => {
  const code = encodeBuiltinChallengeCode(1, 50);
  assert.ok(code);
  const session = openChallenge(code);
  assert.ok(session);
  const outcome = evaluateChallenge(session, 60, 55);
  assert.equal(outcome.beaten, false);
  assert.equal(outcome.recordBroken, false);
  assert.equal(outcome.deltaSec, 10);
  assert.equal(outcome.title, '差一点…');
  assert.ok(outcome.body.includes('还差'));
});

test('challengeSession: 结算对比 —— 对方无成绩时视为达成', () => {
  const code = encodeBuiltinChallengeCode(1);
  assert.ok(code);
  const session = openChallenge(code);
  assert.ok(session);
  const outcome = evaluateChallenge(session, 30, 30);
  assert.equal(outcome.beaten, true);
  assert.equal(outcome.deltaSec, null);
  assert.ok(outcome.body.includes('好友挑战'));
});

test('challengeSession: 非挑战局走普通结算文案', () => {
  const outcome = evaluateChallenge(null, 12.5, undefined);
  assert.equal(outcome.beaten, false);
  assert.equal(outcome.recordBroken, true);
  assert.equal(outcome.title, '通关！');
});
