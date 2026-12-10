/**
 * 《碎砖大裂变》(Brick Fission) — 定长预分配漂浮提示池（街机连击脉冲）
 *
 * 用于 `×15` / `FEVER!` / `PRECISE!` 这类「不挡视线」的轻量反馈：
 *   - 槽位固定 `MAX_HINTS = 6`，构造时一次性分配，运行期零堆分配；
 *   - 文字**不**在运行期绘制字符串，而是由渲染器用预烘焙的字形贴图
 *     （0-9 / `×` / 三个固定词）按槽位数据 blit 拼装 —— 主循环零字符串分配。
 */

export const MAX_HINTS = 6;

/** 提示种类。 */
export const HINT_COMBO = 0;
export const HINT_FEVER = 1;
export const HINT_PRECISE = 2;

export interface FloatHint {
  active: boolean;
  x: number;
  y: number;
  /** 上升速度（px/s，负值向上）。 */
  vy: number;
  life: number;
  maxLife: number;
  kind: number;
  /** 连击数（仅 `HINT_COMBO` 使用）。 */
  value: number;
  /** 整体缩放（弹出瞬间略大）。 */
  scale: number;
}

/** 提示默认上浮速度（px/s）。 */
const HINT_RISE_SPEED = 46;

export class FloatHintPool {
  readonly hints: FloatHint[] = [];
  private cursor = 0;

  constructor() {
    for (let i = 0; i < MAX_HINTS; i++) {
      this.hints.push({
        active: false,
        x: 0,
        y: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        kind: HINT_COMBO,
        value: 0,
        scale: 1,
      });
    }
  }

  /** 当前活跃提示数。 */
  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < MAX_HINTS; i++) {
      if (this.hints[i]!.active) n++;
    }
    return n;
  }

  spawn(x: number, y: number, kind: number, value: number, durationSec: number): void {
    const hint = this.hints[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_HINTS;
    hint.active = true;
    hint.x = x;
    hint.y = y;
    hint.vy = -HINT_RISE_SPEED;
    hint.maxLife = Math.max(0.1, durationSec);
    hint.life = hint.maxLife;
    hint.kind = kind;
    hint.value = value;
    hint.scale = 1;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < MAX_HINTS; i++) {
      const h = this.hints[i]!;
      if (!h.active) continue;
      h.life -= dt;
      if (h.life <= 0) {
        h.active = false;
        continue;
      }
      h.y += h.vy * dt;
      h.vy *= 0.94;
      // 弹出回弹：前 25% 生命周期略放大
      const t = 1 - h.life / h.maxLife;
      h.scale = t < 0.25 ? 1 + 0.35 * (1 - t / 0.25) : 1;
    }
  }

  clear(): void {
    for (let i = 0; i < MAX_HINTS; i++) {
      this.hints[i]!.active = false;
    }
    this.cursor = 0;
  }
}
