/**
 * 内置 40 关的**关卡蓝图**（由 scripts/generate-builtin-levels.ts 消费）。
 *
 * 设计目标（2026-12-10 用户反馈）：
 *   1. 关卡太少 → 20 关扩到 40 关，4 章 × 10 关；
 *   2. 难度由易变难、慢慢叠加 → 砖量 48 → 600 平滑爬升，
 *      机制按章逐级叠加（1 血 → 2 血 → 炸弹 → 棱镜 → 钢墙结构 → 核心/3 血）；
 *   3. 画面不再像「马赛克」 → **格宽随章节变大**：`BrickGrid` 的格宽是
 *      `min(ARENA_WIDTH/cols, ARENA_HEIGHT/rows)`，所以前期关卡用更少的列数，
 *      砖块又大又少（24px），后期才回到 42×38 的 16px 高密度。
 *
 * 本文件是纯数据 + 纯函数，不 import 任何宿主环境 API。
 */
import type { BrickRole } from '../src/game/core/types.js';

/** 特殊砖种类。 */
export type SpecialKind = 'BOMB' | 'PRISM' | 'CORE';

/**
 * 画布：在 cols × rows 的网格上刷「砖块掩码 / 钢墙掩码 / 特殊砖」。
 * 所有坐标都是格坐标（col 向右、row 向下）。
 */
