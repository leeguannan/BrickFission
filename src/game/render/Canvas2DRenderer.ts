/**
 * 《碎砖大裂变》(Brick Fission) — Canvas 2D 高性能渲染器（商业级视觉版）
 *
 * 契约来源：`docs/02_RENDERER_AUDIO_AND_VISUAL_SPEC.md` §2。
 *
 * 四大性能铁律的落地方式：
 *   1. 静态砖块离屏缓存：`brickLayer` 离屏画布只在切关/重开时整层重绘，
 *      游戏中仅对 `dirtyBricks` 指向的单格 clearRect/重绘，
 *      主循环每帧对砖块层只有 **1 次 drawImage**（见 `debugCounters.brickLayerBlits`）；
 *   2. 精灵预烘焙：球、待发球外晕、瞄准圆点、准星光环、3 款挡板、8×4 旋转碎块、
 *      3 色能量环、砖块晶体面、裂纹、连击字形、闪白罩层、命中闪白、火花、球拖尾
 *      全部在初始化时画入离屏贴图，主循环只允许 drawImage，
 *      严禁 arc / shadowBlur / createLinearGradient；
 *   3. 粒子 / 冲击波光环 / 漂浮提示 / 命中闪白 / 火花分别走定长对象池
 *      （300 / 24 / 6 / 40 / 160），零运行期分配；
 *   4. DPR 封顶 2，避免高分屏过度填充。
 *
 * 美术方向「晶核裂变」：砖块是嵌在反应堆晶格里的发光晶体 —— 背景烘焙一层暗色插座晶格，
 * 砖块贴图自带内发光 + 玻璃斜面高光 + 底部挤出厚度；受击瞬间叠命中闪白与火花，
 * 球带方向量化拖尾，让「打到了 / 碎了 / 连锁了」在每一帧都看得见。
 */
