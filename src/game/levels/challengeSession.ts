/**
 * 《碎砖大裂变》(Brick Fission) — 挑战会话（Step 4 UGC 分享竞速闭环）
 *
 * 把「一段分享码」变成「一场可玩的挑战」，并负责：
 *   - 解析分享码 → 还原关卡运行时配置（内置关引用 / 自定义网格两种载荷）；
 *   - 生成我方战绩分享码（带我的用时，供好友挑战）；
 *   - 结算时对比对方成绩与自己的最佳成绩，产出文案与按钮语义。
 *
 * 纯 TypeScript，不触碰任何宿主 API —— Web 端与微信无 DOM 端共用同一份逻辑。
 */

import type { LevelRuntimeConfig } from '../core/types.js';
import { getBuiltinRuntimeConfig } from './builtinLevels.js';
import {
  challengeCodeShortId,
  customPayloadToRuntimeConfig,
  decodeChallengeCode,
  encodeBuiltinChallengeCode,
  encodeCustomChallengeCode,
} from './challengeCode.js';
import type { ChallengePayload } from './challengeCode.js';

/** 一次挑战会话。 */
export interface ChallengeSession {
  /** 原始分享码。 */
  code: string;
  /** 解码后的载荷。 */
  payload: ChallengePayload;
  /** 发起者参考用时（秒）；无则 null。 */
  referenceTimeSec: number | null;
  /** 挑战关卡 ID（用于把成绩记到 `bestTimesSec`，不影响内置关卡进度）。 */
  levelId: string;
  /** 挑战关卡运行时配置（`id` 已替换为 `levelId`）。 */
  config: LevelRuntimeConfig;
  /** 内置关序号；自定义关为 null。 */
  builtinLevelIndex: number | null;
}

/** 挑战结算结论。 */
export interface ChallengeOutcome {
  /** 是否击败了对方的参考用时（对方无成绩时视为达成）。 */
  beaten: boolean;
  /** 是否刷新了自己的最佳成绩。 */
  recordBroken: boolean;
  /** 与对方成绩的差值（正数 = 我更快；对方无成绩时为 null）。 */
  deltaSec: number | null;
  /** 结算标题。 */
  title: string;
  /** 结算正文（可直接展示给玩家）。 */
  body: string;
}

/**
 * 打开一个挑战会话。
 *
 * @param code 分享码
 * @returns 会话；分享码非法 / 关卡无法还原时返回 null
 */
export function openChallenge(code: string): ChallengeSession | null {
  const payload = decodeChallengeCode(code);
  if (!payload) return null;

  const levelId = `challenge-${challengeCodeShortId(code)}`;
  if (payload.kind === 'BUILTIN') {
    const levelIndex = payload.levelIndex ?? 0;
    const builtin = getBuiltinRuntimeConfig(levelIndex);
    const config: LevelRuntimeConfig = { ...builtin, id: levelId, name: `${builtin.name ?? '挑战关'}（挑战）` };
    return { code, payload, referenceTimeSec: payload.referenceTimeSec, levelId, config, builtinLevelIndex: levelIndex };
  }

  const custom = customPayloadToRuntimeConfig(payload, levelId);
  if (!custom) return null;
  const config: LevelRuntimeConfig = { ...custom, name: '好友挑战关' };
  return { code, payload, referenceTimeSec: payload.referenceTimeSec, levelId, config, builtinLevelIndex: null };
}

/**
 * 为「当前正在玩的一关」生成可转发的分享码。
 *
 * - 内置关 → 只带关卡序号（分享码很短）。
 * - 自定义关 → 带上整张网格（对方本地没有这张图）。
 *
 * @param config 当前关卡运行时配置
 * @param builtinLevelIndex 内置关序号；自定义关传 null
 * @param elapsedSec 我方用时（秒）；null 表示不带成绩
 */
export function buildShareCode(
  config: LevelRuntimeConfig,
  builtinLevelIndex: number | null,
  elapsedSec: number | null = null,
): string | null {
  if (builtinLevelIndex !== null) {
    return encodeBuiltinChallengeCode(builtinLevelIndex, elapsedSec);
  }
  const cells = config.cells;
  if (!cells || cells.length === 0) return null;
  return encodeCustomChallengeCode(cells, config.cols, config.rows, elapsedSec);
}

/**
 * 生成「挑战链接」：可直接粘到聊天软件的完整地址（Web 端用）。
 *
 * 微信端用 `shareAppMessage({ query })` 传参，不需要完整链接。
 */
export function buildChallengeLink(baseUrl: string, code: string): string {
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}challenge=${encodeURIComponent(code)}`;
}

/**
 * 结算对比：算出挑战结论。
 *
 * @param session 当前挑战会话（null 表示不是挑战局）
 * @param elapsedSec 我方用时
 * @param bestTimeSec 我方在该挑战码上的历史最佳（秒）
 */
export function evaluateChallenge(
  session: ChallengeSession | null,
  elapsedSec: number,
  bestTimeSec: number | undefined,
): ChallengeOutcome {
  const reference = session?.referenceTimeSec ?? null;
  const beaten = reference === null ? true : elapsedSec <= reference + 1e-6;
  const recordBroken = bestTimeSec === undefined || elapsedSec < bestTimeSec - 1e-6;
  const deltaSec = reference === null ? null : elapsedSec - reference;

  if (!session) {
    return {
      beaten: false,
      recordBroken,
      deltaSec: null,
      title: '通关！',
      body: `用时 ${elapsedSec.toFixed(1)} 秒`,
    };
  }

  const parts: string[] = [];
  if (reference === null) {
    parts.push('这是一场好友挑战');
  } else if (beaten) {
    parts.push(
      `挑战成功！用时 ${elapsedSec.toFixed(1)} 秒，快了对方 ${(reference - elapsedSec).toFixed(1)} 秒`,
    );
  } else {
    parts.push(
      `还差 ${(elapsedSec - reference).toFixed(1)} 秒 —— 对方用时 ${reference.toFixed(1)} 秒`,
    );
  }
  if (recordBroken) parts.push('刷新纪录 🏆');

  return {
    beaten,
    recordBroken,
    deltaSec,
    title: beaten ? '挑战成功！' : '差一点…',
    body: parts.join(' · '),
  };
}