export class Grid {
  readonly cols: number;
  readonly rows: number;
  /** 1 = 该格有可破坏砖。 */
  readonly mask: Uint8Array;
  /** 1 = 该格是钢墙。 */
  readonly steel: Uint8Array;
  /** 特殊砖（键为格下标）。 */
  readonly kinds: Map<number, SpecialKind> = new Map();

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.mask = new Uint8Array(cols * rows);
    this.steel = new Uint8Array(cols * rows);
  }

  index(c: number, r: number): number {
    return r * this.cols + c;
  }

  inside(c: number, r: number): boolean {
    return c >= 0 && c < this.cols && r >= 0 && r < this.rows;
  }

  set(c: number, r: number, on = true): void {
    if (!this.inside(c, r)) return;
    const i = this.index(c, r);
    this.mask[i] = on ? 1 : 0;
    if (on) this.steel[i] = 0;
  }

  clear(c: number, r: number): void {
    if (!this.inside(c, r)) return;
    const i = this.index(c, r);
    this.mask[i] = 0;
    this.steel[i] = 0;
    this.kinds.delete(i);
  }

  rect(c0: number, r0: number, w: number, h: number, on = true): void {
    for (let r = r0; r < r0 + h; r += 1) for (let c = c0; c < c0 + w; c += 1) this.set(c, r, on);
  }

  /** 矩形边框（厚度 t）。 */
  frame(c0: number, r0: number, w: number, h: number, t = 1): void {
    for (let r = r0; r < r0 + h; r += 1) {
      for (let c = c0; c < c0 + w; c += 1) {
        const onRing = r - r0 < t || r0 + h - 1 - r < t || c - c0 < t || c0 + w - 1 - c < t;
        if (onRing) this.set(c, r);
      }
    }
  }

  /** 棋盘格：`(c + r + phase) % step === 0` 的格子放砖。 */
  checker(c0: number, r0: number, w: number, h: number, step = 2, phase = 0): void {
    for (let r = r0; r < r0 + h; r += 1) {
      for (let c = c0; c < c0 + w; c += 1) {
        if ((c + r + phase) % step === 0) this.set(c, r);
      }
    }
  }

  hline(c0: number, c1: number, r: number): void {
    for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c += 1) this.set(c, r);
  }

  vline(c: number, r0: number, r1: number): void {
    for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r += 1) this.set(c, r);
  }

  /** 菱形：`|dx|/rx + |dy|/ry <= 1`。 */
  diamond(cx: number, cy: number, rx: number, ry: number): void {
    for (let r = Math.floor(cy - ry); r <= Math.ceil(cy + ry); r += 1) {
      for (let c = Math.floor(cx - rx); c <= Math.ceil(cx + rx); c += 1) {
        const dx = Math.abs(c - cx) / rx;
        const dy = Math.abs(r - cy) / ry;
        if (dx + dy <= 1) this.set(c, r);
      }
    }
  }

  /** 椭圆 / 椭圆环（`hollow` 为环厚度，单位格）。 */
  ellipse(cx: number, cy: number, rx: number, ry: number, hollow = 0): void {
    for (let r = Math.floor(cy - ry); r <= Math.ceil(cy + ry); r += 1) {
      for (let c = Math.floor(cx - rx); c <= Math.ceil(cx + rx); c += 1) {
        const dx = (c - cx) / rx;
        const dy = (r - cy) / ry;
        const d = dx * dx + dy * dy;
        if (d > 1) continue;
        if (hollow > 0) {
          const ix = rx - hollow;
          const iy = ry - hollow;
          if (ix > 0 && iy > 0) {
            const idx = (c - cx) / ix;
            const idy = (r - cy) / iy;
            if (idx * idx + idy * idy <= 1) continue;
          }
        }
        this.set(c, r);
      }
    }
  }

  /**
   * 贴 ASCII 图案：`#` = 砖，`S` = 钢墙，`.`/空格 = 空。
   * `center` 为 true 时水平居中；`scale` 为像素放大倍数。
   */
  ascii(
    art: readonly string[],
    opts: { col?: number; row?: number; scale?: number; center?: boolean } = {},
  ): void {
    const scale = Math.max(1, Math.round(opts.scale ?? 1));
    const row0 = opts.row ?? 2;
    const artWidth = Math.max(...art.map((line) => line.length)) * scale;
    const col0 = opts.center === false ? (opts.col ?? 0) : Math.round((this.cols - artWidth) / 2);
    art.forEach((line, li) => {
      for (let ci = 0; ci < line.length; ci += 1) {
        const ch = line[ci];
        if (ch !== '#' && ch !== 'S') continue;
        for (let sr = 0; sr < scale; sr += 1) {
          for (let sc = 0; sc < scale; sc += 1) {
            const c = col0 + ci * scale + sc;
            const r = row0 + li * scale + sr;
            if (ch === 'S') this.steelAt(c, r);
            else this.set(c, r);
          }
        }
      }
    });
  }

  /** 放一块钢墙（会顶掉该格已有的砖）。 */
  steelAt(c: number, r: number): void {
    if (!this.inside(c, r)) return;
    const i = this.index(c, r);
    this.mask[i] = 0;
    this.steel[i] = 1;
    this.kinds.delete(i);
  }

  steelRect(c0: number, r0: number, w: number, h: number): void {
    for (let r = r0; r < r0 + h; r += 1) for (let c = c0; c < c0 + w; c += 1) this.steelAt(c, r);
  }

  steelVline(c: number, r0: number, r1: number): void {
    for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r += 1) this.steelAt(c, r);
  }

  steelHline(c0: number, c1: number, r: number): void {
    for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c += 1) this.steelAt(c, r);
  }

  /** 标记特殊砖（该格必须是砖）。 */
  special(c: number, r: number, kind: SpecialKind): void {
    if (!this.inside(c, r)) return;
    const i = this.index(c, r);
    if (this.mask[i] === 0) this.mask[i] = 1;
    this.steel[i] = 0;
    this.kinds.set(i, kind);
  }

  /** 以中轴线为准做左右镜像（左半覆盖右半），保证关卡对称好看。 */
  mirrorX(): void {
    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < this.cols; c += 1) {
        const m = this.cols - 1 - c;
        if (m <= c) continue;
        const src = this.index(c, r);
        const dst = this.index(m, r);
        this.mask[dst] = this.mask[src];
        this.steel[dst] = this.steel[src];
        const kind = this.kinds.get(src);
        if (kind) this.kinds.set(dst, kind);
        else this.kinds.delete(dst);
      }
    }
  }

  /** 砖块数量（可破坏砖）。 */
  count(): number {
    let n = 0;
    for (let i = 0; i < this.mask.length; i += 1) if (this.mask[i] === 1) n += 1;
    return n;
  }
}

/** 一关的蓝图。 */
export interface Blueprint {
  /** 关卡序号（1 基）。 */
  no: number;
  /** 关卡名。 */
  name: string;
  /** 章节（1~4）。 */
  chapter: 1 | 2 | 3 | 4;
  /** 网格列数 / 行数（决定格宽）。 */
  cols: number;
  rows: number;
  /** 目标可破坏砖数（生成时会自动裁剪 / 补足到该值附近）。 */
  target: number;
  /** 2 血砖比例 / 3 血砖比例。 */
  hp2?: number;
  hp3?: number;
  /** 特殊砖数量。 */
  bombs?: number;
  prisms?: number;
  cores?: number;
  /** 是否强制左右对称（默认 true）。 */
  symmetric?: boolean;
  /** 该关的调色板（core 颜色索引，0~6），自上而下按行分带。 */
  palette: readonly number[];
  /** 画形状。 */
  build: (g: Grid) => void;
}

