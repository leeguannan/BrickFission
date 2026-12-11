/**
 * 《碎砖大裂变》(Brick Fission) — 核心类型契约
 *
 * 纯 TypeScript 模块：严禁引用任何宿主环境 API
 * （浏览器全局对象、Canvas / 音频上下文、动画帧调度、前端框架运行时、小游戏宿主等一律禁止）。
 * 本文件是 Milestone 1（`01_CORE_ENGINE_AND_PHYSICS_SPEC.md` §2）的类型落地面。
 *
 * 扩展策略：Step 2~4 特性只允许追加**可选**字段或**新的联合成员**，
 * 不得破坏既有字段语义（见 `docs/00_README_AND_EXECUTION_PLAYBOOK.md` §2）。
 */

/* ------------------------------------------------------------------ */
/* 游戏状态机                                                          */
/* ------------------------------------------------------------------ */

export type GamePhase =
  | 'READY_AIM'   // 开局或等待发球：球停靠在挡板上，玩家拖动瞄准并松手发射
  | 'PLAYING'     // 球飞行战斗中
  | 'PAUSED'      // 暂停
  | 'WON'         // 所有可破坏砖块清零
  | 'LOST'        // 所有活跃球出界（可触发复活或重开）
  | 'ROGUE_CHOICE'; // Milestone 7 / Step 3：局内「三选一」词条选择中（战斗暂停）

/* ------------------------------------------------------------------ */
/* 砖块                                                                */
/* ------------------------------------------------------------------ */

export type BrickRole =
  | 'EMPTY'       // 0: 空位
  | 'NORMAL'      // 1: 普通可破坏砖块（1血或多血）
  | 'STEEL'       // 2: 不可破坏灰墙（阻挡反射，不计入过关目标）
  // --- 以下为 Step 2~3 预留扩展角色，V1 解析时可先按 NORMAL 或空位降级/预留钩子 ---
  | 'BOMB'        // 炸弹砖
  | 'PRISM'       // 折射分裂砖
  | 'CORE';       // 特殊核心砖

export interface BrickCell {
  role: BrickRole;
  hp: number;
  maxHp: number;
  colorIndex: number;
  dropTag?: string;   // 预留掉落物标识
}

/* ------------------------------------------------------------------ */
/* 球与挡板                                                            */
/* ------------------------------------------------------------------ */

export interface Ball {
  id: number;
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  pierceCount: number; // 预留穿透次数（V1 默认 0）
  bouncesSinceBrick: number; // 连续未击碎砖块的反弹计数（防死循环用）
}

export interface Paddle {
  x: number;         // 中心 X
  y: number;         // 固定 Y = 1090
  width: number;     // 默认 116
  height: number;    // 默认 18
  targetX: number;   // 目标平滑位置
}

/* ------------------------------------------------------------------ */
/* 技能                                                                */
/* ------------------------------------------------------------------ */

export interface SkillInventory {
  multiLaunchCount: number; // 蓝标（...）：从挡板额外连发一波小球
  tripleSplitCount: number; // 橙标（品字三点）：场上现有小球全部一分为三
}

/* ------------------------------------------------------------------ */
/* 事件总线                                                            */
/* ------------------------------------------------------------------ */

