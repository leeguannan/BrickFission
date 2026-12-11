/**
 * Level Studio 关卡库（纯逻辑，无 DOM、无宿主 API，可在 node:test 中单测）。
 *
 * 背景：产品方反馈「设计器能导出但存不住」——设计成果无法沉淀。
 * 本模块定义关卡库的数据契约：一条记录 = 名称 + 网格尺寸 + 全部格子 + 保存时间，
 * 足以把设计**完整还原**回编辑器（格子是扁平数据，序列化后无引用关系）。
 *
 * 存储层（localStorage / 内存降级）见 levelStorage.ts；本模块只负责数据本身，
 * 便于在没有浏览器的单测环境里断言"存进去 → 取出来 → 完全一致"。
 */
import type { BrickCell, BrickRole } from '../game/core/types.js';

/** 关卡库数据版本（后续追加字段时递增，旧版本按容错策略忽略）。 */
export const LEVEL_LIBRARY_VERSION = 1 as const;

/** 关卡名最大长度（超出部分截断，避免超长名字撑爆列表 UI）。 */
export const MAX_LEVEL_NAME_LENGTH = 40;

/** 关卡库中的一条关卡记录。 */
export interface StudioLevelRecord {
  /** 记录唯一 ID（保存时生成，与关卡内容无关）。 */
  id: string;
  /** 关卡名称（用户可改，支持重命名）。 */
  name: string;
  /** 网格列数。 */
  cols: number;
  /** 网格行数。 */
  rows: number;
  /** 行优先展开的格子（长度 = cols × rows）。 */
  cells: BrickCell[];
  /** 保存时间（epoch 毫秒）。 */
  savedAt: number;
}

/** 所有合法的砖块角色（与 core BrickRole 保持一致的白名单）。 */
const BRICK_ROLES: readonly BrickRole[] = ['EMPTY', 'NORMAL', 'STEEL', 'BOMB', 'PRISM', 'CORE'];

/**
 * 落盘用的紧凑格子编码：`[角色序号, 血量, 颜色索引, (掉落标签), (最大血量)]`。
 *
 * 为什么不用对象：42×38 的网格有 1596 格，按 `{"role":...,"hp":...}` 存要 ~78KB，
 * localStorage 只有 5MB 左右，十来关就写满了。紧凑元组压到 ~12KB/关，
 * 换来几百关的容量。maxHp 默认由角色与血量推导（与 schema 的约定一致），
 * 只有推导不出时才显式存第 5 项。
 */
type CompactCell = Array<number | string | undefined>;

/** 判断是否为合法砖块角色。 */
export function isBrickRole(value: unknown): value is BrickRole {
  return typeof value === 'string' && (BRICK_ROLES as readonly string[]).includes(value);
}

/** 由角色与血量推导最大血量（与 `LevelSchema.cellFromPaletteEntry` 同一约定）。 */
function maxHpOf(role: BrickRole, hp: number): number {
  if (role === 'EMPTY') return 0;
  if (role === 'STEEL') return 9999;
  return hp;
}

/** 格子 → 紧凑元组。 */
function toCompactCell(cell: BrickCell): CompactCell {
  const roleIndex = BRICK_ROLES.indexOf(cell.role);
  const hp = Math.max(0, Math.round(cell.hp));
  const derived = maxHpOf(cell.role, hp);
  const out: CompactCell = [
    roleIndex < 0 ? 0 : roleIndex,
    hp,
    Math.max(0, Math.round(cell.colorIndex)),
  ];
  if (cell.dropTag) out.push(cell.dropTag);
  else if (cell.maxHp !== derived) out.push('');
  if (cell.maxHp !== derived) out.push(cell.maxHp);
  return out;
}

/** 紧凑元组 → 格子。 */
function fromCompactCell(value: unknown): BrickCell | null {
  if (!Array.isArray(value)) return null;
  const roleIndex = value[0];
  if (typeof roleIndex !== 'number' || !Number.isInteger(roleIndex)) return null;
  const role = BRICK_ROLES[roleIndex];
  if (!role) return null;
  const hpRaw = value[1];
  const hp = typeof hpRaw === 'number' && Number.isFinite(hpRaw) ? Math.max(0, Math.round(hpRaw)) : 0;
  const colorRaw = value[2];
  const colorIndex =
    typeof colorRaw === 'number' && Number.isFinite(colorRaw) ? Math.max(0, Math.round(colorRaw)) : 0;
  const cell: BrickCell = { role, hp, maxHp: maxHpOf(role, hp), colorIndex };
  const dropTag = value[3];
  if (typeof dropTag === 'string' && dropTag.length > 0) cell.dropTag = dropTag;
  const maxHpRaw = value[4];
  if (typeof maxHpRaw === 'number' && Number.isFinite(maxHpRaw)) {
    cell.maxHp = Math.max(0, Math.round(maxHpRaw));
  }
  return cell;
}

