/**
 * 《碎砖大裂变》(Brick Fission) — 拟人自动游玩驾驶（Web 端演示 / 录制用）
 *
 * 目标：让 AI 打出来的画面**像真人用手机在玩**，而不是像机器在跑回归。
 *
 * 与 `scripts/test-levels-playthrough.ts` 里那套「机器味」打法的区别：
 *   - 机器：提前算出落点 → 挡板一步到位、零延迟、零误差；
 *   - 拟人（本模块）：感知有延迟、手有惯性与过冲、判断有误差、
 *     发球前会来回试角度、偶尔漏接、按按钮时手指真的会移过去点一下。
 *
 * 输出不是「挡板该在哪」，而是**手指在哪、按没按**——由外壳按真实输入路径
 * 换算成位移与瞄准角，因此画面上的触摸点与挡板轨迹是自洽的。
 *
 * 纯 TypeScript：只用引擎公开 API 与 `BotBrain` 的纯函数，不碰 DOM / Canvas。
 * 全部随机量走可复现的 mulberry32，同一 seed 的两局手部轨迹完全一致。
 */

import {
  PADDLE_FOLLOW_SPEED,
  PADDLE_MAX_DEFLECT_DEG,
  PADDLE_Y,
  WORLD_WIDTH,
} from '../core/constants.js';
import type { GameEngine } from '../core/GameEngine.js';
import {
  choosePaddleTarget,
  findBreachTarget,
  findDeepestTarget,
  findDenseTarget,
  findGapTarget,
  findOnsightTarget,
  findReachableTarget,
  findReflectTarget,
  findSlantedTarget,
} from './BotBrain.js';
import type { BotStrategy, TargetBrick } from './BotBrain.js';

/** 技能按钮在逻辑画布上的位置（由外壳按 DOM 实测位置换算后注入）。 */
export interface SkillAnchors {
  multi: { x: number; y: number };
  triple: { x: number; y: number };
}

/** 驾驶参数。 */
export interface PilotOptions {
  /** 随机种子（同 seed 手部轨迹完全可复现）。 */
  seed: number;
  /**
   * 人手化强度 0~1：
   *   0 = 接近机器（几乎不抖、不迟疑）；
   *   1 = 明显的手抖、迟疑与失误。
   */
  human: number;
  /** 是否允许点技能键。 */
  useSkills: boolean;
  /** 技能按钮位置（不传则不点技能）。 */
  anchors?: SkillAnchors;
  /** 目标选取打法（默认 'widest'；建议按关卡取 `builtinLevelStrategies` 的推荐值）。 */
  strategy?: BotStrategy;
  /** 接球 vs 瞄准的权重（默认 1.2）。 */
  aimWeight?: number;
  /** 场上球数低于该值就补球（默认 8；越大清得越快，也越考验接球）。 */
  minGroupBalls?: number;
}

/** 一帧的手指状态与动作请求。 */
export interface PilotFrame {
  /** 手指逻辑坐标（720×1280 画布）。 */
  x: number;
  y: number;
  /** 手指是否按在屏幕上（false = 抬起，用于触摸点显示）。 */
  down: boolean;
  /** 本帧请求的动作。 */
  action: 'none' | 'release' | 'tap-multi' | 'tap-triple';
}

/** 感知延迟缓冲长度（帧）：0.55s 足够覆盖最慢的「迟疑」档。 */
const DELAY_SLOTS = 36;
/** 瞄准时手指到待发球的距离（逻辑像素）。 */
const AIM_FINGER_RADIUS = 236;
/** 手指相对挡板中心的习惯性偏移（真人不会正好按在挡板中心）。 */
const FINGER_OFFSET_X = 16;
/** 手指在挡板下方多少像素处滑动。 */
const FINGER_BELOW_PADDLE = 62;
/** 进入瞄准时手指滑到瞄准射线上的时间（秒）。 */
const AIM_BLEND_SEC = 0.2;
/** 目标砖重选间隔（帧）。 */
const RETARGET_FRAMES = 20;
/** 两次点技能之间的最短间隔（秒）。 */
const TAP_COOLDOWN_SEC = 2.4;
/** 手指移到技能键上要多久（秒）。 */
const TAP_TRAVEL_SEC = 0.28;
/** 点技能时手指的最大移动速度（px/s）。 */
const TAP_MAX_SPEED = 1500;
/** 按住技能键多久（秒）。 */
const TAP_HOLD_SEC = 0.1;
/** 球数达到该值就不再补球（画面太乱、也接不住）。 */
const TAP_MAX_BALLS = 32;
/** 有球即将落到挡板（剩余时间小于该值）时不点技能。 */
const TAP_UNSAFE_SEC = 0.9;

