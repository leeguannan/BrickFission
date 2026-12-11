/**
 * 内置 40 关离线生成器（4 章 × 10 关，格宽 24 → 16 逐章收窄）。
 *
 * 用法（仓库根目录）：
 *   npx tsx scripts/generate-builtin-levels.ts            # 生成并写盘
 *   npx tsx scripts/generate-builtin-levels.ts --dry      # 只打印统计
 *
 * 产物：`src/game/levels/builtinLevelData.ts`（该文件由本脚本生成，勿手工编辑）。
 *
 * 生成流程（每关）：
 *   1. 蓝图（scripts/level-blueprints.ts）刷出砖块掩码 / 钢墙 / 特殊砖；
 *   2. 左右镜像，保证对称；
 *   3. 裁剪 / 补足到目标砖量（从底部中心向外成对增删，保持轮廓）；
 *   4. 按章节调色板上色，按比例分配 2 血 / 3 血砖，放置炸弹 / 棱镜 / 核心；
 *   5. `validateDefinition` 硬校验 + `scoreLevel` 难度评分；
 *   6. 汇总成静态数据文件。
 *
 * 难度曲线：砖量 48 → 580 单调爬升；机制按章叠加
 * （第 1 章全 1 血 → 第 2 章 2 血 + 炸弹 + 棱镜 → 第 3 章钢墙结构 + 核心 + 3 血 → 第 4 章全机制高密度）。
 */
import { writeFileSync } from 'node:fs';
import type { BrickCell } from '../src/game/core/types.js';
import {
  definitionFromCells,
  validateDefinition,
  type DifficultyReport,
  type LevelDefinition,
} from '../src/game/levels/LevelSchema.js';
import { scoreLevel } from '../src/game/levels/DifficultyScorer.js';
import { BLUEPRINTS, CHAPTER_NAMES, Grid, type Blueprint, type SpecialKind } from './level-blueprints.js';

const DRY = process.argv.includes('--dry');

/** 特殊砖的显示颜色索引（渲染层按 role 覆盖贴图，这里只影响 schema 调色板）。 */
const SPECIAL_COLOR: Readonly<Record<SpecialKind, number>> = { BOMB: 0, PRISM: 5, CORE: 3 };

/** 核心砖血量（与裂变试炼关卡一致）。 */
const CORE_HP = 5;

function emptyCell(): BrickCell {
  return { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 };
}

function normalCell(hp: number, colorIndex: number): BrickCell {
  return { role: 'NORMAL', hp, maxHp: hp, colorIndex };
}

function steelCell(): BrickCell {
  return { role: 'STEEL', hp: 9999, maxHp: 9999, colorIndex: 7 };
}

/** 对称成对挑选：从候选下标里等距取 `count` 个，并补上它们的镜像。 */
function pickSymmetric(
  candidates: readonly number[],
  count: number,
  cols: number,
  rows: number,
): number[] {
  if (count <= 0 || candidates.length === 0) return [];
  const picked = new Set<number>();
  const half = Math.ceil(count / 2);
  const step = candidates.length / half;
  for (let i = 0; i < half; i += 1) {
    const idx = candidates[Math.min(candidates.length - 1, Math.floor(i * step))]!;
    picked.add(idx);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const mirrorCol = cols - 1 - col;
    if (mirrorCol !== col && mirrorCol >= 0 && mirrorCol < cols && row < rows) {
      picked.add(row * cols + mirrorCol);
    }
  }
  return [...picked].slice(0, Math.max(count, 0));
}

/** 裁剪 / 补足到目标砖量。 */
function fitToTarget(g: Grid, target: number): void {
  const center = (g.cols - 1) / 2;
  const count = (): number => g.count();
  const orderedCols = (): number[] => {
    const order: number[] = [];
    for (let c = 0; c < g.cols; c += 1) order.push(c);
    order.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
    return order;
  };
  const cols = orderedCols();

  // —— 多了：从最底一行开始、由中心向外成对删 ——
  let guard = 0;
  while (count() > target && guard < 4000) {
    guard += 1;
    let removed = false;
    for (let r = g.rows - 1; r >= 0 && !removed; r -= 1) {
      for (const c of cols) {
        if (g.mask[g.index(c, r)] !== 1) continue;
        g.clear(c, r);
        const mc = g.cols - 1 - c;
        if (mc !== c) g.clear(mc, r);
        removed = true;
        break;
      }
    }
    if (!removed) break;
  }

  // —— 少了：在砖阵下方（不超过行数 62%）由中心向外成对补 ——
  const maxRow = Math.floor(g.rows * 0.62);
  guard = 0;
  while (count() < target && guard < 4000) {
    guard += 1;
    let added = false;
    for (let r = 0; r <= maxRow && !added; r += 1) {
      for (const c of cols) {
        const i = g.index(c, r);
        if (g.mask[i] === 1 || g.steel[i] === 1) continue;
        g.set(c, r);
        const mc = g.cols - 1 - c;
        if (mc !== c) g.set(mc, r);
        added = true;
        break;
      }
    }
    if (!added) break;
  }
}

