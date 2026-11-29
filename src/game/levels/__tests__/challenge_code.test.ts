/**
 * Milestone 8 / Step 4 — 关卡分享码（挑战载荷）编解码单测
 *
 * 覆盖：
 *   - 内置关引用载荷的往返（关卡序号 + 参考用时）；
 *   - 自定义关卡网格载荷的往返（角色 / 血量 / 掉落标签无损）；
 *   - 分享码长度落在微信 query 可承载的区间；
 *   - 畸形 / 截断 / 篡改的分享码一律解析失败且**不抛异常**；
 *   - 从 URL 查询串中提取挑战码。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import type { BrickCell } from '../../core/types.js';
import {
  CHALLENGE_CODE_MAX_LENGTH,
  CHALLENGE_CODE_MIN_LENGTH,
  challengeCodeShortId,
  crc32,
  customPayloadToRuntimeConfig,
  decodeChallengeCode,
  encodeBuiltinChallengeCode,
  encodeCustomChallengeCode,
  extractChallengeCode,
} from '../challengeCode.js';

/* ------------------------------------------------------------------ */
/* 夹具                                                                */
/* ------------------------------------------------------------------ */

function normal(hp = 1, colorIndex = 0): BrickCell {
  return { role: 'NORMAL', hp, maxHp: hp, colorIndex };
}

function steel(): BrickCell {
  return { role: 'STEEL', hp: 9999, maxHp: 9999, colorIndex: 0 };
}

function bomb(): BrickCell {
  return { role: 'BOMB', hp: 1, maxHp: 1, colorIndex: 0 };
}

function prism(): BrickCell {
  return { role: 'PRISM', hp: 1, maxHp: 1, colorIndex: 0 };
}

function core(): BrickCell {
  return { role: 'CORE', hp: 5, maxHp: 5, colorIndex: 0 };
}

function buffBrick(): BrickCell {
  return { role: 'NORMAL', hp: 1, maxHp: 1, colorIndex: 0, dropTag: 'buff_3choose1' };
}

function bossBrick(): BrickCell {
  return { role: 'NORMAL', hp: 12, maxHp: 12, colorIndex: 0, dropTag: 'boss_core' };
}

function empty(): BrickCell {
  return { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 };
}

/** 构造一个小网格：多角色 + 多血量 + 掉落标签混合。 */
function sampleCells(cols: number, rows: number): BrickCell[] {
  const cells: BrickCell[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const key = (col + row) % 7;
      if (key === 0) cells.push(empty());
      else if (key === 1) cells.push(steel());
      else if (key === 2) cells.push(bomb());
      else if (key === 3) cells.push(prism());
      else if (key === 4) cells.push(core());
      else if (key === 5) cells.push(buffBrick());
      else cells.push(normal(1, col % 8));
    }
  }
  return cells;
}

/* ------------------------------------------------------------------ */
/* CRC32                                                               */
/* ------------------------------------------------------------------ */

test('challengeCode: CRC32 符合标准校验值', () => {
  // "123456789" 的标准 CRC32 = 0xCBF43926
  const bytes = Array.from('123456789', (c) => c.charCodeAt(0));
  assert.equal(crc32(bytes), 0xcbf43926);
  assert.equal(crc32([]), 0);
});

/* ------------------------------------------------------------------ */
/* 内置关引用载荷                                                       */
/* ------------------------------------------------------------------ */

test('challengeCode: 内置关引用载荷往返（含参考用时）', () => {
  const code = encodeBuiltinChallengeCode(7, 42.5);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.ok(payload);
  assert.equal(payload.kind, 'BUILTIN');
  assert.equal(payload.levelIndex, 7);
  assert.equal(payload.referenceTimeSec, 42.5);
});

test('challengeCode: 内置关引用载荷不带参考用时', () => {
  const code = encodeBuiltinChallengeCode(0);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.ok(payload);
  assert.equal(payload.kind, 'BUILTIN');
  assert.equal(payload.levelIndex, 0);
  assert.equal(payload.referenceTimeSec, null);
});

test('challengeCode: 内置关引用码长度足够短（便于微信 query 承载）', () => {
  const code = encodeBuiltinChallengeCode(19, 123.45);
  assert.ok(code);
  assert.ok(code.length < 40, `内置关分享码过长：${code.length}`);
  assert.ok(code.length >= CHALLENGE_CODE_MIN_LENGTH);
});

test('challengeCode: 内置关序号非法时返回 null', () => {
  assert.equal(encodeBuiltinChallengeCode(-1), null);
  assert.equal(encodeBuiltinChallengeCode(1.5), null);
  assert.equal(encodeBuiltinChallengeCode(0x10000), null);
});

/* ------------------------------------------------------------------ */
/* 自定义关卡网格载荷                                                   */
/* ------------------------------------------------------------------ */

