/**
 * 《碎砖大裂变》(Brick Fission) — 商业化进度纯逻辑（Milestone 4）
 *
 * 实现 `docs/04_WECHAT_ADAPTATION_AND_ROADMAP.md` §3.1「商业化三循环」中的
 * **结算 / 商店** 侧规则：
 *   - 过关结算：基础金币 + 剩余比例奖励 + 首通奖励 + 全清奖励；
 *   - 激励广告「双倍金币」：结算金额翻倍（由调用方在看完广告后调用）；
 *   - 皮肤解锁：用金币永久解锁，或用激励广告免费试用 1 局。
 *
 * **技能补给已下线**：连发 / 分裂不再是可购买、可补给的主动技能，
 * 所有道具只能在本局内从天上获得（击碎砖块 → 掉落胶囊 → 挡板接住）。
 * 存档里的 `multiLaunchStock / tripleSplitStock` 仅为兼容旧存档而保留，
 * 读时忽略、写时不更新。
 *
 * 本模块是纯函数 + 纯数据，**不触碰宿主环境 API**，也不 import 渲染层，
 * 因此可以在 Node 环境直接单测（微信端与 Web 端共用同一份规则）。
 */
import type { PlayerSaveData } from './IPlatformAdapter.js';
import { createDefaultSaveData } from './IPlatformAdapter.js';

/** 挡板皮肤 ID（与 `src/game/render/SkinRegistry.ts` 的 ID 一致，但此处不 import 渲染层）。 */
export type PaddleSkinId = 'capsule_blue' | 'bamboo_green' | 'minimal_white';

/** 皮肤目录条目。 */
export interface SkinCatalogEntry {
  /** 皮肤 ID。 */
  id: PaddleSkinId;
  /** 展示名。 */
  displayName: string;
  /** 永久解锁所需金币（0 表示默认解锁）。 */
  price: number;
  /** 是否可用激励广告免费试用。 */
  trialAvailable: boolean;
}

/** 内置皮肤目录（价格由本项目标定，docs/04 只要求「用金币解锁竹节/极简白」）。 */
export const SKIN_CATALOG: readonly SkinCatalogEntry[] = [
  { id: 'capsule_blue', displayName: '经典蓝胶囊', price: 0, trialAvailable: false },
  { id: 'bamboo_green', displayName: '翠竹节', price: 120, trialAvailable: true },
  { id: 'minimal_white', displayName: '极简白', price: 200, trialAvailable: true },
];

/** 默认皮肤（一定处于已解锁集合内）。 */
export const DEFAULT_SKIN_ID: PaddleSkinId = 'capsule_blue';

/** 过关基础金币。 */
export const CLEAR_BASE_COINS = 10;
/** 过关按剩余比例追加的金币系数（剩余比例 × 20，最多 +20）。 */
export const CLEAR_REMAINING_COIN_FACTOR = 20;
/** 首次通关额外金币。 */
export const CLEAR_FIRST_CLEAR_BONUS = 20;
/** 全清（剩余可破坏砖为 0）额外金币。 */
export const CLEAR_PERFECT_BONUS = 10;

/** 皮肤目录查询（未知 ID 返回 null）。 */
export function findSkin(id: string): SkinCatalogEntry | null {
  for (const entry of SKIN_CATALOG) {
    if (entry.id === id) return entry;
  }
  return null;
}

/**
 * 存档规范化：把任意来源（localStorage / wx storage / 旧版本）的数据合并成合法存档。
 *
 * 该函数是存档唯一事实源，WebAdapter 与 WechatAdapter 都复用它。
 */
