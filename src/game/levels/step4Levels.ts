/**
 * 《碎砖大裂变》— 裂变试炼关卡（Step 4：激光挡板 / 能量护网 / 再生护盾）。
 *
 * 设计约束（与既有 20 关内置关卡完全隔离）：
 *   - **不进入 `BUILTIN_LEVELS`**：不改动原 20 关的编号与通关结构，
 *     因此 `npm run test:bot` 的 V1 回归基线（17/20 + 全关 ≥70%）逐帧不受影响；
 *   - 通过 `mechanics` 显式开启新机制：`laserEvery`（激光挡板）、
 *     `safetyNet`（能量护网）、`regenSec`（再生护盾），可单独开启也可合流；
 *   - 未开启这些机制的关卡，核心引擎 100% 走原路径。
 *
 * 纯 TypeScript 数据模块：不含任何宿主环境 API，可在 Node 单测中直接 import。
 */

import type { BrickCell, LevelRuntimeConfig } from '../core/types.js';
import { definitionFromCells, toRuntimeConfig } from './LevelSchema.js';
import type { LevelDefinition } from './LevelSchema.js';

/** 试炼关卡统一网格尺寸（42 × 38，与内置关卡一致）。 */
const TRIAL_COLS = 42;
const TRIAL_ROWS = 38;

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
  return { role: 'STEEL', hp: 9999, maxHp: 9999, colorIndex: 7 };
}

/** 炸弹砖（击碎后引爆周围）。 */
function bombCell(colorIndex = 0): BrickCell {
  return { role: 'BOMB', hp: 1, maxHp: 1, colorIndex };
}

/** 棱镜砖（击碎后把球分裂）。 */
function prismCell(colorIndex = 5): BrickCell {
  return { role: 'PRISM', hp: 1, maxHp: 1, colorIndex };
}

/** 核心砖（击碎后充能技能）。 */
function coreCell(hp = 5, colorIndex = 3): BrickCell {
  return { role: 'CORE', hp, maxHp: hp, colorIndex };
}

/** 创建一张全空网格。 */
function createGrid(): BrickCell[] {
  const cells: BrickCell[] = [];
  for (let i = 0; i < TRIAL_COLS * TRIAL_ROWS; i += 1) cells.push(emptyCell());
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
    if (row < 0 || row >= TRIAL_ROWS) continue;
    for (let col = col0; col < col0 + width; col += 1) {
      if (col < 0 || col >= TRIAL_COLS) continue;
      cells[row * TRIAL_COLS + col] = make(col, row);
    }
  }
}

/** 棋盘格刷法（每隔 `step` 格放一块砖）。 */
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
    if (row < 0 || row >= TRIAL_ROWS) continue;
    for (let col = col0; col < col0 + width; col += 1) {
      if (col < 0 || col >= TRIAL_COLS) continue;
      if ((col + row) % step !== 0) continue;
      cells[row * TRIAL_COLS + col] = make(col, row);
    }
  }
}

/** 在指定格子上放置单块砖（越界忽略）。 */
function put(cells: BrickCell[], col: number, row: number, cell: BrickCell): void {
  if (col < 0 || col >= TRIAL_COLS || row < 0 || row >= TRIAL_ROWS) return;
  cells[row * TRIAL_COLS + col] = cell;
}

/** 刷一个矩形边框（厚度 `thickness`，`skip` 返回 true 的格子留空）。 */
function paintFrame(
  cells: BrickCell[],
  col0: number,
  row0: number,
  width: number,
  height: number,
  thickness: number,
  make: (col: number, row: number) => BrickCell,
  skip?: (col: number, row: number) => boolean,
): void {
  for (let row = row0; row < row0 + height; row += 1) {
    for (let col = col0; col < col0 + width; col += 1) {
      const onRing =
        row - row0 < thickness ||
        row0 + height - 1 - row < thickness ||
        col - col0 < thickness ||
        col0 + width - 1 - col < thickness;
      if (!onRing) continue;
      if (skip && skip(col, row)) continue;
      put(cells, col, row, make(col, row));
    }
  }
}

