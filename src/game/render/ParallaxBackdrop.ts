/**
 * 《碎砖大裂变》(Brick Fission) — 视差背景 / 氛围叠加层
 *
 * 目标：把「像工程软件」的单层深蓝渐变 + 战术网格，换成有纵深的商业休闲游戏画面。
 *
 * 分层（全部**预烘焙**，运行期只 `drawImage`，零渐变 / 零 arc）：
 *   1. 远景星云（`far`）—— 大团柔和紫靛 / 青碧光雾，缓慢横向漂移；
 *   2. 近景能量尘（`near`）—— 细碎发光尘埃，纵向缓慢下沉 + 轻微横移；
 *   3. 暗角（`vignette`）—— 预烘焙的四周压暗 + 上下电影感压条；
 *   4. 连击光晕（`aura`）—— 战区边框的加色能量环（按连击数淡入）。
 *
 * 漂移方式：三角波往返（`tri(phase)`），偏移被严格限制在留白 `overscan` 内，
 * 因此任何时刻都不会在屏幕边缘露出空隙；贴图本身按 `overscan` 外扩绘制。
 *
 * 内存：远/近两层按逻辑分辨率烘焙（720×1280×4B ≈ 3.7MB / 层），
 * 暗角按半分辨率（≈0.9MB）。微信端敏感，故不再叠加更多层。
 */
import type { AnyCanvas } from '../platform/AnyCanvas.js';
import { roundedRectPath, type SkinDrawContext } from './SkinRegistry.js';

/**
 * 图层烘焙器（由渲染器注入）。
 *
 * @param logicalW 逻辑宽（画布实际像素 = logicalW × scale）。
 * @param scale 烘焙分辨率倍率（0.5 = 半分辨率，省内存）。
 */
export type LayerBaker = (
  logicalW: number,
  logicalH: number,
  scale: number,
  draw: (ctx: SkinDrawContext, w: number, h: number) => void,
) => AnyCanvas;

/** 视差层参数。 */
interface ParallaxLayer {
  readonly sprite: AnyCanvas;
  /** 漂移速度（逻辑 px / 秒）。 */
  readonly driftX: number;
  readonly driftY: number;
  /** 绘制时向外扩展的像素（保证漂移时不露边）。 */
  readonly overscan: number;
  /** 常驻透明度。 */
  readonly alpha: number;
  /** 是否加色混合。 */
  readonly additive: boolean;
}

/** 确定性伪随机（LCG），保证每次启动星云/尘埃分布一致。 */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** 三角波：0 → 1 → 0，用于平滑往返漂移。 */
function triangle(phase: number): number {
  const p = phase % 2;
  return p < 0 ? p + 2 : p > 1 ? 2 - p : p;
}

export class ParallaxBackdrop {
  private readonly baker: LayerBaker;
  private far: ParallaxLayer | null = null;
  private near: ParallaxLayer | null = null;
  private vignette: AnyCanvas | null = null;
  private aura: AnyCanvas | null = null;

  private phaseFar = 0;
  private phaseNear = 0;

  constructor(baker: LayerBaker) {
    this.baker = baker;
  }

  /** 烘焙全部图层（仅 init / resize 时调用）。 */
  build(width: number, height: number): void {
    const overscan = 26;

    this.far = {
      sprite: this.baker(width, height, 1, (ctx, w, h) => {
        paintNebula(ctx, w, h);
      }),
      driftX: 5.5,
      driftY: 0,
      overscan,
      alpha: 0.85,
      additive: true,
    };

    this.near = {
      sprite: this.baker(width, height, 1, (ctx, w, h) => {
        paintEnergyDust(ctx, w, h);
      }),
      driftX: 3.2,
      driftY: 9.5,
      overscan,
      alpha: 0.9,
      additive: true,
    };

    // 暗角：半分辨率足够（纯渐变，放大后依然平滑）。
    this.vignette = this.baker(width, height, 0.5, (ctx, w, h) => {
      paintVignette(ctx, w, h);
    });

    // 连击光晕：战区边框的加色能量环。
    this.aura = this.baker(width, height, 0.5, (ctx, w, h) => {
      paintAura(ctx, w, h);
    });
  }