/**
 * 规整一个对象形态的格子（兼容手改过的旧数据）：字段缺失/类型不对时退回安全默认值，
 * 而不是整条记录作废——读取时要尽量抢救用户的关卡。
 */
function sanitizeCell(value: unknown): BrickCell | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const role = raw['role'];
  if (!isBrickRole(role)) return null;
  const hpRaw = raw['hp'];
  const hp = typeof hpRaw === 'number' && Number.isFinite(hpRaw) ? Math.max(0, Math.round(hpRaw)) : 0;
  const maxHpRaw = raw['maxHp'];
  const maxHp =
    typeof maxHpRaw === 'number' && Number.isFinite(maxHpRaw) ? Math.max(0, Math.round(maxHpRaw)) : hp;
  const colorRaw = raw['colorIndex'];
  const colorIndex =
    typeof colorRaw === 'number' && Number.isFinite(colorRaw) ? Math.max(0, Math.round(colorRaw)) : 0;
  const cell: BrickCell = { role, hp, maxHp, colorIndex };
  const dropTag = raw['dropTag'];
  if (typeof dropTag === 'string' && dropTag.length > 0) cell.dropTag = dropTag;
  return cell;
}

/** 规整一个格子：紧凑元组优先，其次兼容对象形态。 */
function normalizeCell(value: unknown): BrickCell | null {
  const compact = fromCompactCell(value);
  return compact ?? sanitizeCell(value);
}

/** 关卡名规整：去空白、截断到上限；空名返回空串（由调用方决定是否拒绝）。 */
export function normalizeLevelName(name: string): string {
  return name.trim().slice(0, MAX_LEVEL_NAME_LENGTH);
}

/**
 * 解析单条记录。
 *
 * 失败返回中文错误原因（用于导入损坏数据时给用户看），不做静默兜底。
 */
export function parseLevelRecord(
  value: unknown,
): { ok: true; record: StudioLevelRecord } | { ok: false; error: string } {
  if (!value || typeof value !== 'object') return { ok: false, error: '关卡记录不是对象' };
  const raw = value as Record<string, unknown>;
  const id = typeof raw['id'] === 'string' ? raw['id'] : '';
  if (!id) return { ok: false, error: '关卡记录缺少 id' };
  const name = normalizeLevelName(typeof raw['name'] === 'string' ? raw['name'] : '');
  if (!name) return { ok: false, error: `关卡记录「${id}」缺少名称` };
  const cols = raw['cols'];
  const rows = raw['rows'];
  if (typeof cols !== 'number' || !Number.isInteger(cols) || cols < 1) {
    return { ok: false, error: `关卡记录「${name}」的列数非法` };
  }
  if (typeof rows !== 'number' || !Number.isInteger(rows) || rows < 1) {
    return { ok: false, error: `关卡记录「${name}」的行数非法` };
  }
  const cellsRaw = raw['cells'];
  if (!Array.isArray(cellsRaw)) return { ok: false, error: `关卡记录「${name}」缺少格子数据` };
  if (cellsRaw.length !== cols * rows) {
    return {
      ok: false,
      error: `关卡记录「${name}」的格子数 ${cellsRaw.length} 与 ${cols}×${rows} 不匹配`,
    };
  }
  const cells: BrickCell[] = [];
  for (let i = 0; i < cellsRaw.length; i += 1) {
    const cell = normalizeCell(cellsRaw[i]);
    if (!cell) return { ok: false, error: `关卡记录「${name}」第 ${i} 格数据非法` };
    cells.push(cell);
  }
  const savedAtRaw = raw['savedAt'];
  const savedAt =
    typeof savedAtRaw === 'number' && Number.isFinite(savedAtRaw) ? savedAtRaw : 0;
  return { ok: true, record: { id, name, cols, rows, cells, savedAt } };
}

/** 关卡库整体解析结果。 */
export interface LevelLibraryParseResult {
  /** 成功解析出的记录（按保存顺序，最新在前由写入方决定）。 */
  records: StudioLevelRecord[];
  /** 被跳过的坏数据说明（逐条列出，不做静默失败）。 */
  errors: string[];
}

