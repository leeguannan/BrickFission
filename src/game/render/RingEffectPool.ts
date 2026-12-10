/**
 * 《碎砖大裂变》(Brick Fission) — 定长预分配冲击波光环池
 *
 * 与 `ParticlePool` 同源的铁律：容量固定 `MAX_RINGS = 24`，构造时一次性分配全部对象，
 * 运行期只通过 `active` 标记与环形游标复用，**永不 push / 永不 new**。
 *
 * 渲染侧只做一件事：按当前半径把一张**预烘焙**的能量环贴图缩放 blit 到主画布，
 * 透明度取 `life / maxLife` —— 主循环零 arc / 零渐变 / 零分配。
 */

export const MAX_RINGS = 24;

/** 光环配色索引（对应 3 张预烘焙贴图：青蓝 / 金橙 / 玫红）。 */
export const RING_COLOR_CYAN = 0;
export const RING_COLOR_GOLD = 1;
export const RING_COLOR_ROSE = 2;

export interface RingEffect {
  active: boolean;
  x: number;
  y: number;
  /** 当前半径（逻辑 px）。 */
  radius: number;
  startRadius: number;
  maxRadius: number;
  /** 剩余生命（秒）。 */
  life: number;
  /** 总生命（秒）。 */
  maxLife: number;
  colorIndex: number;
}

export class RingEffectPool {
  /** 定长缓冲，构造后长度恒为 MAX_RINGS。 */
  readonly rings: RingEffect[] = [];
  /** 环形分配游标：池满时覆盖最老光环。 */
  private cursor = 0;

  constructor() {
    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings.push({
        active: false,
        x: 0,
        y: 0,
        radius: 0,
        startRadius: 0,
        maxRadius: 0,
        life: 0,
        maxLife: 1,
        colorIndex: 0,
      });
    }
  }

  /** 当前活跃光环数（调试 / 静态帧判定用）。 */
  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < MAX_RINGS; i++) {
      if (this.rings[i]!.active) n++;
    }
    return n;
  }

  /**
   * 在 `(x, y)` 处打出一圈急速扩散的冲击波光环。
   *
   * @param durationSec 扩散消散时长（秒）。
   */
  spawn(
    x: number,
    y: number,
    colorIndex: number,
    startRadius: number,
    maxRadius: number,
    durationSec: number,
  ): void {
    const ring = this.rings[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_RINGS;
    ring.active = true;
    ring.x = x;
    ring.y = y;
    ring.startRadius = Math.max(1, startRadius);
    ring.maxRadius = Math.max(ring.startRadius + 1, maxRadius);
    ring.radius = ring.startRadius;
    ring.maxLife = Math.max(0.05, durationSec);
    ring.life = ring.maxLife;
    ring.colorIndex = colorIndex;
  }

  /** 推进全部活跃光环（定长遍历，零分配）。 */
  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i]!;
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        continue;
      }
      // ease-out：先快后慢，视觉上「炸开 → 消散」
      const t = 1 - r.life / r.maxLife;
      const eased = 1 - (1 - t) * (1 - t);
      r.radius = r.startRadius + (r.maxRadius - r.startRadius) * eased;
    }
  }

  /** 清空全部光环（切关 / 重开时调用）。 */
  clear(): void {
    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings[i]!.active = false;
    }
    this.cursor = 0;
  }
}