export type GameEvent =
  | { type: 'BRICK_HIT'; col: number; row: number; x: number; y: number; color: string; destroyed: boolean; combo: number }
  | { type: 'WALL_HIT'; x: number; y: number }
  | { type: 'PADDLE_HIT'; x: number; y: number; offsetRatio: number }
  | { type: 'SKILL_USED'; skill: 'MULTI_LAUNCH' | 'TRIPLE_SPLIT'; spawnedCount: number }
  | { type: 'BALL_LOST'; remainingBalls: number }
  | { type: 'GAME_WON'; levelId: string; elapsedSec: number }
  | { type: 'GAME_LOST'; levelId: string; remainingRatio: number }
  // --- 追加扩展（不破坏既有成员语义）：技能溢出与残局辅助 ---
  | { type: 'DAMAGE_OVERLOAD'; multiplier: number; expiresInSec: number }
  | { type: 'ENDGAME_ASSIST'; targetCol: number; targetRow: number }
  | { type: 'SKILL_GRANTED'; skill: 'MULTI_LAUNCH' | 'TRIPLE_SPLIT'; total: number }
  // --- 追加扩展（Milestone 4 商业化预留）：复活续关 ---
  | { type: 'REVIVED'; ballCount: number }
  // --- 追加扩展（Milestone 5 / Step 2 特殊砖与 Fever 暴走）---
  | { type: 'BOMB_EXPLODED'; col: number; row: number; x: number; y: number; affectedCount: number }
  | { type: 'PRISM_SPLIT'; x: number; y: number; spawnedCount: number }
  | {
      type: 'CORE_GRANTED';
      skill: 'MULTI_LAUNCH' | 'TRIPLE_SPLIT';
      total: number;
      /** 核心砖被击碎的位置（逻辑坐标），供渲染层播放充能粒子。 */
      x: number;
      y: number;
    }
  | { type: 'PRECISE_CATCH'; offsetRatio: number; feverEnergy: number }
  | { type: 'FEVER_ACTIVATED'; durationSec: number }
  | { type: 'FEVER_ENDED' }
  // --- 追加扩展（Milestone 7 / Step 3：轻肉鸽三选一 + 像素 Boss）---
  | { type: 'ROGUE_CHOICE_OFFERED'; options: RogueBuffId[] }
  | { type: 'ROGUE_BUFF_TAKEN'; buff: RogueBuffId; stacks: number }
  | { type: 'BOSS_HIT'; hp: number; maxHp: number; shieldHp: number; phase: number }
  | { type: 'BOSS_PHASE_CHANGED'; phase: number }
  | { type: 'BOSS_DEFEATED' }
  // --- 追加扩展（裂变试炼：激光挡板 / 能量护网 / 再生护盾）---
  | {
      type: 'LASER_FIRED';
      /** 挡板中心 X。 */
      x: number;
      /** 光束起点 Y（挡板上沿）。 */
      y: number;
      /** 左光束 X 与终点 Y（命中砖块底边；未命中时为顶部墙体）。 */
      leftX: number;
      leftTopY: number;
      /** 右光束 X 与终点 Y。 */
      rightX: number;
      rightTopY: number;
      /** 本次两束激光实际造成伤害的砖块数。 */
      hitCount: number;
    }
  | { type: 'NET_SAVED'; x: number; y: number; charges: number }
  | {
      type: 'BRICK_REGEN';
      col: number;
      row: number;
      x: number;
      y: number;
      hp: number;
      maxHp: number;
    }
  // --- 追加扩展（局内掉落道具：奖励 / 惩罚）---
  | { type: 'DROP_SPAWNED'; drop: DropId; kind: DropKind; x: number; y: number }
  | {
      type: 'DROP_CAUGHT';
      drop: DropId;
      kind: DropKind;
      x: number;
      y: number;
      /** 接住后的层数（瞬发道具恒为 1）。 */
      stacks: number;
      /** 本次刷新的持续时长（秒；瞬发道具为 0）。 */
      durationSec: number;
    }
  | { type: 'DROP_MISSED'; drop: DropId; kind: DropKind; x: number; y: number }
  | { type: 'DROP_EXPIRED'; drop: DropId; kind: DropKind };

/* ------------------------------------------------------------------ */
/* 局内掉落道具（奖励 / 惩罚）                                          */
/* ------------------------------------------------------------------ */

/**
 * 掉落道具 ID。
 *
 * 全部道具都由「击碎砖块 → 概率掉落 → 护板接住」获得，
 * 不再有任何金币购买或广告补给的入口。
 */
export type DropId =
  // —— 奖励 ——
  | 'PADDLE_WIDE'      // 护板加宽
  | 'DAMAGE_X2'        // 伤害 ×2
  | 'DAMAGE_X3'        // 伤害 ×3
  | 'DAMAGE_X5'        // 伤害 ×5
  | 'BALL_SLOW'        // 减速
  | 'LASER'            // 激光挡板
  | 'MAGNET'           // 磁力护板
  | 'PIERCE'           // 穿透力场
  | 'FIREBALL'         // 爆裂球
  | 'BIG_BALL'         // 巨型球
  | 'MULTI_LAUNCH'     // 连发（瞬发）
  | 'TRIPLE_SPLIT'     // 分裂（瞬发）
  | 'SAFETY_NET'       // 能量护网充能（瞬发）
  | 'FEVER'            // 立即暴走（瞬发）
  // —— 惩罚 ——
  | 'PADDLE_SHORT'     // 护板变短
  | 'BALL_FAST'        // 加速
  | 'PADDLE_BLINK'     // 间歇隐身
  | 'REVERSE_CONTROL'  // 反向控制
  | 'BRICK_REGEN'      // 砖块再生
  | 'PADDLE_SLIPPERY'  // 打滑
  | 'SMALL_BALL';      // 微型球

