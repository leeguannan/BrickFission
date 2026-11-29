/**
 * 《碎砖大裂变》(Brick Fission) — 关卡分享码（挑战载荷）编解码
 *
 * 目标：让玩家在 **Level Studio** 里做出来的自定义关卡、或任意内置关卡，
 * 都能变成一段**短、可转发、可校验**的字符串，塞进：
 *   - Web 端 URL 查询串：`?challenge=<code>`
 *   - 微信小游戏的转发 `query`：`challenge=<code>`
 * 接收方解析后直接加载同一张图开始挑战，并带上**发起者的参考用时**。
 *
 * 两种载荷类型（`kind`）：
 *   - `BUILTIN`：内置关引用（关卡序号 + 参考用时）。长度极短（~20 字符），
 *     因为内置关双方都有，**不需要传网格**。
 *   - `CUSTOM`：自定义关卡网格（Level Studio 产出）。接收方本地没有这张图，
 *     必须随码一起传，因此用「符号表 + 游程」压缩。
 *
 * 二进制格式（v1）：
 *
 * ```
 * 偏移  长度  含义
 *  0     1    魔数 0xBF
 *  1     1    版本号（当前 1）
 *  2     1    载荷类型：0=BUILTIN，1=CUSTOM
 *  3     1    标志位：bit0 = 含参考用时
 *  4     4    参考用时（秒 × 100，uint32 BE）—— 仅当 bit0 = 1 时存在
 *  -- BUILTIN 追加 --
 *  ..    2    关卡序号（uint16 BE）
 *  -- CUSTOM 追加 --
 *  ..    1    cols（1..48）
 *  ..    1    rows（1..42）
 *  ..    1    符号表条目数（1..255）
 *  ..    2*N  符号表：每项 (role<<5 | hp5bit) 与 (tagId<<4)
 *  ..    2*M  网格游程：(runLen uint8, symbolIndex uint8)
 *  -- 结尾 --
 *  ..    4    CRC32（uint32 BE，覆盖前面全部字节）
 * ```
 *
 * 设计取舍：
 *   1. **符号表 + 游程**：同一种砖（角色 / 血量 / 掉落标签）在网格里高度重复，
 *      先压成 1 字节索引，再对索引做游程编码，自定义关卡通常比裸网格小 5~10 倍。
 *   2. **CRC32 校验**：分享码经聊天软件转发可能被截断/改写，校验失败一律
 *      当作「无效分享码」处理（返回 null，不抛异常）。
 *   3. **纯 TypeScript**：base64url 与 CRC32 均为自实现，不依赖 `Buffer` /
 *      `btoa` / `atob`，微信小游戏运行时与 Node 单测行为完全一致。
 *   4. **严格解码**：任何越界 / 长度不符 / 校验不符都返回 null，
 *      由调用方决定如何提示，绝不让畸形输入把游戏打崩。
 *   5. **不引用内置关卡表**：本模块只产出「关卡序号」，由调用方用
 *      `getBuiltinRuntimeConfig(index)` 解析，避免把 20 关静态数据打进分享链路。
 */

import type { BrickCell, LevelRuntimeConfig } from '../core/types.js';

/* ------------------------------------------------------------------ */
/* 常量                                                                */
/* ------------------------------------------------------------------ */

/** 分享码魔数。 */
export const CHALLENGE_CODE_MAGIC = 0xbf;
/** 当前分享码版本号。 */
export const CHALLENGE_CODE_VERSION = 1;
/** 分享码最大长度（base64url 字符数），与微信 `query` 长度上限对齐。 */
export const CHALLENGE_CODE_MAX_LENGTH = 1024;
/** 分享码最小长度。 */
export const CHALLENGE_CODE_MIN_LENGTH = 8;

/** 载荷类型。 */
export type ChallengeKind = 'BUILTIN' | 'CUSTOM';

/** 支持编码的掉落标签（索引 0 表示无标签）。 */
const TAG_TABLE: readonly (string | null)[] = [null, 'buff_3choose1', 'boss_core'];

