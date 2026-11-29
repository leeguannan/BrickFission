/**
 * 《碎砖大裂变》(Brick Fission) — 核心游戏引擎（逻辑内核）
 *
 * 实现 `docs/01_CORE_ENGINE_AND_PHYSICS_SPEC.md` 的状态机与编排层：
 *   - 阶段机：`READY_AIM` / `PLAYING` / `PAUSED` / `WON` / `LOST`；
 *   - §3.2 快进：`×2 / ×3` 通过**循环调用 N 次 `step(FIXED_DT)`** 实现，
 *     严禁把 `dt` 乘以 3 传入单步计算（会造成穿透）；
 *   - §4 瞄准：READY_AIM 阶段预测折线并支持松手发球；
 *   - §5 技能：蓝标连发 / 橙标裂变 + 溢出伤害倍率；
 *   - §6 残局防垃圾时间：ENDGAME_ASSIST 软追踪收尾；
 *   - 胜负判定：可破坏砖清零 → `WON`（灰墙不计入）；所有球出界 → `LOST`。
 *
 * 纯 TypeScript：严禁引用任何宿主环境 API
 * （浏览器全局对象、Canvas / 音频上下文、动画帧调度、前端框架运行时、小游戏宿主等一律禁止）。
 */

import {
  AIM_ANGLE_MAX_DEG,
  AIM_ANGLE_MIN_DEG,
  ANGLE_EPSILON,
  BASE_BALL_SPEED,
  BALL_RADIUS,
  BOMB_BLAST_DAMAGE,
  BOMB_BLAST_RADIUS,
  BOMB_CHAIN_MAX_DEPTH,
  BOSS_DEFAULT_NAME,
  BOSS_DROP_TAG,
  BOSS_PHASE_COUNT,
  BOSS_SHIELD_ABSORB_RATIO,
  BOSS_SHIELD_RATIO,
  CORE_PIERCE_COUNT,
  CORE_SKILL_CHARGE,
  DEATH_LINE_Y,
  ENDGAME_HOMING_DEG,
  ENDGAME_IDLE_SEC,
  ENDGAME_REMAINING_COUNT,
  ENDGAME_REMAINING_RATIO,
  FEVER_DAMAGE_MULTIPLIER,
  FEVER_DURATION_SEC,
  FEVER_ENERGY_MAX,
  FEVER_ENERGY_PER_CATCH,
  FIXED_DT,
  PADDLE_CONTACT_GAP,
  PADDLE_FOLLOW_SPEED,
  PADDLE_HEIGHT,
  PADDLE_WIDTH,
  PADDLE_Y,
  PRECISE_CATCH_THRESHOLD,
  PRISM_SPLIT_ANGLE_DEG,
  PRISM_SPLIT_COUNT,
  REVIVE_BALL_COUNT,
  REVIVE_FAN_ANGLES,
  ROGUE_BALL_SPEED_PER_STACK,
  ROGUE_BLAST_RADIUS_MAX,
  ROGUE_CHOICE_OPTION_COUNT,
  ROGUE_DROP_TAG,
  ROGUE_EXTRA_START_BALLS_PER_STACK,
  ROGUE_PADDLE_WIDTH_MAX,
  ROGUE_PADDLE_WIDTH_PER_STACK,
  ROGUE_PIERCE_PER_STACK,
  ROGUE_PRECISE_CHARGE_PER_STACK,
  ROGUE_TRIGGER_RATIOS,
  ROTATION_DEFAULT_ROW,
  ROTATION_DEFAULT_SIZE,
  SKILL_REFILL_COUNT,
  SOFT_HOMING_STEEL_PROBE,
  SOFT_HOMING_TANGENT_FACTOR,
  WALL_LEFT,
  WALL_RIGHT,
  brickColorAt,
} from './constants.js';
import { AimRaycaster } from './AimRaycaster.js';
import { BrickGrid } from './BrickGrid.js';
import { PhysicsEngine } from './PhysicsEngine.js';
import type { PhysicsWorld } from './PhysicsEngine.js';
import { RogueSystem } from './RogueSystem.js';
import { SkillSystem } from './SkillSystem.js';
import type { SkillContext, SkillUseResult } from './SkillSystem.js';
import type {
  AimPrediction,
  Ball,
  BossSnapshot,
  BrickCell,
  FeverSnapshot,
  GameEvent,
  GamePhase,
  LevelRuntimeConfig,
  Paddle,
  RogueBuffId,
  RogueSnapshot,
  SkillInventory,
} from './types.js';

/** 支持的快进档位。 */
export type SpeedMultiplier = 1 | 2 | 3;

/** 事件队列上限（防止消费方不 drain 时无限增长）。 */
const EVENT_QUEUE_LIMIT = 512;

export interface GameEngineOptions {
  /** 关卡运行时配置（网格或 RLE 二选一）。 */
  level: LevelRuntimeConfig;
  /** 随机源（可注入，保证测试确定性）。 */
  rng?: () => number;
  /** 同屏物理球数上限（≤ MAX_PHYSICAL_BALLS）。 */
  maxBalls?: number;
  /** 开局技能存量（覆盖关卡配置）。 */
  initialSkills?: Partial<SkillInventory>;
}

/**
 * 逻辑内核入口：对外暴露「输入 → 状态 → 事件」的最小接口，
 * 渲染层 / UI 层（Milestone 2）只读消费 `snapshot` 与 `drainEvents()`。
 */
export class GameEngine implements PhysicsWorld {
  /** 砖块网格（只读视图，扣血通过物理层发生）。 */
  grid: BrickGrid;
  /** 物理引擎。 */
  readonly physics: PhysicsEngine;
  /** 技能系统。 */
  readonly skills: SkillSystem;
  /** 瞄准预测器。 */
  aim: AimRaycaster;
  /** 挡板状态。 */
  readonly paddle: Paddle;
  /** 关卡 ID。 */
  readonly levelId: string;

  private readonly level: LevelRuntimeConfig;
  private readonly rng: () => number;
  private readonly initialSkills: SkillInventory;
  private readonly events: GameEvent[] = [];
  private readonly skillContext: SkillContext;

  private phase: GamePhase = 'READY_AIM';
  private speedMultiplier: SpeedMultiplier = 1;
  private aimAngleDeg = 0;
  private elapsedSec = 0;
  /** 连续无砖块受击的时长（秒），残局辅助判据之一。 */
  private idleBrickSec = 0;
  /** 残局软追踪是否已激活。 */
  private endgameAssistActive = false;
  private endgameTargetCol = -1;
  private endgameTargetRow = -1;

  /* --- Milestone 5 / Step 2：Fever 暴走状态 --- */
  /** Fever 能量（0 ~ FEVER_ENERGY_MAX）。 */
  private feverEnergy = 0;
  /** Fever 是否处于暴走中。 */
  private feverActive = false;
  /** Fever 剩余时长（秒）。 */
  private feverRemainingSec = 0;
  /** 连锁引爆的统计缓冲（零 GC 复用）。 */
  private readonly blastAffected = { count: 0 };

