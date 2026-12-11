/**
 * 《碎砖大裂变》(Brick Fission) — 局内掉落道具系统（奖励 / 惩罚）
 *
 * 规则（用户口径）：
 *   - **所有道具都只能在本局内从天上获得**：击碎砖块 → 按概率掉落一个胶囊 →
 *     胶囊下落 → 挡板接住才生效；没接住就直接掉出底线消失。
 *   - **有时限**：持续类效果到点自动失效；同类道具再次接住会**刷新时长并 +1 层**
 *     （上限见目录），不同类道具**各自独立计时**。
 *   - 奖励与惩罚共用一套管线，区别只在抽取池与配色。
 *
 * 纯 TypeScript：禁止出现任何宿主环境 API。
 *
 * 零分配约束：
 *   - 胶囊用定长对象池（`MAX_ACTIVE_DROPS`）；
 *   - 效果槽按目录长度定长分配，每帧只遍历「活跃效果」区间；
 *   - 快照对象复用，只有 `version` 变化。
 */

import {
  DEATH_LINE_Y,
  DROP_BALL_BIG_PER_STACK,
  DROP_BALL_FAST_PER_STACK,
  DROP_BALL_RADIUS_MAX,
  DROP_BALL_RADIUS_MIN,
  DROP_BALL_SLOW_PER_STACK,
  DROP_BALL_SMALL_PER_STACK,
  DROP_BALL_SPEED_MAX,
  DROP_BALL_SPEED_MIN,
  DROP_BLINK_DUTY_BASE,
  DROP_BLINK_DUTY_PER_STACK,
  DROP_BLINK_PERIOD_SEC,
  DROP_DEFAULT_COOLDOWN_SEC,
  DROP_DEFAULT_MAX_IDLE_SEC,
  DROP_DEFAULT_PENALTY_RATIO,
  DROP_FALL_ACCEL,
  DROP_FALL_MAX_SPEED,
  DROP_FALL_SPEED,
  DROP_HALF_SIZE,
  DROP_MAGNET_ACCEL_PER_STACK,
  DROP_MAGNET_RANGE,
  DROP_PADDLE_SHORT_PER_STACK,
  DROP_PADDLE_WIDE_PER_STACK,
  DROP_PADDLE_WIDTH_MAX,
  DROP_PADDLE_WIDTH_MIN,
  DROP_SLIPPERY_MIN,
  DROP_SLIPPERY_PER_STACK,
  MAX_ACTIVE_DROPS,
} from './constants.js';
import type {
  DropCapsule,
  DropDefinition,
  DropEffectState,
  DropId,
  DropKind,
  DropRuntimeConfig,
  DropSnapshot,
  GameEvent,
  Paddle,
} from './types.js';

