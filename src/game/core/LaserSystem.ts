/**
 * 《碎砖大裂变》(Brick Fission) — 激光挡板（裂变试炼 · Step 4）
 *
 * 机制：每累计接球 `every` 次，从挡板两侧垂直向上打出两束激光，
 * 每束打穿该列**自下而上第一块**非空砖。
 *
 * 设计约束：
 *   - **只做「几何与计数」，不做伤害结算**：伤害走引擎现有的砖块扣血管线
 *     （`LaserContext.damageBrick` 由 `GameEngine` 实现），因此炸弹会引爆、
 *     核心砖会充能技能、Boss 会掉血、掉落物会触发、脏砖更新会产出；
 *   - 激光伤害**不增加连击、不增加 Fever 能量**（避免正反馈失控），
 *     这条约束由「不碰物理层的 combo 计数」天然保证；
 *   - 未配置 `mechanics.laserEvery` 的关卡（含内置 20 关）100% 走原路径。
 *
 * 纯 TypeScript：禁止出现任何宿主环境 API。
 */

import { WALL_TOP } from './constants.js';
import type { BrickGrid } from './BrickGrid.js';
import type { GameEvent, Paddle } from './types.js';

/** 激光挡板上下文（实现由 `GameEngine` 提供）。 */
export interface LaserContext {
  /** 当前砖块网格（重开后会重建，故用方法取而非持有引用）。 */
  grid(): BrickGrid;
  /** 当前挡板（激光起点随挡板移动）。 */
  paddle(): Paddle;
  /** 事件出口。 */
  emit(event: GameEvent): void;
  /**
   * 对指定格子施加激光伤害（走引擎现有的砖块扣血管线）。
   *
   * @returns 是否真的造成了伤害（用于统计 `LASER_FIRED.hitCount`）。
   */
  damageBrick(col: number, row: number, damage: number): boolean;
}

/** 单束光束的扫描结果。 */
interface BeamResult {
  /** 光束终点 Y（命中砖的底边；未命中为顶部墙体）。 */
  endY: number;
  /** 本束是否真的造成了伤害。 */
  damaged: boolean;
}

/** 激光单束伤害下限 / 上限（规格要求夹到 1~5 的整数）。 */
const LASER_DAMAGE_MIN = 1;
const LASER_DAMAGE_MAX = 5;

export class LaserSystem {
  /** 本关是否开启激光挡板。 */
  readonly enabled: boolean;
  /** 发射所需的接球次数（≥1；未开启时为 0）。 */
  readonly every: number;
  /** 单束伤害（1~5）。 */
  readonly damage: number;

  /** 当前累计的接球次数（0 ~ every-1）。 */
  private charge = 0;
  /** 本关已发射次数。 */
  private shots = 0;

  constructor(
    options: { every?: number; damage?: number },
    private readonly ctx: LaserContext,
  ) {
    const every = options.every;
    const everyOk = typeof every === 'number' && Number.isFinite(every) && every >= 1;
    this.enabled = everyOk;
    this.every = everyOk ? Math.max(1, Math.floor(every)) : 0;

    const rawDamage = options.damage;
    const damageOk = typeof rawDamage === 'number' && Number.isFinite(rawDamage);
    const rounded = damageOk ? Math.round(rawDamage) : LASER_DAMAGE_MIN;
    this.damage = Math.min(LASER_DAMAGE_MAX, Math.max(LASER_DAMAGE_MIN, rounded));
  }

  /** 当前累计的接球次数。 */
  get currentCharge(): number {
    return this.charge;
  }

  /** 本关已发射次数。 */
  get shotCount(): number {
    return this.shots;
  }

  /** 复位（重开 / 切关）。 */
  reset(): void {
    this.charge = 0;
    this.shots = 0;
  }

  /**
   * 记录一次「球与挡板碰撞」（与 `PADDLE_HIT` 事件同一处触发）。
   *
   * @returns 本次是否触发了发射。
   */
  onPaddleCollision(): boolean {
    if (!this.enabled) return false;
    this.charge += 1;
    if (this.charge < this.every) return false;
    this.charge = 0;
    this.fire();
    return true;
  }

  /**
   * 发射一次双束激光。
   *
   * 两束 X = `paddle.x ± paddle.width × 0.25`，起点 Y = 挡板上沿。
   */
  private fire(): void {
    const paddle = this.ctx.paddle();
    const startY = paddle.y - paddle.height * 0.5;
    const leftX = paddle.x - paddle.width * 0.25;
    const rightX = paddle.x + paddle.width * 0.25;

    const left = this.fireBeam(leftX, startY);
    const right = this.fireBeam(rightX, startY);
    this.shots += 1;

    this.ctx.emit({
      type: 'LASER_FIRED',
      x: paddle.x,
      y: startY,
      leftX,
      leftTopY: left.endY,
      rightX,
      rightTopY: right.endY,
      hitCount: (left.damaged ? 1 : 0) + (right.damaged ? 1 : 0),
    });
  }

  /**
   * 单束激光：从起点向上扫描该列自下而上第一块非空砖。
   *
   * - 命中钢墙 → 光束停在钢墙底边，**不造成伤害**；
   * - 命中可破坏砖 → 走现有扣血管线造成 `damage` 点伤害；
   * - 该列没有任何砖 → 光束一直打到顶部墙体。
   */
  private fireBeam(x: number, startY: number): BeamResult {
    const grid = this.ctx.grid();
    const col = grid.colAt(x);
    if (col < 0 || col >= grid.cols) return { endY: WALL_TOP, damaged: false };

    // 起点一般远在网格下方（挡板在砖阵之下），从起点所在行往上扫即可。
    let row = grid.rowAt(startY);
    if (row >= grid.rows) row = grid.rows - 1;
    if (row < 0) return { endY: WALL_TOP, damaged: false };

    for (let r = row; r >= 0; r -= 1) {
      const cell = grid.at(col, r);
      if (!cell || cell.role === 'EMPTY') continue;
      const rect = grid.cellRect(col, r);
      const bottom = rect.y + rect.height;
      if (cell.role === 'STEEL') return { endY: bottom, damaged: false };
      const damaged = this.ctx.damageBrick(col, r, this.damage);
      return { endY: bottom, damaged };
    }
    return { endY: WALL_TOP, damaged: false };
  }
}
