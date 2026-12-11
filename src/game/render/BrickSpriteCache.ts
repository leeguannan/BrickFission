/**
 * 《碎砖大裂变》(Brick Fission) — 砖块精灵缓存（按格宽自适应烘焙）
 *
 * 为什么要按格宽缓存：
 *   `BrickGrid` 的格宽是**按关卡自适应**的（`cellSize = min(ARENA_WIDTH/cols, ARENA_HEIGHT/rows)`，
 *   见 `src/game/core/BrickGrid.ts`）。第 1~10 关 28 列 → 格宽 24px；中段 32~36 列 →
 *   21~18.7px；后段 42 列 → 16px。
 *   砖面贴图若固定按 16px 烘焙，大格宽下会被拉伸 1.5 倍 —— 斜面高光、挤出厚度、
 *   铆钉全部糊掉，砖阵退化成「彩色马赛克」。
 *
 * 本模块把「砖面 / 钢墙 / 特殊砖 / Boss / 裂纹 / 插座」全部改为**按格宽缓存**：
 *   - key = `Math.round(cellSize * 100)`，格宽变化时重建一套，单关内格宽恒定 → 只烘焙一次；
 *   - 所有写死像素（高光 1.5px、挤出厚度 2.6px、铆钉、符号）都按砖体边长等比缩放；
 *   - 砖体自带**外发光**，发光半径严格控制在留白 `pad` 内，避免相邻格糊成一片。
 *
 * 贴图分层（每层都在离屏烘焙期完成，运行期只 `drawImage`）：
 *   1. 外发光（径向渐变，烘焙期创建）
 *   2. 晶体本体（纵向渐变 + 内发光 + 斜面高光 + 底部挤出厚度 + 玻璃切面）
 *   3. 血量档位装饰（2 血加固内框 / 3 血金属护甲 + 铆钉）
 *   4. 轮廓描边 + 顶部亮边
 */
import type { AnyCanvas } from '../platform/AnyCanvas.js';
import { roundedRectPath, type SkinDrawContext } from './SkinRegistry.js';

/** 砖面配色（主面 / 顶部高光 / 立体挤出暗边 / 极暗缝）。 */
export interface BrickPaint {
  fill: string;
  highlight: string;
  dark: string;
  deep: string;
}

/** 8 色主色板（索引与关卡 `colorIndex` 对齐）。 */
export const BRICK_PALETTE: readonly BrickPaint[] = [
  { fill: '#e11d2f', highlight: '#ff8a94', dark: '#8f0d1c', deep: '#4f0710' }, // 0 经典红
  { fill: '#16b93c', highlight: '#6dfb8c', dark: '#0a6b24', deep: '#053a13' }, // 1 经典绿
  { fill: '#2f6fed', highlight: '#8fb2ff', dark: '#173fa0', deep: '#0c2260' }, // 2 蓝
  { fill: '#f5a800', highlight: '#ffe27a', dark: '#a86a00', deep: '#5c3a00' }, // 3 金黄
  { fill: '#a855f7', highlight: '#dcb4ff', dark: '#6b21b0', deep: '#3a0f66' }, // 4 亮紫
  { fill: '#22c7bd', highlight: '#8ff7ee', dark: '#0d7a74', deep: '#063f3c' }, // 5 青
  { fill: '#ff6a1a', highlight: '#ffb37e', dark: '#a83c05', deep: '#5c1f02' }, // 6 橙红
  { fill: '#7d8594', highlight: '#c2cbd9', dark: '#474d59', deep: '#252830' }, // 7 钢灰
];

/** 钢墙配色（金属厚重感）。 */
export const STEEL_PAINT: BrickPaint = BRICK_PALETTE[7]!;

/**
 * Milestone 5 / Step 2：特殊砖配色。
 *
 * 三种特殊砖除底色外**必须**带清晰图形徽记（炸弹 / 棱镜 / 核心），
 * 避免仅靠颜色区分（docs/02 高对比度要求）。
 */