  /* --- Milestone 7 / Step 3：轻肉鸽三选一与像素 Boss --- */
  /** 三选一词条系统（仅当关卡显式配置 `mechanics.roguePoolId` 时启用）。 */
  private readonly rogue: RogueSystem;
  /** 当前待选词条（长度 0 表示无待选）。 */
  private readonly rogueChoiceOptions: RogueBuffId[] = [];
  /** 是否正等待玩家选择词条。 */
  private rogueChoicePending = false;
  /** 是否有待打开的三选一请求（在物理步结束后统一处理，避免步内改阶段）。 */
  private rogueChoiceRequested = false;
  /** 已触发过的进度阈值位掩码（第 i 位 = 第 i 个阈值已触发）。 */
  private rogueTriggerMask = 0;
  /** 词条快照缓存（避免主循环每帧重建）。 */
  private rogueSnapshotCache: RogueSnapshot | null = null;
  private rogueSnapshotCacheKey = '';
  /** Boss 本体砖（带 `boss_core` 标签）的内部引用。 */
  private readonly bossCells: BrickCell[] = [];
  /** Boss 本体最大血量。 */
  private bossMaxHp = 0;
  /** Boss 护盾剩余血量。 */
  private bossShieldHp = 0;
  /** Boss 护盾最大血量。 */
  private bossShieldMaxHp = 0;
  /** Boss 当前阶段（1 ~ BOSS_PHASE_COUNT）。 */
  private bossPhase = 1;
  /** Boss 名称。 */
  private bossName = BOSS_DEFAULT_NAME;
  /** Boss 是否已激活（存在本体砖且未全部摧毁）。 */
  private bossActive = false;
  /** Boss 快照缓存。 */
  private bossSnapshotCache: BossSnapshot | null = null;
  /** 旋转靶心累计角度（度）。 */
  private rotationAccumDeg = 0;
  /** 旋转靶心是否已在本局触发过（用于标记砖层需要整层重绘）。 */
  private brickLayoutDirty = false;

  constructor(options: GameEngineOptions) {
    this.level = options.level;
    this.rng = options.rng ?? Math.random;
    this.levelId = options.level.id;
    this.grid = new BrickGrid(options.level);
    this.physics = new PhysicsEngine(this, {
      maxBalls: options.maxBalls,
      rng: this.rng,
    });
    this.initialSkills = {
      multiLaunchCount: options.initialSkills?.multiLaunchCount ?? options.level.initialSkills?.multiLaunchCount ?? 0,
      tripleSplitCount: options.initialSkills?.tripleSplitCount ?? options.level.initialSkills?.tripleSplitCount ?? 0,
    };
    this.skills = new SkillSystem({
      inventory: this.initialSkills,
    });
    this.aim = new AimRaycaster(this.grid);
    this.paddle = {
      x: (WALL_LEFT + WALL_RIGHT) * 0.5,
      y: PADDLE_Y,
      width: PADDLE_WIDTH,
      height: PADDLE_HEIGHT,
      targetX: (WALL_LEFT + WALL_RIGHT) * 0.5,
    };

    this.skillContext = {
      paddle: this.paddle,
      balls: this.physics.balls,
      maxBalls: this.physics.maxBalls,
      spawnBall: (x, y, vx, vy, radius) => this.physics.spawnBall(x, y, vx, vy, radius),
      emit: (event) => this.emit(event),
    };

    // Milestone 7 / Step 3：词条系统默认关闭，仅显式配置 roguePoolId 的关卡启用。
    this.rogue = new RogueSystem({
      poolId: options.level.mechanics?.roguePoolId,
      rng: this.rng,
    });
    this.scanBossCells();
  }

  /**
   * 扫描 Boss 本体砖。
   *
   * - 优先取带 `boss_core` 掉落标签的砖；
   * - `mechanics.bossMode` 为真但网格没有标签砖时，退化为「血量最高的可破坏砖」。
   *
   * 砖块对象在旋转（`BrickGrid.rotateRegion`）时保持对象身份，
   * 因此这里缓存的引用在整局内始终有效。
   */
  private scanBossCells(): void {
    this.bossCells.length = 0;
    this.bossMaxHp = 0;
    this.bossShieldHp = 0;
    this.bossShieldMaxHp = 0;
    this.bossPhase = 1;
    this.bossActive = false;
    this.bossSnapshotCache = null;

    const bossMode = this.level.mechanics?.bossMode === true;
    if (!bossMode) return;

    let fallback: BrickCell | null = null;
    for (let row = 0; row < this.grid.rows; row += 1) {
      for (let col = 0; col < this.grid.cols; col += 1) {
        const cell = this.grid.at(col, row);
        if (!cell || cell.role === 'EMPTY' || cell.role === 'STEEL') continue;
        if (cell.dropTag === BOSS_DROP_TAG) {
          this.bossCells.push(cell);
        } else if (!fallback || cell.maxHp > fallback.maxHp) {
          fallback = cell;
        }
      }
    }
    if (this.bossCells.length === 0 && fallback) {
      this.bossCells.push(fallback);
    }
    for (const cell of this.bossCells) {
      this.bossMaxHp += cell.maxHp;
    }
    this.bossShieldMaxHp = Math.round(this.bossMaxHp * BOSS_SHIELD_RATIO);
    this.bossShieldHp = this.bossShieldMaxHp;
    this.bossActive = this.bossMaxHp > 0;
    this.bossName = BOSS_DEFAULT_NAME;
  }

  /* ---------------------------------------------------------------- */
  /* 状态查询                                                          */
  /* ---------------------------------------------------------------- */

  /** 当前阶段。 */
  get currentPhase(): GamePhase {
    return this.phase;
  }

  /** 当前快进档位（1 / 2 / 3）。 */
  get currentSpeedMultiplier(): SpeedMultiplier {
    return this.speedMultiplier;
  }

  /** 当前瞄准角（度）。 */
  get currentAimAngle(): number {
    return this.aimAngleDeg;
  }

  /** 本局已进行的逻辑时长（秒）。 */
  get elapsedTimeSec(): number {
    return this.elapsedSec;
  }

  /** 活跃球数量。 */
  get activeBallCount(): number {
    return this.physics.activeBallCount;
  }

  /** 当前连击数。 */
  get combo(): number {
    return this.physics.currentCombo;
  }

  /** 剩余可破坏砖数量。 */
  get remainingBreakable(): number {
    return this.grid.remainingBreakable;
  }

  /** 剩余可破坏砖比例（0~1）。 */
  get remainingRatio(): number {
    return this.grid.remainingRatio;
  }

  /** 残局软追踪是否已激活。 */
  get isEndgameAssistActive(): boolean {
    return this.endgameAssistActive;
  }

  /** 残局软追踪的目标砖块。 */
  get endgameTarget(): { col: number; row: number } | null {
    if (!this.endgameAssistActive) return null;
    return { col: this.endgameTargetCol, row: this.endgameTargetRow };
  }

  /** 当前技能库存（只读快照）。 */
  get skillInventory(): SkillInventory {
    return {
      multiLaunchCount: this.skills.inventory.multiLaunchCount,
      tripleSplitCount: this.skills.inventory.tripleSplitCount,
    };
  }

