/**
 * 《碎砖大裂变》(Brick Fission) — 定长预分配「火花」池
 *
 * 与碎块粒子（`ParticlePool`）分工：
 * - 碎块 = 有颜色、有体积的砖渣，负责「东西碎了」；
 * - 火花 = 极小、极亮、寿命更短的点，负责「撞击瞬间的光」，叠加混合（lighter）绘制。
 *
 * 铁律同其它池：容量固定、构造时一次性分配、运行期零分配。
 */

export const MAX_SPARKS = 160;

/** 火花配色索引（对应 4 张预烘焙光点贴图）。 */
export const SPARK_WHITE = 0;
export const SPARK_GOLD = 1;
export const SPARK_CYAN = 2;
export const SPARK_ROSE = 3;

export interface Spark {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  tint: number;
}

/** 火花重力（px/s²）——比碎块更轻，飘得更远。 */
const SPARK_GRAVITY = 260;
/** 火花寿命区间（秒）。 */
const SPARK_LIFE_MIN = 0.16;
const SPARK_LIFE_MAX = 0.42;
/** 火花初速度区间（px/s）。 */
const SPARK_SPEED_MIN = 120;
const SPARK_SPEED_MAX = 420;
/** 火花边长区间（逻辑 px）。 */
const SPARK_SIZE_MIN = 3;
const SPARK_SIZE_MAX = 7;

export class SparkPool {
  /** 定长缓冲，构造后长度恒为 MAX_SPARKS。 */
  readonly sparks: Spark[] = [];
  private cursor = 0;
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: SPARK_SIZE_MIN,
        tint: SPARK_WHITE,
      });
    }
  }

  /** 当前活跃火花数（调试 / 静态帧判定用）。 */
  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (this.sparks[i]!.active) n++;
    }
    return n;
  }

  /**
   * 在 `(x, y)` 处迸出 `count` 个火花。
   *
   * @param dirX 方向偏置（-1~1），与随机方向叠加，让火花带一点「被打飞」的倾向。
   * @param dirY 方向偏置（-1~1）。
   */
  spawn(x: number, y: number, count: number, tint: number, dirX = 0, dirY = 0): void {
    const n = Math.max(0, Math.min(MAX_SPARKS, Math.floor(count)));
    for (let i = 0; i < n; i++) {
      const spark = this.sparks[this.cursor]!;
      this.cursor = (this.cursor + 1) % MAX_SPARKS;
      const angle = this.rng() * Math.PI * 2;
      const speed = SPARK_SPEED_MIN + this.rng() * (SPARK_SPEED_MAX - SPARK_SPEED_MIN);
      const maxLife = SPARK_LIFE_MIN + this.rng() * (SPARK_LIFE_MAX - SPARK_LIFE_MIN);
      spark.active = true;
      spark.x = x;
      spark.y = y;
      spark.vx = Math.cos(angle) * speed + dirX * 160;
      spark.vy = Math.sin(angle) * speed + dirY * 160;
      spark.life = maxLife;
      spark.maxLife = maxLife;
      spark.size = SPARK_SIZE_MIN + this.rng() * (SPARK_SIZE_MAX - SPARK_SIZE_MIN);
      spark.tint = tint;
    }
  }

  /** 推进全部活跃火花（定长遍历，零分配）。 */
  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i]!;
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      s.vy += SPARK_GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      // 空气阻力：火花越飞越慢，尾巴更短
      const drag = 1 - Math.min(0.5, dt * 3);
      s.vx *= drag;
      s.vy *= drag;
    }
  }

  /** 清空全部火花（切关 / 重开时调用）。 */
  clear(): void {
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks[i]!.active = false;
    }
    this.cursor = 0;
  }
}