/** 掉落物类别。 */
export type DropKind = 'REWARD' | 'PENALTY';

/** 掉落物静态定义（展示文案 + 持续时间 + 叠加上限 + 抽取权重）。 */
export interface DropDefinition {
  id: DropId;
  kind: DropKind;
  /** 展示名（中文）。 */
  name: string;
  /** 一句话效果描述（中文）。 */
  description: string;
  /** 持续时长（秒）；0 表示瞬发（接住立即结算，不占效果槽）。 */
  durationSec: number;
  /** 同类道具的叠加上限（接住同类：刷新时长并 +1 层）。 */
  maxStacks: number;
  /** 池内抽取权重（相对值）。 */
  weight: number;
}

/** 一个下落的胶囊（定长对象池成员）。 */
export interface DropCapsule {
  id: number;
  active: boolean;
  x: number;
  y: number;
  vy: number;
  drop: DropId;
  kind: DropKind;
  /** 已下落时长（秒，渲染层做呼吸 / 旋转动画用）。 */
  age: number;
}

/** 一个正在生效的持续效果。 */
export interface DropEffectState {
  id: DropId;
  kind: DropKind;
  /** 当前层数（1 ~ maxStacks）。 */
  stacks: number;
  /** 剩余时长（秒）。 */
  remainingSec: number;
  /** 本层刷新时的总时长（秒，HUD 画进度条用）。 */
  durationSec: number;
}

/**
 * 掉落系统快照（只读）。
 *
 * 微信 Canvas HUD、Web HUD 与渲染层共用同一份数据；`version` 在任何
 * 胶囊 / 效果变化时自增，消费方可据此判断是否需要重建图标缓存。
 */
export interface DropSnapshot {
  /** 本关是否开启掉落系统。 */
  enabled: boolean;
  /** 胶囊池（定长；只有前 `activeCapsuleCount` 个是活跃的）。 */
  capsules: readonly DropCapsule[];
  /** 活跃胶囊数量。 */
  activeCapsuleCount: number;
  /** 效果槽（定长，长度 = 道具目录长度；按目录顺序存放，未生效的层数为 0）。 */
  effects: readonly DropEffectState[];
  /** 正在生效的效果数量。 */
  activeEffectCount: number;
  /** 状态版本号（任何变化都自增）。 */
  version: number;
}

/** 关卡掉落配置（`mechanics.drops`）。 */
export interface DropRuntimeConfig {
  /** 每击碎一块砖的掉落概率（0~1）。 */
  chance: number;
  /** 掉落中惩罚的占比（0~1）。 */
  penaltyRatio: number;
  /** 两次掉落的最小间隔（秒，缺省 `DROP_DEFAULT_COOLDOWN_SEC`）。 */
  cooldownSec?: number;
  /**
   * 「久未掉落」保底间隔（秒，缺省 `DROP_DEFAULT_MAX_IDLE_SEC`）。
   *
   * 距上次掉落超过该时长后，下一次击碎砖块必掉一个胶囊（砖少的关卡也能看到掉落）。
   */
  maxIdleSec?: number;
}

/** 事件类型名联合，便于消费方做 switch 穷尽检查。 */
export type GameEventType = GameEvent['type'];

/**
 * Fever 暴走状态快照（Milestone 5 / Step 2）。
 *
 * 渲染层、HUD 层与微信无 DOM 运行时共用同一份只读状态，
 * 保证 Web 版与微信版的 Fever 表现完全一致。
 */
export interface FeverSnapshot {
  /** 当前 Fever 能量（0 ~ `FEVER_ENERGY_MAX`）。 */
  energy: number;
  /** Fever 能量上限。 */
  maxEnergy: number;
  /** Fever 是否处于暴走中。 */
  active: boolean;
  /** Fever 剩余时长（秒）；未激活时为 0。 */
  remainingSec: number;
  /** Fever 持续时长（秒）。 */
  durationSec: number;
  /** Fever 期间的伤害倍率（未激活时为 1）。 */
  damageMultiplier: number;
}

/* ------------------------------------------------------------------ */
/* Milestone 7 / Step 3：轻肉鸽词条与像素 Boss                          */
/* ------------------------------------------------------------------ */

