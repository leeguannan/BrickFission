/**
 * 《碎砖大裂变》(Brick Fission) — 动效基础：缓动曲线 + 零分配动画器
 *
 * 设计目标：
 * 1. 所有 UI / 战区动效共用同一套缓动语言（先快后慢的 out 曲线为主，
 *    进场带轻微回弹，退场干脆），保证整个游戏的「手感」一致；
 * 2. **零运行时分配**：动画器是定长槽位数组，构造时一次性分配，
 *    运行期只改写数值（不 new、不 push、不产生闭包），符合渲染铁律；
 * 3. 纯数学模块：不引用任何宿主 API（Canvas / wx / DOM），可被微信端、
 *    Web 端与单测同时复用。
 *
 * 用法：调用方用**数字槽位 id**（模块内自带的常量）索引动画槽，
 * 每帧 `update(dt)` 后用 `value(id)` 读取当前值。
 */

/* ------------------------------------------------------------------ */
/* 缓动曲线                                                            */
/* ------------------------------------------------------------------ */

/** 线性。 */
export const EASE_LINEAR = 0;
/** 先快后慢（三次）：通用退场 / 位移。 */
export const EASE_OUT_CUBIC = 1;
/** 更陡的先快后慢（四次）：面板滑入、数字滚动。 */
export const EASE_OUT_QUART = 2;
/** 带轻微回弹的进场：按钮、星级、徽章弹出。 */
export const EASE_OUT_BACK = 3;
/** 先慢后快（三次）：退场、淡出。 */
export const EASE_IN_CUBIC = 4;
/** 两头慢中间快：循环往复、呼吸类动效。 */
export const EASE_IN_OUT_CUBIC = 5;
/** 极陡的先快后慢（指数）：闪光、冲击波。 */
export const EASE_OUT_EXPO = 6;

/** 回弹强度（`EASE_OUT_BACK` 的过冲系数）。 */
const BACK_OVERSHOOT = 1.70158;

/**
 * 按曲线类型对归一化进度 `t ∈ [0,1]` 求值。
 *
 * 越界输入会被夹到 `[0,1]`；未知类型退化为线性。
 */
export function ease(kind: number, t: number): number {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  switch (kind) {
    case EASE_OUT_CUBIC: {
      const inv = 1 - x;
      return 1 - inv * inv * inv;
    }
    case EASE_OUT_QUART: {
      const inv = 1 - x;
      return 1 - inv * inv * inv * inv;
    }
    case EASE_OUT_BACK: {
      const inv = x - 1;
      return 1 + (BACK_OVERSHOOT + 1) * inv * inv * inv + BACK_OVERSHOOT * inv * inv;
    }
    case EASE_IN_CUBIC:
      return x * x * x;
    case EASE_IN_OUT_CUBIC:
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) * (-2 * x + 2) * (-2 * x + 2) / 2;
    case EASE_OUT_EXPO:
      return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
    case EASE_LINEAR:
    default:
      return x;
  }
}

/** 夹到 `[0,1]`。 */
export function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** 线性插值。 */
export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/**
 * 把 `v` 从 `[inMin,inMax]` 归一化到 `[0,1]`（带夹取）。
 * 用于「按进度驱动多段属性」的场景（如面板进场同时驱动缩放与透明度）。
 */
export function remap01(v: number, inMin: number, inMax: number): number {
  if (inMax === inMin) return v >= inMax ? 1 : 0;
  return clamp01((v - inMin) / (inMax - inMin));
}

/* ------------------------------------------------------------------ */
/* 定长动画器                                                          */
/* ------------------------------------------------------------------ */

/** 单个动画槽（构造后永不重新分配）。 */
interface AnimSlot {
  active: boolean;
  from: number;
  to: number;
  elapsed: number;
  duration: number;
  kind: number;
  value: number;
}

/** 默认槽位数（调用方按需传更大值）。 */
export const DEFAULT_ANIM_SLOTS = 24;

/**
 * 定长动画器：按数字 id 驱动若干条标量动画。
 *
 * - `start()` 立即生效（同一帧内 `value()` 就能读到起点值）；
 * - 动画播完后槽位自动失活，`value()` 停在终点值；
 * - 所有方法零分配：只改写槽位字段，不创建对象 / 数组 / 闭包。
 */
export class Animator {
  private readonly slots: AnimSlot[];

  constructor(slotCount: number = DEFAULT_ANIM_SLOTS) {
    const n = Math.max(1, Math.floor(slotCount));
    this.slots = [];
    for (let i = 0; i < n; i++) {
      this.slots.push({
        active: false,
        from: 0,
        to: 0,
        elapsed: 0,
        duration: 0,
        kind: EASE_LINEAR,
        value: 0,
      });
    }
  }

  /** 槽位总数。 */
  get slotCount(): number {
    return this.slots.length;
  }

  /**
   * 启动（或重启）一条动画。
   *
   * @param id 槽位 id（越界时静默忽略，调用方无需分支）。
   * @param durationSec 时长（秒）；`<= 0` 时直接落到终点。
   */
  start(id: number, from: number, to: number, durationSec: number, kind: number): void {
    const slot = this.slots[id];
    if (!slot) return;
    slot.from = from;
    slot.to = to;
    slot.elapsed = 0;
    slot.duration = durationSec > 0 ? durationSec : 0;
    slot.kind = kind;
    slot.active = slot.duration > 0;
    slot.value = slot.active ? ease(kind, 0) * (to - from) + from : to;
  }

  /** 立即把槽位钉到某个值并停止动画。 */
  snap(id: number, value: number): void {
    const slot = this.slots[id];
    if (!slot) return;
    slot.active = false;
    slot.from = value;
    slot.to = value;
    slot.elapsed = 0;
    slot.duration = 0;
    slot.value = value;
  }

  /** 推进全部活跃槽位（定长遍历，零分配）。 */
  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      if (!slot.active) continue;
      slot.elapsed += dt;
      if (slot.elapsed >= slot.duration) {
        slot.elapsed = slot.duration;
        slot.active = false;
        slot.value = slot.to;
        continue;
      }
      slot.value = slot.from + (slot.to - slot.from) * ease(slot.kind, slot.elapsed / slot.duration);
    }
  }

  /** 当前值（未启动过的槽位返回 0）。 */
  value(id: number): number {
    const slot = this.slots[id];
    return slot ? slot.value : 0;
  }

  /** 是否仍在播放。 */
  isActive(id: number): boolean {
    const slot = this.slots[id];
    return slot ? slot.active : false;
  }

  /** 归一化进度 `0~1`（未播放时返回 1）。 */
  progress(id: number): number {
    const slot = this.slots[id];
    if (!slot || slot.duration <= 0) return 1;
    return clamp01(slot.elapsed / slot.duration);
  }

  /** 是否有任何槽位在播放（静态帧跳帧判定用）。 */
  get hasActive(): boolean {
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i]!.active) return true;
    }
    return false;
  }

  /** 全部钉到 0 并停止（切关 / 复位时调用）。 */
  reset(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      slot.active = false;
      slot.from = 0;
      slot.to = 0;
      slot.elapsed = 0;
      slot.duration = 0;
      slot.value = 0;
    }
  }
}
