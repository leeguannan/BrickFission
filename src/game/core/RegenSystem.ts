/**
 * 《碎砖大裂变》(Brick Fission) — 再生护盾（裂变试炼 · Step 4）
 *
 * 机制：任何「受伤但未碎」的可破坏砖（role ≠ EMPTY 且 ≠ STEEL，hp < maxHp）
 * 启动一个 `regenSec` 秒的再生计时；计时走完则恢复 1 点血（不超过 maxHp），
 * 再次被击中会把计时**重置**为 `regenSec`。
 *
 * 零分配约束：
 *   - 计时器用定长 `Float32Array`（长度 = cols × rows）；
 *   - 活跃索引用定长 `Int32Array` + `Uint8Array` 标志位 + `Int32Array` 槽位表；
 *   - **每帧只遍历活跃列表**，绝不遍历全部格子，也不分配任何对象。
 *
 * 未配置 `mechanics.regenSec` 的关卡（含内置 20 关）100% 走原路径。
 *
 * 纯 TypeScript：禁止出现任何宿主环境 API。
 */

import type { BrickGrid } from './BrickGrid.js';
import type { GameEvent } from './types.js';

/** 再生护盾上下文（实现由 `GameEngine` 提供）。 */
export interface RegenContext {
  /** 当前砖块网格（重开后会重建，故用方法取而非持有引用）。 */
  grid(): BrickGrid;
  /** 事件出口。 */
  emit(event: GameEvent): void;
}

/**
 * 判断关卡配置是否开启再生护盾。
 *
 * 开启条件：`mechanics.regenSec` 是有限数且 > 0。
 */
export function isRegenEnabled(value: number | undefined): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export class RegenSystem {
  /** 本关是否开启再生护盾。 */
  readonly enabled: boolean;
  /** 再生间隔（秒）。 */
  readonly regenSec: number;

  /** 每格的剩余再生计时（秒），0 = 无计时。 */
  private readonly timers: Float32Array;
  /** 活跃格子的扁平索引表（紧凑存放，swap-remove 维护）。 */
  private readonly active: Int32Array;
  /** 活跃数量。 */
  private activeCount = 0;
  /** 扁平索引 → 在 `active` 中的槽位（-1 = 不活跃）。 */
  private readonly slot: Int32Array;
  /** 活跃标志位（1 = 在 `active` 中）。 */
  private readonly activeFlag: Uint8Array;

  constructor(
    options: { regenSec?: number; cols: number; rows: number },
    private readonly ctx: RegenContext,
  ) {
    const sec = options.regenSec;
    this.enabled = isRegenEnabled(sec);
    this.regenSec = this.enabled ? (sec as number) : 0;

    const total = Math.max(1, options.cols * options.rows);
    this.timers = new Float32Array(total);
    this.active = new Int32Array(total);
    this.slot = new Int32Array(total).fill(-1);
    this.activeFlag = new Uint8Array(total);
  }

  /** 当前带再生计时的格子数量（诊断用）。 */
  get activeTimerCount(): number {
    return this.activeCount;
  }

  /** 复位（重开 / 切关）：清空全部计时。 */
  reset(): void {
    for (let i = 0; i < this.activeCount; i += 1) {
      const idx = this.active[i]!;
      this.activeFlag[idx] = 0;
      this.slot[idx] = -1;
      this.timers[idx] = 0;
      this.active[i] = 0;
    }
    this.activeCount = 0;
  }

  /**
   * 登记一次「砖块受击」。
   *
   * - 砖已碎（role 变 EMPTY）/ 是钢墙 / 未受伤（hp ≥ maxHp）→ 清除计时；
   * - 否则启动或**重置**该格的再生计时。
   */
  noteDamage(col: number, row: number): void {
    if (!this.enabled) return;
    const grid = this.ctx.grid();
    if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) return;
    const idx = row * grid.cols + col;

    const cell = grid.at(col, row);
    if (!cell || cell.role === 'EMPTY' || cell.role === 'STEEL' || cell.hp >= cell.maxHp) {
      this.clearAt(idx);
      return;
    }

    this.timers[idx] = this.regenSec;
    if (this.activeFlag[idx] === 0) {
      this.activeFlag[idx] = 1;
      this.slot[idx] = this.activeCount;
      this.active[this.activeCount] = idx;
      this.activeCount += 1;
    }
  }

  /**
   * 推进再生计时（固定步长调用）。
   *
   * 计时走完且砖仍在、hp < maxHp → hp += 1，标记脏砖并派发 `BRICK_REGEN`；
   * hp 回到 maxHp 后移除计时，否则继续下一轮。
   */
  update(dt: number): void {
    if (!this.enabled || this.activeCount === 0) return;
    const grid = this.ctx.grid();
    const cols = grid.cols;

    for (let i = 0; i < this.activeCount; i += 1) {
      const idx = this.active[i]!;
      const remaining = this.timers[idx]! - dt;
      this.timers[idx] = remaining;
      if (remaining > 0) continue;

      const col = idx % cols;
      const row = (idx / cols) | 0;
      const cell = grid.at(col, row);
      if (!cell || cell.role === 'EMPTY' || cell.role === 'STEEL' || cell.hp >= cell.maxHp) {
        this.removeAt(i);
        i -= 1;
        continue;
      }

      cell.hp = Math.min(cell.maxHp, cell.hp + 1);
      const rect = grid.cellRect(col, row);
      const cx = rect.x + rect.width * 0.5;
      const cy = rect.y + rect.height * 0.5;

      // 只派发 `BRICK_REGEN`：外壳据此重绘该格（砖块外观随 hp 变化）并播放回血脉冲。
      // 刻意**不**复用 `BRICK_HIT` —— 那会让外壳把它当成一次受击（打击音 + 受击闪白）。
      this.ctx.emit({
        type: 'BRICK_REGEN',
        col,
        row,
        x: cx,
        y: cy,
        hp: cell.hp,
        maxHp: cell.maxHp,
      });

      if (cell.hp >= cell.maxHp) {
        this.removeAt(i);
        i -= 1;
      } else {
        this.timers[idx] = this.regenSec;
      }
    }
  }

  /** 清除某格的再生计时。 */
  private clearAt(idx: number): void {
    this.timers[idx] = 0;
    const pos = this.slot[idx] ?? -1;
    if (pos < 0) return;
    this.removeAt(pos);
  }

  /** 从活跃表中移除第 `pos` 项（swap-remove，保持 O(1)）。 */
  private removeAt(pos: number): void {
    const idx = this.active[pos]!;
    this.activeFlag[idx] = 0;
    this.slot[idx] = -1;
    this.timers[idx] = 0;

    const last = this.activeCount - 1;
    if (pos !== last) {
      const moved = this.active[last]!;
      this.active[pos] = moved;
      this.slot[moved] = pos;
    }
    this.active[last] = 0;
    this.activeCount = last;
  }
}