/* ------------------------------------------------------------------ */
/* 试炼 1：激光回廊（激光挡板）                                        */
/* ------------------------------------------------------------------ */

/**
 * 激光回廊：三层甲板 + 钢墙立柱分隔的回廊。
 *
 * 激光每 3 次接球发射一次，从挡板两侧垂直向上打穿第一块砖，
 * 因此玩家要主动「把挡板停到想打的那一列下面」——接球位置即瞄准。
 */
function buildLaserCells(): BrickCell[] {
  const cells = createGrid();

  // 顶层甲板：1 血整排，按 6 列一组换色，形成彩色灯带。
  paintRect(cells, 1, 1, 40, 3, (col) => normalCell(1, Math.floor(col / 6) % 6));

  // 第二层甲板：2 血砖，每 4 列留一个孔让球穿入上层。
  paintRect(cells, 2, 5, 38, 4, (col, row) => {
    if (col % 4 === 1) return emptyCell();
    return normalCell(2, (row + 2) % 6);
  });
  // 第三层：三个舱室，钢墙隔断；舱内上两排 3 血、下两排 2 血。
  const chambers: readonly { col0: number; width: number; color: number }[] = [
    { col0: 2, width: 11, color: 0 },
    { col0: 15, width: 12, color: 2 },
    { col0: 29, width: 11, color: 4 },
  ];
  for (const chamber of chambers) {
    paintRect(cells, chamber.col0, 10, chamber.width, 4, (_col, row) =>
      normalCell(row < 12 ? 3 : 2, (chamber.color + (row - 10)) % 6),
    );
  }
  paintRect(cells, 13, 10, 2, 4, () => steelCell());
  paintRect(cells, 27, 10, 2, 4, () => steelCell());

  // 回廊：两根钢墙立柱把下层切成三条通道，立柱之间是稀疏的 1 血砖。
  paintRect(cells, 9, 16, 2, 6, () => steelCell());
  paintRect(cells, 31, 16, 2, 6, () => steelCell());
  paintChecker(cells, 13, 16, 16, 3, 2, (col) => normalCell(1, (col + 3) % 6));
  paintChecker(cells, 2, 16, 6, 4, 2, (col) => normalCell(1, col % 6));
  paintChecker(cells, 34, 16, 6, 4, 2, (col) => normalCell(1, col % 6));

  // 特殊砖：中路核心砖（充能技能）、两侧炸弹、棱镜。
  put(cells, 20, 11, coreCell(5, 3));
  put(cells, 21, 11, coreCell(5, 3));
  put(cells, 20, 12, coreCell(5, 3));
  put(cells, 21, 12, coreCell(5, 3));
  put(cells, 6, 12, bombCell(0));
  put(cells, 35, 12, bombCell(0));
  put(cells, 4, 17, prismCell(5));
  put(cells, 37, 17, prismCell(5));

  return cells;
}

/* ------------------------------------------------------------------ */
/* 试炼 2：护网深渊（能量护网）                                        */
/* ------------------------------------------------------------------ */

/**
 * 护网深渊：带 6 条竖井的高耸砖塔，砖塔越往深处越硬。
 *
 * 竖井会让球直接贯穿到顶部再原路掉回，掉球风险极高；
 * 3 次能量护网是本关的「容错预算」，用完就只能靠走位。
 */
