/**
 * 《碎砖大裂变》(Brick Fission) — 掉落胶囊贴图缓存（按道具 id 预烘焙）
 *
 * 为什么要有这一层：
 *   - 21 种掉落道具**各有各的图形符号**（加宽 / 激光 / 磁力 / 隐身 …）。
 *     如果运行期现画，既要 arc 又要渐变，直接违反「主循环零 arc / 零渐变」铁律；
 *   - 贴图按 `DropId` 烘焙一次即可：道具目录是**固定集合**，
 *     不像砖块那样会随格宽变化，所以这里不需要像 `BrickSpriteCache` 那样做 LRU，
 *     但保留 `clear()` 供 resize / dispose 统一回收。
 *
 * 配色口径（docs/02 高对比度要求：不能只靠颜色区分，必须有清晰符号）：
 *   - 奖励 = 青 / 金 两套主色交替；
 *   - 惩罚 = 绯红 / 紫 两套主色交替；
 *   - 符号一律用近白色绘制，压在深色内盘上，任何底色上都读得清。
 *
 * 铁律：渐变 / arc / 文字全部只出现在**烘焙期**，运行期只有 drawImage。
 */
import { DROP_HALF_SIZE } from '../core/constants.js';
import { DROP_CATALOG } from '../core/DropSystem.js';
import type { DropId, DropKind } from '../core/types.js';
import type { AnyCanvas } from '../platform/AnyCanvas.js';
import type { SpriteBaker } from './BrickSpriteCache.js';
import { roundedRectPath, type SkinDrawContext } from './SkinRegistry.js';

/** 胶囊贴图的逻辑边长（= 胶囊直径，与内核 `DROP_HALF_SIZE` 对齐）。 */
export const DROP_SPRITE_SIZE = DROP_HALF_SIZE * 2;

/** 符号墨色（近白，任何底色上都读得清）。 */
const INK = '#f8fafc';
/** 符号描边（深色，保证在亮色胶囊上也压得住）。 */
const INK_DARK = 'rgba(3, 6, 18, 0.9)';

/** 一套胶囊配色（深底 / 主色 / 亮边）。 */
interface DropPalette {
  base: string;
  mid: string;
  rim: string;
}

/** 奖励配色：青 / 金 交替。 */
const REWARD_PALETTES: readonly DropPalette[] = [
  { base: '#0e7490', mid: '#22d3ee', rim: '#a5f3fc' },
  { base: '#b45309', mid: '#fbbf24', rim: '#fde68a' },
];

/** 惩罚配色：绯红 / 紫 交替。 */
const PENALTY_PALETTES: readonly DropPalette[] = [
  { base: '#9f1239', mid: '#f43f5e', rim: '#fecdd3' },
  { base: '#6b21a8', mid: '#a855f7', rim: '#e9d5ff' },
];

/**
 * 掉落胶囊贴图缓存。
 *
 * 用法与 `BrickSpriteCache` 一致：注入烘焙器（负责超采样与离屏画布创建），
 * 在 `init()` 时 `build()` 一次，运行期只 `get()` 拿引用（零分配）。
 */
export class DropSpriteCache {
  private readonly baker: SpriteBaker;
  private readonly sprites = new Map<DropId, AnyCanvas>();

  constructor(baker: SpriteBaker) {
    this.baker = baker;
  }

  /** 预烘焙目录里的全部道具（init 时调用一次；运行期不再创建画布）。 */
  build(): void {
    this.clear();
    for (let i = 0; i < DROP_CATALOG.length; i++) {
      const def = DROP_CATALOG[i]!;
      this.sprites.set(def.id, this.bake(def.id, def.kind, i));
    }
  }

  /** 取道具贴图（未烘焙返回 null）。 */
  get(id: DropId): AnyCanvas | null {
    return this.sprites.get(id) ?? null;
  }

  /** 已烘焙的道具数量（测试用）。 */
  get size(): number {
    return this.sprites.size;
  }