/** 道具目录（顺序即效果槽顺序，HUD 与渲染层据此取图标）。 */
export const DROP_CATALOG: readonly DropDefinition[] = [
  // —— 奖励：持续 ——
  { id: 'PADDLE_WIDE', kind: 'REWARD', name: '护板加宽', description: '挡板变宽，容错更高', durationSec: 12, maxStacks: 3, weight: 14 },
  { id: 'DAMAGE_X2', kind: 'REWARD', name: '双倍伤害', description: '所有伤害 ×2', durationSec: 10, maxStacks: 3, weight: 10 },
  { id: 'DAMAGE_X3', kind: 'REWARD', name: '三倍伤害', description: '所有伤害 ×3', durationSec: 8, maxStacks: 3, weight: 6 },
  { id: 'DAMAGE_X5', kind: 'REWARD', name: '五倍伤害', description: '所有伤害 ×5', durationSec: 6, maxStacks: 3, weight: 3 },
  { id: 'BALL_SLOW', kind: 'REWARD', name: '减速', description: '全场球速降低', durationSec: 10, maxStacks: 3, weight: 10 },
  { id: 'LASER', kind: 'REWARD', name: '激光挡板', description: '每次接球发射双束激光', durationSec: 12, maxStacks: 3, weight: 8 },
  { id: 'MAGNET', kind: 'REWARD', name: '磁力护板', description: '球靠近挡板时被吸向中心', durationSec: 12, maxStacks: 3, weight: 8 },
  { id: 'PIERCE', kind: 'REWARD', name: '穿透力场', description: '每击碎一块砖，场上球 +1 穿透', durationSec: 10, maxStacks: 3, weight: 7 },
  { id: 'FIREBALL', kind: 'REWARD', name: '爆裂球', description: '击碎砖块时波及周围 3×3', durationSec: 8, maxStacks: 3, weight: 6 },
  { id: 'BIG_BALL', kind: 'REWARD', name: '巨型球', description: '球变大，更容易撞到砖', durationSec: 10, maxStacks: 3, weight: 6 },
  // —— 奖励：瞬发 ——
  { id: 'MULTI_LAUNCH', kind: 'REWARD', name: '连发', description: '立即从挡板连发一波球', durationSec: 0, maxStacks: 1, weight: 12 },
  { id: 'TRIPLE_SPLIT', kind: 'REWARD', name: '分裂', description: '场上每颗球立即 1 变 3', durationSec: 0, maxStacks: 1, weight: 9 },
  { id: 'SAFETY_NET', kind: 'REWARD', name: '能量护网', description: '漏球时弹回一次', durationSec: 0, maxStacks: 1, weight: 7 },
  { id: 'FEVER', kind: 'REWARD', name: '暴走', description: '立即进入暴走状态', durationSec: 0, maxStacks: 1, weight: 5 },
  // —— 惩罚 ——
  { id: 'PADDLE_SHORT', kind: 'PENALTY', name: '护板变短', description: '挡板变窄，更容易漏球', durationSec: 10, maxStacks: 3, weight: 14 },
  { id: 'BALL_FAST', kind: 'PENALTY', name: '加速', description: '全场球速提升', durationSec: 10, maxStacks: 3, weight: 12 },
  { id: 'PADDLE_BLINK', kind: 'PENALTY', name: '间歇隐身', description: '挡板周期性隐身', durationSec: 10, maxStacks: 3, weight: 9 },
  { id: 'REVERSE_CONTROL', kind: 'PENALTY', name: '反向控制', description: '挡板移动方向与手指相反', durationSec: 8, maxStacks: 1, weight: 8 },
  { id: 'BRICK_REGEN', kind: 'PENALTY', name: '砖块再生', description: '受伤的砖块会快速回血', durationSec: 8, maxStacks: 3, weight: 9 },
  { id: 'PADDLE_SLIPPERY', kind: 'PENALTY', name: '打滑', description: '挡板跟随手指变得迟钝', durationSec: 10, maxStacks: 3, weight: 9 },
  { id: 'SMALL_BALL', kind: 'PENALTY', name: '微型球', description: '球变小，更难撞到砖', durationSec: 10, maxStacks: 3, weight: 8 },
];

/** 目录索引（`DropId` → 效果槽下标）。 */
const CATALOG_INDEX: Readonly<Record<DropId, number>> = (() => {
  const map = {} as Record<DropId, number>;
  for (let i = 0; i < DROP_CATALOG.length; i++) {
    map[DROP_CATALOG[i]!.id] = i;
  }
  return map;
})();

/** 查道具静态定义。 */
export function findDrop(id: DropId): DropDefinition | null {
  const index = CATALOG_INDEX[id];
  return index === undefined ? null : (DROP_CATALOG[index] ?? null);
}

/** 判断关卡配置是否开启掉落系统。 */
export function isDropsEnabled(config: DropRuntimeConfig | undefined): boolean {
  return !!config && Number.isFinite(config.chance) && config.chance > 0;
}

/** 掉落系统上下文（由 `GameEngine` 提供）。 */
export interface DropContext {
  /** 事件出口。 */
  emit(event: GameEvent): void;
  /**
   * 瞬发道具的结算（连发 / 分裂 / 护网 / 暴走）。
   *
   * 持续类道具由 `DropSystem` 自己维护层数与计时，引擎只读。
   */
  applyInstant(drop: DropId): void;
}

export class DropSystem {
  /** 本关是否开启掉落。 */
  readonly enabled: boolean;

