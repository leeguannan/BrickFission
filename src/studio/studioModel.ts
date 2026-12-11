/**
 * Level Studio 纯逻辑模型（无 DOM、无宿主 API，可在 node:test 中单测）。
 *
 * 负责网格编辑状态、笔刷写入与镜像对称；DOM 渲染与事件绑定见 StudioController。
 * 编辑器不是游戏主循环，笔刷按用户操作低频触发，允许就地替换单元格，
 * 不套用主循环的对象池红线。
 */
import { makeEmptyCell, makeNormalCell, makeSteelCell } from '../game/core/BrickGrid.js';
import type { BrickCell } from '../game/core/types.js';
import { definitionFromCells, type LevelDefinition, type LevelMechanicsConfig } from '../game/levels/LevelSchema.js';

/** 笔刷工具：普通砖 / 钢墙 / 橡皮 / 炸弹 / 棱镜 / 核心（Milestone 5 / Step 2）。 */
export type StudioTool = 'NORMAL' | 'STEEL' | 'ERASE' | 'BOMB' | 'PRISM' | 'CORE';

/** 特殊砖笔刷（Step 2）。 */
export type StudioSpecialTool = 'BOMB' | 'PRISM' | 'CORE';

/** 特殊砖的默认血量（与 `STANDARD_PALETTE` 的 M/L/K 保持一致，保证 RLE 无损往返）。 */
export const SPECIAL_BRICK_HP: Readonly<Record<StudioSpecialTool, number>> = {
  BOMB: 1,
  PRISM: 1,
  CORE: 5,
};

/**
 * 钢墙的颜色索引（与 `DEFAULT_BRICK_COLORS` 的钢灰一致）。
 *
 * 刻意用 7 而不是 core 默认的 0：Schema 解码时把 STEEL 的 colorIndex 强制为 7
 * （见 `LevelSchema.cellFromPaletteEntry`），若编辑器写 0，导出的调色板会多出一个
 * 动态符号、且再导入时颜色对不上——JSON 往返就不再等价了。
 */
export const STEEL_COLOR_INDEX = 7;

/** 是否为 Step 2 特殊砖笔刷。 */
export function isSpecialTool(tool: StudioTool): tool is StudioSpecialTool {
  return tool === 'BOMB' || tool === 'PRISM' || tool === 'CORE';
}

/** 镜像模式：不镜像 / 左右镜像 / 四象限镜像。 */
export type MirrorMode = 'NONE' | 'HORIZONTAL' | 'QUAD';

export interface StudioState {
  cols: number;
  rows: number;
  cells: BrickCell[];
  mirror: MirrorMode;
  /** 普通砖血量（1~4）。 */
  selectedHp: number;
  /** 普通砖颜色索引（0~7）。 */
  selectedColorIndex: number;
}

/** 新建空白编辑状态。 */
export function createStudioState(cols: number, rows: number): StudioState {
  const cells: BrickCell[] = new Array<BrickCell>(cols * rows);
  for (let i = 0; i < cells.length; i++) cells[i] = makeEmptyCell();
  return {
    cols,
    rows,
    cells,
    mirror: 'NONE',
    selectedHp: 1,
    selectedColorIndex: 0,
  };
}

/**
 * 改变网格尺寸（保留左上角重叠区域的砖块与当前笔刷 / 镜像设置）。
 *
 * 内置关卡的格宽是 `min(ARENA_WIDTH/cols, ARENA_HEIGHT/rows)`，
 * 所以换网格尺寸 = 换砖块大小：列数越少砖越大。
 */
export function resizeStudioState(state: StudioState, cols: number, rows: number): StudioState {
  const next = createStudioState(cols, rows);
  next.mirror = state.mirror;
  next.selectedHp = state.selectedHp;
  next.selectedColorIndex = state.selectedColorIndex;
  const copyCols = Math.min(cols, state.cols);
  const copyRows = Math.min(rows, state.rows);
  for (let r = 0; r < copyRows; r += 1) {
    for (let c = 0; c < copyCols; c += 1) {
      next.cells[r * cols + c] = { ...state.cells[r * state.cols + c]! };
    }
  }
  return next;
}