function buildNetCells(): BrickCell[] {
  const cells = createGrid();
  const shaftCols = new Set([3, 10, 17, 24, 31, 38]);

  paintRect(cells, 1, 1, 40, 24, (col, row) => {
    if (shaftCols.has(col)) return emptyCell();
    // 深处 3 血（紫）→ 中段 2 血（蓝）→ 近端 1 血（青 / 黄交替）。
    if (row <= 6) return normalCell(3, 4);
    if (row <= 14) return normalCell(2, 2);
    return normalCell(1, Math.floor(col / 3) % 2 === 0 ? 5 : 3);
  });

  // 横跨竖井的钢梁：给球提供横向回弹结构。
  paintRect(cells, 11, 13, 6, 1, () => steelCell());
  paintRect(cells, 25, 13, 6, 1, () => steelCell());

  // 顶层核心砖 + 规则散布的炸弹 + 竖井边缘的棱镜。
  put(cells, 20, 4, coreCell(5, 3));
  put(cells, 21, 4, coreCell(5, 3));
  const bombCols = [5, 12, 19, 26, 33, 40];
  for (const col of bombCols) {
    put(cells, col, 11, bombCell(0));
    put(cells, col, 21, bombCell(0));
  }
  const prismCols = [4, 11, 18, 25, 32, 39];
  for (const col of prismCols) {
    put(cells, col, 23, prismCell(5));
  }

  return cells;
}

/* ------------------------------------------------------------------ */
/* 试炼 3：再生矩阵（再生护盾）                                        */
/* ------------------------------------------------------------------ */

/**
 * 再生矩阵：三层同心要塞，受伤的砖 8 秒内没被打碎就会回血。
 *
 * 散弹式的乱打会被再生全部抹平，必须「集中火力一口气打穿一层」，
 * 炸弹是破开内环的关键。
 */
function buildRegenCells(): BrickCell[] {
  const cells = createGrid();

  // 外环：2 血橙砖，上下左右各留一个 2 格缺口。
  paintFrame(
    cells,
    2,
    2,
    38,
    23,
    2,
    () => normalCell(2, 6),
    (col, row) => (col === 20 || col === 21) || (row === 12 || row === 13),
  );

  // 内环：3 血紫砖，缺口开在左上角与右下角（与外环缺口错位）。
  paintFrame(
    cells,
    8,
    6,
    26,
    15,
    2,
    () => normalCell(3, 4),
    (col, row) => (col <= 9 && row <= 7) || (col >= 32 && row >= 19),
  );

  // 金库：2 血青砖包裹 2×2 的 6 血核心。
  paintRect(cells, 15, 10, 12, 7, (col, row) => normalCell(2, (col + row) % 2 === 0 ? 5 : 2));
  put(cells, 20, 12, coreCell(6, 3));
  put(cells, 21, 12, coreCell(6, 3));
  put(cells, 20, 13, coreCell(6, 3));
  put(cells, 21, 13, coreCell(6, 3));

  // 炸弹：内环四角内侧各一颗，诱导玩家用爆破代替硬啃。
  put(cells, 17, 9, bombCell(0));
  put(cells, 24, 9, bombCell(0));
  put(cells, 17, 17, bombCell(0));
  put(cells, 24, 17, bombCell(0));

  return cells;
}

/* ------------------------------------------------------------------ */
/* 试炼 4：裂变终章（三机制合流 + Boss + 轻肉鸽）                      */
/* ------------------------------------------------------------------ */

/**
 * 裂变终章：激光挡板 + 能量护网 + 再生护盾三机制合流，
 * 中央是带护盾的 Boss 核心砖，四角埋着能炸到 Boss 的炸弹。
 */
