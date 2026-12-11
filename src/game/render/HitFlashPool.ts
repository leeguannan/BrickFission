/**
 * 《碎砖大裂变》(Brick Fission) — 定长预分配「命中闪白」池
 *
 * 砖块受击/碎裂的瞬间，在该格上叠一层极短的亮白闪光（预烘焙贴图 + globalAlpha），
 * 让「打到了」这件事在视觉上立刻成立 —— 这是打击感里性价比最高的一层。
 *
 * 铁律同 `ParticlePool` / `RingEffectPool`：容量固定、构造时一次性分配、
 * 运行期只改写字段，**永不 push / 永不 new**。
 */

export const MAX_HIT_FLASHES = 40;

export interface HitFlash {
  active: boolean;
  /** 闪光中心（逻辑坐标）。 */
  x: number;
  /** 闪光中心（逻辑坐标）。 */
  y: number;
  /** 闪光贴图边长（逻辑 px）。 */
  size: number;
  /** 剩余生命（秒）。 */
  life: number;
  /** 总生命（秒）。 */
  maxLife: number;
}

export class HitFlashPool {
  /** 定长缓冲，构造后长度恒为 MAX_HIT_FLASHES。 */
  readonly flashes: HitFlash[] = [];
  private cursor = 0;

  constructor() {
    for (let i = 0; i < MAX_HIT_FLASHES; i++) {
      this.flashes.push({ active: false, x: 0, y: 0, size: 16, life: 0, maxLife: 1 });
    }
  }

  /** 当前活跃闪光数（调试 / 静态帧判定用）。 */
  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < MAX_HIT_FLASHES; i++) {
      if (this.flashes[i]!.active) n++;
    }
    return n;
  }

  /**
   * 在 `(x, y)` 处打一次闪光。
   *
   * @param size 贴图边长（逻辑 px）。
   * @param durationSec 闪光时长（秒），越短越「脆」。
   */
  spawn(x: number, y: number, size: number, durationSec: number): void {
    const flash = this.flashes[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_HIT_FLASHES;
    flash.active = true;
    flash.x = x;
    flash.y = y;
    flash.size = Math.max(1, size);
    flash.maxLife = Math.max(0.03, durationSec);
    flash.life = flash.maxLife;
  }

  /** 推进全部活跃闪光（定长遍历，零分配）。 */
  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < MAX_HIT_FLASHES; i++) {
      const f = this.flashes[i]!;
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) f.active = false;
    }
  }

  /** 清空全部闪光（切关 / 重开时调用）。 */
  clear(): void {
    for (let i = 0; i < MAX_HIT_FLASHES; i++) {
      this.flashes[i]!.active = false;
    }
    this.cursor = 0;
  }
}