  private readonly chance: number;
  private readonly penaltyRatio: number;
  private readonly cooldownSec: number;
  private readonly maxIdleSec: number;
  /** 距上次掉落已过去的秒数（初值取半个保底间隔，让开局第一颗掉得早一点）。 */
  private sinceDropSec = 0;
  private readonly rng: () => number;
  private readonly ctx: DropContext;

  private readonly capsules: DropCapsule[] = [];
  private activeCapsuleCount = 0;
  private nextCapsuleId = 1;
  private cooldown = 0;

  private readonly effects: DropEffectState[] = [];
  private activeEffectCount = 0;
  /** 活跃效果的槽位表（紧凑存放，swap-remove 维护）。 */
  private readonly activeSlots: number[] = [];
  private readonly slotFlag: Uint8Array;

  private version = 0;
  private readonly snapshot: DropSnapshot;

  constructor(
    config: DropRuntimeConfig | undefined,
    rng: () => number,
    ctx: DropContext,
  ) {
    this.enabled = isDropsEnabled(config);
    this.chance = this.enabled ? Math.min(1, Math.max(0, config!.chance)) : 0;
    const ratio = config?.penaltyRatio;
    this.penaltyRatio = this.enabled
      ? Math.min(1, Math.max(0, Number.isFinite(ratio) ? (ratio as number) : DROP_DEFAULT_PENALTY_RATIO))
      : 0;
    const cooldown = config?.cooldownSec;
    this.cooldownSec =
      this.enabled && Number.isFinite(cooldown) && (cooldown as number) >= 0
        ? (cooldown as number)
        : DROP_DEFAULT_COOLDOWN_SEC;
    const maxIdle = config?.maxIdleSec;
    this.maxIdleSec =
      this.enabled && Number.isFinite(maxIdle) && (maxIdle as number) > 0
        ? (maxIdle as number)
        : DROP_DEFAULT_MAX_IDLE_SEC;
    this.sinceDropSec = this.maxIdleSec * 0.5;
    this.rng = rng;
    this.ctx = ctx;

    for (let i = 0; i < MAX_ACTIVE_DROPS; i++) {
      this.capsules.push({
        id: 0,
        active: false,
        x: 0,
        y: 0,
        vy: 0,
        drop: 'PADDLE_WIDE',
        kind: 'REWARD',
        age: 0,
      });
    }
    for (let i = 0; i < DROP_CATALOG.length; i++) {
      const def = DROP_CATALOG[i]!;
      this.effects.push({
        id: def.id,
        kind: def.kind,
        stacks: 0,
        remainingSec: 0,
        durationSec: def.durationSec,
      });
    }
    this.slotFlag = new Uint8Array(DROP_CATALOG.length);
    for (let i = 0; i < DROP_CATALOG.length; i++) this.activeSlots.push(0);

    this.snapshot = {
      enabled: this.enabled,
      capsules: this.capsules,
      activeCapsuleCount: 0,
      effects: this.effects,
      activeEffectCount: 0,
      version: 0,
    };
  }

  /* ---------------------------------------------------------------- */
  /* 状态查询                                                          */
  /* ---------------------------------------------------------------- */

  /** 只读快照（零分配：内部对象复用）。 */
  get state(): DropSnapshot {
    const snap = this.snapshot;
    snap.activeCapsuleCount = this.activeCapsuleCount;
    snap.activeEffectCount = this.activeEffectCount;
    snap.version = this.version;
    return snap;
  }

  /** 指定道具当前层数（未生效为 0）。 */
  stacksOf(id: DropId): number {
    const index = CATALOG_INDEX[id];
    if (index === undefined) return 0;
    return this.effects[index]!.stacks;
  }

  /** 挡板宽度增量（px）：加宽为正、变短为负。 */
  paddleWidthDelta(): number {
    return (
      DROP_PADDLE_WIDE_PER_STACK * this.stacksOf('PADDLE_WIDE') -
      DROP_PADDLE_SHORT_PER_STACK * this.stacksOf('PADDLE_SHORT')
    );
  }