function buildFissionCells(): BrickCell[] {
  const cells = createGrid();

  // 两翼守卫：2 血砖棋盘格。
  paintChecker(cells, 2, 2, 10, 8, 2, (col) => normalCell(2, col % 2 === 0 ? 0 : 6));
  paintChecker(cells, 30, 2, 10, 8, 2, (col) => normalCell(2, col % 2 === 0 ? 6 : 0));

  // 钢墙护翼：保护 Boss 不被侧向乱球直接打穿。
  paintRect(cells, 12, 3, 3, 6, () => steelCell());
  paintRect(cells, 27, 3, 3, 6, () => steelCell());

  // Boss 核心砖（12 血，护盾 = round(12 × 0.3) = 4）。
  put(cells, 21, 5, normalCell(12, 2, BOSS_DROP_TAG));

  // 贴着 Boss 的四颗炸弹：引爆即可削 Boss 血量。
  put(cells, 20, 4, bombCell(0));
  put(cells, 22, 4, bombCell(0));
  put(cells, 20, 6, bombCell(0));
  put(cells, 22, 6, bombCell(0));

  // Boss 正下方的「护盾发生器」：2 血黄砖带。
  paintRect(cells, 16, 9, 10, 3, (col, row) => normalCell(2, (col + row) % 2 === 0 ? 3 : 6));

  // 下层战场：1~2 血砖棋盘格 + 核心砖 + 棱镜。
  paintChecker(cells, 3, 14, 36, 9, 3, (col, row) => normalCell(row < 18 ? 2 : 1, (col >> 1) % 6));
  put(cells, 10, 18, coreCell(5, 3));
  put(cells, 31, 18, coreCell(5, 3));
  put(cells, 20, 20, prismCell(5));
  put(cells, 21, 20, prismCell(5));

  // 三选一掉落砖（35% / 70% 阈值之外也保证有掉落点）。
  put(cells, 8, 3, normalCell(1, 5, BUFF_DROP_TAG));
  put(cells, 33, 3, normalCell(1, 5, BUFF_DROP_TAG));
  put(cells, 21, 11, normalCell(1, 5, BUFF_DROP_TAG));

  return cells;
}

/* ------------------------------------------------------------------ */
/* 导出                                                                */
/* ------------------------------------------------------------------ */

/** 裂变试炼关卡定义（激光回廊 / 护网深渊 / 再生矩阵 / 裂变终章）。 */
export const STEP4_TRIAL_LEVELS: readonly LevelDefinition[] = [
  definitionFromCells({
    id: 'step4_laser',
    name: '激光回廊',
    cols: TRIAL_COLS,
    rows: TRIAL_ROWS,
    cells: buildLaserCells(),
    mechanics: {
      initialSkills: { multiLaunch: 3, tripleSplit: 2 },
      laserEvery: 3,
      laserDamage: 1,
    },
  }),
  definitionFromCells({
    id: 'step4_net',
    name: '护网深渊',
    cols: TRIAL_COLS,
    rows: TRIAL_ROWS,
    cells: buildNetCells(),
    mechanics: {
      initialSkills: { multiLaunch: 3, tripleSplit: 2 },
      safetyNet: 3,
    },
  }),
  definitionFromCells({
    id: 'step4_regen',
    name: '再生矩阵',
    cols: TRIAL_COLS,
    rows: TRIAL_ROWS,
    cells: buildRegenCells(),
    mechanics: {
      initialSkills: { multiLaunch: 3, tripleSplit: 2 },
      regenSec: 8,
    },
  }),
  definitionFromCells({
    id: 'step4_fission',
    name: '裂变终章',
    cols: TRIAL_COLS,
    rows: TRIAL_ROWS,
    cells: buildFissionCells(),
    mechanics: {
      initialSkills: { multiLaunch: 4, tripleSplit: 3 },
      laserEvery: 4,
      laserDamage: 1,
      safetyNet: 2,
      regenSec: 10,
      bossMode: true,
      roguePoolId: 'step3_default',
    },
  }),
];

/** 裂变试炼关卡数量。 */
export const STEP4_TRIAL_LEVEL_COUNT = STEP4_TRIAL_LEVELS.length;

/** 取裂变试炼关卡定义（越界回退第 0 关）。 */
export function getStep4Level(index: number): LevelDefinition {
  if (!Number.isFinite(index)) return STEP4_TRIAL_LEVELS[0]!;
  const truncated = Math.trunc(index);
  if (truncated < 0 || truncated >= STEP4_TRIAL_LEVEL_COUNT) return STEP4_TRIAL_LEVELS[0]!;
  return STEP4_TRIAL_LEVELS[truncated]!;
}

/** 取裂变试炼关卡的 core 运行时配置（越界回退第 0 关）。 */
export function getStep4RuntimeConfig(index: number): LevelRuntimeConfig {
  return toRuntimeConfig(getStep4Level(index));
}