  /** 推进漂移相位（每帧调用，零分配）。 */
  update(dt: number): void {
    if (dt <= 0) return;
    this.phaseFar += dt * 0.05;
    this.phaseNear += dt * 0.06;
  }

  /**
   * 绘制远景星云 + 近景能量尘（2 次 blit）。
   *
   * 偏移量被限制在 `overscan` 内，配合外扩绘制保证不露边。
   *
   * @returns 本次产生的全屏级 blit 次数（供渲染器统计填充率）。
   */
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number): number {
    let blits = 0;
    const far = this.far;
    if (far) {
      const offset = (triangle(this.phaseFar) - 0.5) * 2 * far.overscan;
      ctx.globalAlpha = far.alpha;
      ctx.globalCompositeOperation = 'lighter';
      this.blit(ctx, far.sprite, -far.overscan + offset, -far.overscan, width + far.overscan * 2, height + far.overscan * 2);
      ctx.globalCompositeOperation = 'source-over';
      blits++;
    }
    const near = this.near;
    if (near) {
      const ox = (triangle(this.phaseNear * 1.7) - 0.5) * 2 * near.overscan;
      const oy = (triangle(this.phaseNear) - 0.5) * 2 * near.overscan;
      ctx.globalAlpha = near.alpha;
      ctx.globalCompositeOperation = 'lighter';
      this.blit(ctx, near.sprite, -near.overscan + ox, -near.overscan + oy, width + near.overscan * 2, height + near.overscan * 2);
      ctx.globalCompositeOperation = 'source-over';
      blits++;
    }
    ctx.globalAlpha = 1;
    return blits;
  }

  /**
   * 绘制暗角叠加层（1 次 blit，压在画面最上层）。
   *
   * @returns 本次产生的全屏级 blit 次数。
   */
  drawVignette(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number): number {
    const sprite = this.vignette;
    if (!sprite) return 0;
    this.blit(ctx, sprite, 0, 0, width, height);
    return 1;
  }

  /**
   * 绘制连击光晕（战区边框加色能量环，1 次 blit）。
   *
   * @param alpha 强度（0 = 不画）。
   */
  drawAura(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    alpha: number,
  ): void {
    const sprite = this.aura;
    if (!sprite || alpha <= 0.01) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.globalCompositeOperation = 'lighter';
    this.blit(ctx, sprite, x, y, width, height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** 释放全部图层。 */
  dispose(): void {
    this.far = null;
    this.near = null;
    this.vignette = null;
    this.aura = null;
  }

  private blit(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    src: AnyCanvas,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void {
    ctx.drawImage(src as CanvasImageSource, dx, dy, dw, dh);
  }
}

/* -------------------------------------------------------------------- */
/* 绘制实现（仅烘焙期调用，允许渐变 / arc）                               */
/* -------------------------------------------------------------------- */

/** 远景星云：几团大尺度柔和光雾。 */
function paintNebula(ctx: SkinDrawContext, w: number, h: number): void {
  const random = makeRandom(0x5eed1a);
  const blobs = 9;
  for (let i = 0; i < blobs; i++) {
    const x = random() * w;
    const y = h * 0.08 + random() * h * 0.86;
    const r = w * (0.18 + random() * 0.3);
    const t = random();
    const color = t < 0.4 ? '124,58,237' : t < 0.72 ? '37,99,235' : '13,148,136';
    const g = ctx.createRadialGradient(x, y, r * 0.05, x, y, r);
    g.addColorStop(0, `rgba(${color},0.30)`);
    g.addColorStop(0.45, `rgba(${color},0.12)`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // 两处亮核，制造「光源在深处」的感觉
  const cores: readonly [number, number, number][] = [
    [w * 0.24, h * 0.16, w * 0.16],
    [w * 0.78, h * 0.52, w * 0.12],
  ];
  for (const [x, y, r] of cores) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(196,181,253,0.26)');
    g.addColorStop(0.4, 'rgba(129,140,248,0.10)');
    g.addColorStop(1, 'rgba(129,140,248,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** 近景能量尘：细碎发光尘埃（部分带轻微拖尾）。 */
function paintEnergyDust(ctx: SkinDrawContext, w: number, h: number): void {
  const random = makeRandom(0x0dd51e);
  const count = 86;
  for (let i = 0; i < count; i++) {
    const x = random() * w;
    const y = random() * h;
    const r = 0.9 + random() * 2.6;
    const bright = random();
    const color = bright > 0.86 ? '190,235,255' : bright > 0.62 ? '165,200,255' : '120,150,230';
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.4);
    g.addColorStop(0, `rgba(${color},${0.5 + bright * 0.4})`);
    g.addColorStop(0.35, `rgba(${color},${0.16 + bright * 0.14})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 3.4, y - r * 3.4, r * 6.8, r * 6.8);
  }

  // 少数极淡的能量丝：暗示「向下的尘埃流」（过亮会像屏幕划痕）
  for (let i = 0; i < 5; i++) {
    const x = random() * w;
    const y = random() * h;
    const len = 18 + random() * 44;
    const g = ctx.createLinearGradient(x, y - len, x, y + len * 0.4);
    g.addColorStop(0, 'rgba(125,211,252,0)');
    g.addColorStop(0.55, 'rgba(125,211,252,0.13)');
    g.addColorStop(1, 'rgba(125,211,252,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 0.8, y - len, 1.6, len * 1.4);
  }
}

/** 暗角：四周压暗 + 上下电影感压条。 */
function paintVignette(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w * 0.5, h * 0.44, w * 0.24, w * 0.5, h * 0.5, h * 0.78);
  g.addColorStop(0, 'rgba(2,4,14,0)');
  g.addColorStop(0.55, 'rgba(2,4,14,0.10)');
  g.addColorStop(0.82, 'rgba(1,3,10,0.42)');
  g.addColorStop(1, 'rgba(0,1,6,0.78)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const top = ctx.createLinearGradient(0, 0, 0, h * 0.16);
  top.addColorStop(0, 'rgba(1,2,10,0.55)');
  top.addColorStop(1, 'rgba(1,2,10,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, h * 0.16);

  const bottom = ctx.createLinearGradient(0, h * 0.82, 0, h);
  bottom.addColorStop(0, 'rgba(1,2,10,0)');
  bottom.addColorStop(1, 'rgba(1,2,10,0.6)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, h * 0.82, w, h * 0.18);
}

/** 连击光晕：战区边框的加色能量环。 */
function paintAura(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const inset = w * 0.02;
  const bw = w - inset * 2;
  const bh = h - inset * 2;

  // 外扩柔光
  const g = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.3, w * 0.5, h * 0.5, w * 0.62);
  g.addColorStop(0, 'rgba(251,191,36,0)');
  g.addColorStop(0.78, 'rgba(251,191,36,0.16)');
  g.addColorStop(1, 'rgba(251,191,36,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 边框亮线
  ctx.strokeStyle = 'rgba(253,224,71,0.85)';
  ctx.lineWidth = Math.max(1.5, w * 0.012);
  roundedRectPath(ctx, inset, inset, bw, bh, w * 0.06);
  ctx.stroke();

  // 内侧弱线（双层能量壁）
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = Math.max(1, w * 0.005);
  roundedRectPath(ctx, inset * 1.9, inset * 1.9, bw - inset * 1.8, bh - inset * 1.8, w * 0.05);
  ctx.stroke();
}