export const SPECIAL_BRICK_PAINT: Readonly<Record<'BOMB' | 'PRISM' | 'CORE', BrickPaint>> = {
  BOMB: { fill: '#3a1230', highlight: '#ff8a4d', dark: '#1d0920', deep: '#0c0410' },
  PRISM: { fill: '#0d4a68', highlight: '#8fe3ff', dark: '#062235', deep: '#03111c' },
  CORE: { fill: '#6b3d06', highlight: '#ffd45c', dark: '#291702', deep: '#120a00' },
};

/** Boss 砖配色。 */
export const BOSS_PAINT: BrickPaint = { fill: '#5b21b6', highlight: '#f5b8ff', dark: '#2a0f55', deep: '#150630' };

/** 砖块格缝（px）：相邻砖之间留一道暗缝，砖体不至于糊成一片。 */
export const BRICK_GAP = 1.2;

/** 血量外观档位数量：0 = 1 血，1 = 2 血，2 = 3 血及以上。 */
export const HP_TIER_COUNT = 3;

/**
 * 精灵烘焙器（由渲染器注入：负责超采样倍率与离屏画布创建）。
 *
 * 约定：回调收到的是**逻辑坐标系**（已按倍率缩放过），
 * 内部可以随意使用渐变 / arc / shadowBlur（烘焙期允许）。
 */
export type SpriteBaker = (
  logicalW: number,
  logicalH: number,
  draw: (ctx: SkinDrawContext, w: number, h: number) => void,
) => AnyCanvas;

/** 单个格宽下的整套砖块贴图。 */
export interface BrickSpriteSet {
  /** 本套贴图对应的格宽（逻辑 px）。 */
  readonly cellSize: number;
  /** 砖体边长（格宽扣掉格缝）。 */
  readonly bodySize: number;
  /** 外发光留白：贴图比砖体多出的边距（逻辑 px）。 */
  readonly pad: number;
  /** 砖面贴图，索引 = `tier * colorCount + colorIndex`。 */
  readonly faces: readonly AnyCanvas[];
  /** 颜色档数量（= `BRICK_PALETTE.length`）。 */
  readonly colorCount: number;
  readonly steel: AnyCanvas;
  readonly bomb: AnyCanvas;
  readonly prism: AnyCanvas;
  readonly core: AnyCanvas;
  readonly boss: AnyCanvas;
  readonly crack: AnyCanvas;
  readonly socket: AnyCanvas;
}

/**
 * 按格宽缓存砖块贴图。
 *
 * - `get(cellSize)` 的快路径**零分配**（命中当前套时直接返回引用）；
 * - 格宽变化时烘焙新的一套并写入 LRU（最多保留 3 套，避免微信端内存膨胀）；
 * - `clear()` 用于 resize / dispose。
 */
export class BrickSpriteCache {
  private readonly baker: SpriteBaker;
  private readonly entries = new Map<number, BrickSpriteSet>();
  private currentSet: BrickSpriteSet | null = null;
  private currentKey = -1;

  constructor(baker: SpriteBaker) {
    this.baker = baker;
  }

  /** 取指定格宽的贴图套（格宽不变时返回同一引用，零分配）。 */
  get(cellSize: number): BrickSpriteSet {
    const key = Math.max(100, Math.round(cellSize * 100));
    const current = this.currentSet;
    if (current && this.currentKey === key) return current;
    const cached = this.entries.get(key);
    if (cached) {
      this.currentSet = cached;
      this.currentKey = key;
      return cached;
    }
    const set = this.bake(cellSize);
    this.entries.set(key, set);
    // LRU 淘汰：保留最近使用的 3 套格宽
    while (this.entries.size > 3) {
      const oldest = this.entries.keys().next();
      if (oldest.done || oldest.value === key) break;
      this.entries.delete(oldest.value);
    }
    this.currentSet = set;
    this.currentKey = key;
    return set;
  }

  /** 丢弃全部缓存（resize / dispose）。 */
  clear(): void {
    this.entries.clear();
    this.currentSet = null;
    this.currentKey = -1;
  }

  /* ---------------------------------------------------------------- */
  /* 烘焙                                                              */
  /* ---------------------------------------------------------------- */