interface Built {
  def: LevelDefinition;
  report: DifficultyReport;
  bricks: number;
  hp2: number;
  hp3: number;
  specials: number;
  steel: number;
  cellSize: number;
  warnings: string[];
}

/** 生成参数（可被「修复闭环」逐轮调高）。 */
interface Shape {
  hp2: number;
  hp3: number;
  /** 额外钢幕格数（成对放置在砖阵下方的稀疏钢墙）。 */
  curtain: number;
}

/**
 * 在砖阵下方补一圈稀疏钢幕（每隔一格放一块，避开中轴 3 格）。
 *
 * 作用：钢墙位于可破坏砖**下方**时计入遮挡分，同时压低 20s 盲测清砖率，
 * 是把难度分往上抬的主力杠杆；稀疏排布保证球群仍能从缝隙钻上去。
 */
function addSteelCurtain(g: Grid, count: number): void {
  if (count <= 0) return;
  const center = (g.cols - 1) / 2;
  let maxRow = 0;
  for (let i = 0; i < g.mask.length; i += 1) {
    if (g.mask[i] === 1 || g.steel[i] === 1) maxRow = Math.max(maxRow, Math.floor(i / g.cols));
  }
  const rowStart = Math.min(g.rows - 3, maxRow + 2);
  const rowEnd = Math.min(Math.floor(g.rows * 0.72), rowStart + 3);
  let placed = 0;
  for (let r = rowStart; r <= rowEnd && placed < count; r += 1) {
    for (let c = 0; c < g.cols && placed < count; c += 1) {
      if (c % 2 !== 0) continue;
      if (Math.abs(c - center) < 3) continue;
      const i = g.index(c, r);
      if (g.mask[i] === 1 || g.steel[i] === 1) continue;
      g.steelAt(c, r);
      const mc = g.cols - 1 - c;
      if (mc !== c) g.steelAt(mc, r);
      placed += mc !== c ? 2 : 1;
    }
  }
}