/**
 * 解析关卡库文本（localStorage 里存的就是这段 JSON）。
 *
 * 容错策略：单条记录坏了只跳过该条并记录原因，整段文本彻底不可解析才返回错误——
 * 避免一条脏数据把用户辛苦攒下的关卡全废掉。
 */
export function parseLevelLibrary(text: string): LevelLibraryParseResult {
  if (!text.trim()) return { records: [], errors: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return { records: [], errors: [`关卡库数据不是合法 JSON：${(cause as Error).message}`] };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { records: [], errors: ['关卡库数据顶层必须是对象'] };
  }
  const raw = parsed as Record<string, unknown>;
  const levels = raw['levels'];
  if (!Array.isArray(levels)) return { records: [], errors: ['关卡库数据缺少 levels 列表'] };
  const records: StudioLevelRecord[] = [];
  const errors: string[] = [];
  for (const item of levels) {
    const result = parseLevelRecord(item);
    if (result.ok) records.push(result.record);
    else errors.push(result.error);
  }
  return { records, errors };
}

/**
 * 关卡库 → JSON 文本（写回 localStorage 用）。
 *
 * 落盘时把格子压成紧凑元组（见 `toCompactCell`），把 localStorage 额度省下来。
 */
export function serializeLevelLibrary(records: readonly StudioLevelRecord[]): string {
  const wire = records.map((record) => ({
    id: record.id,
    name: record.name,
    cols: record.cols,
    rows: record.rows,
    savedAt: record.savedAt,
    cells: record.cells.map(toCompactCell),
  }));
  return JSON.stringify({ version: LEVEL_LIBRARY_VERSION, levels: wire });
}

/** 生成记录 ID：时间戳 + 序号，保证同一毫秒内连续保存也不撞号。 */
export function createLevelId(savedAt: number, seq: number): string {
  return `studio-${savedAt.toString(36)}-${seq.toString(36)}`;
}

/** 创建一条关卡记录（cells 会被复制一份，避免外部改动影响记录）。 */
export function createLevelRecord(input: {
  id: string;
  name: string;
  cols: number;
  rows: number;
  cells: readonly BrickCell[];
  savedAt: number;
}): StudioLevelRecord {
  return {
    id: input.id,
    name: normalizeLevelName(input.name),
    cols: input.cols,
    rows: input.rows,
    cells: input.cells.map((cell) => ({ ...cell })),
    savedAt: input.savedAt,
  };
}

/** 查找记录。 */
export function findLevelRecord(
  records: readonly StudioLevelRecord[],
  id: string,
): StudioLevelRecord | null {
  return records.find((record) => record.id === id) ?? null;
}

/**
 * 写入（或覆盖）一条记录：新记录排在最前（最近保存的在最上面）。
 */
export function upsertLevelRecord(
  records: readonly StudioLevelRecord[],
  record: StudioLevelRecord,
): StudioLevelRecord[] {
  const rest = records.filter((item) => item.id !== record.id);
  return [record, ...rest];
}

/** 删除一条记录。 */
export function removeLevelRecord(
  records: readonly StudioLevelRecord[],
  id: string,
): StudioLevelRecord[] {
  return records.filter((record) => record.id !== id);
}

/** 重命名结果。 */
export type RenameLevelResult =
  | { ok: true; records: StudioLevelRecord[] }
  | { ok: false; error: string };

/** 重命名一条记录（空名拒绝，避免关卡库里出现无名关卡）。 */
export function renameLevelRecord(
  records: readonly StudioLevelRecord[],
  id: string,
  name: string,
): RenameLevelResult {
  const target = findLevelRecord(records, id);
  if (!target) return { ok: false, error: '要重命名的关卡不存在' };
  const normalized = normalizeLevelName(name);
  if (!normalized) return { ok: false, error: '关卡名称不能为空' };
  const next = records.map((record) =>
    record.id === id ? { ...record, name: normalized } : record,
  );
  return { ok: true, records: next };
}

/**
 * 自动取名：用户没填名字时给出「未命名关卡 N」，N 取当前库内同名序号 +1。
 */
export function suggestLevelName(records: readonly StudioLevelRecord[]): string {
  const base = '未命名关卡';
  let index = 1;
  const used = new Set(records.map((record) => record.name));
  while (used.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}