  private bake(cellSize: number): BrickSpriteSet {
    const bodySize = Math.max(6, cellSize - BRICK_GAP);
    const pad = Math.max(2, Math.round(bodySize * 0.24));
    const span = bodySize + pad * 2;
    const baker = this.baker;

    const faces: AnyCanvas[] = [];
    for (let tier = 0; tier < HP_TIER_COUNT; tier++) {
      for (let colorIndex = 0; colorIndex < BRICK_PALETTE.length; colorIndex++) {
        const paint = BRICK_PALETTE[colorIndex]!;
        faces.push(
          baker(span, span, (ctx, w, h) => {
            paintBrickFace(ctx, w, h, pad, bodySize, paint, tier);
          }),
        );
      }
    }

    const steel = baker(span, span, (ctx, w, h) => {
      paintSteelFace(ctx, w, h, pad, bodySize);
    });
    const bomb = baker(span, span, (ctx, w, h) => {
      paintSpecialFace(ctx, w, h, pad, bodySize, SPECIAL_BRICK_PAINT.BOMB, 'BOMB');
    });
    const prism = baker(span, span, (ctx, w, h) => {
      paintSpecialFace(ctx, w, h, pad, bodySize, SPECIAL_BRICK_PAINT.PRISM, 'PRISM');
    });
    const core = baker(span, span, (ctx, w, h) => {
      paintSpecialFace(ctx, w, h, pad, bodySize, SPECIAL_BRICK_PAINT.CORE, 'CORE');
    });
    const boss = baker(span, span, (ctx, w, h) => {
      paintBossFace(ctx, w, h, pad, bodySize);
    });
    // 插座与裂纹不带外发光留白：插座按整格绘制（与格子 1:1），裂纹叠在砖体上
    const crack = baker(bodySize, bodySize, (ctx, w, h) => {
      paintCrack(ctx, w, h);
    });
    const socket = baker(cellSize, cellSize, (ctx, w, h) => {
      paintSocket(ctx, w, h);
    });

    return {
      cellSize,
      bodySize,
      pad,
      faces,
      colorCount: BRICK_PALETTE.length,
      steel,
      bomb,
      prism,
      core,
      boss,
      crack,
      socket,
    };
  }
}

/* -------------------------------------------------------------------- */
/* 绘制实现（仅烘焙期调用，允许渐变 / arc / shadowBlur）                  */
/* -------------------------------------------------------------------- */

/** 圆角半径（按砖体边长等比）。 */
function cornerRadius(s: number): number {
  return Math.max(1.2, s * 0.17);
}