  /** 把宽度增量夹到合法区间后的挡板宽度。 */
  clampPaddleWidth(baseWidth: number): number {
    const width = baseWidth + this.paddleWidthDelta();
    return Math.min(DROP_PADDLE_WIDTH_MAX, Math.max(DROP_PADDLE_WIDTH_MIN, width));
  }

  /** 全场球速倍率（减速 / 加速叠加后夹紧）。 */
  ballSpeedScale(): number {
    const slow = this.stacksOf('BALL_SLOW');
    const fast = this.stacksOf('BALL_FAST');
    if (slow === 0 && fast === 0) return 1;
    let scale = 1;
    if (slow > 0) scale *= Math.pow(DROP_BALL_SLOW_PER_STACK, slow);
    if (fast > 0) scale *= Math.pow(DROP_BALL_FAST_PER_STACK, fast);
    return Math.min(DROP_BALL_SPEED_MAX, Math.max(DROP_BALL_SPEED_MIN, scale));
  }

  /** 球半径倍率（巨型球 / 微型球叠加后夹紧）。 */
  ballRadiusScale(): number {
    const big = this.stacksOf('BIG_BALL');
    const small = this.stacksOf('SMALL_BALL');
    if (big === 0 && small === 0) return 1;
    const scale = 1 + DROP_BALL_BIG_PER_STACK * big - DROP_BALL_SMALL_PER_STACK * small;
    return Math.min(DROP_BALL_RADIUS_MAX, Math.max(DROP_BALL_RADIUS_MIN, scale));
  }

  /** 伤害倍率（多个伤害道具同时生效时取最强；同类每多一层 +1）。 */
  damageMultiplier(): number {
    let best = 1;
    const x2 = this.stacksOf('DAMAGE_X2');
    const x3 = this.stacksOf('DAMAGE_X3');
    const x5 = this.stacksOf('DAMAGE_X5');
    if (x2 > 0) best = Math.max(best, 2 + (x2 - 1));
    if (x3 > 0) best = Math.max(best, 3 + (x3 - 1));
    if (x5 > 0) best = Math.max(best, 5 + (x5 - 1));
    return best;
  }

  /** 激光挡板是否生效（层数 = 伤害加成）。 */
  laserStacks(): number {
    return this.stacksOf('LASER');
  }

  /** 磁力护板的水平牵引加速度（px/s²）。 */
  magnetAccel(): number {
    const stacks = this.stacksOf('MAGNET');
    return stacks > 0 ? DROP_MAGNET_ACCEL_PER_STACK * stacks : 0;
  }

  /** 磁力吸附范围（px）。 */
  get magnetRange(): number {
    return DROP_MAGNET_RANGE;
  }

  /** 爆裂球伤害（未生效为 0）。 */
  fireballDamage(): number {
    const stacks = this.stacksOf('FIREBALL');
    return stacks > 0 ? stacks : 0;
  }

  /** 穿透力场每击碎一块砖授予的穿透次数（未生效为 0）。 */
  piercePerBrick(): number {
    return this.stacksOf('PIERCE');
  }

  /** 砖块再生是否生效（层数 = 回血速度档位）。 */
  regenStacks(): number {
    return this.stacksOf('BRICK_REGEN');
  }

  /** 是否处于反向控制。 */
  reverseControl(): boolean {
    return this.stacksOf('REVERSE_CONTROL') > 0;
  }

  /** 挡板跟随速度系数（打滑）。 */
  paddleFollowScale(): number {
    const stacks = this.stacksOf('PADDLE_SLIPPERY');
    if (stacks <= 0) return 1;
    const scale = Math.pow(DROP_SLIPPERY_PER_STACK, stacks);
    return Math.max(DROP_SLIPPERY_MIN, scale);
  }

  /**
   * 间歇隐身：按相位判断挡板此刻是否处于「隐身」段。
   *
   * @param timeSec 任意单调递增的秒数（引擎传本局已进行时长）。
   */
  paddleHidden(timeSec: number): boolean {
    const stacks = this.stacksOf('PADDLE_BLINK');
    if (stacks <= 0) return false;
    const duty = Math.min(0.8, DROP_BLINK_DUTY_BASE + DROP_BLINK_DUTY_PER_STACK * (stacks - 1));
    const phase = (timeSec % DROP_BLINK_PERIOD_SEC) / DROP_BLINK_PERIOD_SEC;
    return phase < duty;
  }