/** 从已有单元格数组复制一份编辑状态（Studio 导入/试玩的入口）。 */
export function createStudioStateFromCells(
  cols: number,
  rows: number,
  source: readonly BrickCell[],
): StudioState {
  const state = createStudioState(cols, rows);
  const count = Math.min(state.cells.length, source.length);
  for (let i = 0; i < count; i++) {
    const src = source[i]!;
    // 浅拷贝即可：BrickCell 为扁平数据，编辑时整体替换而非就地改字段。
    state.cells[i] = { ...src };
  }
  return state;
}

/** 计算某格在当前镜像模式下需要同步写入的所有坐标（含自身），去重。 */
export function mirroredPositions(
  cols: number,
  rows: number,
  col: number,
  row: number,
  mirror: MirrorMode,
): Array<{ col: number; row: number }> {
  const positions: Array<{ col: number; row: number }> = [{ col, row }];
  const seen = new Set<number>([row * cols + col]);
  const push = (c: number, r: number): void => {
    if (c < 0 || c >= cols || r < 0 || r >= rows) return;
    const key = r * cols + c;
    if (seen.has(key)) return;
    seen.add(key);
    positions.push({ col: c, row: r });
  };
  if (mirror === 'HORIZONTAL' || mirror === 'QUAD') {
    push(cols - 1 - col, row);
  }
  if (mirror === 'QUAD') {
    push(col, rows - 1 - row);
    push(cols - 1 - col, rows - 1 - row);
  }
  return positions;
}

/** 按当前笔刷与镜像模式在 (col,row) 落笔（同步对称格）。 */
export function paintAt(state: StudioState, col: number, row: number, tool: StudioTool): void {
  if (col < 0 || col >= state.cols || row < 0 || row >= state.rows) return;
  const positions = mirroredPositions(state.cols, state.rows, col, row, state.mirror);
  for (const p of positions) {
    state.cells[p.row * state.cols + p.col] = createBrushCell(state, tool);
  }
}

function createBrushCell(state: StudioState, tool: StudioTool): BrickCell {
  if (tool === 'STEEL') return makeSteelCell(STEEL_COLOR_INDEX);
  if (tool === 'ERASE') return makeEmptyCell();
  if (isSpecialTool(tool)) {
    // 特殊砖固定 colorIndex = 0，与 `STANDARD_PALETTE` 的 M/L/K 完全一致，
    // 保证 definitionFromCells 能命中标准符号（RLE 无损往返）。
    const hp = SPECIAL_BRICK_HP[tool];
    return { role: tool, hp, maxHp: hp, colorIndex: 0 };
  }
  const hp = Math.max(1, Math.min(4, Math.round(state.selectedHp)));
  const colorIndex = Math.max(0, Math.min(7, Math.round(state.selectedColorIndex)));
  return makeNormalCell(hp, colorIndex);
}

/** 整阵清空。 */
export function clearGrid(state: StudioState): void {
  for (let i = 0; i < state.cells.length; i++) state.cells[i] = makeEmptyCell();
}

/** 统计当前可破坏砖与钢墙数量（供 HUD 显示）。 */
export function countTiles(state: StudioState): { breakable: number; steel: number } {
  let breakable = 0;
  let steel = 0;
  for (const cell of state.cells) {
    if (cell.role === 'STEEL') steel++;
    else if (cell.role !== 'EMPTY') breakable++;
  }
  return { breakable, steel };
}

/** 把编辑结果转成可序列化/可评分的关卡定义。 */
export function toDefinition(
  state: StudioState,
  id: string,
  name: string,
  mechanics?: LevelMechanicsConfig,
): LevelDefinition {
  return definitionFromCells({
    id,
    name,
    cells: state.cells,
    cols: state.cols,
    rows: state.rows,
    ...(mechanics ? { mechanics } : {}),
  });
}