/** `#rrggbb` → `rgba()`（仅烘焙期使用）。 */
function alphaColor(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * 晶体本体：外发光 + 主体渐变 + 内发光 + 斜面高光 + 底部挤出厚度 + 玻璃切面。
 *
 * @param x 砖体左上角（画布坐标）。
 * @param y 砖体左上角。
 * @param s 砖体边长。
 * @param glowStrength 外发光强度（特殊砖更亮）。
 */
function paintCrystalBody(
  ctx: SkinDrawContext,
  x: number,
  y: number,
  s: number,
  paint: BrickPaint,
  glowStrength = 1,
  tier = 0,
): void {
  const cx = x + s * 0.5;
  const cy = y + s * 0.5;

  // —— 外发光（严格控制在留白内，避免相邻格糊成一片）——
  const halo = ctx.createRadialGradient(cx, cy, s * 0.28, cx, cy, s * 0.68);
  halo.addColorStop(0, alphaColor(paint.fill, 0.62 * glowStrength));
  halo.addColorStop(0.5, alphaColor(paint.fill, 0.2 * glowStrength));
  halo.addColorStop(1, alphaColor(paint.fill, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(x - s, y - s, s * 3, s * 3);

  ctx.save();
  roundedRectPath(ctx, x, y, s, s, cornerRadius(s));
  ctx.clip();

  // —— 主体纵向渐变：顶部亮、中部饱满、底部沉 ——
  const face = ctx.createLinearGradient(x, y, x, y + s);
  face.addColorStop(0, paint.highlight);
  face.addColorStop(0.13, paint.fill);
  face.addColorStop(0.68, paint.fill);
  face.addColorStop(0.88, paint.dark);
  face.addColorStop(1, paint.deep);
  ctx.fillStyle = face;
  ctx.fillRect(x, y, s, s);

  // —— 血量越高颜色越沉（1 血 = 糖果亮色，2 血 = 加深，3 血 = 最深 + 金属护甲）——
  if (tier >= 1) {
    ctx.fillStyle = tier >= 2 ? 'rgba(4,8,24,0.20)' : 'rgba(4,8,24,0.10)';
    ctx.fillRect(x, y, s, s);
  }

  // —— 内发光：晶体自己会发光（克制，避免把颜色洗白）——
  const inner = ctx.createRadialGradient(cx, y + s * 0.3, 0.2, cx, y + s * 0.34, s * 0.58);
  inner.addColorStop(0, 'rgba(255,255,255,0.30)');
  inner.addColorStop(0.45, 'rgba(255,255,255,0.08)');
  inner.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = inner;
  ctx.fillRect(x, y, s, s);

  // —— 底部内阴影：让砖体有圆弧体积感 ——
  const round = ctx.createLinearGradient(x, y + s * 0.55, x, y + s);
  round.addColorStop(0, 'rgba(0,0,0,0)');
  round.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = round;
  ctx.fillRect(x, y + s * 0.55, s, s * 0.45);

  // —— 底部立体挤出厚度（渐变 + 转折高光，读起来是「侧面」而不是脏污）——
  const thick = Math.max(2, s * 0.16);
  const sideFace = ctx.createLinearGradient(x, y + s - thick, x, y + s);
  sideFace.addColorStop(0, paint.dark);
  sideFace.addColorStop(0.55, alphaColor(paint.deep, 0.85));
  sideFace.addColorStop(1, paint.deep);
  ctx.fillStyle = sideFace;
  ctx.fillRect(x, y + s - thick, s, thick);
  // 转折处的高光棱线
  ctx.fillStyle = alphaColor(paint.highlight, 0.42);
  ctx.fillRect(x, y + s - thick, s, Math.max(0.8, s * 0.035));
  ctx.fillStyle = 'rgba(3,6,18,0.34)';
  ctx.fillRect(x, y + s - thick - Math.max(1, s * 0.035), s, Math.max(1, s * 0.035));

  // —— 顶部斜面高光 ——
  const bevel = Math.max(1, s * 0.09);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillRect(x, y, s, bevel);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fillRect(x + bevel * 0.9, y + bevel * 0.24, s - bevel * 1.8, Math.max(0.8, bevel * 0.4));

  // —— 左亮右暗的体积感 ——
  const side = Math.max(1, s * 0.075);
  ctx.fillStyle = 'rgba(255,255,255,0.26)';
  ctx.fillRect(x, y + bevel, side, s - thick - bevel);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x + s - side, y + bevel, side, s - thick - bevel);

  // —— 斜向玻璃切面（左上 → 右下）——
  ctx.fillStyle = 'rgba(255,255,255,0.17)';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.12, y + bevel);
  ctx.lineTo(x + s * 0.48, y + bevel);
  ctx.lineTo(x + s * 0.2, y + s * 0.64);
  ctx.lineTo(x + s * 0.02, y + s * 0.64);
  ctx.closePath();
  ctx.fill();

  // —— 宝石高光点（左上角一道锐利的镜面反光）——
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.15, y + bevel * 1.2);
  ctx.lineTo(x + s * 0.29, y + bevel * 1.2);
  ctx.lineTo(x + s * 0.23, y + bevel * 1.2 + s * 0.11);
  ctx.lineTo(x + s * 0.14, y + bevel * 1.2 + s * 0.11);
  ctx.closePath();
  ctx.fill();

  // —— 底部内侧反光（挤出厚度的转折）——
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(x, y + s - thick - Math.max(1, s * 0.05), s, Math.max(1, s * 0.05));

  ctx.restore();

  // —— 轮廓 + 顶部亮边 ——
  const outline = Math.max(0.9, s * 0.055);
  ctx.strokeStyle = alphaColor(paint.deep, 0.92);
  ctx.lineWidth = outline;
  roundedRectPath(ctx, x + outline * 0.5, y + outline * 0.5, s - outline, s - outline, cornerRadius(s));
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(0.7, s * 0.035);
  ctx.beginPath();
  ctx.moveTo(x + cornerRadius(s) * 0.8, y + outline * 0.6);
  ctx.lineTo(x + s - cornerRadius(s) * 0.8, y + outline * 0.6);
  ctx.stroke();
}

