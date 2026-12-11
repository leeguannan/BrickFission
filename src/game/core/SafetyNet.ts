/**
 * 《碎砖大裂变》(Brick Fission) — 能量护网（裂变试炼 · Step 4）
 *
 * 机制：球心越过 `SAFETY_NET_Y` 且向下时，若本关还有充能，
 * 则消耗 1 次充能把球弹回（**不触发掉球逻辑**）；充能用尽后，
 * 掉球 / 失败流程与未开启护网的关卡完全一致。
 *
 * 约束：
 *   - 不影响「复活续关（REVIVED）」与「最后一颗球掉落后判负」的既有流程；
 *   - 未配置 `mechanics.safetyNet` 的关卡（含内置 20 关）100% 走原路径。
 *
 * 纯 TypeScript：禁止出现任何宿主环境 API。
 */

import { SAFETY_NET_Y, WALL_LEFT, WALL_RIGHT } from './constants.js';
import type { Ball, GameEvent } from './types.js';

/** 能量护网上下文（实现由 `GameEngine` 提供）。 */
export interface SafetyNetContext {
  /** 事件出口。 */
  emit(event: GameEvent): void;
}

/**
 * 判断关卡配置是否开启能量护网。
 *
 * 开启条件：`mechanics.safetyNet` 是有限数且 ≥ 1。
 */
export function isSafetyNetEnabled(value: number | undefined): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1;
}

export class SafetyNet {
  /** 本关是否开启能量护网。 */
  readonly enabled: boolean;
  /** 初始充能次数。 */
  readonly maxCharges: number;

  /** 剩余充能次数。 */
  private charges = 0;
  /** 掉落道具「能量护网」已累计追加的充能次数。 */
  private bonusCap = 0;

  constructor(value: number | undefined, private readonly ctx: SafetyNetContext) {
    this.enabled = isSafetyNetEnabled(value);
    this.maxCharges = this.enabled ? Math.floor(value as number) : 0;
    this.charges = this.maxCharges;
  }

  /** 剩余充能次数。 */
  get remainingCharges(): number {
    return this.charges;
  }

  /** 护网此刻是否真的能救球（有充能即可，与关卡是否配置无关）。 */
  get active(): boolean {
    return this.charges > 0;
  }

  /**
   * 掉落道具「能量护网」：追加充能。
   *
   * @param count 追加次数。
   * @param maxBonus 掉落充能的累计上限（超过后不再叠加）。
   * @returns 追加后的剩余充能。
   */
  addCharges(count: number, maxBonus: number): number {
    if (!Number.isFinite(count) || count <= 0) return this.charges;
    const room = Math.max(0, Math.floor(maxBonus) - this.bonusCap);
    const add = Math.min(room, Math.floor(count));
    if (add <= 0) return this.charges;
    this.bonusCap += add;
    this.charges += add;
    return this.charges;
  }

  /** 复位（重开 / 切关）：充能回到初始值。 */
  reset(): void {
    this.charges = this.maxCharges;
    this.bonusCap = 0;
  }

  /**
   * 尝试接住一颗越过护网的球。
   *
   * @returns true 表示球已被护网弹回（调用方应跳过出界判定）。
   */
  tryCatch(ball: Ball): boolean {
    if (this.charges <= 0) return false;
    if (!(ball.vy > 0)) return false;
    if (!(ball.y > SAFETY_NET_Y)) return false;

    this.charges -= 1;

    // 弹回：纵向速度反向（水平速度保持不变），并夹回墙内与护网上方。
    ball.vy = -Math.abs(ball.vy);
    const minX = WALL_LEFT + ball.radius;
    const maxX = WALL_RIGHT - ball.radius;
    if (ball.x < minX) ball.x = minX;
    else if (ball.x > maxX) ball.x = maxX;
    ball.y = SAFETY_NET_Y - ball.radius;

    this.ctx.emit({ type: 'NET_SAVED', x: ball.x, y: ball.y, charges: this.charges });
    return true;
  }
}