  /* ---------------------------------------------------------------- */
  /* 掉落与接取                                                        */
  /* ---------------------------------------------------------------- */

  /**
   * 砖块被击碎：按概率在砖块中心生成一个胶囊。
   *
   * 受「最小掉落间隔」与「同屏胶囊上限」约束，保证密集清砖时不会满屏掉落。
   */
  notifyBrickDestroyed(x: number, y: number): void {
    if (!this.enabled) return;
    if (this.activeCapsuleCount >= MAX_ACTIVE_DROPS) return;
    // 久未掉落保底：不受冷却与概率限制，下一次击碎必掉（类别仍按惩罚占比抽取）。
    if (this.sinceDropSec >= this.maxIdleSec) {
      this.spawnAt(x, y, this.rng() < this.penaltyRatio ? 'PENALTY' : 'REWARD');
      return;
    }
    if (this.cooldown > 0) return;
    if (this.rng() >= this.chance) return;

    this.spawnAt(x, y, this.rng() < this.penaltyRatio ? 'PENALTY' : 'REWARD');
  }

  /**
   * 强制掉落一个指定类别的胶囊（核心砖 / 保底充能用）。
   *
   * 不受概率与冷却限制，但仍受同屏胶囊上限约束。
   *
   * @returns 是否真的生成了胶囊。
   */
  forceSpawn(x: number, y: number, kind: DropKind): boolean {
    if (!this.enabled) return false;
    return this.spawnAt(x, y, kind);
  }

  /**
   * 推进一帧：胶囊下落、挡板接取、越界消失、效果倒计时。
   *
   * @param dt 帧长（秒）。
   * @param paddle 当前挡板（接取判定用）。
   */
  update(dt: number, paddle: Paddle): void {
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      if (this.cooldown < 0) this.cooldown = 0;
    }
    this.sinceDropSec += dt;

    // —— 胶囊下落与接取（倒序遍历，便于 swap-remove）——
    for (let i = this.activeCapsuleCount - 1; i >= 0; i--) {
      const capsule = this.capsules[i]!;
      capsule.age += dt;
      capsule.vy = Math.min(DROP_FALL_MAX_SPEED, capsule.vy + DROP_FALL_ACCEL * dt);
      capsule.y += capsule.vy * dt;

      const half = DROP_HALF_SIZE;
      const paddleTop = paddle.y - paddle.height * 0.5;
      const paddleBottom = paddle.y + paddle.height * 0.5;
      const hitY = capsule.y + half >= paddleTop && capsule.y - half <= paddleBottom;
      const hitX =
        capsule.x + half >= paddle.x - paddle.width * 0.5 &&
        capsule.x - half <= paddle.x + paddle.width * 0.5;

      if (hitX && hitY) {
        this.removeCapsuleAt(i);
        this.catchDrop(capsule.drop, capsule.x, paddleTop);
        continue;
      }

      if (capsule.y - half > DEATH_LINE_Y) {
        this.removeCapsuleAt(i);
        this.ctx.emit({
          type: 'DROP_MISSED',
          drop: capsule.drop,
          kind: capsule.kind,
          x: capsule.x,
          y: capsule.y,
        });
      }
    }

