/**
 * 《碎砖大裂变》— Milestone 7 / Step 3 演示关卡（轻肉鸽 / Boss / 旋转靶心）。
 *
 * 设计约束（与既有 20 关内置关卡完全隔离）：
 *   - **不进入 `BUILTIN_LEVELS`**：不改动原 20 关的编号与通关结构，
 *     因此 `npm run test:bot` 的 V1 回归基线（17/20 + 全关 ≥70%）逐帧不受影响；
 *   - 通过 `mechanics` 显式开启 Step 3 能力：
 *     `roguePoolId`（三选一词条）、`bossMode`（像素 Boss）、
 *     `rotationSpeedDegPerSec` + `rotationSize`（旋转靶心）；
 *   - 未开启这些能力的关卡，核心引擎 100% 走原路径。
 *
 * 纯 TypeScript 数据模块：不含任何宿主环境 API，可在 Node 单测中直接 import。
 */

import type { BrickCell, LevelRuntimeConfig } from '../core/types.js';
import { definitionFromCells, toRuntimeConfig } from './LevelSchema.js';
import type { LevelDefinition } from './LevelSchema.js';

/** 演示关卡统一网格尺寸（42 × 38，与内置关卡一致）。 */
const DEMO_COLS = 42;
const DEMO_ROWS = 38;

/** 三选一掉落标签（与 core 常量 ROGUE_DROP_TAG 一致）。 */
const BUFF_DROP_TAG = 'buff_3choose1';
/** Boss 核心砖掉落标签（与 core 常量 BOSS_DROP_TAG 一致）。 */
const BOSS_DROP_TAG = 'boss_core';

/** 空位砖。 */
function emptyCell(): BrickCell {
  return { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 };
}

/** 普通砖。 */
function normalCell(hp = 1, colorIndex = 0, dropTag?: string): BrickCell {
  const cell: BrickCell = { role: 'NORMAL', hp, maxHp: hp, colorIndex };
  if (dropTag) cell.dropTag = dropTag;
  return cell;
}

/** 钢墙砖。 */
function steelCell(): BrickCell {
  return { role: 'STEEL', hp: 9999, maxHp: 9999, colorIndex: 0 };
}

/** 创建一张全空网格。 */
function createGrid(): BrickCell[] {
  const cells: BrickCell[] = [];
  for (let i = 0; i < DEMO_COLS * DEMO_ROWS; i += 1) cells.push(emptyCell());
  return cells;
}

/** 在网格上刷一块矩形。 */
function paintRect(
  cells: BrickCell[],
  col0: number,
  row0: number,
  width: number,
  height: number,
  make: (col: number, row: number) => BrickCell,
): void {
  for (let row = row0; row < row0 + height; row += 1) {
    if (row < 0 || row >= DEMO_ROWS) continue;
    for (let col = col0; col < col0 + width; col += 1) {
      if (col < 0 || col >= DEMO_COLS) continue;
      cells[row * DEMO_COLS + col] = make(col, row);
    }
  }
}

/** 棋盘格刷法（每隔一格放一块砖）。 */
function paintChecker(
  cells: BrickCell[],
  col0: number,
  row0: number,
  width: number,
  height: number,
  step: number,
  make: (col: number, row: number) => BrickCell,
): void {
  for (let row = row0; row < row0 + height; row += 1) {
    if (row < 0 || row >= DEMO_ROWS) continue;
    for (let col = col0; col < col0 + width; col += 1) {
      if (col < 0 || col >= DEMO_COLS) continue;
      if ((col + row) % step !== 0) continue;
      cells[row * DEMO_COLS + col] = make(col, row);
    }
  }
}

/** 是否为三选一掉落砖。 */
function isBuffCell(cell: BrickCell): boolean {
  return cell.dropTag === BUFF_DROP_TAG;
}

/** 是否为 Boss 核心砖。 */
function isBossCell(cell: BrickCell): boolean {
  return cell.dropTag === BOSS_DROP_TAG;
}

/* ------------------------------------------------------------------ */
/* 演示关 1：轻肉鸽三选一                                                */
/* ------------------------------------------------------------------ */

/**
 * 轻肉鸽演示关：三处 `buff_3choose1` 掉落砖 + 击碎 35% / 70% 阈值触发。
 */
function buildRogueCells(): BrickCell[] {
  const cells = createGrid();

  // 顶部三行：稀疏 1 血砖，内含 3 块三选一掉落砖。
  paintChecker(cells, 2, 1, 38, 3, 2, (col, row) => {
    if (row === 2 && (col === 8 || col === 20 || col === 34)) {
      return normalCell(1, col % 7, BUFF_DROP_TAG);
    }
    return normalCell(1, col % 7);
  });

  // 中段：2 血砖带。
  paintChecker(cells, 4, 5, 34, 3, 3, (col) => normalCell(2, (col + 2) % 7));

  // 下段：1 血砖阵列。
  paintChecker(cells, 6, 9, 30, 3, 2, (col) => normalCell(1, (col + 4) % 7));

  // 底部：3 血砖少量点缀 + 中路钢墙立柱。
  paintChecker(cells, 8, 14, 26, 2, 4, (col) => normalCell(3, (col + 5) % 7));
  paintRect(cells, 20, 18, 2, 5, () => steelCell());

  return cells;
}

