/**
 * 数字滚动（Web 壳层表现层）
 *
 * 只服务于「金币余额滚动」这类一次性过渡：同一元素上的滚动会互相打断，
 * 当前值保存在 WeakMap 里，避免每次调用都从头开始跳。
 *
 * 约束：只在数据变化时调用（调用方负责脏值判断），滚动期间才写 DOM。
 */

/** 每个元素当前的滚动状态。 */
interface RollState {
  /** 当前 rAF 句柄（0 表示无滚动中）。 */
  raf: number;
  /** 当前显示值。 */
  value: number;
}

const STATES = new WeakMap<HTMLElement, RollState>();

/** 缓出（ease-out cubic）：起步快、收尾稳。 */
function easeOut(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

/**
 * 把元素的文本从 `from` 滚动到 `to`。
 *
 * @param el 目标元素（文本即数字）。
 * @param to 目标值。
 * @param durationMs 滚动时长（毫秒）。
 */
export function rollNumber(el: HTMLElement, to: number, durationMs = 420): void {
  const target = Math.max(0, Math.floor(to));
  let state = STATES.get(el);
  if (!state) {
    state = { raf: 0, value: target };
    STATES.set(el, state);
  }
  if (state.raf) {
    cancelAnimationFrame(state.raf);
    state.raf = 0;
  }
  const from = state.value;
  if (from === target || durationMs <= 0) {
    state.value = target;
    el.textContent = String(target);
    return;
  }
  const startAt = performance.now();
  const step = (now: number): void => {
    const t = Math.min(1, (now - startAt) / durationMs);
    const value = Math.round(from + (target - from) * easeOut(t));
    state!.value = value;
    el.textContent = String(value);
    if (t < 1) {
      state!.raf = requestAnimationFrame(step);
    } else {
      state!.raf = 0;
      state!.value = target;
      el.textContent = String(target);
    }
  };
  state.raf = requestAnimationFrame(step);
}

/** 立即写入数字（不滚动），并同步滚动状态。 */
export function setNumberNow(el: HTMLElement, value: number): void {
  let state = STATES.get(el);
  if (!state) {
    state = { raf: 0, value };
    STATES.set(el, state);
  }
  if (state.raf) {
    cancelAnimationFrame(state.raf);
    state.raf = 0;
  }
  state.value = value;
  el.textContent = String(value);
}