test('challengeCode: 自定义网格载荷往返（角色 / 血量 / 掉落标签无损）', () => {
  const cols = 14;
  const rows = 10;
  const cells = sampleCells(cols, rows);
  const code = encodeCustomChallengeCode(cells, cols, rows, 33.25);
  assert.ok(code);

  const payload = decodeChallengeCode(code);
  if (!payload) throw new Error('解码失败');
  const decodedCells = payload.cells;
  if (!decodedCells) throw new Error('解码结果缺少格子');
  assert.equal(payload.kind, 'CUSTOM');
  assert.equal(payload.cols, cols);
  assert.equal(payload.rows, rows);
  assert.equal(payload.referenceTimeSec, 33.25);
  assert.equal(decodedCells.length, cols * rows);

  for (let i = 0; i < cells.length; i += 1) {
    const origin = cells[i]!;
    const decoded: BrickCell = decodedCells[i]!;
    assert.equal(decoded.role, origin.role, `第 ${i} 格角色不一致`);
    assert.equal(decoded.hp, origin.hp, `第 ${i} 格血量不一致`);
    assert.equal(decoded.dropTag ?? null, origin.dropTag ?? null, `第 ${i} 格掉落标签不一致`);
  }
});

test('challengeCode: 自定义网格载荷保留普通砖血量上限与钢墙', () => {
  const cells = [normal(1), normal(3), normal(4), steel()];
  const code = encodeCustomChallengeCode(cells, 4, 1);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.ok(payload?.cells);
  assert.equal(payload.cells[1]!.hp, 3);
  assert.equal(payload.cells[2]!.hp, 4);
  assert.equal(payload.cells[3]!.role, 'STEEL');
  assert.equal(payload.cells[3]!.hp, 9999);
});

test('challengeCode: 自定义网格载荷支持 BOMB / PRISM / CORE 三种特殊砖', () => {
  const cells = [bomb(), prism(), core()];
  const code = encodeCustomChallengeCode(cells, 3, 1);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.ok(payload?.cells);
  assert.equal(payload.cells[0]!.role, 'BOMB');
  assert.equal(payload.cells[1]!.role, 'PRISM');
  assert.equal(payload.cells[2]!.role, 'CORE');
  assert.equal(payload.cells[2]!.hp, 5);
});

test('challengeCode: 自定义网格载荷不带参考用时', () => {
  const code = encodeCustomChallengeCode([normal()], 1, 1);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.ok(payload);
  assert.equal(payload.referenceTimeSec, null);
});

test('challengeCode: 自定义网格码通过符号表 + 游程显著压缩', () => {
  const cols = 42;
  const rows = 38;
  const cells: BrickCell[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      cells.push(row % 2 === 0 ? normal(1, 0) : normal(2, 1));
    }
  }
  const code = encodeCustomChallengeCode(cells, cols, rows);
  assert.ok(code);
  // 裸网格 1596 格；符号表 + 游程后应远小于此
  assert.ok(code.length < cols * rows, `压缩效果不足：${code.length}`);
  assert.ok(code.length <= CHALLENGE_CODE_MAX_LENGTH);
});

test('challengeCode: 自定义网格参数非法时返回 null', () => {
  assert.equal(encodeCustomChallengeCode([normal()], 2, 1), null, '格子数与尺寸不符');
  assert.equal(encodeCustomChallengeCode([normal()], 0, 1), null, '列数为 0');
  assert.equal(encodeCustomChallengeCode([normal()], 49, 1), null, '列数越界');
  assert.equal(encodeCustomChallengeCode([normal()], 1, 43), null, '行数越界');
  assert.equal(encodeCustomChallengeCode([normal()], 1.5, 1), null, '列数非整数');
});

/* ------------------------------------------------------------------ */
/* 容错：畸形 / 截断 / 篡改                                              */
/* ------------------------------------------------------------------ */

test('challengeCode: 空串 / 空白串解析失败且不抛异常', () => {
  assert.equal(decodeChallengeCode(''), null);
  assert.equal(decodeChallengeCode('   '), null);
});

test('challengeCode: 非字符串输入解析失败且不抛异常', () => {
  const weird = [undefined, null, 42, {}] as unknown[];
  for (const value of weird) {
    assert.equal(decodeChallengeCode(value as unknown as string), null);
  }
});

test('challengeCode: 含非法 base64 字符的码解析失败', () => {
  const code = encodeBuiltinChallengeCode(3, 10);
  assert.ok(code);
  assert.equal(decodeChallengeCode(`${code}!!`), null);
  assert.equal(decodeChallengeCode('!!!!!!'), null);
});

test('challengeCode: 截断的分享码解析失败', () => {
  const code = encodeCustomChallengeCode(sampleCells(14, 10), 14, 10, 12);
  assert.ok(code);
  const truncated = code.slice(0, Math.floor(code.length / 2));
  assert.equal(decodeChallengeCode(truncated), null);
  // 逐位截断都必须失败（不得出现"碰巧合法"的解码）
  for (let cut = 1; cut < code.length; cut += 1) {
    assert.equal(decodeChallengeCode(code.slice(0, cut)), null, `截断到 ${cut} 位时不应解码成功`);
  }
});