/** 角色 → 编码值（3 bit）。 */
const ROLE_CODES: Record<string, number> = {
  EMPTY: 0,
  NORMAL: 1,
  STEEL: 2,
  BOMB: 3,
  PRISM: 4,
  CORE: 5,
};

/** 编码值 → 角色。 */
const CODE_ROLES: readonly string[] = ['EMPTY', 'NORMAL', 'STEEL', 'BOMB', 'PRISM', 'CORE'];

/* ------------------------------------------------------------------ */
/* 载荷类型                                                            */
/* ------------------------------------------------------------------ */

/** 分享码解码后的挑战载荷。 */
export interface ChallengePayload {
  /** 载荷类型。 */
  kind: ChallengeKind;
  /** 发起者参考用时（秒）；无则 null。 */
  referenceTimeSec: number | null;
  /** BUILTIN：内置关序号（0 基）。 */
  levelIndex?: number;
  /** CUSTOM：关卡列数。 */
  cols?: number;
  /** CUSTOM：关卡行数。 */
  rows?: number;
  /** CUSTOM：行优先展开的格子（长度 = cols × rows）。 */
  cells?: BrickCell[];
}

/* ------------------------------------------------------------------ */
/* base64url                                                           */
/* ------------------------------------------------------------------ */

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i += 1) {
    table[B64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

/** 字节数组 → base64url 字符串（无 padding）。 */
function base64UrlEncode(bytes: readonly number[]): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64_ALPHABET[(n >> 18) & 63]!;
    out += B64_ALPHABET[(n >> 12) & 63]!;
    out += B64_ALPHABET[(n >> 6) & 63]!;
    out += B64_ALPHABET[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += B64_ALPHABET[(n >> 18) & 63]!;
    out += B64_ALPHABET[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64_ALPHABET[(n >> 18) & 63]!;
    out += B64_ALPHABET[(n >> 12) & 63]!;
    out += B64_ALPHABET[(n >> 6) & 63]!;
  }
  return out;
}

/** base64url 字符串 → 字节数组；非法字符返回 null。 */
function base64UrlDecode(text: string): number[] | null {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 61) break; // '=' padding：忽略并结束
    const value = code < 128 ? B64_LOOKUP[code]! : -1;
    if (value < 0) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

/* ------------------------------------------------------------------ */
/* CRC32                                                               */
/* ------------------------------------------------------------------ */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** 计算 CRC32（uint32）。 */
export function crc32(bytes: readonly number[], start = 0, end = bytes.length): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/* ------------------------------------------------------------------ */
/* 公共工具                                                            */
/* ------------------------------------------------------------------ */

/** 把秒数写成「秒 × 100」的 uint32。 */
function toCentiSeconds(seconds: number): number {
  const centis = Math.round(seconds * 100);
  if (!Number.isFinite(centis) || centis < 0) return 0;
  return Math.min(0xffffffff, Math.trunc(centis));
}

/** 由分享码派生一个稳定的短 ID（用于挑战关卡的 `bestTimesSec` 键）。 */
export function challengeCodeShortId(code: string): string {
  const bytes = base64UrlDecode(code) ?? [];
  const crc = crc32(bytes);
  return `challenge-${crc.toString(36)}`;
}

/* ------------------------------------------------------------------ */
/* 编码                                                                */
/* ------------------------------------------------------------------ */

/**
 * 编码「内置关卡 + 参考用时」的挑战码。
 *
 * 双方都有内置关表，因此只传关卡序号，分享码很短。
 *
 * @param levelIndex 内置关序号（0 基）
 * @param referenceTimeSec 发起者参考用时（秒）；null 表示不带成绩
 */
export function encodeBuiltinChallengeCode(
  levelIndex: number,
  referenceTimeSec: number | null = null,
): string | null {
  if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex > 0xffff) return null;
  const hasReference = referenceTimeSec !== null && Number.isFinite(referenceTimeSec);
  const bytes: number[] = [];
  bytes.push(CHALLENGE_CODE_MAGIC, CHALLENGE_CODE_VERSION, 0, hasReference ? 1 : 0);
  if (hasReference) {
    const centis = toCentiSeconds(referenceTimeSec!);
    bytes.push((centis >>> 24) & 0xff, (centis >>> 16) & 0xff, (centis >>> 8) & 0xff, centis & 0xff);
  }
  bytes.push((levelIndex >>> 8) & 0xff, levelIndex & 0xff);
  return finalizeCode(bytes);
}

/**
 * 编码「自定义关卡网格 + 参考用时」的挑战码。
 *
 * @param cells 行优先展开的格子（长度 = cols × rows）
 * @param cols 列数
 * @param rows 行数
 * @param referenceTimeSec 发起者参考用时（秒）；null 表示不带成绩
 */
export function encodeCustomChallengeCode(
  cells: readonly BrickCell[],
  cols: number,
  rows: number,
  referenceTimeSec: number | null = null,
): string | null {
  if (!Number.isInteger(cols) || !Number.isInteger(rows)) return null;
  if (cols < 1 || cols > 48 || rows < 1 || rows > 42) return null;
  if (cells.length !== cols * rows) return null;

  // 1) 符号表：把「角色 / 血量 / 掉落标签」相同���砖压成一个索引。
  const symbolIndex = new Map<string, number>();
  const symbolTable: Array<{ role: number; hp: number; tagId: number }> = [];
  const gridSymbols: number[] = new Array<number>(cells.length);
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i]!;
    const key = `${cell.role}|${cell.hp}|${cell.dropTag ?? ''}`;
    let index = symbolIndex.get(key);
    if (index === undefined) {
      if (symbolTable.length >= 255) return null;
      const roleCode = ROLE_CODES[cell.role];
      if (roleCode === undefined) return null;
      // 钢墙用 0 作为哨兵值（真实血量 9999 由解码端还原），
      // 其余砖血量夹到 5 bit（0..31）——游戏内最高 4 血，足够无损。
      const hp = cell.role === 'STEEL' ? 0 : Math.max(0, Math.min(31, Math.trunc(cell.hp)));
      const tagId = cell.dropTag ? TAG_TABLE.indexOf(cell.dropTag) : 0;
      index = symbolTable.length;
      symbolTable.push({ role: roleCode, hp, tagId: tagId < 0 ? 0 : tagId });
      symbolIndex.set(key, index);
    }
    gridSymbols[i] = index;
  }

  // 2) 游程编码（单条游程最长 255 格）。
  const runs: number[] = [];
  let runStart = 0;
  for (let i = 1; i <= gridSymbols.length; i += 1) {
    if (i < gridSymbols.length && gridSymbols[i] === gridSymbols[runStart]) continue;
    let remaining = i - runStart;
    const symbol = gridSymbols[runStart]!;
    while (remaining > 0) {
      const len = Math.min(255, remaining);
      runs.push(len & 0xff, symbol & 0xff);
      remaining -= len;
    }
    runStart = i;
  }

  // 3) 组装字节
  const hasReference = referenceTimeSec !== null && Number.isFinite(referenceTimeSec);
  const bytes: number[] = [];
  bytes.push(CHALLENGE_CODE_MAGIC, CHALLENGE_CODE_VERSION, 1, hasReference ? 1 : 0);
  if (hasReference) {
    const centis = toCentiSeconds(referenceTimeSec!);
    bytes.push((centis >>> 24) & 0xff, (centis >>> 16) & 0xff, (centis >>> 8) & 0xff, centis & 0xff);
  }
  bytes.push(cols & 0xff, rows & 0xff, symbolTable.length & 0xff);
  for (const entry of symbolTable) {
    bytes.push(((entry.role & 7) << 5) | (entry.hp & 31), (entry.tagId & 15) << 4);
  }
  for (const value of runs) bytes.push(value);
  return finalizeCode(bytes);
}