/** 局内「三选一」词条 ID（全部为纯物理向，不引入新的宿主依赖）。 */
export type RogueBuffId =
  | 'PIERCE_PLUS'         // 穿透强化：每次击碎砖块给场上球附加穿透
  | 'BALL_SPEED_UP'       // 弹速微增：全局球速小幅提升
  | 'PADDLE_WIDE'         // 加宽挡板：挡板宽度增加
  | 'PRECISE_CHARGE_FAST' // 精准接球加速充能：Fever 能量积累更快
  | 'BLAST_RADIUS_UP'     // 爆破半径扩大：炸弹冲击波覆盖 5×5
  | 'EXTRA_START_BALLS';  // 额外起始连发球：开局多发几颗球

/** 一个词条的静态定义（展示用）。 */
export interface RogueBuffDefinition {
  id: RogueBuffId;
  /** 展示名（中文）。 */
  name: string;
  /** 展示描述（中文，一句话）。 */
  description: string;
  /** 最大叠加上限。 */
  maxStacks: number;
}

/** 当前生效的词条及其层数。 */
export interface RogueBuffState {
  id: RogueBuffId;
  name: string;
  description: string;
  stacks: number;
}

/**
 * 轻肉鸽状态快照（只读）。
 *
 * Web HUD、Canvas HUD（微信版）与 e2e 探针共用同一份数据。
 */
export interface RogueSnapshot {
  /** 本关是否开启轻肉鸽（`mechanics.roguePoolId` 非空）。 */
  enabled: boolean;
  /** 是否正等待玩家选择（三选一弹窗展示中）。 */
  pending: boolean;
  /** 当前待选词条（`pending` 为 true 时有值）。 */
  options: RogueBuffId[];
  /** 已生效的词条列表。 */
  buffs: RogueBuffState[];
}

/**
 * 像素 Boss 状态快照（只读）。
 *
 * Boss 由 `dropTag === 'boss_core'` 的砖块标识；血条、护盾与阶段
 * 由 Web HUD / Canvas HUD / 微信端共用。
 */
export interface BossSnapshot {
  /** Boss 名称。 */
  name: string;
  /** 当前剩余血量（全部 Boss 核心砖血量之和）。 */
  hp: number;
  /** 最大血量。 */
  maxHp: number;
  /** 当前护盾剩余值。 */
  shieldHp: number;
  /** 护盾最大值。 */
  shieldMaxHp: number;
  /** 阶段（1~3，按剩余血量比例分档）。 */
  phase: number;
  /** Boss 是否仍在场上。 */
  active: boolean;
}

/**
 * 激光挡板状态快照（裂变试炼，只读）。
 *
 * `mechanics.laserEvery` 开启后，每累计接球 `every` 次发射一次双束垂直激光。
 */
export interface LaserSnapshot {
  /** 本关是否开启激光挡板。 */
  enabled: boolean;
  /** 当前已累计的接球次数（0 ~ every-1）。 */
  charge: number;
  /** 发射所需的接球次数。 */
  every: number;
  /** 单束伤害。 */
  damage: number;
  /** 本关已发射次数。 */
  shots: number;
}

/**
 * 能量护网状态快照（裂变试炼，只读）。
 *
 * `mechanics.safetyNet` 开启后，球越过护网线时会被弹回并消耗 1 次充能。
 */
export interface SafetyNetSnapshot {
  /** 本关是否开启能量护网。 */
  enabled: boolean;
  /** 剩余充能次数。 */
  charges: number;
  /** 初始充能次数。 */
  maxCharges: number;
  /** 护网所在的逻辑 Y（渲染层据此绘制能量网）。 */
  y: number;
}

/* ------------------------------------------------------------------ */
/* 几何与瞄准                                                          */
/* ------------------------------------------------------------------ */

/** 轴对齐矩形（逻辑坐标系）。 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 瞄准虚线上的一个采样圆点。 */
export interface AimDot {
  x: number;
  y: number;
  /** 0~1，越接近末端越低（渲染层做轻微透明度衰减）。 */
  alpha: number;
}