import {
  ARENA_HEIGHT,
  ARENA_PADDING_X,
  ARENA_TOP,
  ARENA_WIDTH,
  BALL_RADIUS,
  BOSS_DROP_TAG,
  DEATH_LINE_Y,
  DEFAULT_BRICK_COLORS,
  HUD_TOP,
  PADDLE_Y,
  WALL_LEFT,
  WALL_RIGHT,
  WALL_TOP,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../core/constants.js';
import type { BrickCell, DropId, DropKind, GameEvent } from '../core/types.js';
import type { BrickGrid } from '../core/BrickGrid.js';
import type { IPlatformAdapter } from '../platform/IPlatformAdapter.js';
import type { AnyCanvas } from '../platform/AnyCanvas.js';
import {
  PARTICLES_PER_BRICK_MAX,
  PARTICLES_PER_BRICK_MIN,
  ParticlePool,
} from './ParticlePool.js';
import {
  RING_COLOR_CYAN,
  RING_COLOR_GOLD,
  RING_COLOR_ROSE,
  RingEffectPool,
} from './RingEffectPool.js';
import { FloatHintPool, HINT_COMBO, HINT_FEVER } from './HintPool.js';
import { HitFlashPool } from './HitFlashPool.js';
import { SparkPool, SPARK_CYAN, SPARK_GOLD, SPARK_ROSE, SPARK_WHITE } from './SparkPool.js';
import {
  PADDLE_SKIN_CAPSULE_BLUE,
  PADDLE_SKIN_IDS,
  SkinRegistry,
  roundedRectPath,
  type SkinDrawContext,
} from './SkinRegistry.js';
import {
  BRICK_GAP,
  BRICK_PALETTE,
  BrickSpriteCache,
  type BrickPaint,
  type BrickSpriteSet,
} from './BrickSpriteCache.js';
import { DROP_SPRITE_SIZE, DropSpriteCache } from './DropSpriteCache.js';
import { ParallaxBackdrop } from './ParallaxBackdrop.js';
import { BallTrailPool } from './BallTrailPool.js';
import type {
  DirtyBrickUpdate,
  GameSnapshot,
  IRenderer,
  RenderContextData,
} from './IRenderer.js';

/** 逻辑舞台尺寸（固定竖屏 9:16）。 */
const LOGICAL_WIDTH = WORLD_WIDTH;
const LOGICAL_HEIGHT = WORLD_HEIGHT;
/**
 * DPR 封顶（铁律 4）。
 *
 * 3× 屏按 3 倍像素渲染会让填充率暴涨 2.25 倍，微信端表现为明显发热与掉帧，
 * 因此统一封顶到 2×（导出以便微信外壳使用同一套口径）。
 */
export const MAX_DPR = 2;
/** 精灵贴图超采样倍率（烘焙 2x，drawImage 缩回逻辑尺寸，边缘顺滑）。 */
const SPRITE_SCALE = 2;
/** 碎块贴图每色的旋转档数。 */
const SHARD_VARIANTS = 4;
/** 预烘焙字形贴图的逻辑尺寸。 */
const GLYPH_W = 18;
const GLYPH_H = 26;
/** 球速低于该值时不画拖尾（停靠 / 极慢）。 */
const STREAK_MIN_SPEED = 240;
/** 拖尾最多绘制的采样数（越多越长；同时限制 200 球满池时的 blit 数）。 */
const TRAIL_MAX_SAMPLES = 6;
/** 拖尾采样间隔的速度阈值（每 320 px/s 多用一个采样）。 */
const TRAIL_SPEED_STEP = 320;
/** 拖尾最多渲染的球数（上限保护，避免 200 球满池时 blit 爆炸）。 */
const TRAIL_MAX_BALLS = 48;
/** 开局砖阵揭示动画默认时长（秒）。 */
const INTRO_DEFAULT_SEC = 0.8;
/** 揭示扫描的起止 y（只需扫过砖区，不必扫到舞台底部）。 */
const INTRO_REVEAL_TOP = 96;
const INTRO_REVEAL_BOTTOM = 840;
/** 命中闪白时长（秒）。 */
const HIT_FLASH_SEC = 0.12;

/** 激光束定长槽数 / 单束时长（秒）/ 光柱宽度。 */
const MAX_BEAMS = 4;
const BEAM_SEC = 0.24;
const BEAM_WIDTH = 16;
/** 能量护网贴图高度与挽救闪光时长（秒）。 */
const NET_HEIGHT = 18;
const NET_FLASH_SEC = 0.3;

/** 挡板能量核心 / 端帽 / 推进光的贴图逻辑尺寸。 */
const PADDLE_CORE_H = 7;
const PADDLE_CAP_W = 11;
const PADDLE_CAP_H = 26;
const PADDLE_THRUSTER_H = 26;
/** 挡板跟随手指时的最大倾角（弧度）。 */
const PADDLE_MAX_TILT = 0.13;

/** 磁力护板光晕贴图的逻辑尺寸（画在挡板上方的一层吸附场）。 */
const MAGNET_AURA_W = 196;
const MAGNET_AURA_H = 104;
/** 磁力光晕与挡板上沿的重叠量（px）：光晕底部压在挡板上沿一点，避免断层。 */
const MAGNET_AURA_OVERLAP = 8;
/** 胶囊下落的横向摆动幅度（px）与呼吸频率（rad/s）。 */
const DROP_SWAY_AMPLITUDE = 3.2;
const DROP_SWAY_SPEED = 3.1;
const DROP_BREATH_SPEED = 6.2;

/** Fever 拖尾最多渲染的球数（上限保护，避免 200 球满池时 blit 爆炸）。 */
const FEVER_TRAIL_MAX_BALLS = 48;
/** Fever 拖尾采样间距（逻辑像素）。 */
const FEVER_TRAIL_STEP = 8;
/** 瞄准圆点离开发球口的最小距离（不盖住待发球）。 */
const AIM_ORIGIN_CLEARANCE = 20;

/** 调试计数（docs/02 §4.1 离屏画布真缓存验证）。 */
export interface RendererDebugCounters {
  /** 累计渲染帧数。 */
  frameCount: number;
  /** 砖块离屏层向主画布的 blit 次数（每帧至多 +1）。 */
  brickLayerBlits: number;
  /** 单格增量重绘次数（仅 dirtyBricks 触发）。 */
  dirtyCellRepaints: number;
  /** 砖块整层重建次数（切关/重开）。 */
  brickLayerRebuilds: number;
  /** 主循环内 arc 调用数（铁律：恒为 0）。 */
  mainThreadArcCalls: number;
  /**
   * 主循环内「全屏级」blit 次数（背景 / 视差层 / 砖层 / 暗角等）。
   *
   * 放宽口径：视觉重做后允许 ≤ 16 次全屏级 blit（视差背景 + 砖层 + 暗角…），
   * 用来监控填充率是否失控。
   */
  mainThreadFullScreenBlits: number;
}

export interface Canvas2DRendererOptions {
  adapter: IPlatformAdapter;
  /** 当前砖块网格访问器（重开后引擎会替换网格对象，故用函数取最新值）。 */
  gridProvider: () => BrickGrid;
  rng?: () => number;
}

type DrawCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * `LASER_FIRED` 事件（内核事件总线里的激光发射事件）。
 *
 * 裂变试炼的「激光挡板」与掉落道具「激光挡板」复用同一个事件类型，
 * 因此渲染层只需要认这一种形状。
 */
type LaserFiredEvent = Extract<GameEvent, { type: 'LASER_FIRED' }>;

export class Canvas2DRenderer implements IRenderer {
  private readonly adapter: IPlatformAdapter;
  private readonly gridProvider: () => BrickGrid;
  private readonly rng: () => number;
  private readonly skins = new SkinRegistry();
  private readonly particles = new ParticlePool();
  private readonly rings = new RingEffectPool();
  private readonly hints = new FloatHintPool();
  private readonly hitFlashes = new HitFlashPool();
  private readonly sparks: SparkPool;

  private mainCanvas: AnyCanvas | null = null;
  private mainCtx: DrawCtx | null = null;
  private dpr = 1;

  private brickLayer: AnyCanvas | null = null;
  private brickCtx: DrawCtx | null = null;
  private backgroundLayer: AnyCanvas | null = null;

  private ballWhiteSprite: AnyCanvas | null = null;
  private ballOverloadSprite: AnyCanvas | null = null;
  private aimDotSprite: AnyCanvas | null = null;
  /** 待发球柔光外晕 / 瞄准命中点准星光环。 */
  private dockGlowSprite: AnyCanvas | null = null;
  private aimHitSprite: AnyCanvas | null = null;
  /** 闪白罩层（8×8 纯白贴图，拉伸到全屏）。 */
  private flashSprite: AnyCanvas | null = null;
  /** Milestone 5 / Step 2：Fever 高能球 / 拖尾 / 四边光效贴图（预烘焙，运行期零渐变）。 */
  private feverBallSprite: AnyCanvas | null = null;
  private feverTrailSprite: AnyCanvas | null = null;
  private feverEdgeTop: AnyCanvas | null = null;
  private feverEdgeBottom: AnyCanvas | null = null;
  private feverEdgeLeft: AnyCanvas | null = null;
  private feverEdgeRight: AnyCanvas | null = null;
  private readonly paddleSprites = new Map<string, AnyCanvas>();
  /** 挡板能量核心 / 端帽 / 底部推进光（预烘焙，运行期只 blit）。 */
  private paddleCoreSprite: AnyCanvas | null = null;
  private paddleCapSprite: AnyCanvas | null = null;
  private paddleThrusterSprite: AnyCanvas | null = null;
  /** 命中闪白贴图（1 张）/ 火花光点贴图（4 色）/ 球拖尾柔光点。 */
  private hitFlashSprite: AnyCanvas | null = null;
  private sparkSprites: AnyCanvas[] = [];
  private trailGlowSprite: AnyCanvas | null = null;
  /** 开局揭示扫描光带。 */
  private introScanSprite: AnyCanvas | null = null;
  /** 死亡线（红光警示带）：标题页不画，故独立成贴图。 */
  private deathLineSprite: AnyCanvas | null = null;

  /** 裂变试炼：激光束（定长 4 槽）/ 能量护网贴图 / 护网闪光计时 / 全局时钟。 */
  private beamSprite: AnyCanvas | null = null;
  private netSprite: AnyCanvas | null = null;
  private readonly beamX = new Float32Array(MAX_BEAMS);
  private readonly beamTop = new Float32Array(MAX_BEAMS);
  private readonly beamBottom = new Float32Array(MAX_BEAMS);
  private readonly beamLife = new Float32Array(MAX_BEAMS);
  private beamCursor = 0;
  private netFlashSec = 0;
  private clock = 0;
  /** 开局砖阵揭示动画：剩余时间 / 总时长（秒）。 */
  private introRemainingSec = 0;
  private introTotalSec = 0;
  /** 碎块贴图：`colorIndex * SHARD_VARIANTS + 旋转档`。 */
  private shardSprites: AnyCanvas[] = [];
  /** 冲击波光环贴图（3 色）。 */
  private ringSprites: AnyCanvas[] = [];
  /** 砖块贴图按**格宽**缓存（格宽变化时整套重建，见 `BrickSpriteCache`）。 */
  private readonly brickCache: BrickSpriteCache;
  /** 掉落胶囊贴图（按 `DropId` 预烘焙，21 张，运行期只 blit）。 */
  private readonly dropCache: DropSpriteCache;
  /** 磁力护板光晕贴图（挡板上方的吸附场）。 */
  private magnetAuraSprite: AnyCanvas | null = null;
  /** 上一帧绘制出来的活跃胶囊数（静态帧跳帧判定用）。 */
  private activeDropCapsules = 0;
  /** 视差背景 / 暗角 / 连击光晕（预烘焙，运行期只 blit）。 */
  private readonly backdrop: ParallaxBackdrop;
  /** 球拖尾历史环形缓冲（定长，零分配）。 */
  private readonly trails = new BallTrailPool();
  /** 连击字形贴图：0-9 / `×` / FEVER! / PRECISE!。 */
  private digitSprites: AnyCanvas[] = [];
  private timesSprite: AnyCanvas | null = null;
  private feverWordSprite: AnyCanvas | null = null;
  private preciseWordSprite: AnyCanvas | null = null;

  private currentSkinId = PADDLE_SKIN_CAPSULE_BLUE;
  private gridReference: BrickGrid | null = null;

  /** 挡板跟随手指的横向速度（用于倾角）与当前倾角。 */
  private paddleVelocity = 0;
  private paddleTilt = 0;
  private lastPaddleX = 0;

  private shakeIntensity = 0;
  private shakeRemainingMs = 0;
  private shakeTotalMs = 0;

  private flashIntensity = 0;
  private flashRemainingMs = 0;
  private flashTotalMs = 0;

  /** 上一帧连击数（用于检测连击增长并打出 `×N` 脉冲）。 */
  private lastCombo = 0;

  private readonly debug: RendererDebugCounters = {
    frameCount: 0,
    brickLayerBlits: 0,
    dirtyCellRepaints: 0,
    brickLayerRebuilds: 0,
    mainThreadArcCalls: 0,
    mainThreadFullScreenBlits: 0,
  };

  constructor(options: Canvas2DRendererOptions) {
    this.adapter = options.adapter;
    this.gridProvider = options.gridProvider;
    this.rng = options.rng ?? Math.random;
    this.sparks = new SparkPool(this.rng);
    this.brickCache = new BrickSpriteCache((w, h, draw) => this.bakeSprite(w, h, draw));
    this.dropCache = new DropSpriteCache((w, h, draw) => this.bakeSprite(w, h, draw));
    this.backdrop = new ParallaxBackdrop((w, h, scale, draw) => this.bakeLayer(w, h, scale, draw));
  }

  /* ---------------------------------------------------------------- */
  /* 生命周期                                                          */
  /* ---------------------------------------------------------------- */

  init(canvas: AnyCanvas, width: number, height: number, dpr: number): void {
    this.mainCanvas = canvas;
    this.dpr = Math.min(Math.max(1, dpr), MAX_DPR);
    this.configureMainCanvas(width, height);
    this.mainCtx = this.requireCtx(canvas);

    this.brickLayer = this.createLayer(width, height);
    this.brickCtx = this.requireCtx(this.brickLayer);
    this.backgroundLayer = this.createLayer(width, height);

    this.bakeSprites();
    this.bakeBackground();
    this.backdrop.build(LOGICAL_WIDTH, LOGICAL_HEIGHT);
    this.gridReference = null; // 首帧强制整层重建
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.mainCanvas) return;
    this.dpr = Math.min(Math.max(1, dpr), MAX_DPR);
    this.configureMainCanvas(width, height);
    this.brickLayer = this.createLayer(width, height);
    this.brickCtx = this.requireCtx(this.brickLayer);
    this.backgroundLayer = this.createLayer(width, height);
    this.brickCache.clear();
    this.bakeBackground();
    this.backdrop.build(LOGICAL_WIDTH, LOGICAL_HEIGHT);
    this.gridReference = null;
  }

  setSkin(paddleSkinId: string, _ballSkinId?: string): void {
    if (this.skins.has(paddleSkinId)) this.currentSkinId = paddleSkinId;
  }

  dispose(): void {
    this.particles.clear();
    this.rings.clear();
    this.hints.clear();
    this.hitFlashes.clear();
    this.sparks.clear();
    this.paddleSprites.clear();
    this.shardSprites = [];
    this.ringSprites = [];
    this.brickCache.clear();
    this.dropCache.clear();
    this.backdrop.dispose();
    this.trails.clear();
    this.digitSprites = [];
    this.sparkSprites = [];
    this.hitFlashSprite = null;
    this.trailGlowSprite = null;
    this.paddleCoreSprite = null;
    this.paddleCapSprite = null;
    this.paddleThrusterSprite = null;
    this.introRemainingSec = 0;
    this.introScanSprite = null;
    this.deathLineSprite = null;
    this.beamSprite = null;
    this.netSprite = null;
    this.magnetAuraSprite = null;
    this.activeDropCapsules = 0;
    this.beamLife.fill(0);
    this.netFlashSec = 0;
    this.brickLayer = null;
    this.brickCtx = null;
    this.backgroundLayer = null;
    this.ballWhiteSprite = null;
    this.ballOverloadSprite = null;
    this.aimDotSprite = null;
    this.dockGlowSprite = null;
    this.aimHitSprite = null;
    this.flashSprite = null;
    this.timesSprite = null;
    this.feverWordSprite = null;
    this.preciseWordSprite = null;
    this.feverBallSprite = null;
    this.feverTrailSprite = null;
    this.feverEdgeTop = null;
    this.feverEdgeBottom = null;
    this.feverEdgeLeft = null;
    this.feverEdgeRight = null;
    this.mainCtx = null;
    this.mainCanvas = null;
  }

  /* ---------------------------------------------------------------- */
  /* 对外特效入口                                                      */
  /* ---------------------------------------------------------------- */

  spawnBrickParticles(x: number, y: number, color: string, count: number): void {
    const colorIndex = Math.max(0, DEFAULT_BRICK_COLORS.indexOf(color));
    const clamped = Math.max(
      PARTICLES_PER_BRICK_MIN,
      Math.min(PARTICLES_PER_BRICK_MAX, count || PARTICLES_PER_BRICK_MIN),
    );
    this.particles.spawn(x, y, colorIndex, clamped);
  }

  /**
   * Milestone 5 / Step 2：特效爆发粒子。
   *
   * 与 `spawnBrickParticles` 共用同一个定长对象池（零分配），
   * 区别在于数量不再被 2~3 夹住，且颜色直接走预烘焙碎块索引。
   */
  spawnEffectBurst(x: number, y: number, colorIndex: number, count: number): void {
    const maxIndex = Math.max(0, BRICK_PALETTE.length - 1);
    const index = Math.max(0, Math.min(maxIndex, Math.round(colorIndex)));
    const n = Math.max(1, Math.min(24, Math.round(count)));
    this.particles.spawn(x, y, index, n);
  }

  /**
   * 冲击波光环（定长 24 槽，零堆分配）。
   *
   * @param colorIndex 0 青蓝 / 1 金橙 / 2 玫红（对应 3 张预烘焙能量环贴图）。
   */
  spawnRing(
    x: number,
    y: number,
    colorIndex: number,
    startRadius: number,
    maxRadius: number,
    durationSec: number,
  ): void {
    this.rings.spawn(x, y, colorIndex, startRadius, maxRadius, durationSec);
  }

  /** 极短轻柔和闪白罩层（炸弹 / Fever 触发）。 */
  triggerFlash(intensity: number, durationMs: number): void {
    this.flashIntensity = Math.max(0, Math.min(1, intensity));
    this.flashTotalMs = Math.max(1, durationMs);
    this.flashRemainingMs = this.flashTotalMs;
  }

  /** 漂浮提示：`kind` = 0 连击 `×N` / 1 `FEVER!` / 2 `PRECISE!`。 */
  spawnHint(x: number, y: number, kind: number, value: number): void {
    this.hints.spawn(x, y, kind, value, kind === HINT_COMBO ? 0.9 : 1.1);
  }

  triggerScreenShake(intensity: number, durationMs: number): void {
    this.shakeIntensity = Math.max(0, intensity);
    this.shakeTotalMs = Math.max(0, durationMs);
    this.shakeRemainingMs = this.shakeTotalMs;
  }

  /**
   * 迸出一簇火花（定长 160 槽，零堆分配）。
   *
   * @param tint 0 白 / 1 金 / 2 青 / 3 玫红。
   * @param dirX 方向偏置（-1~1）。
   * @param dirY 方向偏置（-1~1）。
   */
  spawnSparks(x: number, y: number, count: number, tint: number, dirX = 0, dirY = 0): void {
    this.sparks.spawn(x, y, count, tint, dirX, dirY);
  }

  /**
   * 开局砖阵揭示：砖层自上而下被一道扫描光「点亮」（仍只有 1 次砖层 blit，
   * 只是套一个随时间下移的裁剪矩形），结束后自动恢复整层绘制。
   */
  startIntro(durationSec: number = INTRO_DEFAULT_SEC): void {
    this.introTotalSec = Math.max(0.05, durationSec);
    this.introRemainingSec = this.introTotalSec;
  }

  /** 揭示动画是否仍在播放。 */
  hasActiveIntro(): boolean {
    return this.introRemainingSec > 0;
  }

  /* ---------------------------------------------------------------- */
  /* 裂变试炼：激光束 / 能量护网 / 再生脉冲                              */
  /* ---------------------------------------------------------------- */

  /**
   * 激光束（定长 4 槽，零分配）：一束自下而上、由亮到暗的垂直光柱。
   *
   * @param x 光束中心 X。
   * @param bottomY 光束起点 Y（挡板上沿）。
   * @param topY 光束终点 Y（命中砖底边或顶部墙体）。
   */
  spawnLaser(x: number, bottomY: number, topY: number): void {
    const slot = this.beamCursor;
    this.beamCursor = (this.beamCursor + 1) % MAX_BEAMS;
    this.beamX[slot] = x;
    this.beamBottom[slot] = bottomY;
    this.beamTop[slot] = Math.min(bottomY, topY);
    this.beamLife[slot] = BEAM_SEC;
  }

  /** 护网挽救：护网整体闪光 + 扩散光环 + 上扬火花。 */
  spawnNetSave(x: number, y: number): void {
    this.netFlashSec = NET_FLASH_SEC;
    this.rings.spawn(x, y, 0, 8, 90, 0.42);
    this.sparks.spawn(x, y, 6, SPARK_CYAN, 0, -0.6);
  }

  /* ---------------------------------------------------------------- */
  /* 局内掉落道具：事件反馈                                            */
  /* ---------------------------------------------------------------- */

  /**
   * 一次 `LASER_FIRED` 事件 → 左右各一束光柱（供外壳事件回调直接调用）。
   *
   * 掉落「激光挡板」复用内核同一个 `LASER_FIRED` 事件类型，
   * 因此与裂变试炼的激光走完全相同的绘制路径（同一张预烘焙光柱贴图）。
   */
  spawnLaserShot(event: LaserFiredEvent): void {
    this.spawnLaser(event.leftX, event.y, event.leftTopY);
    this.spawnLaser(event.rightX, event.y, event.rightTopY);
  }

  /**
   * 接住掉落道具的反馈（外壳在 `DROP_CAUGHT` 事件里调用）。
   *
   * 奖励 = 金色冲击环 + 金色火花 + 金色碎块；
   * 惩罚 = 玫红冲击环 + 玫红火花 + 红色碎块。
   * 层数越高，光环越大、粒子越多（同类道具刷新时长并叠层时看得见）。
   *
   * 全部走既有定长池，运行期零分配。
   */
  spawnDropCaught(x: number, y: number, kind: DropKind, stacks = 1): void {
    const reward = kind === 'REWARD';
    const level = Math.max(1, Math.min(3, Math.round(stacks) || 1));
    this.rings.spawn(
      x,
      y,
      reward ? RING_COLOR_GOLD : RING_COLOR_ROSE,
      6,
      46 + 18 * level,
      0.34 + 0.05 * level,
    );
    this.sparks.spawn(x, y, 4 + 2 * level, reward ? SPARK_GOLD : SPARK_ROSE, 0, -0.5);
    // 碎块颜色索引：3 = 金黄（奖励）/ 0 = 红（惩罚）
    this.particles.spawn(x, y, reward ? 3 : 0, 2 + level);
  }

  /**
   * 漏接掉落道具的反馈（外壳在 `DROP_MISSED` 事件里调用）。
   *
   * 小范围消散环 + 两点暗淡火花，不喧宾夺主。
   */
  spawnDropMissed(x: number, y: number, kind: DropKind): void {
    const reward = kind === 'REWARD';
    this.rings.spawn(x, y, reward ? RING_COLOR_CYAN : RING_COLOR_ROSE, 3, 22, 0.24);
    this.sparks.spawn(x, y, 2, reward ? SPARK_CYAN : SPARK_ROSE, 0, 0.4);
  }

  /** 再生护盾：砖块回血时的小光环。 */
  spawnRegenPulse(x: number, y: number): void {
    this.rings.spawn(x, y, 0, 3, 24, 0.3);
  }

  /**
   * 通关庆祝：整场金色 / 青色 / 玫红碎块与火花齐爆 + 大光环 + 轻闪白。
   *
   * 全部走既有定长池，零分配；由外壳在 `GAME_WON` 时调用一次。
   */
  celebrate(): void {
    for (let i = 0; i < 26; i++) {
      const x = 60 + this.rng() * (LOGICAL_WIDTH - 120);
      const y = 180 + this.rng() * 520;
      const tint = i % 3 === 0 ? SPARK_GOLD : i % 3 === 1 ? SPARK_CYAN : SPARK_ROSE;
      this.sparks.spawn(x, y, 4, tint, 0, -0.4);
      this.particles.spawn(x, y, i % 3 === 0 ? 3 : i % 3 === 1 ? 5 : 0, 3);
    }
    this.rings.spawn(LOGICAL_WIDTH * 0.5, 470, 1, 30, 380, 0.9);
    this.rings.spawn(LOGICAL_WIDTH * 0.5, 470, 0, 20, 260, 0.7);
    this.triggerFlash(0.3, 240);
  }

  /** 调试计数只读快照（Code Review 验证离屏缓存真实性）。 */
  getDebugCounters(): Readonly<RendererDebugCounters> {
    return this.debug;
  }

  /**
   * 当前活跃粒子数（只读）。
   *
   * 微信端用它判断「画面是否仍在变化」：粒子全部消失后静态帧才允许跳帧，
   * 避免粒子在存活期间被跳过（粒子是逐帧推进的，跳帧会改变视觉时长）。
   */
  getActiveParticleCount(): number {
    return this.particles.activeCount;
  }

  /** 是否仍有屏幕震动（只读）。震动期间画面每帧都在变，静态跳帧必须让位。 */
  hasActiveShake(): boolean {
    return this.shakeRemainingMs > 0;
  }

  /** 冲击波 / 闪白 / 漂浮提示 / 命中闪白 / 火花 / 开局揭示 / 激光束是否仍在播放（静态帧判定必须让位）。 */
  hasActiveEffects(): boolean {
    if (this.netFlashSec > 0) return true;
    // 下落的胶囊每帧都在动：静态帧跳帧必须让位，否则胶囊会「卡住不动」
    if (this.activeDropCapsules > 0) return true;
    for (let i = 0; i < MAX_BEAMS; i++) {
      if (this.beamLife[i]! > 0) return true;
    }
    return (
      this.rings.activeCount > 0 ||
      this.hints.activeCount > 0 ||
      this.hitFlashes.activeCount > 0 ||
      this.sparks.activeCount > 0 ||
      this.introRemainingSec > 0 ||
      this.flashRemainingMs > 0
    );
  }

  /** 测试/切关时重置计数。 */
  resetDebugCounters(): void {
    this.debug.frameCount = 0;
    this.debug.brickLayerBlits = 0;
    this.debug.dirtyCellRepaints = 0;
    this.debug.brickLayerRebuilds = 0;
    this.debug.mainThreadArcCalls = 0;
    this.debug.mainThreadFullScreenBlits = 0;
  }

  /* ---------------------------------------------------------------- */
  /* 主渲染入口                                                        */
  /* ---------------------------------------------------------------- */

  render(data: RenderContextData, dt: number): void {
    const ctx = this.mainCtx;
    if (!ctx || !this.brickLayer || !this.backgroundLayer) return;

    // 胶囊数量每帧重算（标题页不画胶囊，直接归零）
    this.activeDropCapsules = 0;
    this.syncBrickLayer(data);
    this.particles.update(dt);
    this.rings.update(dt);
    this.hints.update(dt);
    this.hitFlashes.update(dt);
    this.sparks.update(dt);
    this.updateShake(dt);
    this.updateFlash(dt);
    this.updateIntro(dt);

    const state = data.engineState;
    this.debug.frameCount++;
    this.syncComboHint(state);
    this.clock += dt;
    this.updateTrialEffects(dt);
    this.backdrop.update(dt);

    ctx.save();
    // 静态背景（深空底色 / 星点 / 能量导轨 / 战区能量场），烘焙层 1 次 blit
    this.blit(ctx, this.backgroundLayer, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    // 视差层：远景星云 + 近景能量尘（2 次 blit，运行期零渐变 / 零 arc）
    this.debug.mainThreadFullScreenBlits += this.backdrop.draw(ctx, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    if (this.shakeRemainingMs > 0) {
      const ratio = this.shakeRemainingMs / Math.max(1, this.shakeTotalMs);
      const magnitude = this.shakeIntensity * ratio;
      ctx.translate((this.rng() - 0.5) * 2 * magnitude, (this.rng() - 0.5) * 2 * magnitude);
    }

    if (state.attractMode === true) {
      // 标题页：砖层整层不 blit（省一次全屏填充），只留挡板与待发球。
      this.drawPaddle(ctx, state);
      this.drawBalls(ctx, state);
      ctx.restore();
      this.drawFlash(ctx);
      this.debug.mainThreadFullScreenBlits += this.backdrop.drawVignette(ctx, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      return;
    }

    // 铁律 1：游戏中砖块每帧只有这 1 次 drawImage，绝无整阵循环重绘
    if (this.introRemainingSec > 0) {
      // 开局揭示：同一张砖层贴图套一个自上而下展开的裁剪矩形（仍是 1 次 blit）
      const progress = 1 - this.introRemainingSec / Math.max(0.001, this.introTotalSec);
      const eased = 1 - (1 - progress) * (1 - progress) * (1 - progress);
      const revealY = Math.min(LOGICAL_HEIGHT, INTRO_REVEAL_TOP + eased * (INTRO_REVEAL_BOTTOM - INTRO_REVEAL_TOP));
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, LOGICAL_WIDTH, revealY);
      ctx.clip();
      this.blit(ctx, this.brickLayer, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      ctx.restore();
      this.debug.brickLayerBlits++;
      this.drawIntroScan(ctx, revealY, progress);
    } else {
      this.blit(ctx, this.brickLayer, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      this.debug.brickLayerBlits++;
    }

    this.drawDeathLine(ctx);
    this.drawHitFlashes(ctx);
    this.drawSafetyNet(ctx, state);
    this.drawAim(ctx, state);
    // 掉落胶囊（画在球与挡板之下，避免遮住接取瞬间）
    this.drawDrops(ctx, state);
    this.drawPaddle(ctx, state);
    this.drawComboAura(ctx, state);
    this.drawFeverFrame(ctx, state);
    this.drawBalls(ctx, state);
    this.drawBeams(ctx);
    this.drawRings(ctx);
    this.drawParticles(ctx);
    this.drawSparks(ctx);
    this.drawHints(ctx);

    ctx.restore();

    // 闪白罩层与暗角不参与震屏（画在 restore 之后）
    this.drawFlash(ctx);
    this.debug.mainThreadFullScreenBlits += this.backdrop.drawVignette(ctx, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  }

  /** 死亡线（红光警示带）：预烘焙贴图，标题页不画。 */
  private drawDeathLine(ctx: DrawCtx): void {
    const sprite = this.deathLineSprite;
    if (!sprite) return;
    this.blit(ctx, sprite, WALL_LEFT, DEATH_LINE_Y - 13, WALL_RIGHT - WALL_LEFT, 26);
  }

  /**
   * 连击光晕：连击越高，战区边框的加色能量场越亮。
   *
   * 1 次 blit（贴图预烘焙，运行期零渐变）。
   */
  private drawComboAura(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const combo = state.combo;
    if (combo < 5) return;
    const t = Math.min(1, (combo - 5) / 15);
    this.backdrop.drawAura(
      ctx,
      ARENA_PADDING_X - 6,
      ARENA_TOP - 6,
      ARENA_WIDTH + 12,
      ARENA_HEIGHT + 12,
      0.18 + 0.55 * t,
    );
  }

  /* ---------------------------------------------------------------- */
  /* 裂变试炼特效的推进与绘制                                          */
  /* ---------------------------------------------------------------- */

  private updateTrialEffects(dt: number): void {
    for (let i = 0; i < MAX_BEAMS; i++) {
      const life = this.beamLife[i]!;
      if (life > 0) this.beamLife[i] = Math.max(0, life - dt);
    }
    if (this.netFlashSec > 0) this.netFlashSec = Math.max(0, this.netFlashSec - dt);
  }

  /** 激光束：每束 1 次纵向拉伸 blit，宽度与亮度随寿命衰减。 */
  private drawBeams(ctx: DrawCtx): void {
    const sprite = this.beamSprite;
    if (!sprite) return;
    for (let i = 0; i < MAX_BEAMS; i++) {
      const life = this.beamLife[i]!;
      if (life <= 0) continue;
      const t = life / BEAM_SEC;
      const width = BEAM_WIDTH * (0.45 + 0.55 * t);
      const top = this.beamTop[i]!;
      const height = Math.max(1, this.beamBottom[i]! - top);
      ctx.globalAlpha = Math.min(1, t * 1.4);
      this.blit(ctx, sprite, this.beamX[i]! - width * 0.5, top, width, height);
    }
    ctx.globalAlpha = 1;
  }

  /** 能量护网：有充能时呼吸闪烁，挽救瞬间整体提亮；耗尽后只剩一条暗淡的残线。 */
  private drawSafetyNet(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const net = state.safetyNet;
    const sprite = this.netSprite;
    if (!net || !net.enabled || !sprite) return;
    const pulse = 0.5 + 0.2 * Math.sin(this.clock * 3);
    const flash = this.netFlashSec > 0 ? this.netFlashSec / NET_FLASH_SEC : 0;
    ctx.globalAlpha = net.charges > 0 ? Math.min(1, pulse + flash * 0.5) : 0.16;
    this.blit(ctx, sprite, WALL_LEFT, net.y - NET_HEIGHT * 0.5, WALL_RIGHT - WALL_LEFT, NET_HEIGHT);
    ctx.globalAlpha = 1;
  }

  /* ---------------------------------------------------------------- */
  /* 局内掉落道具：胶囊绘制 / 效果查询                                  */
  /* ---------------------------------------------------------------- */

  /**
   * 掉落胶囊：每颗活跃胶囊 1 次 blit（贴图按 `DropId` 预烘焙）。
   *
   * 位置取自快照的 `capsules[i].x / y`（引擎负责下落），`age` 用来做
   * 轻微的横向摆动 + 呼吸缩放，让胶囊看起来是「活着的」而不是一张贴图。
   *
   * 零分配：只读快照缓冲，不 new 对象、不建数组。
   */
  private drawDrops(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const drops = state.drops;
    if (!drops || !drops.enabled) {
      this.activeDropCapsules = 0;
      return;
    }
    const capsules = drops.capsules;
    const count = Math.min(drops.activeCapsuleCount, capsules.length);
    let drawn = 0;
    for (let i = 0; i < count; i++) {
      const capsule = capsules[i]!;
      if (!capsule.active) continue;
      const sprite = this.dropCache.get(capsule.drop);
      if (!sprite) continue;
      const age = capsule.age;
      // 摆动 + 呼吸：位置与尺寸随时间做小幅变化
      const sway = Math.sin(age * DROP_SWAY_SPEED) * DROP_SWAY_AMPLITUDE;
      const breath = 1 + 0.06 * Math.sin(age * DROP_BREATH_SPEED);
      const size = DROP_SPRITE_SIZE * breath;
      this.blit(ctx, sprite, capsule.x - size * 0.5 + sway, capsule.y - size * 0.5, size, size);
      drawn++;
    }
    this.activeDropCapsules = drawn;
  }

  /**
   * 取某个掉落道具的当前层数（0 = 未生效）。
   *
   * 效果槽按目录顺序存放，这里线性扫一遍即可（21 项，成本可忽略）；
   * 快照缺省（本关没开掉落）时一律返回 0。
   */
  private dropStacks(state: Readonly<GameSnapshot>, id: DropId): number {
    const drops = state.drops;
    if (!drops || !drops.enabled) return 0;
    const effects = drops.effects;
    for (let i = 0; i < effects.length; i++) {
      const effect = effects[i]!;
      if (effect.id === id) return effect.stacks;
    }
    return 0;
  }

  /**
   * 切关/重开（grid 引用变更或 fullRebuildBricks）→ 整层重建；
   * 否则只处理本帧 dirtyBricks 的单格增量。
   */
  private syncBrickLayer(data: RenderContextData): void {
    const grid = this.gridProvider();
    const gridChanged = grid !== this.gridReference;
    this.gridReference = grid;

    if (gridChanged || data.fullRebuildBricks) {
      this.rebuildBrickLayer(grid);
      return;
    }

    const dirty = data.dirtyBricks;
    for (let i = 0; i < dirty.length; i++) {
      this.paintDirtyCell(grid, dirty[i]!);
    }
  }

  private rebuildBrickLayer(grid: BrickGrid): void {
    const ctx = this.brickCtx;
    if (!ctx) return;
    const set = this.brickCache.get(grid.cellSize);
    ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        const cell = grid.at(col, row);
        if (cell && cell.role !== 'EMPTY') {
          const rect = grid.cellRect(col, row);
          this.paintSocket(ctx, rect, set);
          this.paintCell(ctx, rect, cell, set);
        }
      }
    }
    this.debug.brickLayerRebuilds++;
  }

  /**
   * 插座（暗色凹槽）：只在「有砖 / 被打空」的格子上画，
   * 关卡留白处仍然通透露出星云；砖块碎掉后插座留在砖层上，形成战损感。
   */
  private paintSocket(
    ctx: DrawCtx,
    rect: { x: number; y: number; width: number; height: number },
    set: BrickSpriteSet,
  ): void {
    const sprite = set.socket;
    if (sprite) {
      ctx.drawImage(sprite as CanvasImageSource, rect.x, rect.y, rect.width, rect.height);
      return;
    }
    // 兜底：贴图缺失时用纯色凹槽（单测 mock 离屏工厂不可用时的降级路径）
    ctx.fillStyle = 'rgba(3, 6, 18, 0.5)';
    ctx.fillRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
  }

  private paintDirtyCell(grid: BrickGrid, update: DirtyBrickUpdate): void {
    const ctx = this.brickCtx;
    if (!ctx) return;
    const set = this.brickCache.get(grid.cellSize);
    const rect = grid.cellRect(update.col, update.row);
    // 多清 1px 余量，避免半透明边缘残留
    ctx.clearRect(rect.x - 1, rect.y - 1, rect.width + 2, rect.height + 2);
    // 被打空的格子保留插座（战损感）
    this.paintSocket(ctx, rect, set);
    if (update.cell.role !== 'EMPTY') {
      this.paintCell(ctx, rect, update.cell, set);
    }
    this.debug.dirtyCellRepaints++;

    // 打击反馈：受击闪白 + 碎裂火花 + 冲击环（与砖层重绘共用同一个 rect，不额外分配）。
    // 再生回血等非受击更新（flash === false）只重绘外观，不闪白。
    if (update.flash === false) return;
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;
    this.hitFlashes.spawn(cx, cy, rect.width * 2.1, HIT_FLASH_SEC);
    if (update.destroyed) {
      this.sparks.spawn(cx, cy, 5, SPARK_WHITE, 0, -0.25);
      // 碎裂冲击环：让「打碎了」在画面上留下一个扩散的波纹
      this.rings.spawn(cx, cy, ringTintOf(update.cell.colorIndex), rect.width * 0.35, rect.width * 3.4, 0.34);
    } else {
      this.sparks.spawn(cx, cy, 2, SPARK_WHITE, 0, -0.2);
    }
  }

  /**
   * 单格砖块绘制（仅在离屏层调用，主循环不触发）。
   *
   * 贴图按**格宽**取自 `BrickSpriteCache`（格宽 24px 的砖与 16px 的砖是不同的一套），
   * 贴图自带外发光留白 `pad`，绘制时向外扩展，保证发光不糊到相邻格。
   */
  private paintCell(
    ctx: DrawCtx,
    rect: { x: number; y: number; width: number; height: number },
    cell: BrickCell,
    set: BrickSpriteSet,
  ): void {
    const x = rect.x + BRICK_GAP * 0.5;
    const y = rect.y + BRICK_GAP * 0.5;
    const w = rect.width - BRICK_GAP;
    const h = rect.height - BRICK_GAP;
    if (w <= 0 || h <= 0) return;

    const isBoss = cell.dropTag === BOSS_DROP_TAG;
    let sprite: AnyCanvas | null = null;
    if (isBoss) sprite = set.boss;
    else if (cell.role === 'STEEL') sprite = set.steel;
    else if (cell.role === 'BOMB') sprite = set.bomb;
    else if (cell.role === 'PRISM') sprite = set.prism;
    else if (cell.role === 'CORE') sprite = set.core;
    else {
      // 普通砖：血量决定外观档位（1 血 / 2 血加固 / 3 血金属护甲）
      const tier = cell.maxHp >= 3 ? 2 : cell.maxHp >= 2 ? 1 : 0;
      const colorIndex = Math.max(0, Math.min(set.colorCount - 1, cell.colorIndex));
      sprite = set.faces[tier * set.colorCount + colorIndex] ?? null;
    }

    if (sprite) {
      const pad = set.pad;
      ctx.drawImage(sprite as CanvasImageSource, x - pad, y - pad, w + pad * 2, h + pad * 2);
    } else {
      // 兜底：贴图缺失时用纯色块（单测 mock 离屏工厂不可用时的降级路径）
      const paint = BRICK_PALETTE[cell.colorIndex] ?? BRICK_PALETTE[0]!;
      ctx.fillStyle = paint.fill;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = paint.highlight;
      ctx.fillRect(x, y, w, 2);
      ctx.fillStyle = paint.dark;
      ctx.fillRect(x, y + h - 2.5, w, 2.5);
    }

    // 多血砖：内置高对比分段血条（比例随格宽缩放）。
    // 钢墙（打不动，maxHp 是 9999 这类哨兵值）不画血条，也不画裂纹。
    const indestructible = cell.role === 'STEEL';
    if (!indestructible && cell.maxHp >= 2) {
      this.paintHpSegments(ctx, x, y, w, h, cell.hp, cell.maxHp);
    }
    // 受伤裂纹（裂纹贴图不带发光留白，按砖体 1:1 叠放）
    if (!indestructible && cell.maxHp >= 2 && cell.hp < cell.maxHp) {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(set.crack as CanvasImageSource, x, y, w, h);
      ctx.globalAlpha = 1;
    }
  }

  /** 内置高亮血条分段格（按格宽等比缩放）。 */
  private paintHpSegments(
    ctx: DrawCtx,
    x: number,
    y: number,
    w: number,
    h: number,
    hp: number,
    maxHp: number,
  ): void {
    const segH = Math.max(2, Math.min(4, h * 0.13));
    const segY = y + h * 0.58;
    const inset = Math.max(2, w * 0.13);
    const gap = Math.max(1, w * 0.05);
    const inner = w - inset * 2;
    if (inner <= 0) return;
    ctx.fillStyle = 'rgba(4, 8, 24, 0.78)';
    ctx.fillRect(x + inset - gap * 0.5, segY - gap * 0.5, inner + gap, segH + gap);
    // 保险丝：分段数超过格子能容纳的上限时改画「一条按比例填充的整条」，
    // 绝不允许把 1px 宽的分段一路画到砖块外面去
    // （曾因此在钢墙行画出贯穿全场的横线）。
    const maxSegments = Math.max(1, Math.floor((inner + gap) / (1 + gap)));
    if (maxHp > maxSegments) {
      const ratio = Math.max(0, Math.min(1, hp / maxHp));
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x + inset, segY, inner * ratio, segH);
      return;
    }
    const segW = Math.max(1, (inner - (maxHp - 1) * gap) / maxHp);
    for (let i = 0; i < maxHp; i++) {
      const sx = x + inset + i * (segW + gap);
      ctx.fillStyle = i < hp ? '#f8fafc' : 'rgba(148, 163, 184, 0.35)';
      ctx.fillRect(sx, segY, segW, segH);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 主循环绘制（全部 drawImage，零路径/渐变/阴影调用）                 */
  /* ---------------------------------------------------------------- */

  private drawAim(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const aim = state.aim;
    if (!aim || !this.aimDotSprite) return;

    // 待发球柔光外晕（亮白核由球贴图本身提供，这里只加外晕）
    if (this.dockGlowSprite) {
      this.blit(ctx, this.dockGlowSprite, aim.originX - 24, aim.originY - 24, 48, 48);
    }

    const dot = this.aimDotSprite;
    const n1 = aim.firstSegmentCount;
    for (let i = 0; i < n1; i++) {
      const point = aim.firstSegment[i]!;
      const dx = point.x - aim.originX;
      const dy = point.y - aim.originY;
      if (dx * dx + dy * dy < AIM_ORIGIN_CLEARANCE * AIM_ORIGIN_CLEARANCE) continue;
      // 从发射口向终点：半径与透明度同时渐隐
      const t = n1 > 1 ? i / (n1 - 1) : 0;
      const size = 7 - 3 * t;
      ctx.globalAlpha = Math.max(0.05, point.alpha * (1 - 0.6 * t));
      this.blit(ctx, dot, point.x - size * 0.5, point.y - size * 0.5, size, size);
    }
    const n2 = aim.secondSegmentCount;
    for (let i = 0; i < n2; i++) {
      const point = aim.secondSegment[i]!;
      const t = n2 > 1 ? i / (n2 - 1) : 0;
      const size = 5 - 2 * t;
      ctx.globalAlpha = Math.max(0.05, point.alpha * 0.7 * (1 - 0.7 * t));
      this.blit(ctx, dot, point.x - size * 0.5, point.y - size * 0.5, size, size);
    }
    ctx.globalAlpha = 1;

    // 首段碰撞命中点：pre-baked 准星光环
    if (aim.hitPoint && this.aimHitSprite) {
      this.blit(ctx, this.aimHitSprite, aim.hitPoint.x - 15, aim.hitPoint.y - 15, 30, 30);
    }
  }

  /**
   * 挡板：本体 + 能量核心 + 端帽 + 底部推进光，跟随手势时带轻微倾角。
   *
   * 全部贴图预烘焙，运行期只有 blit + 1 次 rotate（零分配）。
   *
   * 两处局内掉落相关的特殊处理：
   *   1. 惩罚「间歇隐身」：`paddleHidden` 为真时**整块挡板不画**（连磁力光晕一起藏，
   *      否则光晕会暴露挡板位置，惩罚就失效了）；
   *   2. 奖励「磁力护板」：生效时在挡板上方叠一层吸附光晕（加色）。
   */
  private drawPaddle(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const sprite = this.paddleSprites.get(this.currentSkinId);
    if (!sprite) return;
    const p = state.paddle;

    // 横向速度 → 倾角（平滑跟随，模拟「压杆」）
    const dx = p.x - this.lastPaddleX;
    this.lastPaddleX = p.x;
    this.paddleVelocity = this.paddleVelocity * 0.7 + dx * 0.3;
    const tiltTarget = Math.max(-1, Math.min(1, this.paddleVelocity / 9)) * PADDLE_MAX_TILT;
    this.paddleTilt += (tiltTarget - this.paddleTilt) * 0.2;

    // 惩罚「间歇隐身」：隐身段内不绘制挡板（倾角跟踪照常，避免重新现身时跳一大截）
    if (state.paddleHidden === true) return;

    // 奖励「磁力护板」：挡板上方的吸附光晕（加色叠加，呼吸脉动）
    const aura = this.magnetAuraSprite;
    if (aura && this.dropStacks(state, 'MAGNET') > 0) {
      const pulse = 0.55 + 0.2 * Math.sin(this.clock * 4.2);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = pulse;
      this.blit(
        ctx,
        aura,
        p.x - MAGNET_AURA_W * 0.5,
        p.y - p.height * 0.5 - MAGNET_AURA_H + MAGNET_AURA_OVERLAP,
        MAGNET_AURA_W,
        MAGNET_AURA_H,
      );
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    ctx.save();
    if (this.paddleTilt !== 0) {
      ctx.translate(p.x, p.y);
      ctx.rotate(this.paddleTilt);
      ctx.translate(-p.x, -p.y);
    }

    // 底部推进光（加色）
    const thruster = this.paddleThrusterSprite;
    if (thruster) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.55 + 0.2 * Math.sin(this.clock * 5);
      this.blit(
        ctx,
        thruster,
        p.x - p.width * 0.44,
        p.y + p.height * 0.18,
        p.width * 0.88,
        PADDLE_THRUSTER_H,
      );
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // 本体
    this.blit(ctx, sprite, p.x - p.width * 0.5, p.y - p.height * 0.5, p.width, p.height);

    // 能量核心（加色）
    const core = this.paddleCoreSprite;
    if (core) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.85;
      this.blit(
        ctx,
        core,
        p.x - p.width * 0.42,
        p.y - PADDLE_CORE_H * 0.5,
        p.width * 0.84,
        PADDLE_CORE_H,
      );
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // 端帽（不随本体拉伸，始终保持 crisp）
    const cap = this.paddleCapSprite;
    if (cap) {
      this.blit(
        ctx,
        cap,
        p.x - p.width * 0.5 - PADDLE_CAP_W * 0.5,
        p.y - PADDLE_CAP_H * 0.5,
        PADDLE_CAP_W,
        PADDLE_CAP_H,
      );
      this.blit(
        ctx,
        cap,
        p.x + p.width * 0.5 - PADDLE_CAP_W * 0.5,
        p.y - PADDLE_CAP_H * 0.5,
        PADDLE_CAP_W,
        PADDLE_CAP_H,
      );
    }

    ctx.restore();
  }

  private drawBalls(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const white = this.ballWhiteSprite;
    const overloaded = this.ballOverloadSprite;
    if (!white || !overloaded) return;
    const useOverload = state.damageMultiplier > 1;
    // Milestone 5 / Step 2：Fever 期间使用专属高能球贴图
    const feverOn = state.fever?.active === true;
    const sprite = feverOn
      ? (this.feverBallSprite ?? (useOverload ? overloaded : white))
      : (useOverload ? overloaded : white);
    const diameter = BALL_RADIUS * 2;
    const balls = state.balls;
    const trail = this.feverTrailSprite;
    const trailGlow = this.trailGlowSprite;
    const trails = this.trails;
    let trailDrawn = 0;
    let cometDrawn = 0;
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i]!;
      if (!ball.active) {
        trails.resetSlot(i);
        continue;
      }
      const speed = Math.hypot(ball.vx, ball.vy);

      // 彗星拖尾：历史环形缓冲按速度决定采样数（球越快拖尾越长）
      if (speed > STREAK_MIN_SPEED && cometDrawn < TRAIL_MAX_BALLS && trailGlow) {
        const samples = trails.push(i, ball.x, ball.y);
        const used = Math.min(samples, TRAIL_MAX_SAMPLES, 2 + Math.floor(speed / TRAIL_SPEED_STEP));
        if (used > 1) {
          ctx.globalCompositeOperation = 'lighter';
          const first = samples - used;
          for (let k = 0; k < used; k++) {
            const t = (k + 1) / used;
            const size = diameter * (0.5 + 1.45 * t);
            ctx.globalAlpha = 0.18 + 0.6 * t * t;
            this.blit(
              ctx,
              trailGlow,
              trails.x(i, first + k) - size * 0.5,
              trails.y(i, first + k) - size * 0.5,
              size,
              size,
            );
          }
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        cometDrawn++;
      } else {
        trails.push(i, ball.x, ball.y);
      }

      // Fever 拖尾：沿速度方向回溯两段，零分配（复用同一贴图 + globalAlpha）
      if (feverOn && trail && trailDrawn < FEVER_TRAIL_MAX_BALLS) {
        if (speed > 1) {
          const ux = ball.vx / speed;
          const uy = ball.vy / speed;
          ctx.globalAlpha = 0.3;
          this.blit(
            ctx,
            trail,
            ball.x - ux * FEVER_TRAIL_STEP - ball.radius,
            ball.y - uy * FEVER_TRAIL_STEP - ball.radius,
            diameter * 2.2,
            diameter * 2.2,
          );
          ctx.globalAlpha = 0.15;
          this.blit(
            ctx,
            trail,
            ball.x - ux * FEVER_TRAIL_STEP * 2 - ball.radius,
            ball.y - uy * FEVER_TRAIL_STEP * 2 - ball.radius,
            diameter * 1.8,
            diameter * 1.8,
          );
          ctx.globalAlpha = 1;
        }
        trailDrawn++;
      }
      this.blit(ctx, sprite, ball.x - ball.radius, ball.y - ball.radius, diameter, diameter);
    }
  }

  /** 冲击波光环：定长池遍历，每环 1 次缩放 blit。 */
  private drawRings(ctx: DrawCtx): void {
    const list = this.rings.rings;
    const sprites = this.ringSprites;
    if (sprites.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const r = list[i]!;
      if (!r.active) continue;
      const sprite = sprites[r.colorIndex] ?? sprites[0];
      if (!sprite) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, r.life / r.maxLife));
      const d = r.radius * 2;
      this.blit(ctx, sprite, r.x - r.radius, r.y - r.radius, d, d);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Milestone 5 / Step 2：Fever 边框光效。
   *
   * 4 条预烘焙边贴图各 1 次 blit，强度随剩余时间呼吸，运行期零渐变 / 零 arc。
   */
  private drawFeverFrame(ctx: DrawCtx, state: Readonly<GameSnapshot>): void {
    const fever = state.fever;
    if (!fever || !fever.active) return;
    const top = this.feverEdgeTop;
    const bottom = this.feverEdgeBottom;
    const left = this.feverEdgeLeft;
    const right = this.feverEdgeRight;
    if (!top || !bottom || !left || !right) return;
    const duration = Math.max(0.001, fever.durationSec);
    // 剩余时间比例（1 → 0）+ 呼吸脉冲
    const fade = Math.min(1, Math.max(0, fever.remainingSec / duration));
    const pulse = 0.62 + 0.38 * Math.sin(fever.remainingSec * 11);
    ctx.globalAlpha = Math.min(1, fade * pulse);
    this.blit(ctx, top, 0, 0, LOGICAL_WIDTH, 26);
    this.blit(ctx, bottom, 0, LOGICAL_HEIGHT - 26, LOGICAL_WIDTH, 26);
    this.blit(ctx, left, 0, 0, 26, LOGICAL_HEIGHT);
    this.blit(ctx, right, LOGICAL_WIDTH - 26, 0, 26, LOGICAL_HEIGHT);
    ctx.globalAlpha = 1;
  }

  /** 命中闪白：定长池遍历，每格 1 次缩放 blit（零 arc / 零渐变）。 */
  private drawHitFlashes(ctx: DrawCtx): void {
    const sprite = this.hitFlashSprite;
    if (!sprite) return;
    const list = this.hitFlashes.flashes;
    for (let i = 0; i < list.length; i++) {
      const f = list[i]!;
      if (!f.active) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, (f.life / f.maxLife) * 0.9));
      this.blit(ctx, sprite, f.x - f.size * 0.5, f.y - f.size * 0.5, f.size, f.size);
    }
    ctx.globalAlpha = 1;
  }

  /** 火花：叠加混合的小光点，寿命越短越透明。 */
  private drawSparks(ctx: DrawCtx): void {
    const sprites = this.sparkSprites;
    if (sprites.length === 0) return;
    const list = this.sparks.sparks;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (!s.active) continue;
      const sprite = sprites[s.tint] ?? sprites[0];
      if (!sprite) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, (s.life / s.maxLife) * 1.4));
      this.blit(ctx, sprite, s.x - s.size * 0.5, s.y - s.size * 0.5, s.size, s.size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** 开局揭示的扫描光带（画在揭示前沿，中段最亮）。 */
  private drawIntroScan(ctx: DrawCtx, y: number, progress: number): void {
    const sprite = this.introScanSprite;
    if (!sprite) return;
    ctx.globalAlpha = Math.max(0, Math.min(1, Math.sin(progress * Math.PI)));
    this.blit(ctx, sprite, 0, y - 8, LOGICAL_WIDTH, 16);
    ctx.globalAlpha = 1;
  }

  private updateIntro(dt: number): void {
    if (this.introRemainingSec <= 0) return;
    this.introRemainingSec = Math.max(0, this.introRemainingSec - dt);
  }

  private drawParticles(ctx: DrawCtx): void {
    const list = this.particles.particles;
    const sprites = this.shardSprites;
    if (sprites.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (!p.active) continue;
      // 旋转档：按粒子自身旋转角量化到 4 档预烘焙碎块（零 transform 开销）
      const variant = Math.abs(Math.floor(p.rotation / (Math.PI / SHARD_VARIANTS))) % SHARD_VARIANTS;
      const colorIndex = Math.max(0, Math.min(BRICK_PALETTE.length - 1, p.colorIndex));
      const sprite = sprites[colorIndex * SHARD_VARIANTS + variant] ?? sprites[0];
      if (!sprite) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      this.blit(ctx, sprite, p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  /** 漂浮提示：用预烘焙字形贴图拼装，运行期零字符串分配。 */
  private drawHints(ctx: DrawCtx): void {
    const list = this.hints.hints;
    if (list.length === 0 || this.digitSprites.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const h = list[i]!;
      if (!h.active) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, (h.life / h.maxLife) * 1.6));
      if (h.kind === HINT_COMBO) {
        const value = Math.max(0, Math.min(999, Math.round(h.value)));
        const hundreds = Math.floor(value / 100) % 10;
        const tens = Math.floor(value / 10) % 10;
        const ones = value % 10;
        const digits = value >= 100 ? 3 : value >= 10 ? 2 : 1;
        const total = (digits + 1) * (GLYPH_W + 1) * h.scale;
        let cursor = h.x - total * 0.5;
        const top = h.y - GLYPH_H * 0.5 * h.scale;
        if (this.timesSprite) {
          this.blit(ctx, this.timesSprite, cursor, top, GLYPH_W * h.scale, GLYPH_H * h.scale);
        }
        cursor += (GLYPH_W + 1) * h.scale;
        if (digits === 3) {
          this.blitDigit(ctx, hundreds, cursor, top, h.scale);
          cursor += (GLYPH_W + 1) * h.scale;
        }
        if (digits >= 2) {
          this.blitDigit(ctx, tens, cursor, top, h.scale);
          cursor += (GLYPH_W + 1) * h.scale;
        }
        this.blitDigit(ctx, ones, cursor, top, h.scale);
      } else {
        const sprite = h.kind === HINT_FEVER ? this.feverWordSprite : this.preciseWordSprite;
        if (sprite) {
          const w = sprite.width / SPRITE_SCALE;
          const hh = sprite.height / SPRITE_SCALE;
          this.blit(ctx, sprite, h.x - (w * h.scale) / 2, h.y - (hh * h.scale) / 2, w * h.scale, hh * h.scale);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private blitDigit(ctx: DrawCtx, digit: number, x: number, y: number, scale: number): void {
    const sprite = this.digitSprites[digit];
    if (!sprite) return;
    this.blit(ctx, sprite, x, y, GLYPH_W * scale, GLYPH_H * scale);
  }

  private drawFlash(ctx: DrawCtx): void {
    if (this.flashRemainingMs <= 0 || !this.flashSprite) return;
    const ratio = this.flashRemainingMs / Math.max(1, this.flashTotalMs);
    ctx.globalAlpha = Math.max(0, Math.min(1, this.flashIntensity * ratio));
    this.blit(ctx, this.flashSprite, 0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.globalAlpha = 1;
  }

  /** 连击增长 → 打出 `×N` 街机脉冲（舞台中下侧，不挡砖阵与挡板）。 */
  private syncComboHint(state: Readonly<GameSnapshot>): void {
    const combo = state.combo;
    if (combo > this.lastCombo && combo >= 5) {
      this.hints.spawn(LOGICAL_WIDTH * 0.5, 880, HINT_COMBO, combo, 0.9);
    }
    this.lastCombo = combo;
  }

  private updateFlash(dt: number): void {
    if (this.flashRemainingMs <= 0) return;
    this.flashRemainingMs = Math.max(0, this.flashRemainingMs - dt * 1000);
    if (this.flashRemainingMs === 0) this.flashIntensity = 0;
  }

  /* ---------------------------------------------------------------- */
  /* 精灵烘焙（仅初始化/resize 时执行，允许渐变与路径）                */
  /* ---------------------------------------------------------------- */

  private bakeSprites(): void {
    this.ballWhiteSprite = this.bakeBallSprite(false);
    this.ballOverloadSprite = this.bakeBallSprite(true);
    this.aimDotSprite = this.bakeAimDotSprite();
    this.dockGlowSprite = this.bakeDockGlowSprite();
    this.aimHitSprite = this.bakeAimHitSprite();
    this.flashSprite = this.bakeFlashSprite();

    // 碎块：8 色 × 4 旋转档（主色 + 亮白高光 + 暗边）
    this.shardSprites = [];
    for (const paint of BRICK_PALETTE) {
      for (let v = 0; v < SHARD_VARIANTS; v++) {
        this.shardSprites.push(this.bakeShardSprite(paint, (v * Math.PI) / SHARD_VARIANTS + 0.4));
      }
    }

    // 砖块贴图：按**格宽**缓存（`BrickSpriteCache`），此处不再烘焙固定尺寸的砖面
    this.brickCache.clear();

    // 冲击波光环（3 色）
    this.ringSprites = [
      this.bakeRingSprite('#7dd3fc', '#38bdf8'),
      this.bakeRingSprite('#fde68a', '#f59e0b'),
      this.bakeRingSprite('#fbcfe8', '#ff4d9d'),
    ];

    // 连击字形
    this.digitSprites = [];
    for (let d = 0; d <= 9; d++) {
      this.digitSprites.push(this.bakeGlyphSprite(String(d), '#ffffff', '#38bdf8'));
    }
    this.timesSprite = this.bakeGlyphSprite('×', '#ffffff', '#38bdf8');
    this.feverWordSprite = this.bakeWordSprite('FEVER!', '#fff7ed', '#f97316');
    this.preciseWordSprite = this.bakeWordSprite('PRECISE!', '#ecfeff', '#06b6d4');

    // Milestone 5 / Step 2：Fever 相关贴图一次性烘焙（运行期只允许 drawImage）
    this.feverBallSprite = this.bakeFeverBallSprite();
    this.feverTrailSprite = this.bakeFeverTrailSprite();
    this.feverEdgeTop = this.bakeFeverEdge('top');
    this.feverEdgeBottom = this.bakeFeverEdge('bottom');
    this.feverEdgeLeft = this.bakeFeverEdge('left');
    this.feverEdgeRight = this.bakeFeverEdge('right');

    this.paddleSprites.clear();
    for (const id of PADDLE_SKIN_IDS) {
      this.paddleSprites.set(id, this.bakePaddleSprite(id));
    }
    // 挡板能量件：能量核心 / 端帽 / 底部推进光
    this.paddleCoreSprite = this.bakePaddleCoreSprite();
    this.paddleCapSprite = this.bakePaddleCapSprite();
    this.paddleThrusterSprite = this.bakePaddleThrusterSprite();

    // 打击感三件套：命中闪白 / 火花光点 / 彗星拖尾柔光点
    this.hitFlashSprite = this.bakeHitFlashSprite();
    this.sparkSprites = [
      this.bakeSparkSprite('#e0f2fe'),
      this.bakeSparkSprite('#fde68a'),
      this.bakeSparkSprite('#7dd3fc'),
      this.bakeSparkSprite('#fbcfe8'),
    ];
    this.trailGlowSprite = this.bakeTrailGlowSprite();
    this.introScanSprite = this.bakeIntroScanSprite();
    this.deathLineSprite = this.bakeDeathLineSprite();
    this.beamSprite = this.bakeBeamSprite();
    this.netSprite = this.bakeNetSprite();

    // 局内掉落道具：21 张胶囊贴图（按 DropId 预烘焙，运行期只 blit）
    this.dropCache.build();
    // 磁力护板：挡板上方的吸附光晕
    this.magnetAuraSprite = this.bakeMagnetAuraSprite();
  }

  /**
   * 磁力护板光晕：椭圆吸附场 + 磁力线弧（加色叠加）。
   *
   * 只在「磁力护板」生效时绘制，运行时 1 次 blit，不改变主循环的渐变 / arc 口径。
   */
  private bakeMagnetAuraSprite(): AnyCanvas {
    const w = MAGNET_AURA_W;
    const h = MAGNET_AURA_H;
    return this.bakeSprite(w, h, (ctx, cw, ch) => {
      const cx = cw * 0.5;
      const cy = ch * 0.72;

      // —— 底部最亮的吸附核心 ——
      const core = ctx.createRadialGradient(cx, cy, 1, cx, cy, ch * 0.62);
      core.addColorStop(0, 'rgba(196, 181, 253, 0.62)');
      core.addColorStop(0.4, 'rgba(129, 140, 248, 0.26)');
      core.addColorStop(1, 'rgba(99, 102, 241, 0)');
      ctx.fillStyle = core;
      ctx.fillRect(0, 0, cw, ch);

      // —— 上方扩散的磁场雾 ——
      const haze = ctx.createRadialGradient(cx, cy - ch * 0.18, 2, cx, cy - ch * 0.18, cw * 0.46);
      haze.addColorStop(0, 'rgba(125, 211, 252, 0.34)');
      haze.addColorStop(0.55, 'rgba(56, 189, 248, 0.12)');
      haze.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, cw, ch);

      // —— 磁力线：3 道向上收拢的弧 ——
      ctx.strokeStyle = 'rgba(224, 231, 255, 0.5)';
      ctx.lineWidth = Math.max(1.2, cw * 0.012);
      for (let i = 0; i < 3; i++) {
        const r = cw * (0.2 + i * 0.13);
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
      }

      // —— 中心磁极亮点 ——
      const pole = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, cw * 0.1);
      pole.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
      pole.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = pole;
      ctx.fillRect(cx - cw * 0.12, cy - cw * 0.12, cw * 0.24, cw * 0.24);
    });
  }

  /** 激光束贴图：横向渐变（白芯 + 橙辉），运行时纵向拉伸。 */
  private bakeBeamSprite(): AnyCanvas {
    return this.bakeSprite(BEAM_WIDTH, 32, (ctx, w, h) => {
      const beam = ctx.createLinearGradient(0, 0, w, 0);
      beam.addColorStop(0, 'rgba(56, 189, 248, 0)');
      beam.addColorStop(0.32, 'rgba(251, 146, 60, 0.7)');
      beam.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
      beam.addColorStop(0.68, 'rgba(251, 146, 60, 0.7)');
      beam.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(0, 0, w, h);
    });
  }

  /** 能量护网贴图：带刻度的横向能量线，运行时横向拉伸到墙宽。 */
  private bakeNetSprite(): AnyCanvas {
    return this.bakeSprite(172, NET_HEIGHT, (ctx, w, h) => {
      const cy = h / 2;
      const glow = ctx.createLinearGradient(0, 0, 0, h);
      glow.addColorStop(0, 'rgba(56, 189, 248, 0)');
      glow.addColorStop(0.5, 'rgba(56, 189, 248, 0.5)');
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(224, 242, 254, 0.95)';
      ctx.fillRect(0, cy - 1, w, 2);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.8)';
      for (let x = 4; x < w; x += 12) {
        ctx.fillRect(x, cy - 4, 2, 8);
      }
    });
  }

  /** 创建一块超采样精灵贴图并交给 `draw` 绘制（逻辑坐标）。 */
  private bakeSprite(
    logicalW: number,
    logicalH: number,
    draw: (ctx: SkinDrawContext, w: number, h: number) => void,
  ): AnyCanvas {
    const canvas = this.adapter.createOffscreenCanvas(
      Math.max(1, Math.ceil(logicalW * SPRITE_SCALE)),
      Math.max(1, Math.ceil(logicalH * SPRITE_SCALE)),
    );
    const ctx = this.requireCtx(canvas);
    ctx.setTransform(SPRITE_SCALE, 0, 0, SPRITE_SCALE, 0, 0);
    draw(ctx as unknown as SkinDrawContext, logicalW, logicalH);
    return canvas;
  }

  /**
   * 创建一块**按指定分辨率**烘焙的大图层贴图（视差背景 / 暗角用）。
   *
   * 与 `bakeSprite` 的区别：不超采样，而是按 `scale` 直接落像素 ——
   * 视差层与暗角都是大面积柔和内容，半分辨率足够，能省下数 MB 内存。
   */
  private bakeLayer(
    logicalW: number,
    logicalH: number,
    scale: number,
    draw: (ctx: SkinDrawContext, w: number, h: number) => void,
  ): AnyCanvas {
    const canvas = this.adapter.createOffscreenCanvas(
      Math.max(1, Math.ceil(logicalW * scale)),
      Math.max(1, Math.ceil(logicalH * scale)),
    );
    const ctx = this.requireCtx(canvas);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    draw(ctx as unknown as SkinDrawContext, logicalW, logicalH);
    return canvas;
  }

  /** 挡板能量核心：横向亮芯（白 → 青 → 透明），运行时沿挡板拉伸。 */
  private bakePaddleCoreSprite(): AnyCanvas {
    const w = 116;
    const h = PADDLE_CORE_H;
    return this.bakeSprite(w, h, (ctx, cw, ch) => {
      const g = ctx.createLinearGradient(0, 0, cw, 0);
      g.addColorStop(0, 'rgba(125,211,252,0)');
      g.addColorStop(0.18, 'rgba(165,225,255,0.8)');
      g.addColorStop(0.5, 'rgba(240,252,255,0.98)');
      g.addColorStop(0.82, 'rgba(165,225,255,0.8)');
      g.addColorStop(1, 'rgba(125,211,252,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, ch * 0.34, cw, ch * 0.3);
      const halo = ctx.createRadialGradient(cw * 0.5, ch * 0.5, 0.5, cw * 0.5, ch * 0.5, cw * 0.28);
      halo.addColorStop(0, 'rgba(125,211,252,0.5)');
      halo.addColorStop(1, 'rgba(125,211,252,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, cw, ch);
    });
  }

  /** 挡板端帽：竖向亮柱 + 外发光（始终 crisp，不随本体拉伸）。 */
  private bakePaddleCapSprite(): AnyCanvas {
    const w = PADDLE_CAP_W;
    const h = PADDLE_CAP_H;
    return this.bakeSprite(w, h, (ctx, cw, ch) => {
      const halo = ctx.createRadialGradient(cw * 0.5, ch * 0.5, 0.5, cw * 0.5, ch * 0.5, cw * 0.9);
      halo.addColorStop(0, 'rgba(191,219,254,0.85)');
      halo.addColorStop(1, 'rgba(125,211,252,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, cw, ch);
      const g = ctx.createLinearGradient(0, 0, cw, 0);
      g.addColorStop(0, 'rgba(59,130,246,0.45)');
      g.addColorStop(0.5, 'rgba(219,242,255,0.92)');
      g.addColorStop(1, 'rgba(59,130,246,0.45)');
      ctx.fillStyle = g;
      roundedRectPath(ctx, cw * 0.32, ch * 0.12, cw * 0.36, ch * 0.76, cw * 0.18);
      ctx.fill();
    });
  }

  /** 挡板底部推进光：向下的柔和光锥。 */
  private bakePaddleThrusterSprite(): AnyCanvas {
    const w = 116;
    const h = PADDLE_THRUSTER_H;
    return this.bakeSprite(w, h, (ctx, cw, ch) => {
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, 'rgba(186,230,253,0.75)');
      g.addColorStop(0.35, 'rgba(96,165,250,0.32)');
      g.addColorStop(1, 'rgba(56,189,248,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cw * 0.28, 0);
      ctx.lineTo(cw * 0.72, 0);
      ctx.lineTo(cw * 0.94, ch);
      ctx.lineTo(cw * 0.06, ch);
      ctx.closePath();
      ctx.fill();
      const core = ctx.createRadialGradient(cw * 0.5, 0, 1, cw * 0.5, 0, cw * 0.22);
      core.addColorStop(0, 'rgba(255,255,255,0.9)');
      core.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = core;
      ctx.fillRect(cw * 0.28, 0, cw * 0.44, ch * 0.6);
    });
  }

  /** 彗星拖尾柔光点（加色叠加用）。 */
  private bakeTrailGlowSprite(): AnyCanvas {
    const size = 32;
    return this.bakeSprite(size, size, (ctx, w) => {
      const c = w * 0.5;
      const glow = ctx.createRadialGradient(c, c, 0.3, c, c, c);
      glow.addColorStop(0, 'rgba(255,255,255,1)');
      glow.addColorStop(0.22, 'rgba(214,236,255,0.78)');
      glow.addColorStop(0.5, 'rgba(140,185,255,0.30)');
      glow.addColorStop(1, 'rgba(80,140,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, w);
    });
  }

  /** 死亡线：红色能量警示带（标题页不画，故独立贴图）。 */
  private bakeDeathLineSprite(): AnyCanvas {
    const w = WALL_RIGHT - WALL_LEFT;
    const h = 26;
    return this.bakeSprite(w, h, (ctx, cw, ch) => {
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, 'rgba(239,29,29,0)');
      g.addColorStop(0.45, 'rgba(239,29,29,0.42)');
      g.addColorStop(0.55, 'rgba(255,110,110,0.55)');
      g.addColorStop(1, 'rgba(239,29,29,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = 'rgba(255,120,120,0.85)';
      ctx.fillRect(0, ch * 0.48, cw, 2);
      ctx.fillStyle = 'rgba(255,150,150,0.55)';
      for (let x = 8; x < cw - 16; x += 30) {
        ctx.beginPath();
        ctx.moveTo(x, ch * 0.72);
        ctx.lineTo(x + 9, ch * 0.72);
        ctx.lineTo(x + 3, ch * 0.9);
        ctx.lineTo(x - 6, ch * 0.9);
        ctx.closePath();
        ctx.fill();
      }
    });
  }

  /** Fever 高能球贴图（玫红 → 金橙渐变，烘焙期创建渐变）。 */
  private bakeFeverBallSprite(): AnyCanvas {
    const logicalDiameter = BALL_RADIUS * 2;
    const size = Math.ceil(logicalDiameter) + 4;
    return this.bakeSprite(size, size, (ctx, w) => {
      const center = w * 0.5;
      const radius = center - 2;
      const glow = ctx.createRadialGradient(center, center, radius * 0.2, center, center, radius);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.45, '#ffd7f0');
      glow.addColorStop(0.75, '#ff4d9d');
      glow.addColorStop(1, 'rgba(255,77,157,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** Fever 拖尾光斑贴图（柔和径向渐变，烘焙期一次创建）。 */
  private bakeFeverTrailSprite(): AnyCanvas {
    const logical = BALL_RADIUS * 3.2;
    return this.bakeSprite(logical, logical, (ctx, w) => {
      const center = w * 0.5;
      const radius = center - 1;
      const glow = ctx.createRadialGradient(center, center, 0, center, center, radius);
      glow.addColorStop(0, 'rgba(255,120,190,0.85)');
      glow.addColorStop(0.5, 'rgba(255,90,160,0.32)');
      glow.addColorStop(1, 'rgba(255,77,157,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** Fever 边框光效贴图（上下左右 4 条，运行期各 1 次 blit）。 */
  private bakeFeverEdge(edge: 'top' | 'bottom' | 'left' | 'right'): AnyCanvas {
    const thickness = 26;
    const horizontal = edge === 'top' || edge === 'bottom';
    // 渐变只沿"厚度方向"变化，因此垂直边只需烘焙 8px 高的色带、水平边只需 8px 宽的色带，
    // 运行期拉伸到全长即可（避免分配 720×26 / 26×1280 的大画布，利于微信端内存）。
    const band = 8;
    return this.bakeSprite(horizontal ? band : thickness, horizontal ? thickness : band, (ctx, w, h) => {
      const gradient = horizontal ? ctx.createLinearGradient(0, 0, 0, h) : ctx.createLinearGradient(0, 0, w, 0);
      if (edge === 'top' || edge === 'left') {
        gradient.addColorStop(0, 'rgba(255,77,157,0.75)');
        gradient.addColorStop(0.55, 'rgba(255,140,60,0.22)');
        gradient.addColorStop(1, 'rgba(255,77,157,0)');
      } else {
        gradient.addColorStop(0, 'rgba(255,77,157,0)');
        gradient.addColorStop(0.45, 'rgba(255,140,60,0.22)');
        gradient.addColorStop(1, 'rgba(255,77,157,0.75)');
      }
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    });
  }

  private bakeBallSprite(overload: boolean): AnyCanvas {
    const size = Math.ceil(BALL_RADIUS * 2) + 4;
    return this.bakeSprite(size, size, (ctx, w) => {
      const center = w * 0.5;
      const radius = center - 2;
      // 烘焙期允许创建径向渐变（主循环内严禁）
      const glow = ctx.createRadialGradient(center, center, radius * 0.2, center, center, radius);
      if (overload) {
        glow.addColorStop(0, '#fff3c4');
        glow.addColorStop(0.45, '#ffb800');
        glow.addColorStop(0.8, '#ff5c00');
        glow.addColorStop(1, 'rgba(255,92,0,0)');
      } else {
        glow.addColorStop(0, '#ffffff');
        glow.addColorStop(0.62, '#ffffff');
        glow.addColorStop(0.85, '#dfe8ff');
        glow.addColorStop(1, 'rgba(255,255,255,0)');
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** 待发球柔光外晕（READY_AIM 阶段让主球一眼可见）。 */
  private bakeDockGlowSprite(): AnyCanvas {
    const size = 48;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      const center = w * 0.5;
      const glow = ctx.createRadialGradient(center, center, 2, center, center, center);
      glow.addColorStop(0, 'rgba(255,255,255,0.85)');
      glow.addColorStop(0.28, 'rgba(191,219,254,0.42)');
      glow.addColorStop(0.65, 'rgba(124,162,255,0.14)');
      glow.addColorStop(1, 'rgba(124,162,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    });
  }

  private bakeAimDotSprite(): AnyCanvas {
    const size = 7;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.5, w * 0.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** 瞄准命中点准星光环（外环 + 四向刻度 + 中心点）。 */
  private bakeAimHitSprite(): AnyCanvas {
    const size = 30;
    return this.bakeSprite(size, size, (ctx, w) => {
      const c = w * 0.5;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c, c, c - 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const angle = (Math.PI / 2) * i;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        ctx.beginPath();
        ctx.moveTo(c + dx * (c - 8), c + dy * (c - 8));
        ctx.lineTo(c + dx * (c - 1), c + dy * (c - 1));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(c, c, 2.2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** 闪白罩层：8×8 纯白（运行时拉伸到全屏，源尺寸刻意不等于逻辑舞台宽）。 */
  private bakeFlashSprite(): AnyCanvas {
    const canvas = this.adapter.createOffscreenCanvas(8, 8);
    const ctx = this.requireCtx(canvas);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 8, 8);
    return canvas;
  }

  /** 碎块贴图：主色 + 亮白高光 + 暗边，按角度预旋转。 */
  private bakeShardSprite(paint: BrickPaint, angle: number): AnyCanvas {
    const size = 6;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(angle);
      ctx.fillStyle = paint.fill;
      ctx.fillRect(-w * 0.36, -h * 0.36, w * 0.72, h * 0.72);
      ctx.fillStyle = paint.dark;
      ctx.fillRect(-w * 0.36, h * 0.16, w * 0.72, h * 0.2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-w * 0.36, -h * 0.36, w * 0.72, h * 0.2);
    });
  }

  /** 命中闪白贴图：中心亮白、向外快速衰减的柔光方块。 */
  private bakeHitFlashSprite(): AnyCanvas {
    const size = 24;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      const c = w * 0.5;
      const glow = ctx.createRadialGradient(c, c, 1, c, c, c);
      glow.addColorStop(0, 'rgba(255,255,255,0.95)');
      glow.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    });
  }

  /** 火花光点贴图（白核 + 染色外晕）。 */
  private bakeSparkSprite(color: string): AnyCanvas {
    const size = 8;
    return this.bakeSprite(size, size, (ctx, w, h) => {
      const c = w * 0.5;
      const glow = ctx.createRadialGradient(c, c, 0.3, c, c, c);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.4, color);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    });
  }

  /** 开局揭示的扫描光带（横向柔光条）。 */
  private bakeIntroScanSprite(): AnyCanvas {
    return this.bakeSprite(LOGICAL_WIDTH, 16, (ctx, w, h) => {
      const band = ctx.createLinearGradient(0, 0, 0, h);
      band.addColorStop(0, 'rgba(125, 211, 252, 0)');
      band.addColorStop(0.42, 'rgba(125, 211, 252, 0.75)');
      band.addColorStop(0.5, 'rgba(255, 255, 255, 0.95)');
      band.addColorStop(0.58, 'rgba(125, 211, 252, 0.75)');
      band.addColorStop(1, 'rgba(125, 211, 252, 0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, 0, w, h);
    });
  }

  /** 能量扩散圆环贴图（外发光 + 亮环）。 */
  private bakeRingSprite(inner: string, outer: string): AnyCanvas {
    const size = 96;
    return this.bakeSprite(size, size, (ctx, w) => {
      const c = w * 0.5;
      const r = c - 6;
      // 环带用渐变而不是硬描边：贴图被拉伸到几百 px 时，硬描边会读成一根「圆圈线」，
      // 柔边环才像真正的能量冲击波。
      const glow = ctx.createRadialGradient(c, c, r * 0.45, c, c, r);
      glow.addColorStop(0, 'rgba(255,255,255,0)');
      glow.addColorStop(0.62, hexWithAlpha(outer, 0.14));
      glow.addColorStop(0.86, hexWithAlpha(outer, 0.4));
      glow.addColorStop(0.94, hexWithAlpha(inner, 0.8));
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.fill();
      // 内侧余晖
      const core = ctx.createRadialGradient(c, c, r * 0.2, c, c, r * 0.82);
      core.addColorStop(0, 'rgba(255,255,255,0)');
      core.addColorStop(1, hexWithAlpha(inner, 0.18));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** 单个字形贴图（描边 + 渐变填充）。 */
  private bakeGlyphSprite(text: string, fill: string, edge: string): AnyCanvas {
    return this.bakeSprite(GLYPH_W, GLYPH_H, (ctx, w, h) => {
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = edge;
      ctx.strokeText(text, w * 0.5, h * 0.52);
      ctx.fillStyle = fill;
      ctx.fillText(text, w * 0.5, h * 0.52);
    });
  }

  /** 单词提示贴图（宽度按文本测量）。 */
  private bakeWordSprite(text: string, fill: string, edge: string): AnyCanvas {
    const probe = this.adapter.createOffscreenCanvas(4, 4);
    const probeCtx = this.requireCtx(probe);
    probeCtx.font = 'bold 26px sans-serif';
    const measured = typeof probeCtx.measureText === 'function' ? probeCtx.measureText(text).width : 120;
    const w = Math.max(40, Math.ceil(measured) + 16);
    const h = 36;
    return this.bakeSprite(w, h, (ctx, cw, ch) => {
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = edge;
      ctx.strokeText(text, cw * 0.5, ch * 0.52);
      ctx.fillStyle = fill;
      ctx.fillText(text, cw * 0.5, ch * 0.52);
    });
  }

  private bakePaddleSprite(skinId: string): AnyCanvas {
    const logicalW = 116;
    const logicalH = 18;
    return this.bakeSprite(logicalW, logicalH, (ctx, w, h) => {
      this.skins.get(skinId).draw(ctx, w, h);
    });
  }

  /**
   * 静态背景（美术重做版）：深空底色 + 战区能量场 + 星空 + 能量导轨 + 顶光梁 + 挡板轨道底座。
   *
   * 关键改动：
   *   - **去掉 16px 战术网格**（那是「工程软件」的观感来源）；
   *   - 战区从「细线边框」改成**带光晕的能量场**（外辉光 + 内侧亮边）；
   *   - 砖阵底部加一层很淡的**能量底座辉光**，让砖阵不悬在真空里；
   *   - 死亡线改为独立贴图（标题页不出现红色警示带）。
   *
   * 全程只烘焙一次，主循环仅 1 次 blit。
   */
  private bakeBackground(): void {
    if (!this.backgroundLayer) return;
    const ctx = this.requireCtx(this.backgroundLayer);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const arenaLeft = ARENA_PADDING_X;
    const arenaRight = ARENA_PADDING_X + ARENA_WIDTH;
    const arenaBottom = ARENA_TOP + ARENA_HEIGHT;

    // —— 深空底色（上靛 → 下近黑）——
    const base = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    base.addColorStop(0, '#0a0f28');
    base.addColorStop(0.32, '#070b1e');
    base.addColorStop(0.72, '#04060f');
    base.addColorStop(1, '#02030a');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // —— 战区能量场：整体柔和底光（而不是生硬的网格）——
    const field = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.5, ARENA_TOP + ARENA_HEIGHT * 0.42, 30,
      LOGICAL_WIDTH * 0.5, ARENA_TOP + ARENA_HEIGHT * 0.5, ARENA_HEIGHT * 0.92,
    );
    field.addColorStop(0, 'rgba(76, 92, 214, 0.30)');
    field.addColorStop(0.45, 'rgba(38, 48, 140, 0.18)');
    field.addColorStop(1, 'rgba(10, 14, 48, 0)');
    ctx.fillStyle = field;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // —— 星点（确定性伪随机，切关不闪烁）——
    let seed = 20261126;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let i = 0; i < 150; i++) {
      const x = random() * LOGICAL_WIDTH;
      const y = HUD_TOP + random() * (LOGICAL_HEIGHT - HUD_TOP - 60);
      const r = random() * 1.4 + 0.3;
      const bright = random();
      ctx.globalAlpha = 0.14 + bright * 0.5;
      ctx.fillStyle = bright > 0.82 ? '#e9d5ff' : bright > 0.5 ? '#c7d8ff' : '#8fa8e8';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      // 少量「十字星芒」，给夜空一点商业游戏的高光感
      if (bright > 0.94) {
        ctx.globalAlpha = 0.5;
        ctx.fillRect(x - r * 4, y - 0.4, r * 8, 0.8);
        ctx.fillRect(x - 0.4, y - r * 4, 0.8, r * 8);
      }
    }
    ctx.globalAlpha = 1;

    // —— 战区边框：带光晕的能量场（外辉光 + 内侧亮边 + 四角节点）——
    const rimOuter = ctx.createLinearGradient(0, ARENA_TOP - 26, 0, ARENA_TOP + 26);
    rimOuter.addColorStop(0, 'rgba(56, 189, 248, 0)');
    rimOuter.addColorStop(0.5, 'rgba(56, 189, 248, 0.20)');
    rimOuter.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = rimOuter;
    ctx.fillRect(arenaLeft - 18, ARENA_TOP - 26, ARENA_WIDTH + 36, 52);
    const rimBottom = ctx.createLinearGradient(0, arenaBottom - 30, 0, arenaBottom + 30);
    rimBottom.addColorStop(0, 'rgba(56, 189, 248, 0)');
    rimBottom.addColorStop(0.5, 'rgba(56, 189, 248, 0.18)');
    rimBottom.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = rimBottom;
    ctx.fillRect(arenaLeft - 18, arenaBottom - 30, ARENA_WIDTH + 36, 60);

    ctx.fillStyle = 'rgba(125, 211, 252, 0.42)';
    ctx.fillRect(arenaLeft - 2, ARENA_TOP, 2, ARENA_HEIGHT);
    ctx.fillRect(arenaRight, ARENA_TOP, 2, ARENA_HEIGHT);
    ctx.fillStyle = 'rgba(186, 230, 253, 0.30)';
    ctx.fillRect(arenaLeft, ARENA_TOP - 1, ARENA_WIDTH, 1.5);
    // 战区下沿：柔和渐隐（不要一条生硬的横线）
    const rimFade = ctx.createLinearGradient(0, arenaBottom - 6, 0, arenaBottom + 6);
    rimFade.addColorStop(0, 'rgba(186,230,253,0)');
    rimFade.addColorStop(0.5, 'rgba(186,230,253,0.26)');
    rimFade.addColorStop(1, 'rgba(186,230,253,0)');
    ctx.fillStyle = rimFade;
    ctx.fillRect(arenaLeft, arenaBottom - 6, ARENA_WIDTH, 12);

    // 四角能量节点
    ctx.fillStyle = 'rgba(191, 219, 254, 0.75)';
    for (const [cx, cy] of [
      [arenaLeft - 1, ARENA_TOP - 1],
      [arenaRight - 1, ARENA_TOP - 1],
      [arenaLeft - 1, arenaBottom - 1],
      [arenaRight - 1, arenaBottom - 1],
    ] as const) {
      ctx.fillRect(cx - 3, cy - 3, 7, 7);
    }

    // —— 砖阵底座辉光：让砖阵坐在一层能量台上，而不是悬在真空里 ——
    const pedestal = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.5, arenaBottom - 18, 20,
      LOGICAL_WIDTH * 0.5, arenaBottom - 18, ARENA_WIDTH * 0.62,
    );
    pedestal.addColorStop(0, 'rgba(129, 140, 248, 0.22)');
    pedestal.addColorStop(0.5, 'rgba(99, 102, 241, 0.09)');
    pedestal.addColorStop(1, 'rgba(79, 70, 229, 0)');
    ctx.fillStyle = pedestal;
    ctx.fillRect(0, arenaBottom - 140, LOGICAL_WIDTH, 190);

    // —— 左右能量导轨（不再是金属刻度尺，而是发光的能量管道）——
    const railWidth = WALL_LEFT;
    const leftRail = ctx.createLinearGradient(0, 0, railWidth, 0);
    leftRail.addColorStop(0, '#070c22');
    leftRail.addColorStop(0.55, '#1b2a63');
    leftRail.addColorStop(1, '#0a1130');
    ctx.fillStyle = leftRail;
    ctx.fillRect(0, WALL_TOP, railWidth, LOGICAL_HEIGHT - WALL_TOP);
    const rightRail = ctx.createLinearGradient(WALL_RIGHT, 0, LOGICAL_WIDTH, 0);
    rightRail.addColorStop(0, '#0a1130');
    rightRail.addColorStop(0.45, '#1b2a63');
    rightRail.addColorStop(1, '#070c22');
    ctx.fillStyle = rightRail;
    ctx.fillRect(WALL_RIGHT, WALL_TOP, LOGICAL_WIDTH - WALL_RIGHT, LOGICAL_HEIGHT - WALL_TOP);
    // 导轨内缘能量线（外侧带柔光）
    const railGlow = ctx.createLinearGradient(WALL_LEFT - 8, 0, WALL_LEFT + 4, 0);
    railGlow.addColorStop(0, 'rgba(56, 189, 248, 0)');
    railGlow.addColorStop(1, 'rgba(125, 211, 252, 0.35)');
    ctx.fillStyle = railGlow;
    ctx.fillRect(WALL_LEFT - 8, WALL_TOP, 12, LOGICAL_HEIGHT - WALL_TOP);
    const railGlowRight = ctx.createLinearGradient(WALL_RIGHT + 4, 0, WALL_RIGHT + 12, 0);
    railGlowRight.addColorStop(0, 'rgba(125, 211, 252, 0.35)');
    railGlowRight.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = railGlowRight;
    ctx.fillRect(WALL_RIGHT - 4, WALL_TOP, 16, LOGICAL_HEIGHT - WALL_TOP);
    ctx.fillStyle = 'rgba(191, 219, 254, 0.8)';
    ctx.fillRect(WALL_LEFT - 1.5, WALL_TOP, 1.5, LOGICAL_HEIGHT - WALL_TOP);
    ctx.fillRect(WALL_RIGHT, WALL_TOP, 1.5, LOGICAL_HEIGHT - WALL_TOP);
    // 能量节段（替代刻度线）
    for (let y = WALL_TOP + 14; y < LOGICAL_HEIGHT; y += 44) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.fillRect(3, y, railWidth - 8, 2);
      ctx.fillRect(WALL_RIGHT + 5, y, railWidth - 8, 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.fillRect(WALL_LEFT - 4, y - 1, 3, 4);
      ctx.fillRect(WALL_RIGHT + 1, y - 1, 3, 4);
    }

    // —— 顶部封顶光梁 ——
    const beam = ctx.createLinearGradient(0, WALL_TOP - 12, 0, WALL_TOP + 26);
    beam.addColorStop(0, 'rgba(56, 189, 248, 0)');
    beam.addColorStop(0.4, 'rgba(56, 189, 248, 0.26)');
    beam.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(WALL_LEFT, WALL_TOP - 12, WALL_RIGHT - WALL_LEFT, 38);
    ctx.fillStyle = 'rgba(191, 219, 254, 0.85)';
    ctx.fillRect(WALL_LEFT, WALL_TOP - 1, WALL_RIGHT - WALL_LEFT, 2);

    // —— 挡板活动轨道能量底座 ——
    const base2 = ctx.createLinearGradient(0, PADDLE_Y - 30, 0, PADDLE_Y + 44);
    base2.addColorStop(0, 'rgba(56, 189, 248, 0)');
    base2.addColorStop(0.45, 'rgba(56, 189, 248, 0.15)');
    base2.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = base2;
    ctx.fillRect(WALL_LEFT, PADDLE_Y - 30, WALL_RIGHT - WALL_LEFT, 74);
    ctx.fillStyle = 'rgba(125, 211, 252, 0.32)';
    ctx.fillRect(WALL_LEFT, PADDLE_Y + 15, WALL_RIGHT - WALL_LEFT, 1.5);
    for (let x = WALL_LEFT + 12; x < WALL_RIGHT - 8; x += 48) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.fillRect(x, PADDLE_Y + 12, 6, 5);
    }
  }

  /**
   * 跨端画布类型桥接：`AnyCanvas` 是结构类型，无法静态匹配 DOM lib 的
   * `CanvasImageSource` 联合；运行时 HTMLCanvasElement / OffscreenCanvas 均为
   * 合法 drawImage 源，断言集中在这一处，禁止散落各处。
   *
   * 同时统计「全屏级 blit」（目的地 ≥ 3/4 舞台宽高），用于监控填充率。
   */
  private blit(
    ctx: DrawCtx,
    src: AnyCanvas,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void {
    if (dw >= LOGICAL_WIDTH * 0.75 && dh >= LOGICAL_HEIGHT * 0.75) {
      this.debug.mainThreadFullScreenBlits++;
    }
    ctx.drawImage(src as CanvasImageSource, dx, dy, dw, dh);
  }

  /* ---------------------------------------------------------------- */
  /* 基础设施                                                          */
  /* ---------------------------------------------------------------- */

  private createLayer(width: number, height: number): AnyCanvas {
    const canvas = this.adapter.createOffscreenCanvas(
      Math.round(width * this.dpr),
      Math.round(height * this.dpr),
    );
    const ctx = this.requireCtx(canvas);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return canvas;
  }

  private configureMainCanvas(width: number, height: number): void {
    if (!this.mainCanvas) return;
    // 结构化断言：微信端的 `wx.createCanvas()` 同样是「可变宽高的 2D 画布」，
    // 用类型断言代替 `as HTMLCanvasElement`，避免产物里出现 DOM 专属类型名
    // （微信包纯净度门禁会扫描 `HTMLCanvasElement` 字面量）。
    const canvas = this.mainCanvas as unknown as { width: number; height: number };
    canvas.width = Math.round(width * this.dpr);
    canvas.height = Math.round(height * this.dpr);
    const ctx = this.requireCtx(this.mainCanvas);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private requireCtx(canvas: AnyCanvas): DrawCtx {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2DRenderer: 2d 上下文不可用');
    return ctx;
  }

  private updateShake(dt: number): void {
    if (this.shakeRemainingMs <= 0) return;
    this.shakeRemainingMs = Math.max(0, this.shakeRemainingMs - dt * 1000);
    if (this.shakeRemainingMs === 0) this.shakeIntensity = 0;
  }
}

/* -------------------------------------------------------------------- */
/* 工具                                                                  */
/* -------------------------------------------------------------------- */

/** 把 `#rrggbb` 转成带透明度的 `rgba()`（仅烘焙期使用）。 */
function hexWithAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * 砖色 → 冲击环配色档（0 青蓝 / 1 金橙 / 2 玫红）。
 *
 * 让碎裂波纹与砖块主色同调，命中反馈更有「同一材质」的统一感。
 */
function ringTintOf(colorIndex: number): number {
  switch (colorIndex % 8) {
    case 0:
    case 6:
      return 1; // 红 / 橙 → 金橙
    case 4:
      return 2; // 紫 → 玫红
    case 2:
    case 5:
      return 0; // 蓝 / 青 → 青蓝
    default:
      return 1; // 绿 / 金 / 钢 → 金橙
  }
}