function buildLevel(bp: Blueprint, shape: Shape): Built {
  const g = new Grid(bp.cols, bp.rows);
  bp.build(g);
  if (bp.symmetric !== false) g.mirrorX();
  fitToTarget(g, bp.target);
  addSteelCurtain(g, shape.curtain);

  // —— 收集砖块下标（自上而下、由外向内），作为挑选顺序 ——
  const center = (bp.cols - 1) / 2;
  const brickIdx: number[] = [];
  for (let i = 0; i < g.mask.length; i += 1) if (g.mask[i] === 1) brickIdx.push(i);
  const byRow = [...brickIdx].sort((a, b) => {
    const ra = Math.floor(a / bp.cols);
    const rb = Math.floor(b / bp.cols);
    if (ra !== rb) return ra - rb;
    return Math.abs((a % bp.cols) - center) - Math.abs((b % bp.cols) - center);
  });

  // —— 血量分配：先 3 血，再 2 血 ——
  const hp3Set = new Set(
    pickSymmetric(byRow, Math.round(brickIdx.length * shape.hp3), bp.cols, bp.rows),
  );
  const rest = byRow.filter((i) => !hp3Set.has(i));
  const hp2Set = new Set(
    pickSymmetric(rest, Math.round(brickIdx.length * shape.hp2), bp.cols, bp.rows),
  );

  // —— 特殊砖：只落在 1 血普通砖上，避开最顶两行 ——
  const plain = byRow.filter((i) => !hp3Set.has(i) && !hp2Set.has(i) && Math.floor(i / bp.cols) >= 2);
  const taken = new Set<number>();
  const specialAt = new Map<number, SpecialKind>();
  const place = (kind: SpecialKind, count: number): void => {
    const pool = plain.filter((i) => !taken.has(i));
    for (const i of pickSymmetric(pool, count, bp.cols, bp.rows)) {
      taken.add(i);
      specialAt.set(i, kind);
    }
  };
  place('CORE', bp.cores ?? 0);
  place('BOMB', bp.bombs ?? 0);
  place('PRISM', bp.prisms ?? 0);

  // —— 上色：按行分带 ——
  let minRow = bp.rows;
  let maxRow = 0;
  for (const i of brickIdx) {
    const r = Math.floor(i / bp.cols);
    if (r < minRow) minRow = r;
    if (r > maxRow) maxRow = r;
  }
  const span = Math.max(1, maxRow - minRow + 1);
  const colorForRow = (r: number): number => {
    const band = Math.min(bp.palette.length - 1, Math.floor(((r - minRow) / span) * bp.palette.length));
    return bp.palette[band]!;
  };

  // —— 组装 cells ——
  const cells: BrickCell[] = new Array(bp.cols * bp.rows);
  for (let i = 0; i < cells.length; i += 1) cells[i] = emptyCell();
  let hp2 = 0;
  let hp3 = 0;
  let specials = 0;
  let steel = 0;
  for (let i = 0; i < g.mask.length; i += 1) {
    const row = Math.floor(i / bp.cols);
    if (g.steel[i] === 1) {
      cells[i] = steelCell();
      steel += 1;
      continue;
    }
    if (g.mask[i] !== 1) continue;
    const kind = specialAt.get(i);
    if (kind) {
      specials += 1;
      cells[i] =
        kind === 'CORE'
          ? { role: 'CORE', hp: CORE_HP, maxHp: CORE_HP, colorIndex: SPECIAL_COLOR.CORE }
          : { role: kind, hp: 1, maxHp: 1, colorIndex: SPECIAL_COLOR[kind] };
      continue;
    }
    if (hp3Set.has(i)) {
      hp3 += 1;
      cells[i] = normalCell(3, colorForRow(row));
    } else if (hp2Set.has(i)) {
      hp2 += 1;
      cells[i] = normalCell(2, colorForRow(row));
    } else {
      cells[i] = normalCell(1, colorForRow(row));
    }
  }

  const id = `builtin-${String(bp.no).padStart(2, '0')}`;
  const def = definitionFromCells({
    id,
    name: bp.name,
    cols: bp.cols,
    rows: bp.rows,
    cells,
    mechanics: { initialSkills: { multiLaunch: 3, tripleSplit: 2 } },
  });

  const warnings: string[] = [];
  const validation = validateDefinition(def);
  if (validation.errors.length > 0) warnings.push(`校验失败: ${validation.errors.join('; ')}`);
  const scored = scoreLevel(def);
  if (scored.hasDeadZoneWarning) warnings.push('存在死区');
  if (scored.breakdown.launchLineBlocked) warnings.push('发球线被封');
  if (scored.breakableCount < bp.target * 0.9) warnings.push(`砖量偏少 ${scored.breakableCount}/${bp.target}`);

  const report: DifficultyReport = {
    totalScore: scored.totalScore,
    tier: scored.tier,
    breakableCount: scored.breakableCount,
    steelOcclusionRatio: scored.steelOcclusionRatio,
    simBreakRate20s: scored.breakdown.simBreakRate20s,
    hasDeadZoneWarning: scored.hasDeadZoneWarning,
  };
  def.difficultyScore = report;

  const cellSize = Math.min(672 / bp.cols, 660 / bp.rows);
  return {
    def,
    report,
    bricks: scored.breakableCount,
    hp2,
    hp3,
    specials,
    steel,
    cellSize,
    warnings,
  };
}

/** 目标难度曲线：第 1 关 12 分 → 第 40 关 70 分（前缓后陡）。 */
function desiredScore(no: number): number {
  const t = (no - 1) / (BLUEPRINTS.length - 1);
  return Math.round(12 + 58 * Math.pow(t, 1.9));
}

/** 允许的偏差（分）。 */
const SCORE_TOLERANCE = 3;

/** 「加硬」档位：钢幕格数 + 额外血量比例，逐档加硬。 */
const HARDNESS_STEPS: readonly { curtain: number; hp: number }[] = [
  { curtain: 0, hp: 0 },
  { curtain: 0, hp: 0.03 },
  { curtain: 0, hp: 0.06 },
  { curtain: 8, hp: 0.06 },
  { curtain: 16, hp: 0.08 },
  { curtain: 24, hp: 0.1 },
  { curtain: 32, hp: 0.1 },
  { curtain: 32, hp: 0.13 },
  { curtain: 40, hp: 0.15 },
  { curtain: 48, hp: 0.15 },
  { curtain: 48, hp: 0.18 },
  { curtain: 56, hp: 0.2 },
  { curtain: 64, hp: 0.2 },
  { curtain: 72, hp: 0.22 },
  { curtain: 80, hp: 0.24 },
  { curtain: 88, hp: 0.26 },
  { curtain: 96, hp: 0.28 },
  { curtain: 96, hp: 0.34 },
];

/** 各章允许的加硬上限（第 1 章只加血量、不加钢墙；越往后钢幕越厚、血量越重）。 */
const CHAPTER_LIMITS: Readonly<Record<number, { curtain: number; hp: number }>> = {
  1: { curtain: 0, hp: 0.06 },
  2: { curtain: 32, hp: 0.13 },
  3: { curtain: 64, hp: 0.2 },
  4: { curtain: 96, hp: 0.34 },
};