/** 2 血加固内框（让 2 血砖一眼区别于 1 血砖）。 */
function paintReinforcedFrame(ctx: SkinDrawContext, x: number, y: number, s: number, paint: BrickPaint): void {
  const inset = Math.max(1.6, s * 0.15);
  // 内侧压暗（让内框有「镶嵌」的层次）
  ctx.save();
  roundedRectPath(ctx, x + inset, y + inset, s - inset * 2, s - inset * 2, cornerRadius(s) * 0.65);
  ctx.clip();
  ctx.fillStyle = 'rgba(4,8,24,0.22)';
  ctx.fillRect(x + inset, y + inset, s - inset * 2, s - inset * 2);
  ctx.restore();
  // 亮色内框（任何底色上都读得清）
  ctx.strokeStyle = 'rgba(255,255,255,0.78)';
  ctx.lineWidth = Math.max(1, s * 0.07);
  roundedRectPath(ctx, x + inset, y + inset, s - inset * 2, s - inset * 2, cornerRadius(s) * 0.65);
  ctx.stroke();
  ctx.strokeStyle = alphaColor(paint.highlight, 0.6);
  ctx.lineWidth = Math.max(0.7, s * 0.04);
  roundedRectPath(ctx, x + inset + s * 0.035, y + inset + s * 0.035, s - inset * 2 - s * 0.07, s - inset * 2 - s * 0.07, cornerRadius(s) * 0.5);
  ctx.stroke();
  // 四角加固点
  const dot = Math.max(1, s * 0.07);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(x + inset - dot * 0.5, y + inset - dot * 0.5, dot, dot);
  ctx.fillRect(x + s - inset - dot * 0.5, y + inset - dot * 0.5, dot, dot);
  ctx.fillRect(x + inset - dot * 0.5, y + s - inset - dot * 0.5, dot, dot);
  ctx.fillRect(x + s - inset - dot * 0.5, y + s - inset - dot * 0.5, dot, dot);
}

/**
 * 3 血金属护甲：整圈金属包边（上/左亮棱、下/右暗棱）+ 暗铆钉。
 *
 * 注意：铆钉不能比包边更亮 —— 否则四个亮角会在视觉上连成一个「X」，
 * 整块砖就读成蝴蝶结而不是装甲板。
 */
