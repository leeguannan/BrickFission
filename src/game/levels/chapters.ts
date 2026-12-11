/**
 * 《碎砖大裂变》— 章节划分（内置 40 关 = 4 章 × 10 关）。
 *
 * 选关 UI（微信 Canvas HUD 与 Web DOM 面板）共用这份划分，
 * 保证两端页签文案、章节归属、星级统计口径完全一致。
 *
 * 纯数据模块：不 import 任何宿主环境 API。
 */

/** 章节数。 */
export const CHAPTER_COUNT = 4;

/** 每章关卡数。 */
export const LEVELS_PER_CHAPTER = 10;

/** 内置关卡总数（4 × 10）。 */
export const CHAPTER_LEVEL_TOTAL = CHAPTER_COUNT * LEVELS_PER_CHAPTER;

/** 章节名（自上而下对应第 1~4 章）。 */
export const CHAPTER_NAMES: readonly string[] = ['星尘初裂', '晶簇矿脉', '钢壁要塞', '裂变深渊'];

/** 选关页签文案：4 个章节 + 1 个试炼页签。 */
export const LEVEL_TAB_LABELS: readonly string[] = ['一 · 星尘', '二 · 晶簇', '三 · 钢壁', '四 · 深渊', '试炼'];

/** 选关页签总数。 */
export const LEVEL_TAB_COUNT = LEVEL_TAB_LABELS.length;

/** 试炼页签的索引（最后一页）。 */
export const TRIAL_TAB_INDEX = LEVEL_TAB_COUNT - 1;

/**
 * 内置关卡索引（0 基）→ 章节索引（0 基）。
 *
 * 越界（试炼关等）统一归到最后一章，仅用于兜底显示。
 */
export function chapterOfLevelIndex(index: number): number {
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(CHAPTER_COUNT - 1, Math.floor(index / LEVELS_PER_CHAPTER));
}

/** 章节索引 → 该章第一关的全局索引（0 基）。 */
export function chapterStartIndex(chapter: number): number {
  const safe = Math.max(0, Math.min(CHAPTER_COUNT - 1, Math.floor(chapter)));
  return safe * LEVELS_PER_CHAPTER;
}

/** 章节索引 → 章节名（越界回退到第 1 章）。 */
export function chapterName(chapter: number): string {
  const safe = Math.max(0, Math.min(CHAPTER_COUNT - 1, Math.floor(chapter)));
  return CHAPTER_NAMES[safe] ?? CHAPTER_NAMES[0]!;
}