/** 章节名（选关 UI 与关卡名共用）。 */
export const CHAPTER_NAMES: readonly string[] = ['星尘初裂', '晶簇矿脉', '钢壁要塞', '裂变深渊'];

/** 五档格宽（列数 × 行数 → 格宽 = min(672/cols, 660/rows)，均为整数）。 */
export const TIER_28 = { cols: 28, rows: 24 } as const; // 格宽 24
export const TIER_30 = { cols: 30, rows: 30 } as const; // 格宽 22
export const TIER_32 = { cols: 32, rows: 30 } as const; // 格宽 21
export const TIER_33 = { cols: 33, rows: 33 } as const; // 格宽 20
export const TIER_42 = { cols: 42, rows: 38 } as const; // 格宽 16

/* ------------------------------------------------------------------ */
/* 调色板（core DEFAULT_BRICK_COLORS 的索引：0 红 1 绿 2 蓝 3 黄 4 紫 5 青 6 橙） */
/* ------------------------------------------------------------------ */
const PAL_STARDUST: readonly number[] = [5, 2, 1];
const PAL_CRYSTAL: readonly number[] = [5, 4, 2];
const PAL_FORTRESS: readonly number[] = [3, 6, 0];
const PAL_ABYSS: readonly number[] = [4, 2, 5, 0];

/* ------------------------------------------------------------------ */
/* ASCII 图案库                                                        */
/* ------------------------------------------------------------------ */
const ART_HEART = [
  '.##...##.',
  '####.####',
  '#########',
  '#########',
  '.#######.',
  '..#####..',
  '...###...',
  '....#....',
];

const ART_STAR = [
  '....#....',
  '....#....',
  '...###...',
  '#########',
  '.#######.',
  '..#####..',
  '.###.###.',
  '.#.....#.',
];

const ART_SMILE = [
  '..#####..',
  '.#.....#.',
  '#..#.#..#',
  '#.......#',
  '#.#...#.#',
  '#..###..#',
  '.#.....#.',
  '..#####..',
];

const ART_CASTLE = [
  '#.#.#.#.#.#',
  '#.#.#.#.#.#',
  '###########',
  '###########',
  '###.###.###',
  '###.###.###',
  '###########',
  '###########',
];

const ART_SKULL = [
  '..#######..',
  '.#########.',
  '###########',
  '###.###.###',
  '###########',
  '.###.#.###.',
  '..#######..',
];

const ART_ARROW = [
  '....#....',
  '...###...',
  '..#####..',
  '.#######.',
  '#########',
  '...###...',
  '...###...',
  '...###...',
];

const ART_SHIELD = [
  '#########',
  '#########',
  '#########',
  '#########',
  '.#######.',
  '.#######.',
  '..#####..',
  '...###...',
];

const ART_SHIP = [
  '......#......',
  '.....###.....',
  '....#####....',
  '...#######...',
  '..#########..',
  '.###########.',
  '#############',
  '.###.###.###.',
];