/** 追加 CRC32 并转成 base64url。 */
function finalizeCode(bytes: number[]): string | null {
  const crc = crc32(bytes, 0, bytes.length);
  bytes.push((crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff);
  const code = base64UrlEncode(bytes);
  if (code.length < CHALLENGE_CODE_MIN_LENGTH || code.length > CHALLENGE_CODE_MAX_LENGTH) {
    return null;
  }
  return code;
}

/* ------------------------------------------------------------------ */
/* 解码                                                                */
/* ------------------------------------------------------------------ */

/**
 * 解析分享码。
 *
 * 任何畸形输入（空串、非法字符、魔数错、版本不支持、长度不符、CRC 不匹配……）
 * 一律返回 `null`，**不抛异常**——分享码来自聊天软件，必须容错。
 */
export function decodeChallengeCode(code: string): ChallengePayload | null {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  if (trimmed.length < CHALLENGE_CODE_MIN_LENGTH || trimmed.length > CHALLENGE_CODE_MAX_LENGTH) {
    return null;
  }
  const bytes = base64UrlDecode(trimmed);
  if (!bytes || bytes.length < 9) return null;

  // CRC 校验（末尾 4 字节）
  const crcExpected =
    ((bytes[bytes.length - 4]! << 24) |
      (bytes[bytes.length - 3]! << 16) |
      (bytes[bytes.length - 2]! << 8) |
      bytes[bytes.length - 1]!) >>>
    0;
  if (crcExpected !== crc32(bytes, 0, bytes.length - 4)) return null;

  let p = 0;
  if (bytes[p++] !== CHALLENGE_CODE_MAGIC) return null;
  if (bytes[p++] !== CHALLENGE_CODE_VERSION) return null;
  const kindCode = bytes[p++]!;
  if (kindCode !== 0 && kindCode !== 1) return null;
  const kind: ChallengeKind = kindCode === 0 ? 'BUILTIN' : 'CUSTOM';
  const flags = bytes[p++]!;
  if (flags & ~1) return null; // 未知标志位 → 视为不支持
  let referenceTimeSec: number | null = null;
  if (flags & 1) {
    if (p + 4 > bytes.length - 4) return null;
    const centis =
      (bytes[p]! << 24) | (bytes[p + 1]! << 16) | (bytes[p + 2]! << 8) | bytes[p + 3]!;
    p += 4;
    referenceTimeSec = centis / 100;
  }

  if (kind === 'BUILTIN') {
    if (p + 2 > bytes.length - 4) return null;
    const levelIndex = (bytes[p]! << 8) | bytes[p + 1]!;
    p += 2;
    if (p !== bytes.length - 4) return null; // BUILTIN 载荷不允许有多余字节
    return { kind, referenceTimeSec, levelIndex };
  }

  // CUSTOM
  if (p + 3 > bytes.length - 4) return null;
  const cols = bytes[p++]!;
  const rows = bytes[p++]!;
  if (cols < 1 || cols > 48 || rows < 1 || rows > 42) return null;
  const symbolCount = bytes[p++]!;
  if (symbolCount < 1 || symbolCount > 255) return null;
  if (p + symbolCount * 2 > bytes.length - 4) return null;

  const symbols: Array<{ role: string; hp: number; dropTag?: string }> = [];
  for (let i = 0; i < symbolCount; i += 1) {
    const packed = bytes[p++]!;
    const tagPacked = bytes[p++]!;
    const role = CODE_ROLES[(packed >> 5) & 7];
    if (!role) return null;
    // 钢墙的哨兵血量还原为 9999（不可破坏，血量仅作展示）。
    const hp = role === 'STEEL' ? 9999 : packed & 31;
    const tagId = (tagPacked >> 4) & 15;
    const tag = TAG_TABLE[tagId];
    const entry: { role: string; hp: number; dropTag?: string } = { role, hp };
    if (tag) entry.dropTag = tag;
    symbols.push(entry);
  }

  const total = cols * rows;
  const cells: BrickCell[] = new Array<BrickCell>(total);
  let filled = 0;
  while (p < bytes.length - 4) {
    if (p + 2 > bytes.length - 4) return null;
    const runLen = bytes[p++]!;
    const symbolIndex = bytes[p++]!;
    if (runLen < 1) return null;
    if (symbolIndex >= symbolCount) return null;
    if (filled + runLen > total) return null;
    const symbol = symbols[symbolIndex]!;
    for (let i = 0; i < runLen; i += 1) {
      const index = filled + i;
      const role = symbol.role as BrickCell['role'];
      const cell: BrickCell = {
        role,
        hp: symbol.hp,
        maxHp: symbol.hp,
        // 普通砖按列循环取色，特殊砖 / 钢墙由渲染层自行区分。
        colorIndex: role === 'NORMAL' ? index % 8 : 0,
      };
      if (symbol.dropTag) cell.dropTag = symbol.dropTag;
      cells[index] = cell;
    }
    filled += runLen;
  }
  if (filled !== total) return null;

  return { kind, referenceTimeSec, cols, rows, cells };
}

/* ------------------------------------------------------------------ */
/* 与运行时配置互转                                                     */
/* ------------------------------------------------------------------ */

/**
 * 把 CUSTOM 载荷转成 core 运行时配置（走 `cells` 路径，保留 `dropTag`）。
 *
 * BUILTIN 载荷请用 `getBuiltinRuntimeConfig(levelIndex)`，本函数不处理。
 */
export function customPayloadToRuntimeConfig(
  payload: ChallengePayload,
  id = 'challenge-level',
): LevelRuntimeConfig | null {
  if (payload.kind !== 'CUSTOM') return null;
  if (!payload.cols || !payload.rows || !payload.cells) return null;
  if (payload.cells.length !== payload.cols * payload.rows) return null;
  return { id, cols: payload.cols, rows: payload.rows, cells: payload.cells };
}

/**
 * 查询串解码（容错版）。
 *
 * 刻意**不使用全局 `URLSearchParams`**：部分微信基础库没有这个全局对象，
 * 直接 `new URLSearchParams()` 会抛异常并让挑战码静默失效。
 */
function decodeQueryComponent(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    // 非法百分号转义：原样返回，不抛异常。
    return value;
  }
}