function paintArmorFrame(ctx: SkinDrawContext, x: number, y: number, s: number): void {
  const w = Math.max(1.8, s * 0.11);
  const metal = ctx.createLinearGradient(x, y, x, y + s);
  metal.addColorStop(0, '#f8fafc');
  metal.addColorStop(0.3, '#cbd5e1');
  metal.addColorStop(0.62, '#8492a6');
  metal.addColorStop(1, '#475569');

  ctx.save();
  roundedRectPath(ctx, x, y, s, s, cornerRadius(s));
  ctx.clip();
  ctx.fillStyle = metal;
  ctx.fillRect(x, y, s, w);
  ctx.fillRect(x, y + s - w, s, w);
  ctx.fillRect(x, y, w, s);
  ctx.fillRect(x + s - w, y, w, s);
  // 金属棱：上/左亮、下/右暗 —— 让包边读成一块凸起的金属板
  const bevel = Math.max(0.7, s * 0.032);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(x, y, s, bevel);
  ctx.fillRect(x, y, bevel, s);
  ctx.fillStyle = 'rgba(15,23,42,0.5)';
  ctx.fillRect(x, y + s - bevel, s, bevel);
  ctx.fillRect(x + s - bevel, y, bevel, s);
  ctx.restore();

  // 暗铆钉（比包边暗，避免四连成 X）
  // 注意：4 个圆必须**各自独立成路径** —— 放进同一个 path 再 fill，
  // 圆之间的连线会按非零环绕规则填出一条贯穿整块的「X」。
  const r = Math.max(0.8, s * 0.05);
  const rx = x + w * 0.5;
  const ry = y + w * 0.5;
  ctx.fillStyle = 'rgba(51,65,85,0.85)';
  ctx.beginPath();
  ctx.arc(rx, ry, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + s - rx, ry, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(rx, y + s - ry, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + s - rx, y + s - ry, r, 0, Math.PI * 2);
  ctx.fill();
}

/** 普通砖面（含血量档位装饰）。 */
function paintBrickFace(
  ctx: SkinDrawContext,
  _canvasW: number,
  _canvasH: number,
  pad: number,
  s: number,
  paint: BrickPaint,
  tier: number,
): void {
  paintCrystalBody(ctx, pad, pad, s, paint, tier === 0 ? 0.9 : 1, tier);
  if (tier === 1) paintReinforcedFrame(ctx, pad, pad, s, paint);
  else if (tier >= 2) paintArmorFrame(ctx, pad, pad, s);
}

/** 钢墙：拉丝金属 + 铆钉 + 厚重暗边，视觉上「打不动」。 */
function paintSteelFace(ctx: SkinDrawContext, _w: number, _h: number, pad: number, s: number): void {
  const x = pad;
  const y = pad;

  // 冷光晕
  const halo = ctx.createRadialGradient(x + s * 0.5, y + s * 0.5, s * 0.3, x + s * 0.5, y + s * 0.5, s * 0.66);
  halo.addColorStop(0, 'rgba(148,163,184,0.34)');
  halo.addColorStop(1, 'rgba(148,163,184,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(x - s, y - s, s * 3, s * 3);

  ctx.save();
  roundedRectPath(ctx, x, y, s, s, cornerRadius(s) * 0.85);
  ctx.clip();

  const face = ctx.createLinearGradient(x, y, x, y + s);
  face.addColorStop(0, '#eef2f7');
  face.addColorStop(0.2, '#9aa5b5');
  face.addColorStop(0.55, '#5b6577');
  face.addColorStop(0.86, '#39414f');
  face.addColorStop(1, '#1e2430');
  ctx.fillStyle = face;
  ctx.fillRect(x, y, s, s);

  // 斜向拉丝
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = Math.max(0.6, s * 0.035);
  for (let i = -s; i < s; i += Math.max(2.5, s * 0.22)) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + s);
    ctx.lineTo(x + i + s, y);
    ctx.stroke();
  }

  // 横向机加工纹（钢墙的「重量感」来源，不再画交叉线以免读成 X 标记）
  ctx.strokeStyle = 'rgba(15,23,42,0.20)';
  ctx.lineWidth = Math.max(0.5, s * 0.035);
  for (let yy = y + s * 0.22; yy < y + s * 0.86; yy += Math.max(3, s * 0.16)) {
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + s, yy);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(0.4, s * 0.025);
  for (let yy = y + s * 0.22; yy < y + s * 0.86; yy += Math.max(3, s * 0.16)) {
    ctx.beginPath();
    ctx.moveTo(x, yy + s * 0.05);
    ctx.lineTo(x + s, yy + s * 0.05);
    ctx.stroke();
  }

  // 顶部高光 + 底部厚度
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.fillRect(x, y, s, Math.max(1, s * 0.08));
  const thick = Math.max(2, s * 0.16);
  ctx.fillStyle = '#2b3240';
  ctx.fillRect(x, y + s - thick, s, thick);
  ctx.fillStyle = '#161b24';
  ctx.fillRect(x, y + s - thick * 0.45, s, thick * 0.45);

  ctx.restore();

  // 连续包边（上/左亮棱、下/右暗棱）：让钢墙读成一块厚钢板
  const edge = Math.max(1, s * 0.05);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(x, y, s, edge);
  ctx.fillRect(x, y, edge, s);
  ctx.fillStyle = 'rgba(8,12,20,0.55)';
  ctx.fillRect(x, y + s - edge, s, edge);
  ctx.fillRect(x + s - edge, y, edge, s);

  // 铆钉（暗一档，避免四角连成 X）
  const r = Math.max(0.8, s * 0.055);
  const off = Math.max(2.4, s * 0.22);
  ctx.fillStyle = 'rgba(226,232,240,0.72)';
  ctx.beginPath();
  ctx.arc(x + off, y + off, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + s - off, y + off, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + off, y + s - off, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + s - off, y + s - off, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(15,23,42,0.55)';
  ctx.beginPath();
  ctx.arc(x + off, y + off + r * 0.7, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + s - off, y + off + r * 0.7, r * 0.55, 0, Math.PI * 2);
  ctx.fill();

  // 厚重暗边
  ctx.strokeStyle = 'rgba(8,12,20,0.9)';
  ctx.lineWidth = Math.max(1, s * 0.07);
  roundedRectPath(ctx, x + ctx.lineWidth * 0.5, y + ctx.lineWidth * 0.5, s - ctx.lineWidth, s - ctx.lineWidth, cornerRadius(s) * 0.85);
  ctx.stroke();
}

/** 特殊砖：晶体本体 + 亮色内嵌边框 + 高辨识度自发光符号。 */
function paintSpecialFace(
  ctx: SkinDrawContext,
  _w: number,
  _h: number,
  pad: number,
  s: number,
  paint: BrickPaint,
  role: 'BOMB' | 'PRISM' | 'CORE',
): void {
  const x = pad;
  const y = pad;
  paintCrystalBody(ctx, x, y, s, paint, 1.4, 0);

  ctx.strokeStyle = alphaColor(paint.highlight, 0.75);
  ctx.lineWidth = Math.max(0.9, s * 0.055);
  roundedRectPath(ctx, x + s * 0.12, y + s * 0.12, s * 0.76, s * 0.76, cornerRadius(s) * 0.55);
  ctx.stroke();

  // 符号自发光（烘焙期允许 shadowBlur）
  ctx.save();
  ctx.shadowColor = paint.highlight;
  ctx.shadowBlur = Math.max(2, s * 0.22);
  ctx.fillStyle = paint.highlight;
  ctx.strokeStyle = paint.highlight;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (role === 'BOMB') {
    // 炸弹：球体 + 引线 + 火花
    ctx.beginPath();
    ctx.arc(x + s * 0.44, y + s * 0.54, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, s * 0.08);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.59, y + s * 0.36);
    ctx.quadraticCurveTo(x + s * 0.7, y + s * 0.26, x + s * 0.74, y + s * 0.18);
    ctx.stroke();
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath();
    ctx.arc(x + s * 0.76, y + s * 0.15, Math.max(1.2, s * 0.075), 0, Math.PI * 2);
    ctx.fill();
  } else if (role === 'PRISM') {
    // 棱镜：三角 + 分光射线
    ctx.lineWidth = Math.max(1.2, s * 0.085);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.5, y + s * 0.2);
    ctx.lineTo(x + s * 0.78, y + s * 0.68);
    ctx.lineTo(x + s * 0.22, y + s * 0.68);
    ctx.closePath();
    ctx.stroke();
    ctx.lineWidth = Math.max(1, s * 0.06);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.5, y + s * 0.44);
    ctx.lineTo(x + s * 0.86, y + s * 0.32);
    ctx.moveTo(x + s * 0.5, y + s * 0.44);
    ctx.lineTo(x + s * 0.86, y + s * 0.56);
    ctx.stroke();
  } else {
    // 核心：方框套方框 + 四向辐射
    ctx.lineWidth = Math.max(1.3, s * 0.09);
    ctx.strokeRect(x + s * 0.28, y + s * 0.24, s * 0.44, s * 0.4);
    ctx.fillRect(x + s * 0.4, y + s * 0.36, s * 0.2, s * 0.16);
    ctx.lineWidth = Math.max(0.9, s * 0.055);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.5, y + s * 0.1);
    ctx.lineTo(x + s * 0.5, y + s * 0.2);
    ctx.moveTo(x + s * 0.5, y + s * 0.68);
    ctx.lineTo(x + s * 0.5, y + s * 0.78);
    ctx.moveTo(x + s * 0.14, y + s * 0.44);
    ctx.lineTo(x + s * 0.24, y + s * 0.44);
    ctx.moveTo(x + s * 0.76, y + s * 0.44);
    ctx.lineTo(x + s * 0.86, y + s * 0.44);
    ctx.stroke();
  }
  ctx.restore();
}