  /** 丢弃全部贴图（resize / dispose）。 */
  clear(): void {
    this.sprites.clear();
  }

  private bake(id: DropId, kind: DropKind, index: number): AnyCanvas {
    const palette = pickPalette(kind, index);
    const baker = this.baker;
    return baker(DROP_SPRITE_SIZE, DROP_SPRITE_SIZE, (ctx, w, h) => {
      paintCapsule(ctx, w, h, palette);
      paintGlyph(ctx, id, w, h);
    });
  }
}

/* -------------------------------------------------------------------- */
/* 绘制实现（仅烘焙期调用，允许渐变 / arc / 文字）                        */
/* -------------------------------------------------------------------- */

/** 按类别 + 目录序号取配色（同类别内两套主色交替）。 */
function pickPalette(kind: DropKind, index: number): DropPalette {
  const palettes = kind === 'REWARD' ? REWARD_PALETTES : PENALTY_PALETTES;
  return palettes[index % palettes.length]!;
}

/** 胶囊本体：外发光 + 球面主体 + 深色内盘 + 亮环 + 镜面高光。 */
function paintCapsule(ctx: SkinDrawContext, w: number, h: number, palette: DropPalette): void {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const radius = w * 0.34;

  // —— 外发光（烘焙期一次性径向渐变，运行期零渐变）——
  const glow = ctx.createRadialGradient(cx, cy, radius * 0.6, cx, cy, w * 0.5);
  glow.addColorStop(0, hexWithAlpha(palette.mid, 0.55));
  glow.addColorStop(0.55, hexWithAlpha(palette.mid, 0.18));
  glow.addColorStop(1, hexWithAlpha(palette.mid, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // —— 主体：上亮下暗的球面渐变 ——
  const body = ctx.createRadialGradient(cx, cy - radius * 0.3, radius * 0.1, cx, cy, radius);
  body.addColorStop(0, palette.rim);
  body.addColorStop(0.38, palette.mid);
  body.addColorStop(1, palette.base);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // —— 内盘压暗：给符号让出对比度 ——
  const plate = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius * 0.74);
  plate.addColorStop(0, 'rgba(6, 10, 26, 0.74)');
  plate.addColorStop(1, 'rgba(6, 10, 26, 0.3)');
  ctx.fillStyle = plate;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.74, 0, Math.PI * 2);
  ctx.fill();

  // —— 亮环 + 外侧暗描边（把胶囊从背景里「抠」出来）——
  ctx.lineWidth = Math.max(1.2, w * 0.045);
  ctx.strokeStyle = hexWithAlpha(palette.rim, 0.92);
  ctx.beginPath();
  ctx.arc(cx, cy, radius - ctx.lineWidth * 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = Math.max(0.8, w * 0.026);
  ctx.strokeStyle = 'rgba(3, 6, 18, 0.72)';
  ctx.beginPath();
  ctx.arc(cx, cy, radius + ctx.lineWidth * 0.5, 0, Math.PI * 2);
  ctx.stroke();

  // —— 顶部镜面高光 ——
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.ellipse(cx - radius * 0.3, cy - radius * 0.44, radius * 0.26, radius * 0.12, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

/** 道具符号：每种道具一个**能一眼认出**的图形。 */
function paintGlyph(ctx: SkinDrawContext, id: DropId, w: number, h: number): void {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const s = w * 0.21;

  switch (id) {
    case 'PADDLE_WIDE': {
      // 双向扩张：中间横杆 + 左右朝外的箭头
      bar(ctx, cx - s * 0.78, cy, s * 1.56, s * 0.24, INK);
      triangle(ctx, cx - s * 1.02, cy, s * 0.46, 2, INK);
      triangle(ctx, cx + s * 1.02, cy, s * 0.46, 3, INK);
      break;
    }
    case 'PADDLE_SHORT': {
      // 双向收缩：两支朝中间的箭头
      triangle(ctx, cx - s * 0.66, cy, s * 0.5, 3, INK);
      triangle(ctx, cx + s * 0.66, cy, s * 0.5, 2, INK);
      bar(ctx, cx - s * 0.16, cy, s * 0.32, s * 1.12, INK);
      break;
    }
    case 'DAMAGE_X2':
    case 'DAMAGE_X3':
    case 'DAMAGE_X5': {
      // 伤害倍率：×N（数字最直观）
      const text = `×${id.slice(-1)}`;
      ctx.font = `bold ${Math.round(w * 0.4)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, w * 0.08);
      ctx.strokeStyle = INK_DARK;
      ctx.strokeText(text, cx, cy + w * 0.03);
      ctx.fillStyle = INK;
      ctx.fillText(text, cx, cy + w * 0.03);
      break;
    }
    case 'BALL_SLOW': {
      // 减速：三条速度线 + 两支向下的箭头
      for (let i = 0; i < 3; i++) {
        bar(ctx, cx - s * 0.85 + i * s * 0.12, cy - s * 0.82 + i * s * 0.3, s * (1.45 - i * 0.28), s * 0.17, INK);
      }
      triangle(ctx, cx - s * 0.36, cy + s * 0.38, s * 0.38, 1, INK);
      triangle(ctx, cx + s * 0.36, cy + s * 0.38, s * 0.38, 1, INK);
      break;
    }
    case 'BALL_FAST': {
      // 加速：三道前向雪佛龙
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < 3; i++) {
        const x = cx - s * 0.85 + i * s * 0.66;
        ctx.beginPath();
        ctx.moveTo(x, cy - s * 0.52);
        ctx.lineTo(x + s * 0.4, cy);
        ctx.lineTo(x, cy + s * 0.52);
        ctx.stroke();
      }
      break;
    }
    case 'LASER': {
      // 激光：折线闪电
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.2, cy - s * 1.15);
      ctx.lineTo(cx - s * 0.62, cy + s * 0.1);
      ctx.lineTo(cx - s * 0.04, cy + s * 0.1);
      ctx.lineTo(cx - s * 0.3, cy + s * 1.15);
      ctx.lineTo(cx + s * 0.68, cy - s * 0.2);
      ctx.lineTo(cx + s * 0.08, cy - s * 0.2);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'MAGNET': {
      // 磁力：马蹄磁铁（半圆 + 两条腿 + 白色极面）
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.2, s * 0.62, Math.PI, 0);
      ctx.stroke();
      bar(ctx, cx - s * 0.72, cy - s * 0.2, s * 0.24, s * 0.94, INK);
      bar(ctx, cx + s * 0.48, cy - s * 0.2, s * 0.24, s * 0.94, INK);
      bar(ctx, cx - s * 0.76, cy + s * 0.62, s * 0.32, s * 0.26, '#ffffff');
      bar(ctx, cx + s * 0.44, cy + s * 0.62, s * 0.32, s * 0.26, '#ffffff');
      break;
    }
    case 'PIERCE': {
      // 穿透：一支箭头穿过一块竖板
      bar(ctx, cx + s * 0.3, cy - s * 0.86, s * 0.2, s * 1.72, INK);
      bar(ctx, cx - s * 0.98, cy, s * 1.16, s * 0.2, INK);
      triangle(ctx, cx + s * 0.66, cy, s * 0.44, 3, INK);
      break;
    }
    case 'FIREBALL': {
      // 爆裂：外焰 + 亮核
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 1.15);
      ctx.quadraticCurveTo(cx + s * 0.88, cy - s * 0.18, cx + s * 0.56, cy + s * 0.56);
      ctx.quadraticCurveTo(cx + s * 0.2, cy + s * 1.05, cx - s * 0.36, cy + s * 0.8);
      ctx.quadraticCurveTo(cx - s * 0.96, cy + s * 0.4, cx - s * 0.56, cy - s * 0.36);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(251, 146, 60, 0.95)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.26);
      ctx.quadraticCurveTo(cx + s * 0.44, cy + s * 0.26, cx, cy + s * 0.7);
      ctx.quadraticCurveTo(cx - s * 0.44, cy + s * 0.26, cx, cy - s * 0.26);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'BIG_BALL': {
      // 巨型球：一个大实心球 + 一个小球作对照
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(cx - s * 0.42, cy, s * 0.74, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.18;
      ctx.beginPath();
      ctx.arc(cx + s * 0.8, cy + s * 0.3, s * 0.3, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'SMALL_BALL': {
      // 微型球：一个小实心球 + 一个大空心球作对照
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(cx - s * 0.66, cy + s * 0.22, s * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.18;
      ctx.beginPath();
      ctx.arc(cx + s * 0.36, cy - s * 0.08, s * 0.74, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'MULTI_LAUNCH': {
      // 连发：从底部中心发散出三支箭
      bar(ctx, cx - s * 0.16, cy + s * 0.62, s * 0.32, s * 0.5, INK);
      ray(ctx, cx, cy + s * 0.5, -Math.PI / 2 - 0.62, s * 1.2, s * 0.34, INK);
      ray(ctx, cx, cy + s * 0.5, -Math.PI / 2, s * 1.42, s * 0.34, INK);
      ray(ctx, cx, cy + s * 0.5, -Math.PI / 2 + 0.62, s * 1.2, s * 0.34, INK);
      break;
    }
    case 'TRIPLE_SPLIT': {
      // 分裂：中心球分裂成三个
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.58, s * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.16;
      const angles = [-Math.PI / 2 - 0.66, -Math.PI / 2, -Math.PI / 2 + 0.66];
      for (let i = 0; i < angles.length; i++) {
        const a = angles[i]!;
        const tx = cx + Math.cos(a) * s * 1.05;
        const ty = cy + s * 0.42 + Math.sin(a) * s * 1.05;
        ctx.beginPath();
        ctx.moveTo(cx, cy + s * 0.5);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(tx, ty, s * 0.26, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'SAFETY_NET': {
      // 能量护网：上横杆 + 网眼
      bar(ctx, cx - s * 0.98, cy - s * 0.72, s * 1.96, s * 0.2, INK);
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.13;
      for (let i = 0; i < 4; i++) {
        const x = cx - s * 0.78 + (i * s * 1.56) / 3;
        ctx.beginPath();
        ctx.moveTo(x, cy - s * 0.55);
        ctx.lineTo(x, cy + s * 0.78);
        ctx.stroke();
      }
      for (let j = 0; j < 2; j++) {
        const y = cy - s * 0.2 + j * s * 0.5;
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.86, y);
        ctx.lineTo(cx + s * 0.86, y);
        ctx.stroke();
      }
      break;
    }
    case 'FEVER': {
      // 暴走：八角爆星
      ctx.fillStyle = INK;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const r = i % 2 === 0 ? s * 1.16 : s * 0.5;
        const a = (Math.PI * 2 * i) / 16 - Math.PI / 2;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'PADDLE_BLINK': {
      // 间歇隐身：眼睛 + 斜杠（visibility-off）
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.16;
      ctx.beginPath();
      ctx.ellipse(cx, cy, s * 1.02, s * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.18;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.95, cy + s * 0.72);
      ctx.lineTo(cx + s * 0.95, cy - s * 0.72);
      ctx.stroke();
      break;
    }
    case 'REVERSE_CONTROL': {
      // 反向控制：上下两支相反方向的箭头
      bar(ctx, cx - s * 0.72, cy - s * 0.5, s * 1.44, s * 0.2, INK);
      triangle(ctx, cx - s * 0.86, cy - s * 0.5, s * 0.34, 2, INK);
      bar(ctx, cx - s * 0.72, cy + s * 0.5, s * 1.44, s * 0.2, INK);
      triangle(ctx, cx + s * 0.86, cy + s * 0.5, s * 0.34, 3, INK);
      break;
    }
    case 'BRICK_REGEN': {
      // 砖块再生：一块砖 + 回血循环箭头
      ctx.fillStyle = INK;
      roundedRectPath(ctx, cx - s * 0.98, cy - s * 0.92, s * 1.96, s * 0.98, s * 0.18);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.16;
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.44, s * 0.46, Math.PI * 0.2, Math.PI * 1.45);
      ctx.stroke();
      triangle(ctx, cx + s * 0.46, cy + s * 0.12, s * 0.28, 3, INK);
      break;
    }
    case 'PADDLE_SLIPPERY': {
      // 打滑：一滴油 + 滑痕
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.18, cy - s * 1.02);
      ctx.quadraticCurveTo(cx + s * 0.72, cy - s * 0.08, cx + s * 0.32, cy + s * 0.56);
      ctx.quadraticCurveTo(cx, cy + s * 0.96, cx - s * 0.44, cy + s * 0.52);
      ctx.quadraticCurveTo(cx - s * 0.96, cy - s * 0.04, cx - s * 0.18, cy - s * 1.02);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = s * 0.14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.9, cy + s * 0.86);
      ctx.lineTo(cx + s * 0.9, cy + s * 0.86);
      ctx.stroke();
      break;
    }
    default:
      break;
  }
}

/** 实心小矩形（以中心定位）。 */
function bar(
  ctx: SkinDrawContext,
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  fill: string,
): void {
  ctx.fillStyle = fill;
  ctx.fillRect(centerX - width * 0.5, centerY - height * 0.5, width, height);
}

/** 三角形箭头：dir 0 上 / 1 下 / 2 左 / 3 右。 */
function triangle(
  ctx: SkinDrawContext,
  centerX: number,
  centerY: number,
  size: number,
  dir: number,
  fill: string,
): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (dir === 0) {
    ctx.moveTo(centerX, centerY - size);
    ctx.lineTo(centerX + size * 0.86, centerY + size * 0.6);
    ctx.lineTo(centerX - size * 0.86, centerY + size * 0.6);
  } else if (dir === 1) {
    ctx.moveTo(centerX, centerY + size);
    ctx.lineTo(centerX + size * 0.86, centerY - size * 0.6);
    ctx.lineTo(centerX - size * 0.86, centerY - size * 0.6);
  } else if (dir === 2) {
    ctx.moveTo(centerX - size, centerY);
    ctx.lineTo(centerX + size * 0.6, centerY - size * 0.86);
    ctx.lineTo(centerX + size * 0.6, centerY + size * 0.86);
  } else {
    ctx.moveTo(centerX + size, centerY);
    ctx.lineTo(centerX - size * 0.6, centerY - size * 0.86);
    ctx.lineTo(centerX - size * 0.6, centerY + size * 0.86);
  }
  ctx.closePath();
  ctx.fill();
}

/** 射线：线段 + 箭头（角度以 +x 为 0、顺时针为正，屏幕坐标系 y 向下）。 */
function ray(
  ctx: SkinDrawContext,
  fromX: number,
  fromY: number,
  angle: number,
  length: number,
  headSize: number,
  fill: string,
): void {
  const toX = fromX + Math.cos(angle) * length;
  const toY = fromY + Math.sin(angle) * length;
  ctx.strokeStyle = fill;
  ctx.lineWidth = headSize * 0.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.lineTo(toX, toY);
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - Math.cos(angle - 0.5) * headSize * 1.7, toY - Math.sin(angle - 0.5) * headSize * 1.7);
  ctx.lineTo(toX - Math.cos(angle + 0.5) * headSize * 1.7, toY - Math.sin(angle + 0.5) * headSize * 1.7);
  ctx.closePath();
  ctx.fill();
}

/** `#rrggbb` → `rgba()`（仅烘焙期使用）。 */
function hexWithAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
