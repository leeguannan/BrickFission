/**
 * 内置关卡库（2026-12-10 重建：20 关 → 40 关 / 4 章 × 10 关）。
 *
 * 数据由 `scripts/generate-builtin-levels.ts` 依据 `scripts/level-blueprints.ts` 生成：
 *   - 砖量 48 → 580 逐关递增，格宽 24 → 16 逐章收窄（前期砖大而少，后期高密度）；
 *   - 机制按章叠加：第 1 章 1 血 → 第 2 章 2 血 + 炸弹 + 棱镜 → 第 3 章钢墙 + 核心 + 3 血 → 第 4 章全机制；
 *   - 每关都通过 `validateDefinition` 硬校验与 `scoreLevel` 死区/封门检查。
 *
 * 本模块只做加载期校验与运行时访问，不含生成逻辑，保证主包零评分开销。
 */
import type { LevelRuntimeConfig } from '../core/types.js';
import { BUILTIN_LEVEL_DATA } from './builtinLevelData.js';
import { toRuntimeConfig, validateDefinition, type LevelDefinition } from './LevelSchema.js';
import { CHAPTER_COUNT, chapterOfLevelIndex } from './chapters.js';

/** 模块加载期一次性校验：静态数据若被破坏，立即 fail-fast，不把废关带进运行时。 */
const hydrated: readonly LevelDefinition[] = BUILTIN_LEVEL_DATA.map((def, index) => {
  const result = validateDefinition(def);
  if (result.errors.length > 0) {
    throw new Error(`内置关卡 #${index + 1}(${def.id}) 校验失败: ${result.errors.join('; ')}`);
  }
  return def;
});

/** 20 个精选关卡（只读）。 */
export const BUILTIN_LEVELS: readonly LevelDefinition[] = hydrated;

/** 内置关卡数量。 */
export const BUILTIN_LEVEL_COUNT: number = hydrated.length;

/**
 * 按索引取内置关卡，越界回退到第 0 关，保证 UI 与引擎永远拿到合法定义。
 */
export function getBuiltinLevel(index: number): LevelDefinition {
  const safe = Number.isInteger(index) && index >= 0 && index < hydrated.length ? index : 0;
  return hydrated[safe]!;
}

/**
 * 按索引取可直接喂给 GameEngine 的运行时配置（cells 路径，保留 dropTag）。
 *
 * 内置 40 关**默认开启局内掉落**：按章套用 `BUILTIN_CHAPTER_DROP_CONFIGS`，
 * 掉落配置在这里补上（而不是写进自动生成的 `builtinLevelData.ts`），
 * 这样生成器只管砖阵、掉落数值单独一处可调。
 */
export function getBuiltinRuntimeConfig(index: number): LevelRuntimeConfig {
  // 越界回退到第 0 关：掉落配置必须跟着**同一关**走，
  // 否则会出现「拿到第 0 关的砖阵、却套了第 4 章掉落」的错配。
  const safe = Number.isInteger(index) && index >= 0 && index < hydrated.length ? index : 0;
  const config = toRuntimeConfig(hydrated[safe]!);
  const drops = getChapterDropConfig(safe);
  if (!drops) return config;
  config.mechanics = { ...config.mechanics, drops };
  return config;
}

/* ------------------------------------------------------------------ */
/* 局内掉落道具：按章配置                                              */
/* ------------------------------------------------------------------ */

/** 一章的掉落道具配置（对应内核 `DropRuntimeConfig`）。 */
export interface ChapterDropConfig {
  /** 每击碎一块砖的掉落概率（0~1）。 */
  chance: number;
  /** 掉落中惩罚的占比（0~1）。 */
  penaltyRatio: number;
  /** 两次掉落的最小间隔（秒）。 */
  cooldownSec: number;
  /** 「久未掉落」保底间隔（秒）：超过该时长后下一次击碎必掉。 */
  maxIdleSec: number;
}

/**
 * 四章的掉落配置表（难度随章节递增）。
 *
 * 设计口径（频率按**实测击碎速率**定，而不是只看概率数字）：
 *   - 掉落实际频率 ≈ min(击碎速率 × chance, 1 / cooldownSec)，
 *     再由 `maxIdleSec` 兜底（砖少的关卡也一定看得到掉落）；
 *   - **惩罚占比逐章递增**：第 1 章几乎只有奖励（5%），第 4 章奖惩接近各半（46%）；
 *   - **掉落频率逐章上升**：概率 0.24 → 0.32、冷却 1.6s → 1.2s
 *     （后期砖碎得快，掉落自然也更密）；
 *   - **保底间隔逐章变长**：前期 8s（砖少的关卡也能尽早见到掉落），
 *     后期 14s（后期掉落本来就密，不必再靠保底兜）。
 */
export const BUILTIN_CHAPTER_DROP_CONFIGS: readonly ChapterDropConfig[] = [
  { chance: 0.24, penaltyRatio: 0.05, cooldownSec: 1.6, maxIdleSec: 8 },
  { chance: 0.26, penaltyRatio: 0.18, cooldownSec: 1.5, maxIdleSec: 10 },
  { chance: 0.29, penaltyRatio: 0.32, cooldownSec: 1.35, maxIdleSec: 12 },
  { chance: 0.32, penaltyRatio: 0.46, cooldownSec: 1.2, maxIdleSec: 14 },
];

/**
 * 取某关所属章节的掉落配置；索引非法时返回 null（= 本关不掉落）。
 *
 * @param index 关卡索引（0 基，须落在内置关卡范围内）。
 */
export function getChapterDropConfig(index: number): ChapterDropConfig | null {
  if (!Number.isInteger(index) || index < 0 || index >= hydrated.length) return null;
  const chapter = chapterOfLevelIndex(index);
  if (chapter < 0 || chapter >= CHAPTER_COUNT) return null;
  const config = BUILTIN_CHAPTER_DROP_CONFIGS[chapter];
  return config ? { ...config } : null;
}