export function normalizeSaveData(raw: unknown): PlayerSaveData {
  const base = createDefaultSaveData();
  if (!raw || typeof raw !== 'object') return base;
  const input = raw as Partial<PlayerSaveData> & Record<string, unknown>;

  const unlockedLevel = Number(input.unlockedLevel);
  if (Number.isFinite(unlockedLevel) && unlockedLevel >= 1) {
    base.unlockedLevel = Math.floor(unlockedLevel);
  }

  const coins = Number(input.coins);
  if (Number.isFinite(coins) && coins >= 0) {
    base.coins = Math.floor(coins);
  }

  // 旧存档里的技能库存（multiLaunchStock / tripleSplitStock）**读时忽略**：
  // 技能已全部改为局内掉落道具，不再有任何库存与补给入口。

  if (typeof input.muted === 'boolean') {
    base.muted = input.muted;
  }

  const selectedSkin = input.selectedPaddleSkin;
  if (typeof selectedSkin === 'string') {
    base.selectedPaddleSkin = selectedSkin as PlayerSaveData['selectedPaddleSkin'];
  }

  if (Array.isArray(input.unlockedSkins)) {
    const skins = new Set<string>([DEFAULT_SKIN_ID]);
    for (const id of input.unlockedSkins) {
      if (typeof id === 'string' && findSkin(id)) skins.add(id);
    }
    base.unlockedSkins = Array.from(skins);
  }

  // 旧存档迁移（无 saveVersion）：Milestone 4 之前不存在皮肤解锁机制，
  // 旧默认存档把三款皮肤全部解锁，这些并非玩家赚取到的资产，
  // 因此在迁移时回收为「仅基础皮肤」，保证 M4 商业化起点一致。
  const legacy = typeof input.saveVersion !== 'number';
  if (legacy) {
    base.unlockedSkins = [DEFAULT_SKIN_ID];
  }

  if (input.stars && typeof input.stars === 'object') {
    const stars: Record<string, number> = {};
    for (const [key, value] of Object.entries(input.stars as Record<string, unknown>)) {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 1 && n <= 3) {
        stars[key] = Math.floor(n);
      }
    }
    base.stars = stars;
  }

  if (typeof input.musicMuted === 'boolean') {
    base.musicMuted = input.musicMuted;
  }

  if (typeof input.haptics === 'boolean') {
    base.haptics = input.haptics;
  }

  // 新手引导标记：旧存档缺省视为「未完成」，保证老玩家升级后也会看到一次引导。
  if (typeof input.tutorialDone === 'boolean') {
    base.tutorialDone = input.tutorialDone;
  }

  if (input.bestTimesSec && typeof input.bestTimesSec === 'object') {
    const times: Record<string, number> = {};
    for (const [key, value] of Object.entries(input.bestTimesSec as Record<string, unknown>)) {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) {
        times[key] = seconds;
      }
    }
    base.bestTimesSec = times;
  }

  // 选中的皮肤必须处于已解锁集合内，否则回退默认皮肤。
  if (!base.unlockedSkins.includes(base.selectedPaddleSkin)) {
    base.selectedPaddleSkin = DEFAULT_SKIN_ID;
  }

  return base;
}

/** 皮肤是否已解锁。 */
export function isSkinUnlocked(save: PlayerSaveData, skinId: string): boolean {
  return save.unlockedSkins.includes(skinId as PaddleSkinId);
}

/** 金币是否足以解锁该皮肤。 */
export function canAffordSkin(save: PlayerSaveData, skinId: string): boolean {
  const entry = findSkin(skinId);
  if (!entry) return false;
  return save.coins >= entry.price;
}

/**
 * 用金币永久解锁皮肤并立即选中。
 *
 * @returns 是否解锁成功（已解锁 / 金币不足 / 未知皮肤时为 false）。
 */
export function unlockSkin(save: PlayerSaveData, skinId: string): boolean {
  const entry = findSkin(skinId);
  if (!entry) return false;
  if (isSkinUnlocked(save, skinId)) {
    save.selectedPaddleSkin = entry.id;
    return true;
  }
  if (save.coins < entry.price) return false;
  save.coins -= entry.price;
  save.unlockedSkins = Array.from(new Set([...save.unlockedSkins, entry.id]));
  save.selectedPaddleSkin = entry.id;
  return true;
}

/** 试用皮肤（不写入存档，由调用方在本次会话内使用）。 */
export function canTrialSkin(skinId: string): boolean {
  const entry = findSkin(skinId);
  return entry !== null && entry.trialAvailable;
}

/** 过关结算参数。 */
export interface ClearRewardOptions {
  /** 本局剩余可破坏砖比例（0~1）。 */
  remainingRatio: number;
  /** 是否首次通关该关卡。 */
  firstClear: boolean;
  /** 是否通过激励广告翻倍。 */
  doubled: boolean;
}

/** 计算过关金币奖励（不修改存档）。 */
export function clearRewardCoins(options: ClearRewardOptions): number {
  const ratio = Number.isFinite(options.remainingRatio)
    ? Math.max(0, Math.min(options.remainingRatio, 1))
    : 0;
  let coins = CLEAR_BASE_COINS + Math.round(ratio * CLEAR_REMAINING_COIN_FACTOR);
  if (options.firstClear) coins += CLEAR_FIRST_CLEAR_BONUS;
  if (ratio <= 0) coins += CLEAR_PERFECT_BONUS;
  if (options.doubled) coins *= 2;
  return Math.max(0, Math.floor(coins));
}