/** mulberry32：确定性伪随机（与关卡生成器同一实现）。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * 拟人驾驶：一个「手 + 眼睛 + 一点犹豫」组成的自动玩家。
 *
 * 用法：每帧在 `engine.update()` **之前**调用 {@link update}，
 * 把返回的手指位移交给外壳的输入路径（相对位移控板 / 瞄准角 / 松手发球）。
 */
export class HumanPilot {
  private readonly rng: () => number;
  private readonly human: number;
  private readonly useSkills: boolean;
  private readonly strategy: BotStrategy;
  private readonly aimWeight: number;
  private readonly minGroupBalls: number;
  private anchors: SkillAnchors | null;

  /* —— 手：弹簧阻尼模型（欠阻尼 → 有过冲与回修） —— */
  private fingerX = WORLD_WIDTH / 2;
  private fingerY = PADDLE_Y + FINGER_BELOW_PADDLE;
  private fingerVx = 0;
  /** 感知噪声（Ornstein-Uhlenbeck 过程：慢漂移而非每帧乱跳）。 */
  private noise = 0;

  /* —— 眼：感知延迟缓冲 —— */
  private readonly delayRing = new Float32Array(DELAY_SLOTS);
  private delayCursor = 0;
  private delayFrames = 10;

  /* —— 目标砖 —— */
  private target: TargetBrick | null = null;
  private retargetIn = 0;

  /* —— 瞄准阶段 —— */
  private aimActive = false;
  private aimAngle = 0;
  private aimVel = 0;
  private aimStep = 0;
  private aimStepTimer = 0;
  private aimSettle = 0;
  private aimHold = 0.2;
  /** 进入瞄准时手指从「上一处位置」滑到瞄准射线的过渡进度（0~1）。 */
  private aimBlend = 1;
  private readonly aimFromX = new Float32Array(1);
  private readonly aimFromY = new Float32Array(1);
  private readonly aimWaypoints = new Float32Array(3);

  /* —— 点技能 —— */
  private tapKind: 'multi' | 'triple' | null = null;
  private tapTime = 0;
  private tapFired = false;
  private tapCooldown = 1.6;

  private time = 0;
  /** 上一帧输出的手指位置（用于全局限速：任何模式下手指都不会瞬移）。 */
  private outX = WORLD_WIDTH / 2;
  private outY = PADDLE_Y + FINGER_BELOW_PADDLE;

  constructor(options: PilotOptions) {
    this.rng = mulberry32(options.seed);
    this.human = clamp(options.human, 0, 1);
    this.useSkills = options.useSkills;
    this.strategy = options.strategy ?? 'widest';
    this.aimWeight = options.aimWeight ?? 1.2;
    this.minGroupBalls = clamp(Math.round(options.minGroupBalls ?? 8), 1, 32);
    this.anchors = options.anchors ?? null;
    this.delayRing.fill(WORLD_WIDTH / 2);
    this.delayFrames = this.reactionFrames();
  }

  /** 注入 / 更新技能按钮位置（布局变化时调用）。 */
  setSkillAnchors(anchors: SkillAnchors | null): void {
    this.anchors = anchors;
  }

  /** 换关 / 重开后复位（手指回到中间，感知缓冲清空）。 */
  reset(): void {
    this.fingerX = WORLD_WIDTH / 2;
    this.fingerVx = 0;
    this.noise = 0;
    this.delayRing.fill(this.fingerX);
    this.target = null;
    this.retargetIn = 0;
    this.aimActive = false;
    this.tapKind = null;
    this.tapCooldown = 1.6;
  }

