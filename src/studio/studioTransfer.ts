/**
 * Level Studio 导入 / 导出 / 挑战码（纯逻辑，无 DOM，可在 node:test 中单测）。
 *
 * 三件事共用同一份"关卡文档"（StudioDocument）作为中间表示：
 *   1. **导出 JSON**：`LevelDefinition` 的 JSON 文本（与游戏侧内置关卡同一套 Schema）。
 *   2. **导入 JSON**：与导出严格互逆——导出的文本再导回来，必须还原出**完全相同**的关卡
 *      （名称 / 尺寸 / 每个格子的角色、血量、颜色、掉落标签全部一致）。
 *   3. **挑战码**：把网格编码成一段短字符串，这是设计成果从 Web 端搬到微信端的唯一通道。
 *
 * 关键取舍：挑战码格式（`game/levels/challengeCode.ts`）只承载 cols/rows/cells，
 * **不携带配色与机制配置**——这是格式本身的限制，界面需要如实告知用户。
 */
import {
  decodeRLE,
  definitionFromCells,
  serializeDefinition,
  validateDefinition,
  type LevelDefinition,
  type LevelMechanicsConfig,
} from '../game/levels/LevelSchema.js';
import { encodeCustomChallengeCode } from '../game/levels/challengeCode.js';
import type { BrickCell } from '../game/core/types.js';
import type { StudioState } from './studioModel.js';

/** 统一的操作结果：成功带值，失败带中文原因（界面可直接展示）。 */
export type StudioResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * 关卡文档：编辑器与各条产出通道（JSON / 挑战码 / 关卡库）之间的统一中间表示。
 */
export interface StudioDocument {
  /** 关卡 ID（导出 JSON 时写进 definition.id）。 */
  id: string;
  /** 关卡名称。 */
  name: string;
  /** 列数。 */
  cols: number;
  /** 行数。 */
  rows: number;
  /** 行优先展开的格子（长度 = cols × rows）。 */
  cells: BrickCell[];
  /** 机制配置（挑战码不携带，仅 JSON 带）。 */
  mechanics?: LevelMechanicsConfig;
}

/** 编辑状态 → 关卡文档（cells 复制一份，避免后续编辑污染已产出的文档）。 */
export function documentFromState(
  state: StudioState,
  id: string,
  name: string,
  mechanics?: LevelMechanicsConfig,
): StudioDocument {
  const doc: StudioDocument = {
    id,
    name,
    cols: state.cols,
    rows: state.rows,
    cells: state.cells.map((cell) => ({ ...cell })),
  };
  if (mechanics) doc.mechanics = mechanics;
  return doc;
}

/** 关卡文档 → LevelDefinition（走 schema 统一入口，调色板/RLE 由 schema 负责）。 */
export function definitionFromDocument(
  doc: StudioDocument,
): { ok: true; value: LevelDefinition } | { ok: false; error: string } {
  try {
    const def = definitionFromCells({
      id: doc.id,
      name: doc.name,
      cells: doc.cells,
      cols: doc.cols,
      rows: doc.rows,
      ...(doc.mechanics ? { mechanics: doc.mechanics } : {}),
    });
    return { ok: true, value: def };
  } catch (cause) {
    return { ok: false, error: `关卡数据无法转换为标准格式：${(cause as Error).message}` };
  }
}

/**
 * LevelDefinition → 关卡文档（cells 路径，保留 dropTag 等全部格子属性）。
 *
 * RLE 解码出现任何告警都视为失败：导入必须**精确还原**，
 * 带告警的网格说明有未知符号或行数不匹配，导回来会和原图对不上。
 */
export function documentFromDefinition(def: LevelDefinition): StudioResult<StudioDocument> {
  const decoded = decodeRLE(def.rleGrid, def.cols, def.rows, def.palette);
  if (decoded.warnings.length > 0) {
    return { ok: false, error: `关卡网格不完整或含未知符号：${decoded.warnings.join('；')}` };
  }
  const doc: StudioDocument = {
    id: def.id,
    name: def.name,
    cols: def.cols,
    rows: def.rows,
    cells: decoded.cells,
  };
  if (def.mechanics) doc.mechanics = def.mechanics;
  return { ok: true, value: doc };
}

/** 导出关卡 JSON 文本（与"导出 JSON"按钮一一对应）。 */
export function exportDocumentJson(doc: StudioDocument): StudioResult<string> {
  const def = definitionFromDocument(doc);
  if (!def.ok) return { ok: false, error: def.error };
  return { ok: true, value: serializeDefinition(def.value) };
}

/**
 * 导入关卡 JSON 文本。
 *
 * 非法 JSON / 非法关卡都要给出**清晰的中文原因**，绝不静默失败：
 *   - JSON 语法错误 → 解析器原始信息 + 上下文；
 *   - 顶层结构不对 → 明确说明；
 *   - 字段/调色板/RLE 不合法 → 汇总 schema 校验错误。
 */
export function importDocumentJson(text: string): StudioResult<StudioDocument> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return { ok: false, error: `关卡 JSON 解析失败：${(cause as Error).message}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '关卡 JSON 的顶层必须是一个对象' };
  }
  const def = parsed as LevelDefinition;
  const validation = validateDefinition(def);
  if (validation.errors.length > 0) {
    return { ok: false, error: `关卡校验失败：${validation.errors.join('；')}` };
  }
  return documentFromDefinition(def);
}

/**
 * 生成挑战码（Web → 微信端的搬运通道）。
 *
 * 失败原因：网格尺寸超出分享码上限（48×42）、格子过多导致码长超限，
 * 或含有分享码不支持的砖块角色。
 */
export function challengeCodeFromDocument(doc: StudioDocument): StudioResult<string> {
  const code = encodeCustomChallengeCode(doc.cells, doc.cols, doc.rows, null);
  if (!code) {
    return {
      ok: false,
      error: '挑战码生成失败：网格尺寸超出分享码上限（最多 48×42），或含有分享码不支持的砖块',
    };
  }
  return { ok: true, value: code };
}