/** 结算：发放金币并返回实际发放数量。 */
export function grantClearReward(
  save: PlayerSaveData,
  options: ClearRewardOptions,
): number {
  const coins = clearRewardCoins(options);
  save.coins += coins;
  return coins;
}

/* ------------------------------------------------------------------ */
/* 星级评价（纯表现 / 元系统：不影响任何物理与破碎时序）               */
/* ------------------------------------------------------------------ */

/**
 * 星级门槛（秒）：`[三星上限, 二星上限]`，一星 = 通关即可。
 *
 * 门槛由内置关卡的 AI 通关用时标定：三星 = AI 用时 × 1.3（向上取整到 5s），
 * 二星 = AI 用时 × 2.2（向上取整到 10s），并对前两关加 60s / 120s 的新手保底。
 * AI 未在 300s 内通关的关卡按 300s 计。裂变试炼关卡按砖量估算。
 * 关卡 ID 不在表内时用 {@link DEFAULT_STAR_PAR_SEC}。
 */
export const LEVEL_STAR_PAR_SEC: Readonly<Record<string, readonly [number, number]>> = {
  'builtin-01': [60, 120],
  'builtin-02': [60, 120],
  'builtin-03': [135, 230],
  'builtin-04': [370, 620],
  'builtin-05': [170, 290],
  'builtin-06': [390, 660],
  'builtin-07': [390, 660],
  'builtin-08': [340, 580],
  'builtin-09': [390, 660],
  'builtin-10': [315, 540],
  'builtin-11': [115, 200],
  'builtin-12': [110, 190],
  'builtin-13': [125, 210],
  'builtin-14': [105, 180],
  'builtin-15': [120, 200],
  'builtin-16': [150, 260],
  'builtin-17': [180, 300],
  'builtin-18': [185, 310],
  'builtin-19': [315, 540],
  'builtin-20': [220, 370],
  // 裂变试炼（Step 4）：按砖量与机制强度估算，后续可用机器人用时复核。
  'step4_laser': [210, 420],
  'step4_net': [240, 480],
  'step4_regen': [240, 480],
  'step4_fission': [300, 600],
};

/** 未标定关卡（Step 3 演示关 / 挑战关）的默认门槛。 */
export const DEFAULT_STAR_PAR_SEC: readonly [number, number] = [150, 300];

/** 每颗星额外奖励的金币。 */
export const STAR_BONUS_COINS = 5;

/** 按通关用时评星（1~3）。 */
export function starsForTime(levelId: string, elapsedSec: number): number {
  const par = LEVEL_STAR_PAR_SEC[levelId] ?? DEFAULT_STAR_PAR_SEC;
  const seconds = Number.isFinite(elapsedSec) ? elapsedSec : Number.POSITIVE_INFINITY;
  if (seconds <= par[0]) return 3;
  if (seconds <= par[1]) return 2;
  return 1;
}

/** 某关已获得的最佳星级（0 = 未通关）。 */
export function starsOf(save: PlayerSaveData, levelId: string): number {
  const stars = save.stars[levelId];
  return typeof stars === 'number' ? stars : 0;
}

/** 记录星级（只升不降），返回是否刷新了纪录。 */
export function recordStars(save: PlayerSaveData, levelId: string, stars: number): boolean {
  const value = Math.max(1, Math.min(3, Math.floor(stars)));
  if (value <= starsOf(save, levelId)) return false;
  save.stars[levelId] = value;
  return true;
}

/** 星级奖励金币（按本次获得的星级数计）。 */
export function starBonusCoins(stars: number): number {
  return Math.max(0, Math.min(3, Math.floor(stars))) * STAR_BONUS_COINS;
}

/**
 * 距下一档星级还差多少秒（已满三星返回 null）。
 *
 * 语义是「比下一档门槛慢了 X 秒」，结算面板用它给玩家一个可追赶的目标。
 */
export function nextStarGapSec(levelId: string, elapsedSec: number): number | null {
  const par = LEVEL_STAR_PAR_SEC[levelId] ?? DEFAULT_STAR_PAR_SEC;
  if (elapsedSec <= par[0]) return null;
  return elapsedSec <= par[1] ? elapsedSec - par[0] : elapsedSec - par[1];
}