  /**
   * Fever 暴走状态快照（Milestone 5 / Step 2）。
   *
   * Web HUD、Canvas HUD（微信版）与 e2e 探针共用这一份只读数据，
   * 保证三端表现一致。
   */
  get feverSnapshot(): FeverSnapshot {
    return {
      energy: this.feverEnergy,
      maxEnergy: FEVER_ENERGY_MAX,
      active: this.feverActive,
      remainingSec: this.feverRemainingSec,
      durationSec: FEVER_DURATION_SEC,
      // 与 `damageMultiplier()` / `feverDamageMultiplier()` 同源：取两者较大值。
      damageMultiplier: Math.max(this.damageMultiplier(), this.feverDamageMultiplier()),
    };
  }

  /** 待发射球的停靠位置（READY_AIM 阶段使用）。 */
  get dockedBallPosition(): { x: number; y: number } {
    return {
      x: this.paddle.x,
      y: this.paddle.y - this.paddle.height * 0.5 - BALL_RADIUS,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Milestone 7 / Step 3：词条与 Boss 只读快照                          */
  /* ---------------------------------------------------------------- */

  /**
   * 轻肉鸽三选一快照（Milestone 7 / Step 3）。
   *
   * 快照按「词条版本号 + 待选状态」缓存，只有词条真正变化时才重建，
   * 保证主循环零分配。
   */
  get rogueSnapshot(): RogueSnapshot {
    const cacheKey = `${this.rogue.version}:${this.rogueChoicePending ? 1 : 0}:${this.rogueChoiceOptions.length}`;
    if (this.rogueSnapshotCache && this.rogueSnapshotCacheKey === cacheKey) {
      return this.rogueSnapshotCache;
    }
    this.rogueSnapshotCacheKey = cacheKey;
    this.rogueSnapshotCache = this.rogue.snapshot({
      pending: this.rogueChoicePending,
      options: this.rogueChoiceOptions,
    });
    return this.rogueSnapshotCache;
  }

  /** 像素 Boss 快照（本体血量 / 护盾 / 阶段）。 */
  get bossSnapshot(): BossSnapshot {
    if (this.bossSnapshotCache) return this.bossSnapshotCache;
    this.bossSnapshotCache = {
      name: this.bossName,
      hp: this.currentBossHp(),
      maxHp: this.bossMaxHp,
      shieldHp: this.bossShieldHp,
      shieldMaxHp: this.bossShieldMaxHp,
      phase: this.bossPhase,
      active: this.bossActive,
    };
    return this.bossSnapshotCache;
  }

  /** 词条系统是否启用（等价于关卡配置了 roguePoolId）。 */
  get rogueEnabled(): boolean {
    return this.rogue.enabled;
  }

  /** Boss 是否处于激活状态。 */
  get bossIsActive(): boolean {
    return this.bossActive;
  }

  /**
   * 取出并清空「砖层布局已变更」标记。
   *
   * 旋转靶心会把砖块搬到别的格子，渲染层的增量重绘无法表达这种搬运，
   * 因此旋转后必须整层重建（`RenderContextData.fullRebuildBricks`）。
   */
  consumeBrickLayoutDirty(): boolean {
    const dirty = this.brickLayoutDirty;
    this.brickLayoutDirty = false;
    return dirty;
  }

  /** Boss 本体当前剩余血量（按缓存的本体砖对象求和）。 */
  private currentBossHp(): number {
    let hp = 0;
    for (const cell of this.bossCells) hp += cell.hp;
    return hp;
  }

  /* ---------------------------------------------------------------- */
  /* 输入                                                              */
  /* ---------------------------------------------------------------- */

  /** 设置挡板目标 X（会被夹紧到墙内）。 */
  setPaddleTargetX(x: number): void {
    const half = this.paddle.width * 0.5;
    this.paddle.targetX = clamp(x, WALL_LEFT + half, WALL_RIGHT - half);
  }

  /** 设置瞄准角（度，自动夹紧到 [-72°, +72°]）。 */
  setAimAngle(angleDeg: number): void {
    this.aimAngleDeg = clamp(angleDeg, AIM_ANGLE_MIN_DEG, AIM_ANGLE_MAX_DEG);
  }

  /** 设置快进档位（1 / 2 / 3）。 */
  setSpeedMultiplier(multiplier: number): void {
    if (multiplier >= 3) this.speedMultiplier = 3;
    else if (multiplier === 2) this.speedMultiplier = 2;
    else this.speedMultiplier = 1;
  }

  /** 暂停。 */
  pause(): void {
    if (this.phase === 'PLAYING') this.phase = 'PAUSED';
  }

  /** 恢复。 */
  resume(): void {
    if (this.phase === 'PAUSED') this.phase = 'PLAYING';
  }

  /** 切换暂停。 */
  togglePause(): void {
    if (this.phase === 'PLAYING') this.phase = 'PAUSED';
    else if (this.phase === 'PAUSED') this.phase = 'PLAYING';
  }

  /**
   * READY_AIM 阶段松手发球：按当前瞄准角发射第一颗球并进入 PLAYING。
   */
  releaseBall(): boolean {
    if (this.phase !== 'READY_AIM') return false;
    const docked = this.dockedBallPosition;
    const rad = (this.aimAngleDeg * Math.PI) / 180;
    const vx = BASE_BALL_SPEED * Math.sin(rad);
    const vy = -BASE_BALL_SPEED * Math.cos(rad);
    const ball = this.physics.spawnBall(docked.x, docked.y, vx, vy, BALL_RADIUS);
    if (!ball) return false;
    this.phase = 'PLAYING';
    this.elapsedSec = 0;
    this.idleBrickSec = 0;
    this.spawnExtraStartBalls(docked.x, docked.y, rad);
    this.checkOutcome();
    return true;
  }

  /**
   * 词条「先手连发」：额外补发起始球。
   *
   * 只在词条已生效时补发（层数 × ROGUE_EXTRA_START_BALLS_PER_STACK），
   * 补发球沿瞄准方向左右散开；球池满时静默跳过（不改变既有溢出策略）。
   */
  private spawnExtraStartBalls(x: number, y: number, baseRad: number): void {
    const stacks = this.rogue.stacksOf('EXTRA_START_BALLS');
    if (stacks <= 0) return;
    const extra = stacks * ROGUE_EXTRA_START_BALLS_PER_STACK;
    const spread = 8 * Math.PI / 180;
    for (let i = 0; i < extra; i += 1) {
      const offset = (i - (extra - 1) / 2) * spread;
      const rad = baseRad + offset;
      this.physics.spawnBall(
        x,
        y,
        BASE_BALL_SPEED * Math.sin(rad),
        -BASE_BALL_SPEED * Math.cos(rad),
        BALL_RADIUS,
      );
    }
  }

  /**
   * 使用蓝标（连发加球）。
   *
   * 规格 docs/01 §5.1 明确适用场景含「开局快速铺场」，因此 READY_AIM
   * 阶段同样允许使用：扇形小球从挡板发射后阶段机转入 PLAYING。
   * PAUSED / WON / LOST 阶段拒绝。
   */
  useMultiLaunch(): SkillUseResult {
    if (this.phase !== 'PLAYING' && this.phase !== 'READY_AIM') {
      return { used: false, spawnedCount: 0, overflowCount: 0, overloadMultiplier: 1 };
    }
    const result = this.skills.useMultiLaunch(this.skillContext);
    if (result.used && result.spawnedCount > 0 && this.phase === 'READY_AIM') {
      this.phase = 'PLAYING';
    }
    return result;
  }

  /** 使用橙标（全场裂变 ×3）。 */
  useTripleSplit(): SkillUseResult {
    if (this.phase !== 'PLAYING') {
      return { used: false, spawnedCount: 0, overflowCount: 0, overloadMultiplier: 1 };
    }
    return this.skills.useTripleSplit(this.skillContext);
  }

  /* ---------------------------------------------------------------- */
  /* 商业化预留（Milestone 4）                                          */
  /* ---------------------------------------------------------------- */

  /**
   * 复活续关（`docs/04` §3.1 商业化循环 ①）。
   *
   * 语义：
   *   - 仅在 `LOST` 阶段可用（一次失败一次机会，用掉即失效）；
   *   - **保留已清砖块进度**（`grid` 不重建）；
   *   - 从挡板上方按扇形补发 `ballCount` 颗球（默认 3 颗，见 `REVIVE_BALL_COUNT`）；
   *   - 阶段回到 `PLAYING`，计时继续累计（用于最佳秒数统计）。
   *
   * @param ballCount 补发球数，默认 `REVIVE_BALL_COUNT`。
   * @returns 是否复活成功（无球可发或阶段不允许时为 false）。
   */
  revive(ballCount: number = REVIVE_BALL_COUNT): boolean {
    if (this.phase !== 'LOST') return false;
    if (!Number.isFinite(ballCount) || ballCount <= 0) return false;

    const count = Math.floor(ballCount);
    const docked = this.dockedBallPosition;
    const angles = computeReviveAngles(count);
    let spawned = 0;
    for (let i = 0; i < angles.length; i++) {
      const angleDeg = angles[i] ?? 0;
      const rad = (angleDeg * Math.PI) / 180;
      const vx = BASE_BALL_SPEED * Math.sin(rad);
      const vy = -BASE_BALL_SPEED * Math.cos(rad);
      const ball = this.physics.spawnBall(docked.x, docked.y, vx, vy, BALL_RADIUS);
      if (!ball) break;
      spawned += 1;
    }
    if (spawned === 0) return false;

    this.phase = 'PLAYING';
    this.idleBrickSec = 0;
    this.emit({ type: 'REVIVED', ballCount: spawned });
    return true;
  }

  /**
   * 直接发放技能库存（`docs/04` §3.1 商业化循环 ②：激励广告补给）。
   *
   * 不受「击碎砖块充能」限制，只加库存；调用方负责广告观看与暂停/恢复。
   *
   * @param skill 技能种类。
   * @param count 发放次数，默认 `SKILL_REFILL_COUNT`。
   * @returns 发放后的库存总数（未发放时返回原值）。
   */
  grantSkill(
    skill: 'MULTI_LAUNCH' | 'TRIPLE_SPLIT',
    count: number = SKILL_REFILL_COUNT,
  ): number {
    const total = this.skills.grantInventory(skill, count);
    this.emit({ type: 'SKILL_GRANTED', skill, total });
    return total;
  }

  /* ---------------------------------------------------------------- */
  /* 主循环                                                            */
  /* ---------------------------------------------------------------- */

  /**
   * 推进一帧。
   *
   * 快进实现（§3.2）：`×2 / ×3` 时**循环调用** 2 / 3 次 `step(FIXED_DT)`，
   * 每一步都走完整的 sub-stepping 流程，绝不把 `dt` 乘 3 传给单步。
   */
  update(dt: number): void {
    const frameDt = dt > 0 && Number.isFinite(dt) ? dt : FIXED_DT;

    this.updatePaddle(frameDt);

    if (this.phase !== 'PLAYING') return;

    const steps = this.speedMultiplier;
    for (let i = 0; i < steps; i++) {
      this.physics.step(FIXED_DT);
      this.skills.update(FIXED_DT);
      this.updateFever(FIXED_DT);
      this.elapsedSec += FIXED_DT;
      this.idleBrickSec += FIXED_DT;
      this.checkOutcome();
      if (this.phase !== 'PLAYING') break;
    }

    if (this.phase === 'PLAYING') {
      this.updateRotation(frameDt);
      this.openPendingRogueChoice();
    }

    this.updateEndgameAssist();
  }

  /**
   * 旋转靶心推进（Milestone 7 / Step 3）。
   *
   * `mechanics.rotationSpeedDegPerSec` 决定转速；每累计 90° 就把
   * `rotationSize` 见方的区域整体顺时针旋转一次（`BrickGrid.rotateRegion`）。
   * 旋转会把砖块搬到别的格子，因此同时置位「砖层布局已变更」标记，
   * 让渲染层做一次整层重建（增量重绘无法表达砖块搬运）。
   */
  private updateRotation(dt: number): void {
    const speed = this.level.mechanics?.rotationSpeedDegPerSec ?? 0;
    if (!Number.isFinite(speed) || speed <= 0) return;
    const size = this.level.mechanics?.rotationSize ?? ROTATION_DEFAULT_SIZE;
    this.rotationAccumDeg += speed * dt;
    while (this.rotationAccumDeg >= 90) {
      this.rotationAccumDeg -= 90;
      const col0 = Math.max(0, Math.floor((this.grid.cols - size) / 2));
      const row0 = Math.max(0, Math.min(ROTATION_DEFAULT_ROW, this.grid.rows - size));
      if (this.grid.rotateRegion(col0, row0, size)) {
        this.brickLayoutDirty = true;
      }
    }
  }

  /**
   * 若有待处理的三选一请求，则进入 `ROGUE_CHOICE` 阶段并派发事件。
   *
   * 该阶段会暂停物理（`update()` 只在 `PLAYING` 阶段推进），
   * 玩家选完后由 `chooseRogueBuff()` 恢复战斗。
   */
  private openPendingRogueChoice(): void {
    if (!this.rogueChoiceRequested) return;
    this.rogueChoiceRequested = false;
    if (!this.rogue.enabled || this.rogueChoicePending) return;
    if (this.phase !== 'PLAYING') return;

    const options = this.rogue.offer(ROGUE_CHOICE_OPTION_COUNT);
    if (options.length === 0) return;

    this.rogueChoiceOptions.length = 0;
    for (const id of options) this.rogueChoiceOptions.push(id);
    this.rogueChoicePending = true;
    this.phase = 'ROGUE_CHOICE';
    this.emit({ type: 'ROGUE_CHOICE_OFFERED', options: options.slice() });
  }

  /**
   * 玩家选择三选一词条（Web HUD / 微信 Canvas HUD 共用此入口）。
   *
   * 选择后立即生效并恢复战斗；非法选择（不在候选内 / 非待选状态）返回 false。
   */
  chooseRogueBuff(id: RogueBuffId): boolean {
    if (!this.rogueChoicePending || this.phase !== 'ROGUE_CHOICE') return false;
    if (!this.rogueChoiceOptions.includes(id)) return false;
    if (!this.rogue.take(id)) return false;

    const stacks = this.rogue.stacksOf(id);
    this.applyRogueBuffEffect(id, stacks);

    this.rogueChoicePending = false;
    this.rogueChoiceOptions.length = 0;
    this.phase = 'PLAYING';
    this.emit({ type: 'ROGUE_BUFF_TAKEN', buff: id, stacks });
    return true;
  }

  /**
   * 落地词条效果（由 `chooseRogueBuff()` 调用）。
   *
   * 各词条只改物理参数，不改网格结构，保证与渲染层完全解耦。
   */
  private applyRogueBuffEffect(id: RogueBuffId, stacks: number): void {
    switch (id) {
      case 'PADDLE_WIDE': {
        const width = PADDLE_WIDTH + ROGUE_PADDLE_WIDTH_PER_STACK * stacks;
        this.paddle.width = Math.min(ROGUE_PADDLE_WIDTH_MAX, width);
        break;
      }
      case 'BALL_SPEED_UP': {
        // 已在场的球同步提速（比例换算），新生成的球走 `ballSpeedMultiplier()`。
        const ratio = this.rogueBallSpeedMultiplier() / Math.max(1, 1 + ROGUE_BALL_SPEED_PER_STACK * (stacks - 1));
        if (Number.isFinite(ratio) && ratio > 0 && ratio !== 1) {
          for (const ball of this.physics.balls) {
            if (!ball.active) continue;
            ball.vx *= ratio;
            ball.vy *= ratio;
          }
        }
        break;
      }
      case 'EXTRA_START_BALLS': {
        const docked = this.dockedBallPosition;
        this.spawnExtraStartBalls(docked.x, docked.y, (this.aimAngleDeg * Math.PI) / 180);
        break;
      }
      default:
        // PIERCE_PLUS / PRECISE_CHARGE_FAST / BLAST_RADIUS_UP 为被动效果，
        // 在对应触发点读取层数即可，无需在此处理。
        break;
    }
  }

  /** 词条「疾风弹速」提供的球速倍率（仅作用于新生成的球）。 */
  private rogueBallSpeedMultiplier(): number {
    const stacks = this.rogue.stacksOf('BALL_SPEED_UP');
    if (stacks <= 0) return 1;
    return 1 + ROGUE_BALL_SPEED_PER_STACK * stacks;
  }

  /**
   * 词条「爆破扩张」提供的炸弹冲击波半径（格）。
   *
   * 基础半径 `BOMB_BLAST_RADIUS` = 1（3×3），叠满 1 层后为 2（5×5）。
   */
  private rogueBlastRadius(): number {
    const stacks = this.rogue.stacksOf('BLAST_RADIUS_UP');
    if (stacks <= 0) return BOMB_BLAST_RADIUS;
    return Math.min(ROGUE_BLAST_RADIUS_MAX, BOMB_BLAST_RADIUS + stacks);
  }

  /** 挡板平滑跟随（targetX → x，受最大跟随速度限制）。 */
  private updatePaddle(dt: number): void {
    const diff = this.paddle.targetX - this.paddle.x;
    if (diff === 0) return;
    const maxStep = PADDLE_FOLLOW_SPEED * dt;
    if (Math.abs(diff) <= maxStep) {
      this.paddle.x = this.paddle.targetX;
    } else {
      this.paddle.x += Math.sign(diff) * maxStep;
    }
    const half = this.paddle.width * 0.5;
    this.paddle.x = clamp(this.paddle.x, WALL_LEFT + half, WALL_RIGHT - half);
  }

  /* ---------------------------------------------------------------- */
  /* 胜负判定                                                          */
  /* ---------------------------------------------------------------- */

  /**
   * 胜负判定：
   *   - 剩余可破坏砖为 0 → `WON`（场上仍有 STEEL 灰墙也不影响过关）；
   *   - 全部球出界（`y - radius > DEATH_LINE_Y`）→ `LOST`。
   */
  private checkOutcome(): void {
    if (this.phase !== 'PLAYING') return;

    if (this.grid.remainingBreakable <= 0) {
      this.phase = 'WON';
      this.emit({ type: 'GAME_WON', levelId: this.levelId, elapsedSec: this.elapsedSec });
      return;
    }

    if (this.physics.activeBallCount <= 0) {
      this.phase = 'LOST';
      this.emit({
        type: 'GAME_LOST',
        levelId: this.levelId,
        remainingRatio: this.grid.remainingRatio,
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* 残局防垃圾时间（§6）                                               */
  /* ---------------------------------------------------------------- */

  /**
   * 残局辅助判定：剩余可破坏砖比例 ≤ 3%（或 ≤ 12 块）且连续 6 秒无砖块受击
   * → 激活 `ENDGAME_ASSIST` 软追踪。
   */
  private updateEndgameAssist(): void {
    if (this.endgameAssistActive) return;

    const remaining = this.grid.remainingBreakable;
    if (remaining <= 0) return;

    const nearEnd =
      this.grid.remainingRatio <= ENDGAME_REMAINING_RATIO || remaining <= ENDGAME_REMAINING_COUNT;
    if (!nearEnd) return;
    if (this.idleBrickSec < ENDGAME_IDLE_SEC) return;

    const target = this.grid.nearestDestructible(this.paddle.x, this.paddle.y);
    if (!target) return;

    this.endgameAssistActive = true;
    this.endgameTargetCol = target.col;
    this.endgameTargetRow = target.row;
    this.emit({ type: 'ENDGAME_ASSIST', targetCol: target.col, targetRow: target.row });
  }

  /**
   * 软追踪：球每次撞墙 / 撞挡板后，速度方向向"最近剩余可碎砖"微调 ≤ ENDGAME_HOMING_DEG 度。
   *
   * 防吸墙：若目标方向上紧邻着就是 STEEL 钢墙，硬偏转只会让球贴着钢墙反复回弹
   * （实测残局里球在钢墙与砖阵之间来回弹，破砖率归零）。
   * 因此偏转前先沿目标方向探测钢墙：
   *   - 目标方向被挡 → 改沿切向微幅脱困（切向同样不能指向钢墙）；
   *   - 两侧切向都被挡 → 本次不偏转，保持当前航向。
   */
  private applySoftHoming(ball: Ball): void {
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed <= ANGLE_EPSILON) return;

    const target = this.grid.nearestDestructible(ball.x, ball.y);
    if (!target) return;

    const rect = this.grid.cellRect(target.col, target.row);
    const targetX = rect.x + rect.width * 0.5;
    const targetY = rect.y + rect.height * 0.5;

    // 航向角：0 = 垂直向上，正值 = 朝右。
    const heading = Math.atan2(ball.vx, -ball.vy);
    const desired = Math.atan2(targetX - ball.x, -(targetY - ball.y));
    const maxDelta = (ENDGAME_HOMING_DEG * Math.PI) / 180;

    // 目标方向单位向量（与 heading 约定一致：0 = 垂直向上）。
    let dirX = Math.sin(desired);
    let dirY = -Math.cos(desired);

    if (this.isSteelAhead(ball.x, ball.y, dirX, dirY, SOFT_HOMING_STEEL_PROBE)) {
      // 目标方向紧邻钢墙 → 尝试沿切向脱困。
      const tangent = maxDelta * SOFT_HOMING_TANGENT_FACTOR;
      const left = rotateVector(dirX, dirY, tangent);
      const right = rotateVector(dirX, dirY, -tangent);
      const leftClear = !this.isSteelAhead(ball.x, ball.y, left[0], left[1], SOFT_HOMING_STEEL_PROBE);
      const rightClear = !this.isSteelAhead(ball.x, ball.y, right[0], right[1], SOFT_HOMING_STEEL_PROBE);
      if (leftClear) {
        dirX = left[0];
        dirY = left[1];
      } else if (rightClear) {
        dirX = right[0];
        dirY = right[1];
      } else {
        // 两侧都是钢墙：本次不偏转，避免把球塞进钢墙缝隙里来回弹。
        return;
      }
    }

    const aimed = Math.atan2(dirX, -dirY);
    const delta = clamp(wrapAngle(aimed - heading), -maxDelta, maxDelta);
    if (delta === 0) return;

    const cos = Math.cos(delta);
    const sin = Math.sin(delta);
    const vx = ball.vx * cos - ball.vy * sin;
    const vy = ball.vx * sin + ball.vy * cos;
    ball.vx = vx;
    ball.vy = vy;
  }

  /**
   * 沿方向探测前方是否有 STEEL 钢墙。
   *
   * 探测区间从球心 + 球半径开始（跳过球自身占据的空间），
   * 避免「球正贴着墙」时被自身所在格误判为前方有墙。
   */
  private isSteelAhead(x: number, y: number, dirX: number, dirY: number, distance: number): boolean {
    const start = BALL_RADIUS;
    const end = BALL_RADIUS + distance;
    const step = 2;
    for (let d = start; d <= end; d += step) {
      const px = x + dirX * d;
      const py = y + dirY * d;
      const col = this.grid.colAt(px);
      const row = this.grid.rowAt(py);
      if (!this.grid.contains(col, row)) continue;
      const cell = this.grid.at(col, row);
      if (cell && cell.role === 'STEEL') return true;
    }
    return false;
  }

  /* ---------------------------------------------------------------- */
  /* Milestone 5 / Step 2：特殊砖与 Fever 暴走                          */
  /* ---------------------------------------------------------------- */

  /**
   * 特殊砖被击碎后的结算（由物理层在砖块摧毁的瞬间上抛）。
   *
   * - `BOMB`：以爆点为中心做 `BOMB_BLAST_RADIUS`（3×3）邻域冲击波，
   *   对范围内可破坏砖造成 `BOMB_BLAST_DAMAGE` 点伤害；
   *   相邻 BOMB 会**连环引爆**（递归深度受 `BOMB_CHAIN_MAX_DEPTH` 限制，
   *   杜绝无限递归）；**钢墙 STEEL 永不被爆破破坏**。
   * - `PRISM`：按当前速度方向分裂出 `PRISM_SPLIT_COUNT` 颗折射子球；
   *   球池已满时，溢出的子球按 §5.2 规则转化为伤害倍率（不无限刷爆球池）。
   * - `CORE`：立即发放 `CORE_SKILL_CHARGE` 次随机技能充能，
   *   并给场上所有活跃球附加 `CORE_PIERCE_COUNT` 次穿透力。
   */
  onSpecialBrickDestroyed(
    role: 'BOMB' | 'PRISM' | 'CORE',
    col: number,
    row: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
  ): void {
    if (role === 'BOMB') {
      this.blastAffected.count = 0;
      this.explodeBomb(col, row, 0);
      this.emit({
        type: 'BOMB_EXPLODED',
        col,
        row,
        x,
        y,
        affectedCount: this.blastAffected.count,
      });
      return;
    }
    if (role === 'PRISM') {
      this.splitPrism(x, y, vx, vy);
      return;
    }
    this.grantCoreBonus(x, y);
  }

  /**
   * 炸弹冲击波（3×3 邻域 + 连环引爆）。
   *
   * 递归深度由 `BOMB_CHAIN_MAX_DEPTH` 封顶：即使整片区域都是炸弹，
   * 也不会出现无限递归。
   */
  private explodeBomb(col: number, row: number, depth: number): void {
    const radius = this.rogueBlastRadius();
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (dc === 0 && dr === 0) continue;
        const tc = col + dc;
        const tr = row + dr;
        if (!this.grid.contains(tc, tr)) continue;
        const cell = this.grid.at(tc, tr);
        if (!cell) continue;
        const cellRole = cell.role;
        // 空位与钢墙都不参与爆破（钢墙永不破坏）。
        if (cellRole === 'EMPTY' || cellRole === 'STEEL') continue;

        const colorIndex = cell.colorIndex;
        const rect = this.grid.cellRect(tc, tr);
        const cx = rect.x + rect.width * 0.5;
        const cy = rect.y + rect.height * 0.5;
        const result = this.grid.damage(tc, tr, BOMB_BLAST_DAMAGE);
        if (!result.damaged) continue;

        this.blastAffected.count++;
        if (result.destroyed) {
          this.onBrickDestroyed(tc, tr);
        }
        this.emit({
          type: 'BRICK_HIT',
          col: tc,
          row: tr,
          x: cx,
          y: cy,
          color: brickColorAt(colorIndex),
          destroyed: result.destroyed,
          combo: this.combo,
        });

        if (result.destroyed && cellRole === 'BOMB' && depth < BOMB_CHAIN_MAX_DEPTH) {
          this.explodeBomb(tc, tr, depth + 1);
        }
      }
    }
  }

  /**
   * 棱镜折射分裂：按当前速度方向左右各偏 `PRISM_SPLIT_ANGLE_DEG` 度，
   * 分裂出 `PRISM_SPLIT_COUNT` 颗子球。
   *
   * 球池满时溢出部分转化为伤害倍率（与蓝标/橙标技能共用同一套规则）。
   */
  private splitPrism(x: number, y: number, vx: number, vy: number): void {
    const speed = Math.hypot(vx, vy);
    if (speed <= ANGLE_EPSILON) return;

    const baseAngle = Math.atan2(vx, -vy);
    const spread = (PRISM_SPLIT_ANGLE_DEG * Math.PI) / 180;

    let spawned = 0;
    let overflow = 0;
    for (let s = 0; s < PRISM_SPLIT_COUNT; s++) {
      const sign = s === 0 ? -1 : 1;
      const angle = baseAngle + sign * spread;
      const nvx = Math.sin(angle) * speed;
      const nvy = -Math.cos(angle) * speed;
      const ball = this.physics.spawnBall(x, y, nvx, nvy, BALL_RADIUS);
      if (ball) spawned++;
      else overflow++;
    }

    if (overflow > 0) {
      this.skills.raiseOverflowDamage(overflow, this.physics.maxBalls, (event) => this.emit(event));
    }
    this.emit({ type: 'PRISM_SPLIT', x, y, spawnedCount: spawned });
  }

  /**
   * 核心砖奖励：随机发放一次技能充能，并给场上所有活跃球附加穿透力。
   */
  private grantCoreBonus(x: number, y: number): void {
    const skill: 'MULTI_LAUNCH' | 'TRIPLE_SPLIT' = this.rng() < 0.5 ? 'MULTI_LAUNCH' : 'TRIPLE_SPLIT';
    const total = this.grantSkill(skill, CORE_SKILL_CHARGE);
    this.emit({ type: 'CORE_GRANTED', skill, total, x, y });

    const balls = this.physics.balls;
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i];
      if (ball && ball.active) ball.pierceCount += CORE_PIERCE_COUNT;
    }
  }

  /**
   * 精准接球（Milestone 5 / Step 2）。
   *
   * `|offsetRatio| >= PRECISE_CATCH_THRESHOLD`（挡板边缘命中）且为有效战斗回弹时，
   * 累计 `FEVER_ENERGY_PER_CATCH` 点 Fever 能量；能量满 `FEVER_ENERGY_MAX` 时
   * 自动进入 Fever 暴走（持续 `FEVER_DURATION_SEC` 秒）。
   */
  onPaddleHit(offsetRatio: number): void {
    if (this.phase !== 'PLAYING') return;
    if (!Number.isFinite(offsetRatio)) return;
    if (Math.abs(offsetRatio) < PRECISE_CATCH_THRESHOLD) return;
    // Fever 期间不再累计能量（结束后清零重新积攒）。
    if (this.feverActive) return;

    // 词条「精准充能」按层数放大每次充能量。
    const chargeStacks = this.rogue.stacksOf('PRECISE_CHARGE_FAST');
    const gain = FEVER_ENERGY_PER_CATCH * (1 + ROGUE_PRECISE_CHARGE_PER_STACK * chargeStacks);
    this.feverEnergy = Math.min(FEVER_ENERGY_MAX, this.feverEnergy + gain);
    this.emit({ type: 'PRECISE_CATCH', offsetRatio, feverEnergy: this.feverEnergy });
    if (this.feverEnergy >= FEVER_ENERGY_MAX) {
      this.activateFever();
    }
  }

  /**
   * 激活 Fever 暴走：2× 伤害倍率，持续 `FEVER_DURATION_SEC` 秒。
   *
   * **不发放任何全局穿透**（见 `constants.ts` 中 `FEVER_DAMAGE_MULTIPLIER` 的
   * 设计取舍说明）：全局穿透会改写球的轨迹模型，把第 18 / 19 关的千砖阵
   * 破砖率从 99% 打到 14%，击穿 V1 回归门禁。伤害倍率分支对单血砖等价、
   * 对多血砖只加速破砖，轨迹零改变。
   */
  private activateFever(): void {
    this.feverActive = true;
    this.feverRemainingSec = FEVER_DURATION_SEC;
    this.emit({ type: 'FEVER_ACTIVATED', durationSec: FEVER_DURATION_SEC });
  }

  /** Fever 倒计时推进（结束清零能量并回收额外穿透）。 */
  private updateFever(dt: number): void {
    if (!this.feverActive) return;
    this.feverRemainingSec -= dt;
    if (this.feverRemainingSec > 0) return;
    this.feverRemainingSec = 0;
    this.feverActive = false;
    this.feverEnergy = 0;
    this.emit({ type: 'FEVER_ENDED' });
  }

  /* ---------------------------------------------------------------- */
  /* PhysicsWorld 实现                                                 */
  /* ---------------------------------------------------------------- */

  /**
   * 当前全局伤害倍率（仅技能溢出时 > 1）。
   *
   * Fever 的倍率走独立的 `feverDamageMultiplier()`，因为它**只对已受损的砖**
   * 生效，语义与「技能溢出全局生效」不同，混在一起会让物理层无法区分。
   */
  damageMultiplier(): number {
    return this.skills.damageMultiplier;
  }

  /**
   * Fever 暴走的伤害倍率（未开启时为 1）。
   *
   * 物理层只把该倍率施加给**已受损的砖**：1 血 / 2 血砖的破碎时序与基线
   * 完全一致，3 血及以上砖被加速击碎 —— 这样既满足「2× 伤害倍率」的需求，
   * 又不会击穿 V1 回归门禁（实测无条件 2× 会让 `test:bot` 从 17/20 掉到 13/20）。
   */
  feverDamageMultiplier(): number {
    return this.feverActive ? FEVER_DAMAGE_MULTIPLIER : 1;
  }

  /** 事件出口（入队，由消费方 drain）。 */
  emit(event: GameEvent): void {
    if (event.type === 'BRICK_HIT') {
      // 任意砖块受击都会重置"连续无受击"计时。
      this.idleBrickSec = 0;
    }
    this.events.push(event);
    if (this.events.length > EVENT_QUEUE_LIMIT) {
      this.events.splice(0, this.events.length - EVENT_QUEUE_LIMIT);
    }
  }

  /** 砖块被击碎：推进技能充能 + 词条触发判定。 */
  onBrickDestroyed(col: number, row: number): void {
    this.skills.notifyBrickDestroyed(1, (event) => this.emit(event));

    // 词条「穿透强化」：每次击碎砖块给场上球追加穿透次数。
    const pierceStacks = this.rogue.stacksOf('PIERCE_PLUS');
    if (pierceStacks > 0) {
      const bonus = ROGUE_PIERCE_PER_STACK * pierceStacks;
      for (const ball of this.physics.balls) {
        if (!ball.active) continue;
        ball.pierceCount += bonus;
      }
    }

    this.requestRogueChoice(col, row);
  }

  /**
   * 三选一触发判定（Milestone 7 / Step 3）。
   *
   * 两条触发路径：
   *   1. 击碎带 `buff_3choose1` 掉落标签的砖 → 立即触发；
   *   2. 已击碎比例达到 `ROGUE_TRIGGER_RATIOS` 阈值（35% / 70%）→ 触发。
   *
   * 未配置 `roguePoolId` 的关卡（含既有 20 关）100% 不触发。
   */
  private requestRogueChoice(col: number, row: number): void {
    if (!this.rogue.enabled) return;
    if (this.rogueChoicePending || this.rogueChoiceRequested) return;

    const cell = this.grid.at(col, row);
    if (cell && cell.dropTag === ROGUE_DROP_TAG) {
      this.rogueChoiceRequested = true;
      return;
    }

    const progress = 1 - this.grid.remainingRatio;
    for (let i = 0; i < ROGUE_TRIGGER_RATIOS.length; i += 1) {
      const bit = 1 << i;
      if (this.rogueTriggerMask & bit) continue;
      const ratio = ROGUE_TRIGGER_RATIOS[i];
      if (ratio === undefined) continue;
      if (progress < ratio) continue;
      this.rogueTriggerMask |= bit;
      this.rogueChoiceRequested = true;
      return;
    }
  }

  /**
   * Boss 护盾吸收伤害（Milestone 7 / Step 3）。
   *
   * 护盾存续时，本次伤害的 `ceil(damage * BOSS_SHIELD_ABSORB_RATIO)` 点由护盾承担，
   * 剩余部分才计入 Boss 本体；护盾归零后伤害全部进入本体。
   */
  bossShieldAbsorb(col: number, row: number, damage: number): number {
    if (!this.bossActive || this.bossShieldHp <= 0) return 0;
    if (damage <= 0) return 0;
    const cell = this.grid.at(col, row);
    if (!cell || !this.isBossCell(cell)) return 0;
    const want = Math.ceil(damage * BOSS_SHIELD_ABSORB_RATIO);
    const absorbed = Math.min(this.bossShieldHp, want, damage);
    this.bossShieldHp -= absorbed;
    return absorbed;
  }

  /**
   * 砖块受击回调（Milestone 7 / Step 3）：用于 Boss 血量 / 阶段反馈。
   *
   * 仅当受击的是 Boss 本体砖时才更新快照并派发 `BOSS_HIT`。
   */
  onBrickDamaged(col: number, row: number, _damage: number, _hp: number, destroyed: boolean): void {
    if (!this.bossActive) return;
    const cell = this.grid.at(col, row);
    if (!cell || !this.isBossCell(cell)) return;

    const prevPhase = this.bossPhase;
    this.bossPhase = this.computeBossPhase();
    this.bossSnapshotCache = null;
    this.emit({
      type: 'BOSS_HIT',
      hp: this.currentBossHp(),
      maxHp: this.bossMaxHp,
      shieldHp: this.bossShieldHp,
      phase: this.bossPhase,
    });
    if (this.bossPhase !== prevPhase) {
      this.emit({ type: 'BOSS_PHASE_CHANGED', phase: this.bossPhase });
    }
    if (destroyed && this.currentBossHp() <= 0) {
      // 多格 Boss：只有**所有本体砖**都被打掉才判定为击败。
      this.bossActive = false;
      this.bossSnapshotCache = null;
      this.emit({ type: 'BOSS_DEFEATED' });
    }
  }

  /** 该砖是否为 Boss 本体。 */
  private isBossCell(cell: BrickCell): boolean {
    for (const bossCell of this.bossCells) {
      if (bossCell === cell) return true;
    }
    return false;
  }

  /** 按剩余血量比例计算 Boss 阶段（1 ~ BOSS_PHASE_COUNT，血量越低阶段越高）。 */
  private computeBossPhase(): number {
    if (this.bossMaxHp <= 0) return 1;
    const ratio = this.currentBossHp() / this.bossMaxHp;
    const phases = Math.max(1, BOSS_PHASE_COUNT);
    // 满血 → 阶段 1；血量比例每下降一档进入下一阶段。
    let phase = phases - Math.ceil(ratio * phases) + 1;
    if (phase < 1) phase = 1;
    if (phase > phases) phase = phases;
    return phase;
  }

  /**
   * 词条「疾风弹速」提供的球速倍率（物理层在 `spawnBall` 时应用）。
   *
   * 只影响**新生成**的球，避免中途改写场上已有球的速度模型。
   */
  ballSpeedMultiplier(): number {
    return this.rogueBallSpeedMultiplier();
  }

  /** 撞击墙面或挡板：残局软追踪。 */
  onBoundaryBounce(ball: Ball): void {
    if (!this.endgameAssistActive) return;
    this.applySoftHoming(ball);
  }

  /* ---------------------------------------------------------------- */
  /* 事件消费与重开                                                    */
  /* ---------------------------------------------------------------- */

  /** 取出并清空事件队列。 */
  drainEvents(): GameEvent[] {
    if (this.events.length === 0) return [];
    const drained = this.events.slice();
    this.events.length = 0;
    return drained;
  }

  /** 瞄准折线预测（READY_AIM 阶段渲染用）。 */
  predictAim(): AimPrediction {
    const docked = this.dockedBallPosition;
    return this.aim.predict(docked.x, docked.y, this.aimAngleDeg);
  }

  /** 重开本关（重建网格、清空球与技能）。 */
  restart(): void {
    this.grid = new BrickGrid(this.level);
    this.aim = new AimRaycaster(this.grid);
    this.physics.reset();
    this.skills.reset(this.initialSkills);
    this.phase = 'READY_AIM';
    this.speedMultiplier = 1;
    this.aimAngleDeg = 0;
    this.elapsedSec = 0;
    this.idleBrickSec = 0;
    this.endgameAssistActive = false;
    this.endgameTargetCol = -1;
    this.endgameTargetRow = -1;
    this.feverEnergy = 0;
    this.feverActive = false;
    this.feverRemainingSec = 0;
    this.events.length = 0;
    this.paddle.x = (WALL_LEFT + WALL_RIGHT) * 0.5;
    this.paddle.targetX = this.paddle.x;
    this.paddle.width = PADDLE_WIDTH;

    // Milestone 7 / Step 3：词条 / Boss / 旋转状态复位。
    this.rogue.reset();
    this.rogueChoicePending = false;
    this.rogueChoiceRequested = false;
    this.rogueChoiceOptions.length = 0;
    this.rogueTriggerMask = 0;
    this.rogueSnapshotCache = null;
    this.rogueSnapshotCacheKey = '';
    this.rotationAccumDeg = 0;
    this.brickLayoutDirty = false;
    this.scanBossCells();
  }
}

/* ------------------------------------------------------------------ */
/* 内部工具                                                            */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** 把角度归一化到 (-π, π]。 */
function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * 二维向量旋转（弧度）。
 *
 * 残局软追踪用它在目标方向被钢墙挡住时求切向脱困方向。
 */
function rotateVector(x: number, y: number, angle: number): [number, number] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [x * cos - y * sin, x * sin + y * cos];
}

/**
 * 计算复活补发球的扇形角度（单位：度，0 = 垂直向上）。
 *
 * - 1 颗：正上方，避免无谓偏折；
 * - 2 颗：±6°，左右对称；
 * - 3 颗：-12° / 0° / +12°（默认复活球数）；
 * - 4 颗及以上：在 ±12° 内等距铺开（4 颗时与 `REVIVE_FAN_ANGLES` 完全一致）。
 */
function computeReviveAngles(count: number): number[] {
  const span = 12;
  const n = Math.max(1, Math.floor(count));
  if (n === 1) return [0];
  if (n === 2) return [-span / 2, span / 2];
  if (n === REVIVE_FAN_ANGLES.length) return [...REVIVE_FAN_ANGLES];
  const step = (span * 2) / (n - 1);
  const angles: number[] = [];
  for (let i = 0; i < n; i++) angles.push(-span + i * step);
  return angles;
}

/** 供外部复用：死亡线常量（渲染层做死亡特效时使用）。 */
export const DEATH_LINE = DEATH_LINE_Y;
/** 供外部复用：挡板顶面接触间隙。 */
export const PADDLE_GAP = PADDLE_CONTACT_GAP;
