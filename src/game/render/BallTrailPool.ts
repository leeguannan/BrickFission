/**
 * 《碎砖大裂变》(Brick Fission) — 球拖尾历史环形缓冲（零分配）
 *
 * 商业休闲游戏里的球不能是「一个白点」：它要有彗星拖尾，**长度随速度变化**。
 *
 * 实现方式：每个球槽位保留最近 `TRAIL_SAMPLE_COUNT` 帧的位置采样（环形缓冲）。
 *   - 采样按**时间**推进（每帧一个），所以球越快，相邻采样点间距越大 → 拖尾自然变长；
 *   - 绘制时按当前速度决定用几个采样（越快用越多）；
 *   - 球被传送 / 复活导致位置突变时（距离 > `JUMP_THRESHOLD`）整段重置，避免拖尾拉出一条横贯全场的线；
 *   - 全部用 `Float32Array` / `Int32Array` 定长存储，运行期**零分配**。
 */
import { MAX_PHYSICAL_BALLS } from '../core/constants.js';

/** 每个球保留的历史采样数。 */
export const TRAIL_SAMPLE_COUNT = 6;
/** 可跟踪的球槽位上限（与物理球池一致）。 */
export const TRAIL_MAX_SLOTS = MAX_PHYSICAL_BALLS;
/** 位置突变阈值（超过则判定为传送 / 复活，重置拖尾）。 */
const JUMP_THRESHOLD = 90;

export class BallTrailPool {
  private readonly xs = new Float32Array(TRAIL_MAX_SLOTS * TRAIL_SAMPLE_COUNT);
  private readonly ys = new Float32Array(TRAIL_MAX_SLOTS * TRAIL_SAMPLE_COUNT);
  private readonly counts = new Int32Array(TRAIL_MAX_SLOTS);
  private readonly heads = new Int32Array(TRAIL_MAX_SLOTS);
  private readonly seeded = new Uint8Array(TRAIL_MAX_SLOTS);

  /** 清空某个槽位。 */
  resetSlot(slot: number): void {
    if (slot < 0 || slot >= TRAIL_MAX_SLOTS) return;
    this.counts[slot] = 0;
    this.seeded[slot] = 0;
  }

  /** 清空全部槽位。 */
  clear(): void {
    this.counts.fill(0);
    this.seeded.fill(0);
    this.heads.fill(0);
  }

  /**
   * 推入一帧采样。
   *
   * @returns 该槽位当前的样本数（0~`TRAIL_SAMPLE_COUNT`）。
   */
  push(slot: number, x: number, y: number): number {
    if (slot < 0 || slot >= TRAIL_MAX_SLOTS) return 0;
    const base = slot * TRAIL_SAMPLE_COUNT;
    if (this.seeded[slot] === 1) {
      const last = (this.heads[slot]! - 1 + TRAIL_SAMPLE_COUNT) % TRAIL_SAMPLE_COUNT;
      const lx = this.xs[base + last]!;
      const ly = this.ys[base + last]!;
      const dx = x - lx;
      const dy = y - ly;
      if (dx * dx + dy * dy > JUMP_THRESHOLD * JUMP_THRESHOLD) {
        // 位置突变（复活 / 传送）：整段重置
        this.counts[slot] = 0;
      }
    }
    const head = this.heads[slot]!;
    this.xs[base + head] = x;
    this.ys[base + head] = y;
    this.heads[slot] = (head + 1) % TRAIL_SAMPLE_COUNT;
    const count = Math.min(this.counts[slot]! + 1, TRAIL_SAMPLE_COUNT);
    this.counts[slot] = count;
    this.seeded[slot] = 1;
    return count;
  }

  /** 槽位当前的样本数。 */
  count(slot: number): number {
    if (slot < 0 || slot >= TRAIL_MAX_SLOTS) return 0;
    return this.counts[slot]!;
  }

  /**
   * 取第 `index` 个样本（0 = 最旧，`count-1` = 最新）的 X 坐标。
   */
  x(slot: number, index: number): number {
    const base = slot * TRAIL_SAMPLE_COUNT;
    const count = this.counts[slot]!;
    const offset = count - 1 - index;
    const idx = (this.heads[slot]! - 1 - offset + TRAIL_SAMPLE_COUNT * 2) % TRAIL_SAMPLE_COUNT;
    return this.xs[base + idx]!;
  }

  /** 取第 `index` 个样本（0 = 最旧）的 Y 坐标。 */
  y(slot: number, index: number): number {
    const base = slot * TRAIL_SAMPLE_COUNT;
    const count = this.counts[slot]!;
    const offset = count - 1 - index;
    const idx = (this.heads[slot]! - 1 - offset + TRAIL_SAMPLE_COUNT * 2) % TRAIL_SAMPLE_COUNT;
    return this.ys[base + idx]!;
  }
}