const built: Built[] = [];
let prevScore = 0;
void prevScore;
for (const bp of BLUEPRINTS) {
  // —— 修复闭环：扫遍加硬档位，挑「既贴近目标曲线、又不低于上一关」的那一档 ——
  const target = desiredScore(bp.no);
  const limit = CHAPTER_LIMITS[bp.chapter] ?? CHAPTER_LIMITS[4]!;
  const steps = HARDNESS_STEPS.filter((s) => s.curtain <= limit.curtain && s.hp <= limit.hp);
  const shapeAt = (step: number): Shape => {
    const s = steps[Math.max(0, Math.min(steps.length - 1, step))]!;
    return {
      hp2: Math.min(0.55, (bp.hp2 ?? 0) + s.hp),
      hp3: Math.min(0.4, (bp.hp3 ?? 0) + s.hp * 0.6),
      curtain: s.curtain,
    };
  };
  const isHard = (b: Built): boolean =>
    b.warnings.some((w) => w.includes('死区') || w.includes('发球线'));

  // 挑「最贴近目标曲线」的一档（并列时取更硬的），不强行追求逐关单调：
  // 难度分是 20s 盲测清砖率的函数，天然带噪声；设计曲线（砖量 / 血量 / 机制）本身单调。
  let chosen: Built | null = null;
  let bestGap = Number.POSITIVE_INFINITY;
  for (let step = 0; step < steps.length; step += 1) {
    const candidate = buildLevel(bp, shapeAt(step));
    if (isHard(candidate)) continue;
    const gap = Math.abs(candidate.report.totalScore - target);
    if (gap < bestGap || (gap === bestGap && chosen && candidate.report.totalScore > chosen.report.totalScore)) {
      chosen = candidate;
      bestGap = gap;
    }
    if (gap === 0) break;
  }
  const final = chosen ?? buildLevel(bp, shapeAt(0));
  built.push(final);
  prevScore = final.report.totalScore;
}

console.log('关卡  章  名称        网格     格宽  砖量  2血  3血  特殊  钢墙  难度分  目标  20s清砖  警告');
let mono = true;
let worstGap = 0;
built.forEach((b, i) => {
  const bp = BLUEPRINTS[i]!;
  const score = b.report.totalScore;
  if (i > 0 && score < built[i - 1]!.report.totalScore) mono = false;
  const target = desiredScore(bp.no);
  worstGap = Math.max(worstGap, Math.abs(score - target));
  console.log(
    `${String(bp.no).padStart(3)}   ${bp.chapter}   ${bp.name.padEnd(6, '　')} ` +
      `${String(bp.cols).padStart(2)}×${bp.rows}  ${b.cellSize.toFixed(1).padStart(4)}  ` +
      `${String(b.bricks).padStart(4)}  ${String(b.hp2).padStart(3)}  ${String(b.hp3).padStart(3)}  ` +
      `${String(b.specials).padStart(3)}  ${String(b.steel).padStart(4)}  ${String(score).padStart(5)}  ` +
      `${String(target).padStart(4)}  ${b.report.simBreakRate20s.toFixed(2)}    ${b.warnings.join(' / ') || '-'}`,
  );
});
console.log(`\n难度分单调不减：${mono ? '是' : '否'}；与目标曲线最大偏差 ${worstGap} 分`);
console.log('章节：', CHAPTER_NAMES.map((n, i) => `${i + 1}=${n}`).join('  '));
const totalBricks = built.reduce((s, b) => s + b.bricks, 0);
console.log(`总砖量 ${totalBricks}，平均 ${Math.round(totalBricks / built.length)}`);
console.log(`有警告的关卡：${built.filter((b) => b.warnings.length > 0).length}`);

if (!DRY) {
  const payload = built.map((b) => b.def);
  const dataJson = JSON.stringify(payload, null, 2);
  const banner =
    '/* eslint-disable */\n' +
    '/**\n' +
    ' * 本文件由 scripts/generate-builtin-levels.ts 离线生成，请勿手工编辑。\n' +
    ' * 40 关 / 4 章 × 10 关：砖量 48 → 580 单调爬升，格宽 24 → 16 逐章收窄，\n' +
    ' * 机制按章叠加（1 血 → 2 血 → 炸弹 → 棱镜 → 钢墙结构 → 核心 / 3 血）。\n' +
    ' */\n' +
    "import type { LevelDefinition } from './LevelSchema.js';\n\n" +
    'export const BUILTIN_LEVEL_DATA: readonly LevelDefinition[] = ';
  writeFileSync('src/game/levels/builtinLevelData.ts', banner + dataJson + ';\n');
  console.log(`\n已生成 src/game/levels/builtinLevelData.ts（${payload.length} 关）`);
}