test('challengeCode: 被篡改一个字符的分享码解析失败（CRC 拦截）', () => {
  const code = encodeCustomChallengeCode(sampleCells(14, 10), 14, 10, 12);
  assert.ok(code);
  let tamperedCount = 0;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i]!;
    const replacement = ch === 'A' ? 'B' : 'A';
    const mutated = code.slice(0, i) + replacement + code.slice(i + 1);
    if (decodeChallengeCode(mutated) === null) tamperedCount += 1;
  }
  assert.equal(tamperedCount, code.length, '任意单字符篡改都应被 CRC 拦截');
});

test('challengeCode: 长度超限的分享码解析失败', () => {
  assert.equal(decodeChallengeCode('A'.repeat(CHALLENGE_CODE_MAX_LENGTH + 1)), null);
});

/* ------------------------------------------------------------------ */
/* 与运行时配置互转                                                     */
/* ------------------------------------------------------------------ */

test('challengeCode: CUSTOM 载荷可转成运行时配置并保留掉落标签', () => {
  const cells = [buffBrick(), bossBrick(), normal()];
  const code = encodeCustomChallengeCode(cells, 3, 1, 20);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.ok(payload);
  const config = customPayloadToRuntimeConfig(payload, 'challenge-demo');
  assert.ok(config);
  assert.equal(config.id, 'challenge-demo');
  assert.equal(config.cols, 3);
  assert.equal(config.rows, 1);
  assert.equal(config.cells?.length, 3);
  assert.equal(config.cells?.[0]?.dropTag, 'buff_3choose1');
  assert.equal(config.cells?.[1]?.dropTag, 'boss_core');
});

test('challengeCode: BUILTIN 载荷不通过 customPayloadToRuntimeConfig 转换', () => {
  const code = encodeBuiltinChallengeCode(2, 30);
  assert.ok(code);
  const payload = decodeChallengeCode(code);
  assert.ok(payload);
  assert.equal(customPayloadToRuntimeConfig(payload), null);
});

/* ------------------------------------------------------------------ */
/* 查询串提取                                                           */
/* ------------------------------------------------------------------ */

test('challengeCode: 从查询串提取挑战码（challenge= 与 c= 两种写法）', () => {
  const code = encodeBuiltinChallengeCode(5, 60);
  assert.ok(code);
  assert.equal(extractChallengeCode(`?challenge=${code}`), code);
  assert.equal(extractChallengeCode(`challenge=${code}`), code);
  assert.equal(extractChallengeCode(`?c=${code}`), code);
  assert.equal(extractChallengeCode(`?foo=1&challenge=${code}&bar=2`), code);
});

test('challengeCode: 查询串为空或无挑战码时返回 null', () => {
  assert.equal(extractChallengeCode(null), null);
  assert.equal(extractChallengeCode(undefined), null);
  assert.equal(extractChallengeCode(''), null);
  assert.equal(extractChallengeCode('?foo=1'), null);
  assert.equal(extractChallengeCode('?challenge='), null);
});

test('challengeCode: 支持微信真机的对象形态 query', () => {
  const code = encodeBuiltinChallengeCode(5, 60);
  assert.ok(code);
  // 真机 `wx.onShow(res).query` / `wx.getLaunchOptionsSync().query` 通常是对象。
  assert.equal(extractChallengeCode({ challenge: code }), code);
  assert.equal(extractChallengeCode({ c: code }), code);
  assert.equal(extractChallengeCode({ challenge: code, from: 'friend' }), code);
  assert.equal(extractChallengeCode({ c: code, from: 'friend' }), code);
  // 对象里没有挑战码 → null。
  assert.equal(extractChallengeCode({ from: 'friend' }), null);
  assert.equal(extractChallengeCode({}), null);
  // 值不是字符串 → null。
  assert.equal(extractChallengeCode({ challenge: 123 }), null);
});

test('challengeCode: 手写解析不依赖 URLSearchParams 全局', () => {
  const code = encodeBuiltinChallengeCode(3, 12.5);
  assert.ok(code);
  // 微信部分基础库没有 URLSearchParams 全局；此用例确保解析不依赖它。
  const original = (globalThis as { URLSearchParams?: unknown }).URLSearchParams;
  try {
    delete (globalThis as { URLSearchParams?: unknown }).URLSearchParams;
    assert.equal(extractChallengeCode(`?challenge=${code}`), code);
    assert.equal(extractChallengeCode({ challenge: code }), code);
  } finally {
    if (original !== undefined) {
      (globalThis as { URLSearchParams?: unknown }).URLSearchParams = original;
    }
  }
});

/* ------------------------------------------------------------------ */
/* 短 ID                                                               */
/* ------------------------------------------------------------------ */

test('challengeCode: 短 ID 由分享码稳定派生且不同码不同 ID', () => {
  const a = encodeBuiltinChallengeCode(1, 10);
  const b = encodeBuiltinChallengeCode(2, 10);
  assert.ok(a && b);
  assert.equal(challengeCodeShortId(a), challengeCodeShortId(a));
  assert.notEqual(challengeCodeShortId(a), challengeCodeShortId(b));
  assert.match(challengeCodeShortId(a), /^challenge-[0-9a-z]+$/);
});