/* ------------------------------------------------------------------ */
/* 40 关蓝图                                                           */
/* ------------------------------------------------------------------ */
export const BLUEPRINTS: readonly Blueprint[] = [
  /* ---------------- 第 1 章 星尘初裂（28×24，格宽 24，全 1 血） ---------------- */
  {
    no: 1,
    name: '初啼',
    chapter: 1,
    ...TIER_28,
    target: 48,
    palette: PAL_STARDUST,
    build: (g) => {
      g.rect(8, 4, 12, 4);
    },
  },
  {
    no: 2,
    name: '双翼',
    chapter: 1,
    ...TIER_28,
    target: 56,
    palette: PAL_STARDUST,
    build: (g) => {
      g.rect(3, 4, 8, 4);
      g.rect(17, 4, 8, 4);
    },
  },
  {
    no: 3,
    name: '阶梯',
    chapter: 1,
    ...TIER_28,
    target: 64,
    palette: PAL_STARDUST,
    build: (g) => {
      for (let i = 0; i < 4; i += 1) g.rect(10 - i * 2, 4 + i, 8 + i * 4, 1);
    },
  },
  {
    no: 4,
    name: '心之裂变',
    chapter: 1,
    ...TIER_28,
    target: 72,
    palette: PAL_STARDUST,
    build: (g) => {
      g.ascii(ART_HEART, { row: 3, scale: 2 });
    },
  },
  {
    no: 5,
    name: '笑脸',
    chapter: 1,
    ...TIER_28,
    target: 80,
    palette: PAL_STARDUST,
    build: (g) => {
      g.ascii(ART_SMILE, { row: 3, scale: 2 });
    },
  },
  {
    no: 6,
    name: '三叉戟',
    chapter: 1,
    ...TIER_28,
    target: 88,
    palette: PAL_STARDUST,
    build: (g) => {
      g.ascii(ART_ARROW, { row: 3, scale: 2 });
      g.rect(6, 9, 16, 2);
    },
  },
  {
    no: 7,
    name: '拱门',
    chapter: 1,
    ...TIER_28,
    target: 96,
    palette: PAL_STARDUST,
    build: (g) => {
      g.frame(4, 3, 20, 9, 2);
      g.steelVline(4, 12, 14);
      g.steelVline(23, 12, 14);
    },
  },
  {
    no: 8,
    name: '蜂巢',
    chapter: 1,
    ...TIER_28,
    target: 104,
    palette: PAL_STARDUST,
    build: (g) => {
      g.checker(3, 3, 22, 9, 2);
    },
  },
  {
    no: 9,
    name: '星芒',
    chapter: 1,
    ...TIER_28,
    target: 112,
    palette: PAL_STARDUST,
    build: (g) => {
      g.ascii(ART_STAR, { row: 3, scale: 2 });
      g.rect(3, 12, 6, 2);
      g.rect(19, 12, 6, 2);
    },
  },
  {
    no: 10,
    name: '守门人',
    chapter: 1,
    ...TIER_28,
    target: 124,
    palette: PAL_STARDUST,
    build: (g) => {
      g.frame(3, 3, 22, 11, 2);
      g.rect(8, 6, 12, 5);
      g.steelRect(3, 3, 2, 2);
      g.steelRect(23, 3, 2, 2);
      g.steelRect(3, 12, 2, 2);
      g.steelRect(23, 12, 2, 2);
    },
  },

  /* ---------------- 第 2 章 晶簇矿脉（30×30，格宽 22，2 血 + 炸弹 + 棱镜） ---------------- */
  {
    no: 11,
    name: '晶簇',
    chapter: 2,
    ...TIER_30,
    target: 132,
    hp2: 0.1,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.diamond(14.5, 8, 8, 5);
      g.diamond(5, 6, 4, 3);
      g.diamond(24, 6, 4, 3);
    },
  },
  {
    no: 12,
    name: '矿道',
    chapter: 2,
    ...TIER_30,
    target: 144,
    hp2: 0.12,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.rect(2, 3, 26, 3);
      g.rect(2, 8, 26, 3);
      g.rect(2, 13, 26, 3);
      g.steelVline(9, 3, 15);
      g.steelVline(20, 3, 15);
    },
  },
  {
    no: 13,
    name: '爆裂序曲',
    chapter: 2,
    ...TIER_30,
    target: 156,
    hp2: 0.14,
    bombs: 4,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.rect(3, 3, 24, 10);
      g.checker(5, 5, 20, 6, 3);
    },
  },
  {
    no: 14,
    name: '蜂巢矿脉',
    chapter: 2,
    ...TIER_30,
    target: 168,
    hp2: 0.16,
    bombs: 4,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.checker(2, 3, 26, 12, 2);
      g.rect(11, 6, 8, 3);
    },
  },
  {
    no: 15,
    name: '双重壁垒',
    chapter: 2,
    ...TIER_30,
    target: 180,
    hp2: 0.3,
    bombs: 4,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.rect(2, 3, 26, 4);
      g.rect(2, 9, 26, 4);
      g.rect(6, 15, 18, 2);
    },
  },
  {
    no: 16,
    name: '棱镜回廊',
    chapter: 2,
    ...TIER_30,
    target: 192,
    hp2: 0.22,
    bombs: 4,
    prisms: 4,
    palette: PAL_CRYSTAL,
    build: (g) => {
      for (let c = 2; c <= 26; c += 4) g.rect(c, 3, 2, 12);
      g.rect(2, 16, 26, 2);
    },
  },
  {
    no: 17,
    name: '六方晶格',
    chapter: 2,
    ...TIER_30,
    target: 204,
    hp2: 0.24,
    bombs: 5,
    prisms: 4,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.ellipse(14.5, 9, 12, 7, 2);
      g.diamond(14.5, 9, 5, 3);
    },
  },
  {
    no: 18,
    name: '潮汐',
    chapter: 2,
    ...TIER_30,
    target: 216,
    hp2: 0.26,
    bombs: 5,
    prisms: 5,
    palette: PAL_CRYSTAL,
    build: (g) => {
      for (let r = 3; r < 17; r += 1) {
        const offset = Math.round(Math.sin((r - 3) * 0.7) * 3);
        g.rect(4 + offset, r, 9, 1);
        g.rect(17 + offset, r, 9, 1);
      }
    },
  },
  {
    no: 19,
    name: '熔炉',
    chapter: 2,
    ...TIER_30,
    target: 228,
    hp2: 0.28,
    bombs: 8,
    prisms: 4,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.frame(3, 3, 24, 13, 2);
      g.rect(8, 6, 14, 7);
      g.steelHline(3, 26, 3);
      g.steelRect(3, 3, 2, 2);
      g.steelRect(25, 3, 2, 2);
    },
  },
  {
    no: 20,
    name: '晶核守卫',
    chapter: 2,
    ...TIER_30,
    target: 240,
    hp2: 0.3,
    bombs: 8,
    prisms: 6,
    palette: PAL_CRYSTAL,
    build: (g) => {
      g.diamond(14.5, 9, 11, 7);
      g.steelVline(3, 5, 13);
      g.steelVline(26, 5, 13);
      g.rect(6, 17, 18, 2);
    },
  },

  /* ---------------- 第 3 章 钢壁要塞（32×30 / 33×33，格宽 21→20，核心 + 3 血） ---------------- */
  {
    no: 21,
    name: '核心苏醒',
    chapter: 3,
    ...TIER_32,
    target: 252,
    hp2: 0.3,
    hp3: 0.04,
    bombs: 6,
    prisms: 4,
    cores: 2,
    palette: PAL_FORTRESS,
    build: (g) => {
      g.rect(3, 3, 26, 11);
      g.steelRect(10, 8, 12, 2);
    },
  },
  {
    no: 22,
    name: '城墙',
    chapter: 3,
    ...TIER_32,
    target: 264,
    hp2: 0.32,
    hp3: 0.06,
    bombs: 6,
    prisms: 4,
    cores: 2,
    palette: PAL_FORTRESS,
    build: (g) => {
      g.ascii(ART_CASTLE, { row: 3, scale: 2 });
      g.steelHline(2, 12, 20);
      g.steelHline(19, 29, 20);
    },
  },
  {
    no: 23,
    name: '钢壁迷宫',
    chapter: 3,
    ...TIER_32,
    target: 276,
    hp2: 0.32,
    hp3: 0.08,
    bombs: 6,
    prisms: 5,
    cores: 2,
    palette: PAL_FORTRESS,
    build: (g) => {
      for (let r = 3; r < 17; r += 4) {
        g.rect(2, r, 28, 2);
        g.steelHline(2, 12, r + 2);
        g.steelHline(19, 29, r + 2);
      }
    },
  },
  {
    no: 24,
    name: '盾阵',
    chapter: 3,
    ...TIER_32,
    target: 288,
    hp2: 0.34,
    hp3: 0.1,
    bombs: 6,
    prisms: 5,
    cores: 3,
    palette: PAL_FORTRESS,
    build: (g) => {
      g.ascii(ART_SHIELD, { row: 3, col: 3, center: false });
      g.ascii(ART_SHIELD, { row: 3, col: 20, center: false });
      g.rect(12, 14, 8, 4);
    },
  },
  {
    no: 25,
    name: '重甲军团',
    chapter: 3,
    ...TIER_33,
    target: 300,
    hp2: 0.34,
    hp3: 0.2,
    bombs: 6,
    prisms: 5,
    cores: 3,
    palette: PAL_FORTRESS,
    build: (g) => {
      g.rect(2, 3, 29, 5);
      g.rect(2, 10, 29, 5);
      g.rect(4, 17, 25, 3);
      g.steelRect(2, 8, 29, 1);
    },
  },
  {
    no: 26,
    name: '十字要塞',
    chapter: 3,
    ...TIER_33,
    target: 312,
    hp2: 0.34,
    hp3: 0.14,
    bombs: 7,
    prisms: 5,
    cores: 3,
    palette: PAL_FORTRESS,
    build: (g) => {
      g.rect(13, 2, 7, 18);
      g.rect(3, 7, 27, 5);
      g.steelRect(10, 5, 3, 2);
      g.steelRect(20, 5, 3, 2);
      g.steelRect(10, 12, 3, 2);
      g.steelRect(20, 12, 3, 2);
    },
  },
  {
    no: 27,
    name: '双核反应堆',
    chapter: 3,
    ...TIER_33,
    target: 324,
    hp2: 0.36,
    hp3: 0.14,
    bombs: 7,
    prisms: 6,
    cores: 4,
    palette: PAL_FORTRESS,
    build: (g) => {
      g.ellipse(8, 9, 6, 5, 2);
      g.ellipse(24, 9, 6, 5, 2);
      g.rect(13, 4, 7, 12);
      g.steelHline(2, 12, 17);
      g.steelHline(20, 30, 17);
    },
  },
  {
    no: 28,
    name: '铁幕',
    chapter: 3,
    ...TIER_33,
    target: 336,
    hp2: 0.36,
    hp3: 0.16,
    bombs: 8,
    prisms: 6,
    cores: 3,
    palette: PAL_FORTRESS,
    build: (g) => {
      // 钢柱只封上半截：下半截砖块从下方直接暴露，避免形成「只能从顶部进入」的死袋
      g.rect(2, 3, 29, 12);
      for (let c = 5; c < 31; c += 8) g.steelRect(c, 4, 3, 5);
    },
  },
  {
    no: 29,
    name: '攻城锤',
    chapter: 3,
    ...TIER_33,
    target: 348,
    hp2: 0.38,
    hp3: 0.16,
    bombs: 8,
    prisms: 6,
    cores: 4,
    palette: PAL_FORTRESS,
    build: (g) => {
      for (let i = 0; i < 8; i += 1) g.rect(16 - i * 2, 3 + i, 1 + i * 4, 1);
      g.rect(2, 12, 29, 4);
      g.steelVline(6, 12, 15);
      g.steelVline(26, 12, 15);
    },
  },
  {
    no: 30,
    name: '要塞之心',
    chapter: 3,
    ...TIER_33,
    target: 360,
    hp2: 0.38,
    hp3: 0.18,
    bombs: 10,
    prisms: 6,
    cores: 5,
    palette: PAL_FORTRESS,
    build: (g) => {
      g.frame(2, 3, 29, 15, 2);
      g.rect(8, 6, 17, 9);
      g.steelRect(6, 5, 2, 11);
      g.steelRect(25, 5, 2, 11);
      g.rect(4, 20, 25, 2);
    },
  },

  /* ---------------- 第 4 章 裂变深渊（42×38，格宽 16，全机制高密度） ---------------- */
  {
    no: 31,
    name: '裂变矩阵',
    chapter: 4,
    ...TIER_42,
    target: 380,
    hp2: 0.38,
    hp3: 0.18,
    bombs: 8,
    prisms: 6,
    cores: 4,
    palette: PAL_ABYSS,
    build: (g) => {
      for (let r = 3; r < 19; r += 4) {
        for (let c = 3; c < 39; c += 6) g.rect(c, r, 4, 3);
      }
    },
  },
  {
    no: 32,
    name: '星河旋臂',
    chapter: 4,
    ...TIER_42,
    target: 400,
    hp2: 0.38,
    hp3: 0.18,
    bombs: 8,
    prisms: 6,
    cores: 4,
    palette: PAL_ABYSS,
    build: (g) => {
      g.ellipse(20.5, 11, 6, 4, 2);
      for (let i = 0; i < 12; i += 1) {
        const c = 20.5 + Math.cos(i * 0.5) * (7 + i * 0.7);
        const r = 11 + Math.sin(i * 0.5) * (5 + i * 0.45);
        g.rect(Math.round(c) - 1, Math.round(r), 3, 2);
      }
    },
  },
  {
    no: 33,
    name: '超新星',
    chapter: 4,
    ...TIER_42,
    target: 420,
    hp2: 0.4,
    hp3: 0.2,
    bombs: 10,
    prisms: 6,
    cores: 4,
    palette: PAL_ABYSS,
    build: (g) => {
      g.ellipse(20.5, 11, 9, 6, 2);
      g.rect(19, 2, 4, 20);
      g.rect(3, 10, 36, 3);
      g.steelRect(14, 6, 2, 2);
      g.steelRect(26, 6, 2, 2);
    },
  },
  {
    no: 34,
    name: '黑洞视界',
    chapter: 4,
    ...TIER_42,
    target: 440,
    hp2: 0.4,
    hp3: 0.2,
    bombs: 10,
    prisms: 8,
    cores: 4,
    palette: PAL_ABYSS,
    build: (g) => {
      g.ellipse(20.5, 11, 16, 9, 3);
      g.ellipse(20.5, 11, 7, 4, 2);
    },
  },
  {
    no: 35,
    name: '量子晶格',
    chapter: 4,
    ...TIER_42,
    target: 460,
    hp2: 0.42,
    hp3: 0.22,
    bombs: 10,
    prisms: 8,
    cores: 5,
    palette: PAL_ABYSS,
    build: (g) => {
      g.checker(2, 3, 38, 18, 2);
      g.rect(14, 8, 14, 6);
      g.steelHline(2, 16, 23);
      g.steelHline(25, 39, 23);
    },
  },
  {
    no: 36,
    name: '歼星炮',
    chapter: 4,
    ...TIER_42,
    target: 480,
    hp2: 0.42,
    hp3: 0.22,
    bombs: 12,
    prisms: 8,
    cores: 5,
    palette: PAL_ABYSS,
    build: (g) => {
      g.rect(3, 6, 36, 8);
      g.rect(15, 3, 12, 3);
      g.rect(15, 14, 12, 4);
      g.steelVline(3, 6, 13);
      g.steelVline(38, 6, 13);
      g.rect(6, 20, 30, 2);
    },
  },
  {
    no: 37,
    name: '末日方舟',
    chapter: 4,
    ...TIER_42,
    target: 500,
    hp2: 0.44,
    hp3: 0.22,
    bombs: 12,
    prisms: 8,
    cores: 5,
    palette: PAL_ABYSS,
    build: (g) => {
      g.ascii(ART_SHIP, { row: 3, scale: 3 });
      g.rect(4, 22, 34, 2);
    },
  },
  {
    no: 38,
    name: '奇点',
    chapter: 4,
    ...TIER_42,
    target: 520,
    hp2: 0.44,
    hp3: 0.24,
    bombs: 12,
    prisms: 10,
    cores: 6,
    palette: PAL_ABYSS,
    build: (g) => {
      g.ellipse(20.5, 11, 17, 10, 2);
      g.ellipse(20.5, 11, 12, 7, 2);
      g.ellipse(20.5, 11, 7, 4, 2);
      g.rect(18, 9, 6, 4);
    },
  },
  {
    no: 39,
    name: '终焉回廊',
    chapter: 4,
    ...TIER_42,
    target: 540,
    hp2: 0.46,
    hp3: 0.24,
    bombs: 14,
    prisms: 10,
    cores: 6,
    palette: PAL_ABYSS,
    build: (g) => {
      for (let r = 3; r < 21; r += 3) {
        g.rect(2, r, 38, 2);
        if ((r / 3) % 2 === 0) g.steelHline(2, 18, r + 2);
        else g.steelHline(23, 39, r + 2);
      }
    },
  },
  {
    no: 40,
    name: '裂变之王',
    chapter: 4,
    ...TIER_42,
    target: 580,
    hp2: 0.46,
    hp3: 0.26,
    bombs: 16,
    prisms: 12,
    cores: 8,
    palette: PAL_ABYSS,
    build: (g) => {
      g.ascii(ART_SKULL, { row: 3, scale: 3 });
      g.frame(2, 2, 38, 22, 1);
      g.rect(4, 25, 34, 2);
      g.steelRect(2, 2, 3, 3);
      g.steelRect(37, 2, 3, 3);
    },
  },
];

/** 章节内每关的「机制徽章」文案（供选关 UI / HUD 展示，纯数据）。 */
export function chapterOf(levelNo: number): 1 | 2 | 3 | 4 {
  if (levelNo <= 10) return 1;
  if (levelNo <= 20) return 2;
  if (levelNo <= 30) return 3;
  return 4;
}

/** 砖块角色（供生成器构造 BrickCell）。 */
export type RoleName = BrickRole;