    // —— 效果倒计时 ——
    for (let i = this.activeEffectCount - 1; i >= 0; i--) {
      const slot = this.activeSlots[i]!;
      const effect = this.effects[slot]!;
      effect.remainingSec -= dt;
      if (effect.remainingSec > 0) continue;
      effect.remainingSec = 0;
      effect.stacks = 0;
      this.slotFlag[slot] = 0;
      this.activeSlots[i] = this.activeSlots[this.activeEffectCount - 1]!;
      this.activeEffectCount--;
      this.version++;
      this.ctx.emit({ type: 'DROP_EXPIRED', drop: effect.id, kind: effect.kind });
    }
  }

  /** 复位（重开 / 切关）：清空胶囊与全部效果。 */
  reset(): void {
    for (let i = 0; i < this.activeCapsuleCount; i++) {
      this.capsules[i]!.active = false;
    }
    this.activeCapsuleCount = 0;
    for (let i = 0; i < this.activeEffectCount; i++) {
      const slot = this.activeSlots[i]!;
      const effect = this.effects[slot]!;
      effect.stacks = 0;
      effect.remainingSec = 0;
      this.slotFlag[slot] = 0;
    }
    this.activeEffectCount = 0;
    this.cooldown = 0;
    this.sinceDropSec = this.maxIdleSec * 0.5;
    this.version++;
  }

  /* ---------------------------------------------------------------- */
  /* 内部实现                                                          */
  /* ---------------------------------------------------------------- */

  /** 在指定位置生成一个指定类别的胶囊（受池上限约束）。 */
  private spawnAt(x: number, y: number, kind: DropKind): boolean {
    if (this.activeCapsuleCount >= MAX_ACTIVE_DROPS) return false;
    const def = this.pickOfKind(kind);
    if (!def) return false;

    const capsule = this.capsules[this.activeCapsuleCount]!;
    capsule.id = this.nextCapsuleId++;
    capsule.active = true;
    capsule.x = x;
    capsule.y = y;
    capsule.vy = DROP_FALL_SPEED;
    capsule.drop = def.id;
    capsule.kind = def.kind;
    capsule.age = 0;
    this.activeCapsuleCount++;
    this.cooldown = this.cooldownSec;
    this.sinceDropSec = 0;
    this.version++;

    this.ctx.emit({ type: 'DROP_SPAWNED', drop: def.id, kind: def.kind, x, y });
    return true;
  }

  /** 在指定类别里按权重抽一个道具。 */
  private pickOfKind(kind: DropKind): DropDefinition | null {
    let total = 0;
    for (let i = 0; i < DROP_CATALOG.length; i++) {
      if (DROP_CATALOG[i]!.kind === kind) total += DROP_CATALOG[i]!.weight;
    }
    if (total <= 0) return null;

    let roll = this.rng() * total;
    for (let i = 0; i < DROP_CATALOG.length; i++) {
      const def = DROP_CATALOG[i]!;
      if (def.kind !== kind) continue;
      roll -= def.weight;
      if (roll < 0) return def;
    }
    // 浮点兜底：返回该类别最后一个。
    for (let i = DROP_CATALOG.length - 1; i >= 0; i--) {
      const def = DROP_CATALOG[i]!;
      if (def.kind === kind) return def;
    }
    return null;
  }

  /** 接住一个胶囊：瞬发立即结算，持续类刷新时长并 +1 层。 */
  private catchDrop(id: DropId, x: number, y: number): void {
    const index = CATALOG_INDEX[id];
    if (index === undefined) return;
    const def = DROP_CATALOG[index]!;
    const effect = this.effects[index]!;

    if (def.durationSec <= 0) {
      this.version++;
      this.ctx.emit({
        type: 'DROP_CAUGHT',
        drop: id,
        kind: def.kind,
        x,
        y,
        stacks: 1,
        durationSec: 0,
      });
      this.ctx.applyInstant(id);
      return;
    }

    if (this.slotFlag[index] === 0) {
      this.slotFlag[index] = 1;
      this.activeSlots[this.activeEffectCount] = index;
      this.activeEffectCount++;
    }
    effect.stacks = Math.min(def.maxStacks, effect.stacks + 1);
    effect.remainingSec = def.durationSec;
    effect.durationSec = def.durationSec;
    this.version++;

    this.ctx.emit({
      type: 'DROP_CAUGHT',
      drop: id,
      kind: def.kind,
      x,
      y,
      stacks: effect.stacks,
      durationSec: def.durationSec,
    });
  }

  /** 删除第 `index` 个活跃胶囊（用末尾元素填补）。 */
  private removeCapsuleAt(index: number): void {
    const last = this.activeCapsuleCount - 1;
    const removed = this.capsules[index]!;
    removed.active = false;
    if (index !== last) {
      const tail = this.capsules[last]!;
      this.capsules[index] = tail;
      this.capsules[last] = removed;
    }
    this.activeCapsuleCount--;
    this.version++;
  }
}