/** 过关结算结论（双端外壳共用同一份计算，避免星级 / 金币口径分叉）。 */
export interface ClearSettlement {
  /** 本局星级（1~3）。 */
  stars: number;
  /** 结算后该关的最佳星级（未通关过为 1）。 */
  bestStars: number;
  /** 是否刷新了该关的星级纪录。 */
  newStarRecord: boolean;
  /** 是否刷新了该关的最佳用时。 */
  newBestTime: boolean;
  /** 基础结算金币（基础 + 剩余比例 + 首通 + 全清，未翻倍）。 */
  baseCoins: number;
  /** 星级奖励金币（未翻倍）。 */
  starCoins: number;
  /** 本次实际到账金币（`baseCoins + starCoins`）。 */
  totalCoins: number;
  /** 结算后该关的最佳用时（秒）；无则 null。 */
  bestTimeSec: number | null;
}

/** `settleClear` 的入参。 */
export interface SettleClearOptions {
  levelId: string;
  /** 本局用时（秒）。 */
  elapsedSec: number;
  /** 本局剩余可破坏砖比例（0~1）。 */
  remainingRatio: number;
  /** 是否首次通关该关卡。 */
  firstClear: boolean;
}

/**
 * 过关结算（**唯一入口**，Web 端与微信端共用）：
 *   - 评星并记录星级 / 最佳用时（只升不降）；
 *   - 发放基础结算金币 + 星级奖励金币。
 *
 * 「双倍金币」由调用方在看完激励广告后自行再发一份 `totalCoins`。
 */
export function settleClear(save: PlayerSaveData, options: SettleClearOptions): ClearSettlement {
  const stars = starsForTime(options.levelId, options.elapsedSec);
  const newStarRecord = recordStars(save, options.levelId, stars);
  const newBestTime = recordBestTime(save, options.levelId, options.elapsedSec);
  const baseCoins = clearRewardCoins({
    remainingRatio: options.remainingRatio,
    firstClear: options.firstClear,
    doubled: false,
  });
  const starCoins = starBonusCoins(stars);
  save.coins += baseCoins + starCoins;
  const bestTime = save.bestTimesSec[options.levelId];
  return {
    stars,
    bestStars: starsOf(save, options.levelId),
    newStarRecord,
    newBestTime,
    baseCoins,
    starCoins,
    totalCoins: baseCoins + starCoins,
    bestTimeSec: typeof bestTime === 'number' ? bestTime : null,
  };
}

/** 解锁下一关（只增不减）。 */
export function unlockNextLevel(save: PlayerSaveData, clearedLevelIndex: number): number {
  const next = clearedLevelIndex + 2; // 关卡号从 1 开始
  if (next > save.unlockedLevel) {
    save.unlockedLevel = next;
  }
  return save.unlockedLevel;
}

/**
 * 技能额度记账状态。
 *
 * - `quota`：**本关初始配额**（每关重置，不写盘，来源为关卡配置）；
 * - `extra`：**全局额外库存**（广告/购买获得，写盘，跨关保留）。
 *
 * @deprecated 技能补给已下线：Web 端不再调用，微信端仍在过渡期使用，
 *             待微信外壳移除技能入口后即可整体删除。
 */
export interface SkillCreditState {
  quota: number;
  extra: number;
}

/**
 * 消耗一次技能额度：优先扣本关配额，配额耗尽后才扣全局额外库存。
 *
 * `usedExtra` 为 true 表示本次消耗动用了全局库存，
 * 调用方必须**真实扣减并写盘**，否则会出现"重开即回满"的刷技能漏洞。
 *
 * @deprecated 技能补给已下线（见 {@link SkillCreditState} 的说明）。
 */
export function consumeSkillCredit(
  state: SkillCreditState,
): SkillCreditState & { usedExtra: boolean } {
  const quota = Number.isFinite(state.quota) ? Math.max(0, Math.floor(state.quota)) : 0;
  const extra = Number.isFinite(state.extra) ? Math.max(0, Math.floor(state.extra)) : 0;
  if (quota > 0) return { quota: quota - 1, extra, usedExtra: false };
  if (extra > 0) return { quota: 0, extra: extra - 1, usedExtra: true };
  return { quota: 0, extra: 0, usedExtra: false };
}

/** 记录每关最佳秒数（只保留更快成绩），返回是否刷新纪录。 */
export function recordBestTime(
  save: PlayerSaveData,
  levelId: string,
  elapsedSec: number,
): boolean {
  if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return false;
  const current = save.bestTimesSec[levelId];
  if (current !== undefined && current <= elapsedSec) return false;
  save.bestTimesSec[levelId] = elapsedSec;
  return true;
}