/* ------------------------------------------------------------------ */
/* 演示关 2：像素 Boss                                                   */
/* ------------------------------------------------------------------ */

/**
 * Boss 演示关：单块高血量 Boss 核心砖（带 `boss_core` 标签）+ 环绕普通砖。
 */
function buildBossCells(): BrickCell[] {
  const cells = createGrid();

  // 环绕防线（先铺普通砖）。
  paintChecker(cells, 4, 1, 34, 3, 2, (col) => normalCell(2, col % 7));
  paintChecker(cells, 6, 5, 30, 3, 3, (col) => normalCell(1, (col + 3) % 7));
  paintChecker(cells, 8, 9, 26, 2, 2, (col) => normalCell(2, (col + 1) % 7));

  // Boss 核心砖（血量 12，护盾 = round(12 * 0.3) = 4）；最后铺，避免被普通砖覆盖。
  cells[3 * DEMO_COLS + 21] = normalCell(12, 2, BOSS_DROP_TAG);

  // 两侧钢墙立柱。
  paintRect(cells, 2, 1, 1, 12, () => steelCell());
  paintRect(cells, 39, 1, 1, 12, () => steelCell());

  return cells;
}

/* ------------------------------------------------------------------ */
/* 演示关 3：旋转靶心                                                   */
/* ------------------------------------------------------------------ */

/**
 * 旋转靶心演示关：中心 6×6 区域整体顺时针旋转（18°/秒 → 每 5 秒转 90°）。
 */
function buildRotationCells(): BrickCell[] {
  const cells = createGrid();

  // 旋转区域（与 core 的旋转区域计算一致：列 18 起、行 2 起、边长 6）。
  paintRect(cells, 18, 2, 6, 6, (col) => normalCell(2, col % 7));

  // 静态砖阵。
  paintChecker(cells, 2, 1, 14, 3, 2, (col) => normalCell(1, col % 7));
  paintChecker(cells, 26, 1, 14, 3, 2, (col) => normalCell(1, (col + 2) % 7));
  paintChecker(cells, 4, 6, 34, 3, 3, (col) => normalCell(1, (col + 4) % 7));
  paintChecker(cells, 8, 11, 26, 2, 2, (col) => normalCell(2, (col + 3) % 7));

  return cells;
}

/* ------------------------------------------------------------------ */
/* 导出                                                                */
/* ------------------------------------------------------------------ */

/** Step 3 演示关卡定义（轻肉鸽 / Boss / 旋转靶心）。 */
export const STEP3_DEMO_LEVELS: readonly LevelDefinition[] = [
  definitionFromCells({
    id: 'step3_rogue',
    name: '轻肉鸽试炼',
    cols: DEMO_COLS,
    rows: DEMO_ROWS,
    cells: buildRogueCells(),
    mechanics: { roguePoolId: 'step3_default' },
  }),
  definitionFromCells({
    id: 'step3_boss',
    name: '像素核心',
    cols: DEMO_COLS,
    rows: DEMO_ROWS,
    cells: buildBossCells(),
    mechanics: { bossMode: true },
  }),
  definitionFromCells({
    id: 'step3_rotation',
    name: '旋转靶心',
    cols: DEMO_COLS,
    rows: DEMO_ROWS,
    cells: buildRotationCells(),
    mechanics: { rotationSpeedDegPerSec: 18, rotationSize: 6 },
  }),
];

/** Step 3 演示关卡数量。 */
export const STEP3_DEMO_LEVEL_COUNT = STEP3_DEMO_LEVELS.length;

/** 取 Step 3 演示关卡定义（越界回退第 0 关）。 */
export function getStep3Level(index: number): LevelDefinition {
  if (!Number.isFinite(index)) return STEP3_DEMO_LEVELS[0]!;
  const truncated = Math.trunc(index);
  if (truncated < 0 || truncated >= STEP3_DEMO_LEVEL_COUNT) return STEP3_DEMO_LEVELS[0]!;
  return STEP3_DEMO_LEVELS[truncated]!;
}

/** 取 Step 3 演示关卡的 core 运行时配置（越界回退第 0 关）。 */
export function getStep3RuntimeConfig(index: number): LevelRuntimeConfig {
  return toRuntimeConfig(getStep3Level(index));
}

/**
 * 统计演示关卡里的三选一 / Boss 掉落砖数量（供单测断言）。
 */
export function countStep3DropBricks(index: number): { buff: number; boss: number } {
  const level = getStep3Level(index);
  let buff = 0;
  let boss = 0;
  // 直接基于运行时配置统计（cells 路径保留 dropTag）。
  const config = toRuntimeConfig(level);
  for (const cell of config.cells ?? []) {
    if (isBuffCell(cell)) buff += 1;
    if (isBossCell(cell)) boss += 1;
  }
  return { buff, boss };
}