/** Boss 核心砖：晶体本体 + 皇冠 + 核心光环。 */
function paintBossFace(ctx: SkinDrawContext, _w: number, _h: number, pad: number, s: number): void {
  const x = pad;
  const y = pad;
  paintCrystalBody(ctx, x, y, s, BOSS_PAINT, 1.6, 0);

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = Math.max(1, s * 0.06);
  roundedRectPath(ctx, x + s * 0.1, y + s * 0.1, s * 0.8, s * 0.8, cornerRadius(s) * 0.6);
  ctx.stroke();

  // 皇冠
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.28, y + s * 0.34);
  ctx.lineTo(x + s * 0.28, y + s * 0.14);
  ctx.lineTo(x + s * 0.4, y + s * 0.25);
  ctx.lineTo(x + s * 0.5, y + s * 0.1);
  ctx.lineTo(x + s * 0.6, y + s * 0.25);
  ctx.lineTo(x + s * 0.72, y + s * 0.14);
  ctx.lineTo(x + s * 0.72, y + s * 0.34);
  ctx.closePath();
  ctx.fill();

  // 核心光环
  ctx.strokeStyle = '#f0abfc';
  ctx.lineWidth = Math.max(1, s * 0.07);
  ctx.beginPath();
  ctx.arc(x + s * 0.5, y + s * 0.63, s * 0.16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(x + s * 0.5, y + s * 0.63, s * 0.07, 0, Math.PI * 2);
  ctx.fill();
}