/** 一次反弹的折线瞄准预测结果。 */
export interface AimPrediction {
  originX: number;
  originY: number;
  angleDeg: number;
  /** 第一段路径采样点（从发球点出发）；数组为复用缓冲，有效点数见 `firstSegmentCount`。 */
  firstSegment: AimDot[];
  /** 第一段有效圆点数量（`firstSegment` 的前 N 个元素有效）。 */
  firstSegmentCount: number;
  /** 第一个碰撞点；未命中任何障碍时为 null。 */
  hitPoint: { x: number; y: number } | null;
  /** 碰撞后的第二段折线预览（法线反射方向）；有效点数见 `secondSegmentCount`。 */
  secondSegment: AimDot[];
  /** 第二段有效圆点数量。 */
  secondSegmentCount: number;
}

/* ------------------------------------------------------------------ */
/* 关卡运行时输入                                                      */
/* ------------------------------------------------------------------ */

/**
 * RLE 符号表项：`BrickGrid` 解析 RLE 时把单字符符号翻译成格子属性。
 * 与 Milestone 3 的 `LevelSchema.TilePaletteEntry` 对齐（此处只取内核需要的最小字段集）。
 */
export interface RleSymbolSpec {
  role: BrickRole;
  hp?: number;
  colorIndex?: number;
}

/**
 * 关卡机制配置（Milestone 7 / Step 3）。
 *
 * 与 `src/game/levels/LevelSchema.ts` 的 `LevelMechanicsConfig` 同构，
 * 但内核不依赖关卡层（避免 core → levels 的反向依赖），因此在此定义最小契约。
 */
export interface LevelMechanicsRuntime {
  /** 轻肉鸽词条池 ID；为空表示本关不开启三选一。 */
  roguePoolId?: string;
  /** 是否为 Boss 关（网格内应存在 `boss_core` 核心砖）。 */
  bossMode?: boolean;
  /** 旋转靶心的角速度（度/秒），按 90° 步进离散旋转。 */
  rotationSpeedDegPerSec?: number;
  /** 旋转靶心区域边长（格），奇数保证中心对称。 */
  rotationSize?: number;
  /** 默认球速（关卡级覆写）。 */
  defaultBallSpeed?: number;
  /** 激光挡板：每累计接球 N 次发射一次双束激光（0 / 缺省 = 关闭）。 */
  laserEvery?: number;
  /** 激光挡板：单束伤害（缺省 1）。 */
  laserDamage?: number;
  /** 能量护网：本关可挽救掉球的次数（0 / 缺省 = 关闭）。 */
  safetyNet?: number;
  /** 再生护盾：受伤砖块在 N 秒内未被再次击中则恢复 1 点血（0 / 缺省 = 关闭）。 */
  regenSec?: number;
  /** 局内掉落道具配置（缺省 = 本关不掉落任何道具）。 */
  drops?: DropRuntimeConfig;
}

/** Milestone 1 内核直接消费的关卡描述（不依赖 Milestone 3 的 `LevelSchema.ts`）。 */
export interface LevelRuntimeConfig {
  id: string;
  name?: string;
  cols: number;
  rows: number;
  /** 直接给定的扁平格子（长度 = cols * rows，行优先）。 */
  cells?: BrickCell[];
  /** RLE 压缩网格，形如 `"42.|10S22R10S|..."`。 */
  rle?: string;
  /** RLE 符号表。 */
  palette?: Record<string, RleSymbolSpec>;
  /** 开局技能存量。 */
  initialSkills?: Partial<SkillInventory>;
  /** 关卡机制配置（轻肉鸽 / Boss / 旋转靶心）。 */
  mechanics?: LevelMechanicsRuntime;
}

/* ------------------------------------------------------------------ */
/* 内部辅助类型                                                        */
/* ------------------------------------------------------------------ */

/** 一次砖块扣血的结果。 */
export interface BrickDamageResult {
  /** 本次是否真的造成了扣血（空位 / 已清空 / STEEL 返回 false）。 */
  damaged: boolean;
  /** 扣血后是否被击碎。 */
  destroyed: boolean;
  /** 扣血后的剩余血量。 */
  hp: number;
}

/** 球与格子 AABB 的碰撞解算结果。 */
export interface CircleAabbHit {
  /** 单位外法线（由格子指向球心方向）。 */
  nx: number;
  ny: number;
  /** 穿透深度（> 0）。 */
  depth: number;
  /** 分离轴（Ghost Vertex 防护：只在单轴上结算一次反弹）。 */
  axis: 'x' | 'y';
  /** 正面度：1 表示完全迎面撞击，0 表示擦边。 */
  frontality: number;
}