/**
 * 手写 query 串解析（纯 TS，无宿主 API 依赖）。
 *
 * 容忍：`?a=1&b=2` / `a=1&b=2` / 带 `#hash` 后缀 / 无 `=` 的裸 key。
 */
function parseQueryPairs(source: string): Map<string, string> {
  const pairs = new Map<string, string>();
  let text = source.trim();
  const mark = text.indexOf('?');
  if (mark >= 0) text = text.slice(mark + 1);
  const hash = text.indexOf('#');
  if (hash >= 0) text = text.slice(0, hash);
  if (!text) return pairs;
  for (const part of text.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawValue = eq >= 0 ? part.slice(eq + 1) : '';
    const key = decodeQueryComponent(rawKey);
    if (!key || pairs.has(key)) continue;
    pairs.set(key, decodeQueryComponent(rawValue));
  }
  return pairs;
}

/**
 * 从 URL 查询串 / 微信 `query` 里提取挑战码。
 *
 * 兼容三种写法：
 *   - `?challenge=<code>`（Web 端 URL）
 *   - `?c=<code>`（短参数名）
 *   - `{ challenge: '<code>' }`（微信真机 `wx.onShow` / `wx.getLaunchOptionsSync`
 *     返回的 `query` 通常是**对象**而不是字符串）
 *
 * 全程手写解析，**不依赖 `URLSearchParams`**（微信基础库可能没有该全局）。
 */
export function extractChallengeCode(
  query: string | Record<string, unknown> | null | undefined,
): string | null {
  if (!query) return null;

  let candidate: string | null = null;
  if (typeof query === 'string') {
    const trimmed = query.trim();
    if (!trimmed) return null;
    const pairs = parseQueryPairs(trimmed);
    candidate = pairs.get('challenge') ?? pairs.get('c') ?? null;
  } else if (typeof query === 'object') {
    const long = query['challenge'];
    const short = query['c'];
    candidate =
      typeof long === 'string' ? long : typeof short === 'string' ? short : null;
  }
  if (!candidate) return null;

  const value = candidate.trim();
  if (value.length < CHALLENGE_CODE_MIN_LENGTH || value.length > CHALLENGE_CODE_MAX_LENGTH) {
    return null;
  }
  return value;
}