/** 受伤裂纹：暗裂缝 + 一道漏光亮边。 */
function paintCrack(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.66)';
  ctx.lineWidth = Math.max(1.2, w * 0.09);
  ctx.beginPath();
  ctx.moveTo(w * 0.2, h * 0.12);
  ctx.lineTo(w * 0.4, h * 0.38);
  ctx.lineTo(w * 0.28, h * 0.6);
  ctx.lineTo(w * 0.52, h * 0.8);
  ctx.moveTo(w * 0.4, h * 0.38);
  ctx.lineTo(w * 0.68, h * 0.48);
  ctx.lineTo(w * 0.84, h * 0.28);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(4,8,24,0.92)';
  ctx.lineWidth = Math.max(0.8, w * 0.055);
  ctx.beginPath();
  ctx.moveTo(w * 0.18, h * 0.1);
  ctx.lineTo(w * 0.38, h * 0.36);
  ctx.lineTo(w * 0.26, h * 0.58);
  ctx.lineTo(w * 0.5, h * 0.82);
  ctx.moveTo(w * 0.38, h * 0.36);
  ctx.lineTo(w * 0.66, h * 0.46);
  ctx.lineTo(w * 0.86, h * 0.26);
  ctx.stroke();
}

/** 插座：暗色凹槽 + 顶部内阴影 + 底部微亮边（战损痕迹）。 */
function paintSocket(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.save();
  roundedRectPath(ctx, 0.6, 0.6, w - 1.2, h - 1.2, Math.max(1.2, w * 0.15));
  ctx.clip();
  ctx.fillStyle = 'rgba(3,6,18,0.66)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(0, 0, w, Math.max(1.5, h * 0.12));
  ctx.fillStyle = 'rgba(124,162,255,0.18)';
  ctx.fillRect(0, h - Math.max(1, h * 0.08), w, Math.max(1, h * 0.08));
  ctx.restore();
}
