/**
 * 《碎砖大裂变》(Brick Fission) — 局内「三选一」轻肉鸽词条系统
 *
 * Milestone 7 / Step 3（`docs/04_WECHAT_ADAPTATION_AND_ROADMAP.md` §4 Step 3）。
 *
 * 设计约束：
 *   - **纯 TypeScript**：严禁引用任何宿主环境 API（与 `src/game/core/` 其余模块一致）；
 *   - **纯物理向词条**：只调整球的物理参数（穿透 / 球速 / 挡板宽度 / 充能速度 /
 *     爆破半径 / 起始球数），不引入新的渲染或资源依赖；
 *   - **默认关闭**：只有显式配置 `mechanics.roguePoolId` 的关卡才会开启，
 *     既有 20 关内置关卡 100% 不触发（保证 V1 回归基线逐帧一致）。
 *
 * 词条效果由 `GameEngine` 读取本系统的层数后落地到物理参数上，
 * 本模块只负责「池 / 抽取 / 叠层 / 快照」四件事，保持职责单一。
 */

import type { RogueBuffDefinition, RogueBuffId, RogueBuffState, RogueSnapshot } from './types.js';

/** 词条静态目录（展示文案 + 叠加上限）。 */
export const ROGUE_BUFF_CATALOG: readonly RogueBuffDefinition[] = [
  {
    id: 'PIERCE_PLUS',
    name: '穿透强化',
    description: '每次击碎砖块，场上球获得 +1 穿透',
    maxStacks: 3,
  },
  {
    id: 'BALL_SPEED_UP',
    name: '疾风弹速',
    description: '全局球速提升，撞击更密集',
    maxStacks: 3,
  },
  {
    id: 'PADDLE_WIDE',
    name: '加宽挡板',
    description: '挡板变宽，容错更高',
    maxStacks: 3,
  },
  {
    id: 'PRECISE_CHARGE_FAST',
    name: '精准充能',
    description: '精准接球积累的 Fever 能量更多',
    maxStacks: 2,
  },
  {
    id: 'BLAST_RADIUS_UP',
    name: '爆破扩张',
    description: '炸弹冲击波扩大到 5×5',
    maxStacks: 1,
  },
  {
    id: 'EXTRA_START_BALLS',
    name: '先手连发',
    description: '开局额外多发几颗球',
    maxStacks: 2,
  },
];

/** 词条池：`poolId` → 可抽取的词条列表。 */
export const ROGUE_BUFF_POOLS: Readonly<Record<string, readonly RogueBuffId[]>> = {
  step3_default: [
    'PIERCE_PLUS',
    'BALL_SPEED_UP',
    'PADDLE_WIDE',
    'PRECISE_CHARGE_FAST',
    'BLAST_RADIUS_UP',
    'EXTRA_START_BALLS',
  ],
};

/** 默认池 ID（关卡未显式指定池子时使用）。 */
export const DEFAULT_ROGUE_POOL_ID = 'step3_default';

/** 查词条静态定义。 */
export function findRogueBuff(id: RogueBuffId): RogueBuffDefinition | null {
  for (const def of ROGUE_BUFF_CATALOG) {
    if (def.id === id) return def;
  }
  return null;
}

export interface RogueSystemOptions {
  /** 词条池 ID；为空 / 未知时本系统视为未开启。 */
  poolId?: string;
  /** 随机源（注入以保证测试确定性）。 */
  rng?: () => number;
}

/**
 * 轻肉鸽词条系统。
 *
 * 生命周期：关卡开始 → `offer()` 抽候选 → 玩家选中 → `take()` 叠层 →
 * 效果由 `GameEngine` 读取层数后落地。
 */
export class RogueSystem {
  private readonly poolKey: string | null;
  private readonly rng: () => number;
  private readonly pool: readonly RogueBuffId[];
  /** 词条层数（键为词条 ID）。 */
  private readonly stacks = new Map<RogueBuffId, number>();
  /** 候选抽取的复用缓冲（零 GC）。 */
  private readonly offerScratch: RogueBuffId[] = [];
  /** 状态列表的复用缓冲（零 GC）。 */
  private readonly stateScratch: RogueBuffState[] = [];
  /** 变更计数：外部据此判断快照是否需要重建。 */
  private revision = 0;

  constructor(options: RogueSystemOptions = {}) {
    const raw = options.poolId;
    this.poolKey = raw ? raw : null;
    this.rng = options.rng ?? Math.random;
    const resolved = this.poolKey ? ROGUE_BUFF_POOLS[this.poolKey] : undefined;
    this.pool = resolved ? resolved : [];
  }

  /** 本关是否开启轻肉鸽（池子非空）。 */
  get enabled(): boolean {
    return this.pool.length > 0;
  }

  /** 词条池 ID（未开启为 null）。 */
  get poolId(): string | null {
    return this.poolKey;
  }

  /** 变更计数（每次 `take()` / `reset()` 自增）。 */
  get version(): number {
    return this.revision;
  }

  /** 某词条的当前层数。 */
  stacksOf(id: RogueBuffId): number {
    return this.stacks.get(id) ?? 0;
  }

  /** 某词条是否已达叠加上限。 */
  isMaxed(id: RogueBuffId): boolean {
    const def = findRogueBuff(id);
    if (!def) return true;
    return this.stacksOf(id) >= def.maxStacks;
  }

  /**
   * 抽取 `count` 个候选词条（不含已达上限的）。
   *
   * 返回的是**复用缓冲**：调用方必须立即消费，不得长期持有引用。
   */
  offer(count = 3): readonly RogueBuffId[] {
    const scratch = this.offerScratch;
    scratch.length = 0;
    if (!this.enabled) return scratch;

    const available: RogueBuffId[] = [];
    for (const id of this.pool) {
      if (!this.isMaxed(id)) available.push(id);
    }
    // Fisher–Yates 部分洗牌（就地，零额外分配）。
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const a = available[i] as RogueBuffId;
      const b = available[j] as RogueBuffId;
      available[i] = b;
      available[j] = a;
    }
    const n = Math.min(count, available.length);
    for (let i = 0; i < n; i++) scratch.push(available[i] as RogueBuffId);
    return scratch;
  }

  /**
   * 选中一个词条并叠层。
   *
   * @returns 是否生效（词条不存在 / 已达上限 / 未开启时返回 false）。
   */
  take(id: RogueBuffId): boolean {
    if (!this.enabled) return false;
    if (!findRogueBuff(id)) return false;
    if (this.isMaxed(id)) return false;
    this.stacks.set(id, this.stacksOf(id) + 1);
    this.revision++;
    return true;
  }

  /** 重置（重开关卡时调用）。 */
  reset(): void {
    this.stacks.clear();
    this.offerScratch.length = 0;
    this.stateScratch.length = 0;
    this.revision++;
  }

  /**
   * 只读快照。
   *
   * 返回新数组（低频调用）；`GameEngine` 用 `version()` 做脏检查，
   * 保证主循环里不会每帧重建快照对象。
   */
  snapshot(options: { pending?: boolean; options?: readonly RogueBuffId[] } = {}): RogueSnapshot {
    const buffs: RogueBuffState[] = [];
    for (const [id, stacks] of this.stacks) {
      const def = findRogueBuff(id);
      if (!def) continue;
      buffs.push({ id: def.id, name: def.name, description: def.description, stacks });
    }
    const opts = options.options ? [...options.options] : [];
    return {
      enabled: this.enabled,
      pending: options.pending === true,
      options: opts,
      buffs,
    };
  }
}