  /**
   * 推进一帧，返回手指位置与动作请求。
   *
   * @param engine 引擎（只读它的公开快照与网格）。
   * @param dt 本帧时长（秒）。
   */
  update(engine: GameEngine, dt: number): PilotFrame {
    this.time += dt;
    const phase = engine.currentPhase;
    const frame =
      phase === 'READY_AIM'
        ? this.updateAim(engine, dt)
        : phase === 'PLAYING'
          ? this.updatePlay(engine, dt)
          : this.idleFrame();
    return this.limitFingerSpeed(frame, dt);
  }

  /** 非对局阶段：手指抬起停在原地。 */
  private idleFrame(): PilotFrame {
    this.aimActive = false;
    this.tapKind = null;
    return { x: this.outX, y: this.outY, down: false, action: 'none' };
  }

  /**
   * 全局限速：手指在屏幕上移动的速度有上限。
   *
   * 真人手指划过 720 宽的屏幕大约需要 0.6s 以上（≈1200px/s），
   * 超过这个速度的位移在视频里就是「瞬移」，一眼假。
   */
  private limitFingerSpeed(frame: PilotFrame, dt: number): PilotFrame {
    const maxStep = (1700 - 450 * this.human) * dt;
    const dx = frame.x - this.outX;
    const dy = frame.y - this.outY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxStep && dist > 0) {
      const k = maxStep / dist;
      frame.x = this.outX + dx * k;
      frame.y = this.outY + dy * k;
    }
    this.outX = frame.x;
    this.outY = frame.y;
    this.fingerX = frame.x;
    this.fingerY = frame.y;
    return frame;
  }

  /**
   * 选目标砖：按本关打法挑，挑不到就退回「看得见就打」。
   *
   * 打法与 `scripts/test-levels-playthrough.ts` 用的是同一批 `BotBrain` 函数，
   * 只是这里不做残局 / 停滞 / 逐砖清场那套复杂调度 —— 录制要的是好看、像人。
   */
  private pickTarget(grid: GameEngine['grid'], x: number, y: number): TargetBrick | null {
    const fallback = (): TargetBrick | null => findReachableTarget(grid, x, y);
    switch (this.strategy) {
      case 'deep':
        return findDeepestTarget(grid, x, y) ?? fallback();
      case 'breach':
        return findBreachTarget(grid, x, y) ?? fallback();
      case 'dense':
        return findDenseTarget(grid, x, y) ?? fallback();
      case 'gap':
        return findGapTarget(grid, x, y) ?? fallback();
      case 'onsight':
        return findOnsightTarget(grid, x, y) ?? fallback();
      case 'slanted':
        return findSlantedTarget(grid, x, y) ?? fallback();
      case 'reflect':
        return findReflectTarget(grid, x, y) ?? fallback();
      default:
        return fallback();
    }
  }

  /* ---------------------------------------------------------------- */
  /* 发球前：像人一样来回试角度                                        */
  /* ---------------------------------------------------------------- */

  private updateAim(engine: GameEngine, dt: number): PilotFrame {
    const docked = engine.dockedBallPosition;
    if (!this.aimActive) {
      this.aimActive = true;
      this.aimSettle = 0;
      this.aimStep = 0;
      this.aimStepTimer = 0.26 + 0.22 * this.rng();
      this.aimHold = 0.14 + 0.26 * this.rng() * (0.4 + this.human);
      const target = this.pickTarget(engine.grid, docked.x, docked.y);
      const desired = target
        ? (Math.atan2(target.x - docked.x, docked.y - target.y) * 180) / Math.PI
        : 0;
      // 三个路点：随手一摆 → 大致方向（带偏差）→ 修正到最终角度（仍留一点手抖）。
      this.aimWaypoints[0] = (this.rng() - 0.5) * 90;
      this.aimWaypoints[1] = desired + (this.rng() - 0.5) * 30 * (0.35 + this.human);
      this.aimWaypoints[2] = desired + (this.rng() - 0.5) * 7 * this.human;
      this.aimAngle = this.aimWaypoints[0]!;
      this.aimVel = 0;
      // 抬手再落指：手指从当前位置滑过去，而不是瞬移到瞄准射线上。
      this.aimBlend = 0;
      this.aimFromX[0] = this.fingerX;
      this.aimFromY[0] = this.fingerY;
    }

    this.aimStepTimer -= dt;
    if (this.aimStepTimer <= 0 && this.aimStep < 2) {
      this.aimStep += 1;
      this.aimStepTimer = 0.24 + 0.26 * this.rng();
    }

    // 角度也用弹簧驱动：手会滑过头一点再回来。
    const goal = this.aimWaypoints[this.aimStep]!;
    const omega = 15 - 4 * this.human;
    const zeta = 0.82 - 0.22 * this.human;
    const acc = omega * omega * (goal - this.aimAngle) - 2 * zeta * omega * this.aimVel;
    this.aimVel += acc * dt;
    this.aimAngle = clamp(this.aimAngle + this.aimVel * dt, -68, 68);

    if (this.aimStep === 2 && Math.abs(this.aimAngle - goal) < 0.7) this.aimSettle += dt;
    else this.aimSettle = 0;

    const rad = (this.aimAngle * Math.PI) / 180;
    const targetX = docked.x + AIM_FINGER_RADIUS * Math.sin(rad);
    const targetY = docked.y - AIM_FINGER_RADIUS * Math.cos(rad);
    this.aimBlend = Math.min(1, this.aimBlend + dt / AIM_BLEND_SEC);
    const k = this.aimBlend * (2 - this.aimBlend);
    this.fingerX = this.aimFromX[0]! + (targetX - this.aimFromX[0]!) * k;
    this.fingerY = this.aimFromY[0]! + (targetY - this.aimFromY[0]!) * k;

    if (this.aimSettle >= this.aimHold) {
      this.aimActive = false;
      return { x: this.fingerX, y: this.fingerY, down: false, action: 'release' };
    }
    return { x: this.fingerX, y: this.fingerY, down: true, action: 'none' };
  }

  /* ---------------------------------------------------------------- */
  /* 对局中：延迟感知 + 惯性跟随 + 偶尔点技能                          */
  /* ---------------------------------------------------------------- */

  private updatePlay(engine: GameEngine, dt: number): PilotFrame {
    this.aimActive = false;
    const paddle = engine.paddle;
    const balls = engine.physics.balls;

    // —— 眼睛：定期重选目标砖 ——
    this.retargetIn -= 1;
    if (this.retargetIn <= 0 || !this.target) {
      this.retargetIn = RETARGET_FRAMES;
      this.target = this.pickTarget(engine.grid, paddle.x, paddle.y - paddle.height);
    }

    // —— 大脑：这一帧「想」把挡板放哪 ——
    const desired = choosePaddleTarget({
      balls,
      paddleX: paddle.x,
      paddleTop: paddle.y - paddle.height * 0.5,
      halfWidth: paddle.width * 0.5,
      followSpeed: PADDLE_FOLLOW_SPEED,
      target: this.target,
      maxDeflectDeg: PADDLE_MAX_DEFLECT_DEG,
      aimWeight: this.aimWeight,
    });

    // —— 感知延迟：手看到的是「刚才」的位置 ——
    this.delayRing[this.delayCursor] = desired;
    this.delayCursor = (this.delayCursor + 1) % DELAY_SLOTS;
    const delayed = this.delayRing[(this.delayCursor + DELAY_SLOTS - this.delayFrames) % DELAY_SLOTS]!;

    // —— 判断误差：慢漂移噪声（不是每帧乱跳）——
    const sigma = 3 + 10 * this.human;
    const gauss = this.rng() + this.rng() + this.rng() - 1.5;
    this.noise += (-this.noise / 0.35) * dt + sigma * Math.sqrt(dt) * gauss;
    this.noise = clamp(this.noise, -40, 40);

    // —— 点技能：手指真的移过去按一下 ——
    const tapFrame = this.updateTap(engine, dt);
    if (tapFrame) return tapFrame;

    // —— 手：欠阻尼弹簧跟随（会冲过头再回修）——
    const goalX = clamp(delayed + this.noise, 70, WORLD_WIDTH - 70);
    const omega = 13 - 3.5 * this.human;
    const zeta = 0.82 - 0.22 * this.human;
    const maxSpeed = 1700 - 450 * this.human;
    const acc = omega * omega * (goalX - this.fingerX) - 2 * zeta * omega * this.fingerVx;
    this.fingerVx = clamp(this.fingerVx + acc * dt, -maxSpeed, maxSpeed);
    this.fingerX = clamp(this.fingerX + this.fingerVx * dt, 24, WORLD_WIDTH - 24);
    // 手指高度：挡板下方缓慢起伏（真人手会跟着上下微调）。
    this.fingerY = PADDLE_Y + FINGER_BELOW_PADDLE + 9 * Math.sin(this.time * 0.9);

    return { x: this.fingerX + FINGER_OFFSET_X, y: this.fingerY, down: true, action: 'none' };
  }

  /** 点技能键的手指动作；本帧不在点技能时返回 null。 */
  private updateTap(engine: GameEngine, dt: number): PilotFrame | null {
    if (this.tapKind === null) {
      this.tapCooldown -= dt;
      if (!this.useSkills || !this.anchors || this.tapCooldown > 0) return null;
      const active = engine.activeBallCount;
      if (active < 1 || active > TAP_MAX_BALLS) return null;
      if (active >= this.minGroupBalls) return null;
      // 有球马上要落到挡板：不点（点了必漏）。
      const paddleTop = engine.paddle.y - engine.paddle.height * 0.5;
      for (const ball of engine.physics.balls) {
        if (!ball.active || ball.vy <= 0) continue;
        const gap = paddleTop - ball.y - ball.radius;
        if (gap > 0 && gap / ball.vy < TAP_UNSAFE_SEC) return null;
      }
      const inv = engine.skillInventory;
      if (inv.tripleSplitCount > 0) this.tapKind = 'triple';
      else if (inv.multiLaunchCount > 0) this.tapKind = 'multi';
      else return null;
      this.tapTime = 0;
      this.tapFired = false;
    }

    this.tapTime += dt;
    const anchor = this.tapKind === 'triple' ? this.anchors!.triple : this.anchors!.multi;
    // 快速移向按钮（比跟板时更「有目的」：更硬的弹簧）。
    const omega = 26;
    const zeta = 0.9;
    const acc =
      omega * omega * (anchor.x - this.fingerX) - 2 * zeta * omega * this.fingerVx;
    this.fingerVx = clamp(this.fingerVx + acc * dt, -TAP_MAX_SPEED, TAP_MAX_SPEED);
    this.fingerX += this.fingerVx * dt;
    this.fingerY += (anchor.y - this.fingerY) * Math.min(1, dt * 14);

    const arrived = Math.hypot(anchor.x - this.fingerX, anchor.y - this.fingerY) < 14;
    let action: PilotFrame['action'] = 'none';
    if (!this.tapFired && this.tapTime >= TAP_TRAVEL_SEC && arrived) {
      this.tapFired = true;
      action = this.tapKind === 'triple' ? 'tap-triple' : 'tap-multi';
    }
    if (this.tapFired && this.tapTime >= TAP_TRAVEL_SEC + TAP_HOLD_SEC) {
      this.tapKind = null;
      this.tapCooldown = TAP_COOLDOWN_SEC + this.rng() * 1.2;
    }
    return { x: this.fingerX, y: this.fingerY, down: true, action };
  }

  /** 感知延迟（帧）：人越「迟疑」看得越晚。 */
  private reactionFrames(): number {
    const sec = 0.09 + 0.09 * this.human + 0.05 * this.rng();
    return clamp(Math.round(sec * 60), 1, DELAY_SLOTS - 1);
  }
}
