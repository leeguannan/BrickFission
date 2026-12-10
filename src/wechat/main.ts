/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏无 DOM 启动入口
 *
 * 对应 `docs/04_WECHAT_ADAPTATION_AND_ROADMAP.md` §1.3 与 Milestone 6 需求：
 * 微信小游戏运行时**没有 DOM / CSS**，因此 Web 端的 `index.html` + `HudController` +
 * `InputController` 全部不可用。本文件提供微信端的等价壳层：
 *
 *   - **画布**：`wx.createCanvas()` 第一次调用是「屏幕主画布」，第二次是「逻辑画布」
 *     （交给 `Canvas2DRenderer` 渲染 720×1280 的游戏画面）；
 *     每帧把逻辑画布整体 blit 到主画布（等比 contain），HUD 直接画在逻辑画布上。
 *   - **输入**：`wx.onTouchStart / onTouchMove / onTouchEnd`；先走 `CanvasHitTester`
 *     判断是否点中了 HUD / 弹窗（UI 点击被消费，不触发战场拖动），否则才是拖动控板 / 瞄准。
 *   - **音频**：`wx.createWebAudioContext()` 通过 `contextFactory` 注入 `WebAudioEngine`；
 *     `wx.onShow / onHide / onAudioInterruptionBegin` → 自动暂停物理并挂起音频。
 *   - **存档**：走 `WechatAdapter`（`wx.getStorageSync` / `setStorageSync`）。
 *
 * 纪律：
 *   1. **零 DOM**：本文件不出现 window / document / navigator / localStorage；
 *   2. **零运行期分配**：快照与脏砖缓冲跨帧复用；
 *   3. **可测**：帧循环、触摸回调都可通过构造参数注入，Node 里可用伪宿主直接驱动。
 */
import { GameEngine } from '../game/core/GameEngine.js';
import {
  FIXED_DT,
  PADDLE_Y,
  REVIVE_BALL_COUNT,
  SKILL_REFILL_COUNT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../game/core/constants.js';
import type { GameEvent, LevelRuntimeConfig, RogueBuffId } from '../game/core/types.js';
import { findRogueBuff } from '../game/core/RogueSystem.js';
import {
  BUILTIN_LEVEL_COUNT,
  getBuiltinLevel,
  getBuiltinRuntimeConfig,
} from '../game/levels/builtinLevels.js';
import {
  STEP3_DEMO_LEVEL_COUNT,
  STEP3_DEMO_LEVELS,
  getStep3RuntimeConfig,
} from '../game/levels/step3Levels.js';
import type { IAudioEngine } from '../game/audio/IAudioEngine.js';
import { WebAudioEngine } from '../game/audio/WebAudioEngine.js';
import {
  CanvasHitTester,
  buildLevelSelectRegions,
  buildModalRegions,
  buildRogueRegions,
  buildShopRegions,
  computeContainViewport,
  computeHudLayout,
  mapDeviceLengthToLogical,
  mapDeviceRectToLogical,
  mapDeviceYToLogical,
  type ContainViewport,
  type HudHitRegion,
  type HudLayout,
  type HudRect,
  type ShopRowState,
} from '../game/platform/CanvasHitTester.js';
import type { AnyCanvas } from '../game/platform/AnyCanvas.js';
import type { PlayerSaveData, SystemMetrics } from '../game/platform/IPlatformAdapter.js';
import {
  buildShareCode,
  evaluateChallenge,
  openChallenge,
} from '../game/levels/challengeSession.js';
import type { ChallengeOutcome, ChallengeSession } from '../game/levels/challengeSession.js';
import { extractChallengeCode } from '../game/levels/challengeCode.js';
import {
  SKIN_CATALOG,
  canAffordSkin,
  canTrialSkin,
  consumeSkillCredit,
  findSkin,
  grantClearReward,
  isSkinUnlocked,
  recordBestTime,
  unlockNextLevel,
  unlockSkin,
} from '../game/platform/Progression.js';
import {
  WechatAdapter,
  type WechatApi,
  type WechatCanvas,
  type WechatMenuButtonRect,
} from '../game/platform/WechatAdapter.stub.js';
import { Canvas2DRenderer, MAX_DPR, type RendererDebugCounters } from '../game/render/Canvas2DRenderer.js';
import {
  CanvasHudRenderer,
  type CanvasHudModel,
  type CanvasLevelSelectModel,
  type CanvasLevelTile,
  type CanvasModalAction,
  type CanvasModalModel,
  type CanvasRogueCard,
  type CanvasRogueModel,
  type CanvasShopEntry,
  type CanvasShopModel,
} from '../game/render/CanvasHudRenderer.js';
import type { DirtyBrickUpdate, GameSnapshot, RenderContextData } from '../game/render/IRenderer.js';
import { RING_COLOR_CYAN, RING_COLOR_GOLD, RING_COLOR_ROSE } from '../game/render/RingEffectPool.js';
import { HINT_FEVER, HINT_PRECISE } from '../game/render/HintPool.js';

/* ------------------------------------------------------------------ */
/* 触摸事件结构（不引用任何 wx 全局类型）                                */
/* ------------------------------------------------------------------ */

/** 单个触点。 */
export interface WechatTouchPoint {
  identifier?: number;
  clientX: number;
  clientY: number;
}

/** 微信触摸事件。 */
export interface WechatTouchEvent {
  touches?: WechatTouchPoint[];
  changedTouches?: WechatTouchPoint[];
}

/**
 * 微信触摸 API（与 `WechatApi` 分开声明，
 * 避免改动既有 `WechatApi` 契约而破坏现有单测的替身实现）。
 */
export interface WechatTouchApi {
  onTouchStart(cb: (event: WechatTouchEvent) => void): void;
  onTouchMove(cb: (event: WechatTouchEvent) => void): void;
  onTouchEnd(cb: (event: WechatTouchEvent) => void): void;
  offTouchStart(cb: (event: WechatTouchEvent) => void): void;
  offTouchMove(cb: (event: WechatTouchEvent) => void): void;
  offTouchEnd(cb: (event: WechatTouchEvent) => void): void;
  /**
   * 触摸被系统取消（**可选**）。
   *
   * 例如来电话、弹出系统手势条、微信收到消息横幅时，宿主会取消当前触摸。
   * 若不处理，`dragging` 会一直保持 true，导致后续触摸被当成「拖动中」而失效，
   * 表现为「松手后挡板还在跟着手指跑」的死锁。
   *
   * 老基础库不提供该 API，调用方必须按「可缺失」处理。
   */
  onTouchCancel?(cb: (event?: WechatTouchEvent) => void): void;
  offTouchCancel?(cb: (event?: WechatTouchEvent) => void): void;
}

/* ------------------------------------------------------------------ */
/* 启动参数                                                            */
/* ------------------------------------------------------------------ */

export interface WechatGameOptions {
  /** 微信宿主对象（默认从 `globalThis.wx` 读取）。 */
  api?: WechatApi;
  /** 触摸宿主（默认从 `globalThis.wx` 读取）。 */
  touchApi?: WechatTouchApi;
  /** 激励视频广告位 ID。 */
  adUnitId?: string;
  /** 帧循环调度（默认 `globalThis.requestAnimationFrame`）。 */
  raf?: (cb: (time: number) => void) => number;
  /** 帧循环取消。 */
  caf?: (id: number) => void;
  /** 高精度时间（默认 `globalThis.performance.now`）。 */
  now?: () => number;
  /** 构造后是否自动 `start()`（默认 true）。 */
  autoStart?: boolean;
}

/** 单帧 dt 上限：切后台回来后不出现超大跳步。 */
const MAX_FRAME_DT = 1 / 20;
/** 击碎单砖的粒子数（与 Web 端口径一致）。 */
const PARTICLE_COUNTS = [2, 3] as const;

/* ------------------------------------------------------------------ */
/* 应用主体                                                            */
/* ------------------------------------------------------------------ */

/**
 * 微信端游戏壳层。
 *
 * 与 Web 端 `GameApp`（`src/app/main.ts`）共享同一套内核与商业化口径，
 * 差别只在外壳：没有 DOM，所有 UI 都是 Canvas 绘制 + 命中区检测。
 */
export class WechatGameApp {
  private readonly api: WechatApi;
  private readonly touchApi: WechatTouchApi;
  private readonly adapter: WechatAdapter;
  private readonly audio: IAudioEngine;
  private readonly renderer: Canvas2DRenderer;

  // 三者均由 `rebuildLayout()` 统一重建（构造函数内即完成首次赋值）。
  private hud!: CanvasHudRenderer;
  private hitTester!: CanvasHitTester;
  private layout!: HudLayout;

  private engine: GameEngine;
  private readonly save: PlayerSaveData;

  private levelIndex = 0;
  private muted = false;
  private resultShown = false;
  /** 激励广告免费试用的皮肤 ID（仅本局有效，不写入存档）。 */
  private trialSkinId: string | null = null;
  /** 本关初始技能配额（每关重置，不写盘）。 */
  private levelQuota = { multi: 0, triple: 0 };
  /** 全局额外技能库存（写盘，跨关保留）。 */
  private extraStock = { multi: 0, triple: 0 };
  /** 最近一次通关的基础金币（翻倍时复用）。 */
  private winBaseCoins = 0;
  private winElapsedSec = 0;
  /** Milestone 8 / Step 4：当前挑战会话（好友转发进入的挑战局）。 */
  private challengeSession: ChallengeSession | null = null;
  /** Milestone 8 / Step 4：本次结算的挑战结论。 */
  private challengeOutcome: ChallengeOutcome | null = null;

  /** 跨帧复用的脏砖缓冲（零 GC）。 */
  private readonly dirtyBricks: DirtyBrickUpdate[] = [];
  /** 跨帧复用的快照对象（零 GC）。 */
  private readonly snapshot: GameSnapshot;

  private modal: CanvasModalModel | null = null;
  /* Milestone 7 / Step 3：三选一词条面板 */
  private rogue: CanvasRogueModel | null = null;
  private rogueOptions: RogueBuffId[] = [];
  private readonly modalHandlers: (() => void)[] = [];
  private shop: CanvasShopModel | null = null;
  private readonly shopRows: ShopRowState[] = [];
  /** 选关面板（经典 20 关 / Step 3 挑战关分页）。 */
  private levelSelect: CanvasLevelSelectModel | null = null;
  private levelSelectTab: 'classic' | 'step3' = 'classic';

  /** 弹窗是否因为 UI 而暂停了物理（关闭时需要恢复）。 */
  private pausedByUi = false;

  private screenWidth = 0;
  private screenHeight = 0;
  /**
   * 屏幕像素密度（**已封顶**）。
   *
   * 3× 屏按 3 倍像素渲染会让填充率暴涨 2.25 倍，微信端表现为明显发热与掉帧，
   * 因此与 `Canvas2DRenderer.MAX_DPR` 保持同一口径：统一封顶 2×。
   */
  private dpr = 1;
  /** 逻辑画布到屏幕的等比缩放与偏移（contain）。 */
  private viewScale = 1;
  private viewOffsetX = 0;
  private viewOffsetY = 0;
  /** 胶囊按钮矩形（设备 CSS 像素）；宿主不支持探测时为 null。 */
  private capsuleDeviceRect: WechatMenuButtonRect | null = null;
  /** 胶囊按钮矩形（逻辑坐标 720×1280）；宿主不支持探测时为 null。 */
  private capsuleLogicalRect: HudRect | null = null;
  /** 底部 Banner 是否可见（布局重建时需要保留）。 */
  private bannerVisible = false;

  private mainCanvas: WechatCanvas | null = null;
  private mainCtx: CanvasRenderingContext2D | null = null;
  /** 预烘焙的屏幕底板（深空渐变 + 舞台微光边框），每帧只 blit 不新建渐变。 */
  private backdropCanvas: AnyCanvas | null = null;
  private logicCanvas: WechatCanvas | null = null;
  private logicCtx: CanvasRenderingContext2D | null = null;

  private dragging = false;
  private lastTouchX = 0;
  private unlocked = false;

  /**
   * 上一帧是否处于「静态帧」（用于跳帧判定）。
   *
   * 语义：从「动」切到「静」时仍要补画最后一帧；从「静」切到「动」必然重画。
   */
  private lastStaticFrame = false;
  /** 上一次呈现时的瞄准角度（READY_AIM 静态判定用）。 */
  private lastStaticAimAngle = Number.NaN;

  private rafId = 0;
  private lastFrameAt = 0;
  private running = false;

  private readonly raf: (cb: (time: number) => void) => number;
  private readonly caf: (id: number) => void;
  private readonly now: () => number;

  constructor(options: WechatGameOptions = {}) {
    const host = (globalThis as { wx?: WechatApi & WechatTouchApi }).wx;
    this.api = options.api ?? (host as WechatApi);
    this.touchApi = options.touchApi ?? (host as unknown as WechatTouchApi);
    if (!this.api) {
      throw new Error('微信入口需要宿主对象：请注入 options.api，或在微信环境提供 globalThis.wx。');
    }
    this.raf =
      options.raf ??
      ((cb: (time: number) => void) =>
        (globalThis as unknown as { requestAnimationFrame: (c: (t: number) => void) => number })
          .requestAnimationFrame(cb));
    this.caf =
      options.caf ??
      ((id: number) => {
        const g = globalThis as unknown as { cancelAnimationFrame?: (i: number) => void };
        g.cancelAnimationFrame?.(id);
      });
    this.now =
      options.now ??
      (() => {
        const g = globalThis as unknown as { performance?: { now(): number } };
        return g.performance ? g.performance.now() : Date.now();
      });

    this.adapter = new WechatAdapter({ api: this.api, adUnitId: options.adUnitId });
    this.audio = new WebAudioEngine({
      contextFactory: () => this.adapter.createAudioContext() as unknown as AudioContext,
    });
    this.save = this.adapter.loadSaveData();
    this.muted = this.save.muted;
    this.engine = this.createEngine(getBuiltinRuntimeConfig(0));
    // 初始瞄准角度作为「上一帧画面」的基准，避免首帧被误判为画面变化。
    this.lastStaticAimAngle = this.engine.currentAimAngle;

    this.renderer = new Canvas2DRenderer({
      adapter: this.adapter,
      gridProvider: () => this.engine.grid,
    });

    const metrics = this.adapter.getSystemMetrics();
    this.screenWidth = metrics.width;
    this.screenHeight = metrics.height;
    this.dpr = Math.min(MAX_DPR, metrics.dpr > 0 ? metrics.dpr : 1);
    // 胶囊按钮真实矩形（设备 CSS 像素）：宿主不支持探测时为 null，
    // 布局会回退到 `CanvasHitTester` 的保守估计值。
    this.capsuleDeviceRect = this.adapter.getMenuButtonRect();
    this.updateViewTransform();
    this.rebuildLayout(metrics);

    this.snapshot = {
      phase: 'READY_AIM',
      levelId: this.engine.levelId,
      levelNo: 1,
      paddle: this.engine.paddle,
      balls: this.engine.physics.balls,
      activeBallCount: 0,
      aim: null,
      combo: 0,
      remainingBreakable: 0,
      totalBreakable: 0,
      speedMultiplier: 1,
      damageMultiplier: 1,
      endgameAssist: false,
      paddleSkinId: this.effectiveSkinId,
      muted: this.muted,
    };

    if (options.autoStart !== false) this.start();
  }

  /* ---------------------------------------------------------------- */
  /* 生命周期                                                          */
  /* ---------------------------------------------------------------- */

  /** 启动：建画布、渲染层、绑定触摸与前后台监听、起帧循环。 */
  start(): void {
    if (this.running) return;
    const metrics = this.adapter.getSystemMetrics();
    this.screenWidth = metrics.width;
    this.screenHeight = metrics.height;
    this.dpr = Math.min(MAX_DPR, metrics.dpr > 0 ? metrics.dpr : 1);

    // 第 1 次 createCanvas → 屏幕主画布；第 2 次 → 逻辑画布。
    this.mainCanvas = this.api.createCanvas();
    this.mainCanvas.width = Math.max(1, Math.round(this.screenWidth * this.dpr));
    this.mainCanvas.height = Math.max(1, Math.round(this.screenHeight * this.dpr));
    this.mainCtx = this.mainCanvas.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    this.mainCtx?.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.logicCanvas = this.api.createCanvas();
    this.logicCtx = this.logicCanvas.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    this.renderer.init(this.logicCanvas as unknown as AnyCanvas, WORLD_WIDTH, WORLD_HEIGHT, 1);
    this.renderer.setSkin(this.effectiveSkinId);
    this.updateViewTransform();
    // 视口变换确定后重建一次布局（胶囊矩形 → 逻辑坐标的映射依赖 viewScale/offset）。
    this.rebuildLayout(metrics);

    this.touchApi.onTouchStart(this.onTouchStart);
    this.touchApi.onTouchMove(this.onTouchMove);
    this.touchApi.onTouchEnd(this.onTouchEnd);
    // 触摸被系统取消（来电 / 系统手势）时复位拖动状态，避免「松手后仍在拖动」的死锁。
    this.touchApi.onTouchCancel?.(this.onTouchCancel);

    this.adapter.onLifecycleChange((state) => {
      // 切后台 / 音频被打断：自动暂停物理并挂起音频（docs/04 §2 合规红线）。
      this.audio.setBackground(state === 'hide');
      if (state === 'hide') {
        this.engine.pause();
        this.audio.setPaused(true);
      } else {
        // 回到前台（或音频打断结束）：iOS 上音频上下文状态可能是 'interrupted'，
        // 这里重新 unlock/resume 一次，否则会出现「回前台后一直静音」。
        void this.audio.unlock();
        // 系统在后台可能清掉画布内容，回前台必须补画一帧。
        this.lastStaticFrame = false;
      }
    });
    // 注意：这里只重建布局，不回灌适配器，避免 setBannerVisible ↔ onBannerVisibilityChange 互相递归。
    this.adapter.onBannerVisibilityChange((visible) => this.applyBannerLayout(visible));
    // 内存告警：适配器已主动触发一次 GC，这里再释放本层可丢弃的引用。
    this.adapter.onMemoryWarning(() => this.releaseMemory());

    this.audio.setMuted(this.muted);
    this.adapter.writeSaveData(this.save);

    // Milestone 8 / Step 4：好友转发进入 → 启动参数里带挑战码。
    this.adapter.onShowQuery((query) => this.applyChallengeQuery(query));
    this.applyChallengeQuery(this.adapter.getLaunchQuery());

    this.running = true;
    this.lastFrameAt = this.now();
    this.rafId = this.raf(this.frame);
  }

  /** 停止帧循环并释放监听（离场 / 单元测试收尾）。 */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.caf(this.rafId);
    this.touchApi.offTouchStart(this.onTouchStart);
    this.touchApi.offTouchMove(this.onTouchMove);
    this.touchApi.offTouchEnd(this.onTouchEnd);
    this.touchApi.offTouchCancel?.(this.onTouchCancel);
  }

  /** 释放全部资源（渲染层、音频、适配器）。 */
  dispose(): void {
    this.stop();
    this.renderer.dispose();
    this.audio.dispose();
    this.adapter.dispose();
  }

  /* ---------------------------------------------------------------- */
  /* 主循环                                                            */
  /* ---------------------------------------------------------------- */

  private readonly frame = (time: number): void => {
    if (!this.running) return;
    this.rafId = this.raf(this.frame);
    const dt = Math.min(MAX_FRAME_DT, (time - this.lastFrameAt) / 1000 || FIXED_DT);
    this.lastFrameAt = time;

    this.engine.update(dt);
    this.consumeEvents();
    this.renderFrameIfNeeded(dt);

    this.audio.setIntensity(this.engine.activeBallCount, this.engine.currentSpeedMultiplier);
    this.audio.update(dt);
  };

  /**
   * 手动推进一帧（测试用：注入伪宿主时不必依赖真实 rAF）。
   *
   * @param dtSec 本帧时长（秒）。
   */
  stepFrame(dtSec: number = FIXED_DT): void {
    this.engine.update(dtSec);
    this.consumeEvents();
    this.renderFrameIfNeeded(dtSec);
    this.audio.setIntensity(this.engine.activeBallCount, this.engine.currentSpeedMultiplier);
    this.audio.update(dtSec);
  }

  /**
   * 静态帧跳帧（微信端功耗优化）。
   *
   * 微信端每帧要把 720×1280 的逻辑画布整块缩放 blit 到屏幕主画布，
   * 在「瞄准中 / 暂停」这类画面完全静止的阶段，这块全屏 blit 是纯浪费
   * （GPU 填充率与功耗的主要来源）。
   *
   * 判定「画面静止」的条件（全部满足才跳帧）：
   * - 阶段为 `READY_AIM` / `PAUSED` / `ROGUE_CHOICE`（物理已停）；
   * - 没有任何弹窗 / 商店 / 三选一面板（面板期间保持逐帧刷新）；
   * - 没有存活粒子、没有屏幕震动；
   * - `READY_AIM` 阶段瞄准角度未变化。
   *
   * **边界保证**：一旦从「动」变「静」，仍会补画最后一帧（保证画面正确）；
   * 从「静」变「动」必然重画。渲染层的离屏砖层缓存与全部调试计数保持不变
   * （跳帧只是不重复画同样的像素，不影响砖层增量重绘语义）。
   */
  private renderFrameIfNeeded(dt: number): void {
    const staticNow = this.isStaticScene();
    if (!staticNow || !this.lastStaticFrame) {
      this.renderFrame(dt);
    }
    this.lastStaticFrame = staticNow;
    this.lastStaticAimAngle = this.engine.currentAimAngle;
  }

  /** 当前画面是否处于「完全静止」状态（可安全跳过重绘与全屏 blit）。 */
  private isStaticScene(): boolean {
    const phase = this.engine.currentPhase;
    if (phase !== 'READY_AIM' && phase !== 'PAUSED' && phase !== 'ROGUE_CHOICE') return false;
    if (this.modal || this.shop || this.rogue) return false;
    if (this.renderer.getActiveParticleCount() > 0) return false;
    if (this.renderer.hasActiveShake()) return false;
    if (this.renderer.hasActiveEffects()) return false;
    if (phase === 'READY_AIM') {
      // 瞄准角度变了 → 瞄准线要重画。
      if (this.engine.currentAimAngle !== this.lastStaticAimAngle) return false;
      // 挡板还在滑向目标位置 → 画面仍在动，等它停稳再跳帧。
      if (this.engine.paddle.x !== this.engine.paddle.targetX) return false;
    }
    return true;
  }

  /**
   * 内存告警 / 切关时的内存回收。
   *
   * - 主动触发一次 GC（宿主支持时生效）；
   * - 丢掉瞄准预测（每帧新建的数组）与脏砖缓冲的引用；
   * - 标记下一帧必须重画（砖阵可能已变化）。
   */
  private releaseMemory(): void {
    this.adapter.triggerGarbageCollect();
    this.dirtyBricks.length = 0;
    this.snapshot.aim = null;
    this.lastStaticFrame = false;
  }

  private renderFrame(dt: number): void {
    const e = this.engine;
    this.dirtyBricks.length = 0;

    const s = this.snapshot;
    s.phase = e.currentPhase;
    s.levelId = e.levelId;
    s.levelNo = this.levelIndex + 1;
    s.paddle = e.paddle;
    s.balls = e.physics.balls;
    s.activeBallCount = e.activeBallCount;
    s.aim = e.currentPhase === 'READY_AIM' ? e.predictAim() : null;
    s.combo = e.combo;
    s.remainingBreakable = e.remainingBreakable;
    s.totalBreakable = e.grid.totalBreakable;
    s.speedMultiplier = e.currentSpeedMultiplier;
    s.damageMultiplier = e.damageMultiplier();
    s.endgameAssist = e.isEndgameAssistActive;
    s.paddleSkinId = this.effectiveSkinId;
    s.muted = this.muted;
    s.fever = e.feverSnapshot;

    const data: RenderContextData = {
      engineState: s,
      dirtyBricks: this.dirtyBricks,
      // Step 3「旋转靶心」会把整块砖阵重新排布，脏砖增量重绘不够用，
      // 必须按引擎的「砖阵布局已变」标记整层重建（与 Web 端保持一致）。
      fullRebuildBricks: e.consumeBrickLayoutDirty(),
    };
    this.renderer.render(data, dt);

    // HUD 画在逻辑画布上（与游戏画面同一张画布）。
    if (this.logicCtx) {
      this.hud.draw(this.logicCtx, this.buildHudModel());
    }

    // 逻辑画布整体 blit 到屏幕主画布（等比 contain）。
    this.presentToScreen();
  }

  /**
   * 把逻辑画布缩放绘制到屏幕主画布。
   *
   * 长屏上下不再留生硬纯黑条：先 blit 一张**预烘焙**的深空底板
   * （#040817 → #081230 渐变 + 舞台四周柔和微光边框），再叠逻辑舞台。
   */
  private presentToScreen(): void {
    const ctx = this.mainCtx;
    const canvas = this.logicCanvas;
    if (!ctx || !canvas) return;
    if (this.backdropCanvas) {
      ctx.drawImage(
        this.backdropCanvas as unknown as CanvasImageSource,
        0,
        0,
        this.screenWidth,
        this.screenHeight,
      );
    } else {
      ctx.clearRect(0, 0, this.screenWidth, this.screenHeight);
      ctx.fillStyle = '#040817';
      ctx.fillRect(0, 0, this.screenWidth, this.screenHeight);
    }
    const drawWidth = WORLD_WIDTH * this.viewScale;
    const drawHeight = WORLD_HEIGHT * this.viewScale;
    ctx.drawImage(
      canvas as unknown as CanvasImageSource,
      this.viewOffsetX,
      this.viewOffsetY,
      drawWidth,
      drawHeight,
    );
  }

  /**
   * 预烘焙屏幕底板（深空渐变 + 星云微光 + 舞台微光边框）。
   *
   * 只在视口变换变化时执行一次；主循环内只做 1 次 drawImage，零渐变创建、零分配。
   */
  private bakeBackdrop(): void {
    if (!this.mainCanvas) return;
    const w = this.screenWidth;
    const h = this.screenHeight;
    if (w <= 0 || h <= 0) return;
    const canvas = this.adapter.createOffscreenCanvas(Math.round(w * this.dpr), Math.round(h * this.dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, '#040817');
    base.addColorStop(1, '#081230');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    const nebula = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    nebula.addColorStop(0, 'rgba(46, 58, 148, 0.32)');
    nebula.addColorStop(1, 'rgba(4, 8, 23, 0)');
    ctx.fillStyle = nebula;
    ctx.fillRect(0, 0, w, h);

    const stageX = this.viewOffsetX;
    const stageY = this.viewOffsetY;
    const stageW = WORLD_WIDTH * this.viewScale;
    const stageH = WORLD_HEIGHT * this.viewScale;
    const glow = Math.max(2, 12 * this.viewScale);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = glow;
    ctx.strokeRect(stageX - glow * 0.5, stageY - glow * 0.5, stageW + glow, stageH + glow);
    const edge = Math.max(1, 2 * this.viewScale);
    ctx.strokeStyle = 'rgba(124, 162, 255, 0.34)';
    ctx.lineWidth = edge;
    ctx.strokeRect(stageX - edge * 0.5, stageY - edge * 0.5, stageW + edge, stageH + edge);

    this.backdropCanvas = canvas;
  }

  /** 计算逻辑画布到屏幕主画布的等比缩放与居中偏移。 */
  private updateViewTransform(): void {
    const viewport = this.containViewport();
    this.viewScale = viewport.scale;
    this.viewOffsetX = viewport.offsetX;
    this.viewOffsetY = viewport.offsetY;
    this.bakeBackdrop();
  }

  /* ---------------------------------------------------------------- */
  /* 事件路由                                                          */
  /* ---------------------------------------------------------------- */

  private consumeEvents(): void {
    const events = this.engine.drainEvents();
    for (let i = 0; i < events.length; i += 1) {
      this.routeEvent(events[i]!);
    }
  }

  private routeEvent(event: GameEvent): void {
    switch (event.type) {
      case 'BRICK_HIT': {
        this.audio.playBrickHit(event.combo);
        const cell = this.engine.grid.at(event.col, event.row);
        this.dirtyBricks.push({
          col: event.col,
          row: event.row,
          cell: cell ?? { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 },
          destroyed: event.destroyed,
        });
        if (event.destroyed) {
          const count = PARTICLE_COUNTS[Math.floor(Math.random() * PARTICLE_COUNTS.length)]!;
          this.renderer.spawnBrickParticles(event.x, event.y, event.color, count);
        }
        break;
      }
      case 'WALL_HIT':
        this.audio.playWallHit();
        break;
      case 'PADDLE_HIT':
        this.audio.playPaddleHit(event.offsetRatio);
        this.adapter.vibrateShort('light');
        break;
      case 'SKILL_USED':
        if (event.skill === 'MULTI_LAUNCH') this.audio.playMultiLaunch();
        else this.audio.playTripleSplit();
        this.adapter.vibrateShort('medium');
        this.renderer.triggerScreenShake(6, 180);
        break;
      case 'DAMAGE_OVERLOAD':
        this.renderer.triggerScreenShake(10, 260);
        this.adapter.vibrateShort('heavy');
        break;
      case 'ENDGAME_ASSIST':
        this.renderer.triggerScreenShake(4, 160);
        break;
      case 'BALL_LOST':
        this.adapter.vibrateShort('light');
        break;
      case 'GAME_WON':
        this.audio.playWin();
        this.onLevelWon(event.elapsedSec);
        break;
      case 'GAME_LOST':
        this.audio.playLose();
        this.onLevelLost(event.remainingRatio);
        break;
      case 'SKILL_GRANTED':
        break;
      /* ---------------- Milestone 5 / Step 2 ---------------- */
      case 'BOMB_EXPLODED':
        this.audio.playBombExplosion();
        this.renderer.triggerScreenShake(12, 320);
        this.adapter.vibrateShort('heavy');
        this.spawnBurstParticles(event.x, event.y, event.affectedCount + 6, 6);
        // 冲击波光环 + 极短柔闪白罩层
        this.renderer.spawnRing(event.x, event.y, RING_COLOR_GOLD, 10, 120, 0.42);
        this.renderer.triggerFlash(0.32, 170);
        break;
      case 'PRISM_SPLIT':
        this.audio.playPrismSplit();
        this.spawnBurstParticles(event.x, event.y, 6, 5);
        this.renderer.spawnRing(event.x, event.y, RING_COLOR_CYAN, 6, 70, 0.32);
        break;
      case 'CORE_GRANTED':
        this.audio.playCoreGrant();
        this.renderer.triggerScreenShake(6, 180);
        this.spawnBurstParticles(event.x, event.y, 8, 3);
        break;
      case 'PRECISE_CATCH':
        this.audio.playPreciseCatch();
        // 挡板精确接球：扩散光环 + PRECISE! 脉冲
        this.renderer.spawnRing(this.engine.paddle.x, PADDLE_Y - 12, RING_COLOR_CYAN, 8, 90, 0.36);
        this.renderer.spawnHint(WORLD_WIDTH * 0.5, 880, HINT_PRECISE, 0);
        break;
      case 'FEVER_ACTIVATED':
        this.audio.playFeverActivate();
        this.audio.setFever(true);
        this.renderer.triggerScreenShake(16, 420);
        this.adapter.vibrateShort('heavy');
        this.renderer.spawnRing(WORLD_WIDTH * 0.5, 640, RING_COLOR_ROSE, 20, 260, 0.55);
        this.renderer.triggerFlash(0.4, 220);
        this.renderer.spawnHint(WORLD_WIDTH * 0.5, 880, HINT_FEVER, 0);
        break;
      case 'FEVER_ENDED':
        this.audio.playFeverEnd();
        this.audio.setFever(false);
        break;
      /* ---------------- Milestone 7 / Step 3 ---------------- */
      case 'ROGUE_CHOICE_OFFERED':
        this.audio.playRogueOffer();
        this.renderer.triggerScreenShake(8, 240);
        this.openRogueChoice(event.options);
        break;
      case 'ROGUE_BUFF_TAKEN':
        this.audio.playRoguePick();
        this.renderer.triggerScreenShake(6, 200);
        break;
      case 'BOSS_HIT':
        this.audio.playBossHit();
        break;
      case 'BOSS_PHASE_CHANGED':
        this.audio.playBossPhase();
        this.renderer.triggerScreenShake(14, 360);
        this.renderer.spawnRing(WORLD_WIDTH * 0.5, 420, RING_COLOR_ROSE, 20, 220, 0.5);
        this.renderer.triggerFlash(0.28, 180);
        break;
      case 'BOSS_DEFEATED':
        this.audio.playBossDefeated();
        this.renderer.triggerScreenShake(18, 480);
        this.adapter.vibrateShort('heavy');
        this.renderer.spawnRing(WORLD_WIDTH * 0.5, 420, RING_COLOR_GOLD, 30, 320, 0.7);
        this.renderer.triggerFlash(0.45, 260);
        break;
      default:
        break;
    }
  }

  /* ---------------------------------------------------------------- */
  /* 三选一词条（Milestone 7 / Step 3）                                 */
  /* ---------------------------------------------------------------- */

  /** 打开三选一面板（引擎已处于 ROGUE_CHOICE，物理天然暂停）。 */
  private openRogueChoice(options: readonly RogueBuffId[]): void {
    this.rogueOptions = [];
    const cards: CanvasRogueCard[] = [];
    for (const id of options) {
      if (this.rogueOptions.length >= 3) break;
      this.rogueOptions.push(id);
      const def = findRogueBuff(id);
      cards.push({ id, name: def ? def.name : id, description: def ? def.description : '' });
    }
    this.rogue = { options: cards };
    this.hitTester.setOverlay(buildRogueRegions(this.layout, cards.map((c) => c.id)));
  }

  /** 关闭三选一面板（选中词条后调用）。 */
  private closeRogueChoice(): void {
    this.rogue = null;
    this.rogueOptions = [];
    this.hitTester.setOverlay(null);
  }

  /** 玩家点击某张词条卡片。 */
  private pickRogueBuff(index: number): void {
    const id = this.rogueOptions[index];
    this.closeRogueChoice();
    if (!id) return;
    this.engine.chooseRogueBuff(id);
  }

  private spawnBurstParticles(
    x: number,
    y: number,
    count: number,
    colorIndex: number,
  ): void {
    const total = Math.max(1, Math.min(24, Math.round(count)));
    this.renderer.spawnEffectBurst?.(x, y, colorIndex, total);
  }

  /* ---------------------------------------------------------------- */
  /* 触摸                                                              */
  /* ---------------------------------------------------------------- */

  /** 触摸开始：先判 UI（消费点击），否则进入战场拖动。 */
  readonly onTouchStart = (event: WechatTouchEvent): void => {
    if (!this.unlocked) {
      this.unlocked = true;
      void this.audio.unlock();
    }
    const touch = firstTouch(event);
    if (!touch) return;
    const logical = this.toLogical(touch.clientX, touch.clientY);
    if (!logical) return;

    const region = this.hitTester.hitTest(logical.x, logical.y);
    if (region) {
      this.handleRegionTap(region);
      return;
    }
    this.dragging = true;
    this.lastTouchX = touch.clientX;
    this.handleAimPoint(logical.x, logical.y);
  };

  /** 触摸移动：相对位移控板（READY_AIM 时同时跟手瞄准）。 */
  readonly onTouchMove = (event: WechatTouchEvent): void => {
    if (!this.dragging) return;
    const touch = firstTouch(event);
    if (!touch) return;
    const dx = (touch.clientX - this.lastTouchX) / this.viewScale;
    this.lastTouchX = touch.clientX;
    if (dx !== 0) this.handlePaddleDelta(dx);
    const logical = this.toLogical(touch.clientX, touch.clientY);
    if (logical) this.handleAimPoint(logical.x, logical.y);
  };

  /** 触摸结束：READY_AIM 阶段松手发球。 */
  readonly onTouchEnd = (event: WechatTouchEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;
    const touch = firstTouch(event);
    if (touch) {
      const logical = this.toLogical(touch.clientX, touch.clientY);
      if (logical) this.handleAimPoint(logical.x, logical.y);
    }
    this.handleRelease();
  };

  /**
   * 触摸被系统取消（来电、系统手势条、消息横幅等）。
   *
   * 只复位拖动状态，**不**触发发球：取消意味着这次手势没有正常结束。
   */
  readonly onTouchCancel = (_event?: WechatTouchEvent): void => {
    this.dragging = false;
  };

  /** 屏幕坐标 → 逻辑画布坐标（超出画布返回 null）。 */
  private toLogical(clientX: number, clientY: number): { x: number; y: number } | null {
    const x = (clientX - this.viewOffsetX) / this.viewScale;
    const y = (clientY - this.viewOffsetY) / this.viewScale;
    if (x < 0 || x > WORLD_WIDTH || y < 0 || y > WORLD_HEIGHT) return null;
    return { x, y };
  }

  private handlePaddleDelta(dx: number): void {
    this.engine.setPaddleTargetX(this.engine.paddle.targetX + dx);
  }

  private handleAimPoint(x: number, y: number): void {
    if (this.engine.currentPhase !== 'READY_AIM') return;
    const docked = this.engine.dockedBallPosition;
    const angleDeg = (Math.atan2(x - docked.x, -(y - docked.y)) * 180) / Math.PI;
    this.engine.setAimAngle(angleDeg);
  }

  private handleRelease(): void {
    if (this.engine.currentPhase !== 'READY_AIM') return;
    this.engine.releaseBall();
  }

  /* ---------------------------------------------------------------- */
  /* 命中区分发                                                        */
  /* ---------------------------------------------------------------- */

  private handleRegionTap(region: HudHitRegion): void {
    if (region.kind === 'hud') {
      switch (region.id) {
        case 'hud.pause':
          this.openPauseModal();
          break;
        case 'hud.speed':
          this.cycleSpeed();
          break;
        case 'hud.shop':
          this.openShop();
          break;
        case 'hud.skill.multi':
          this.useMultiLaunch();
          break;
        case 'hud.skill.triple':
          this.useTripleSplit();
          break;
        case 'hud.sound':
          this.toggleMuted();
          break;
        default:
          break;
      }
      return;
    }
    if (region.kind === 'modal') {
      if (region.id === 'modal.close') {
        this.closeModal();
        return;
      }
      const index = Number(region.id.slice('modal.action.'.length));
      const handler = Number.isInteger(index) ? this.modalHandlers[index] : undefined;
      if (handler) handler();
      return;
    }
    if (region.kind === 'level') {
      if (region.id === 'level.close') {
        this.closeLevelSelect();
        return;
      }
      if (region.id === 'level.tab.classic' || region.id === 'level.tab.step3') {
        this.levelSelectTab = region.id === 'level.tab.classic' ? 'classic' : 'step3';
        this.refreshLevelSelect();
        return;
      }
      if (region.id.startsWith('level.pick.')) {
        const index = Number(region.id.slice('level.pick.'.length));
        if (Number.isInteger(index)) this.pickLevel(index);
      }
      return;
    }
    if (region.kind === 'rogue') {
      const index = Number(region.id.slice('rogue.card.'.length));
      if (Number.isInteger(index)) this.pickRogueBuff(index);
      return;
    }
    // 商店
    if (region.id === 'shop.close') {
      this.closeShop();
      return;
    }
    const parts = region.id.split('.');
    if (parts.length === 3 && parts[0] === 'shop') {
      const skinId = parts[1]!;
      const action = parts[2]!;
      if (action === 'equip') this.equipSkin(skinId);
      else if (action === 'unlock') void this.buySkin(skinId);
      else if (action === 'trial') void this.trialSkin(skinId);
    }
  }

  /* ---------------------------------------------------------------- */
  /* HUD 动作                                                          */
  /* ---------------------------------------------------------------- */

  private cycleSpeed(): void {
    const next = this.engine.currentSpeedMultiplier >= 3 ? 1 : this.engine.currentSpeedMultiplier + 1;
    this.engine.setSpeedMultiplier(next);
    // HUD 文案变了：静止帧状态下也必须立刻重绘一次。
    this.lastStaticFrame = false;
  }

  private toggleMuted(): void {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.save.muted = this.muted;
    this.adapter.writeSaveData(this.save);
    // 喇叭图标变了：静止帧状态下也必须立刻重绘一次。
    this.lastStaticFrame = false;
  }

  private useMultiLaunch(): void {
    if (this.engine.skillInventory.multiLaunchCount <= 0) {
      void this.refillSkill('MULTI_LAUNCH');
      return;
    }
    const result = this.engine.useMultiLaunch();
    if (!result.used) return;
    this.consumeSkillCredit('MULTI_LAUNCH');
  }

  private useTripleSplit(): void {
    if (this.engine.skillInventory.tripleSplitCount <= 0) {
      void this.refillSkill('TRIPLE_SPLIT');
      return;
    }
    const result = this.engine.useTripleSplit();
    if (!result.used) return;
    this.consumeSkillCredit('TRIPLE_SPLIT');
  }

  /* ---------------------------------------------------------------- */
  /* 弹窗                                                              */
  /* ---------------------------------------------------------------- */

  /** 打开弹窗（暂停物理，模态屏蔽 HUD）。 */
  private showModal(title: string, body: string, actions: CanvasModalAction[], handlers: (() => void)[]): void {
    if (this.engine.currentPhase === 'PLAYING') {
      this.engine.pause();
      this.audio.setPaused(true);
      this.pausedByUi = true;
    }
    this.modal = { title, body, actions };
    this.modalHandlers.length = 0;
    for (let i = 0; i < handlers.length; i += 1) this.modalHandlers.push(handlers[i]!);
    this.hitTester.setOverlay(buildModalRegions(this.layout, actions.length));
  }

  /** 关闭弹窗（若因 UI 暂停了物理则恢复）。 */
  private closeModal(): void {
    this.modal = null;
    this.modalHandlers.length = 0;
    this.hitTester.setOverlay(null);
    if (this.pausedByUi) {
      this.pausedByUi = false;
      if (this.engine.currentPhase === 'PAUSED') {
        this.engine.resume();
        this.audio.setPaused(false);
      }
    }
  }

  /** 暂停弹窗（含「选关」入口）。 */
  private openPauseModal(): void {
    this.showModal(
      '已暂停',
      `第 ${this.levelIndex + 1} 关 · ${this.currentLevelName()}`,
      [
        { id: 'resume', label: '继续游戏', primary: true },
        { id: 'levels', label: '选关' },
        { id: 'restart', label: '重开本关' },
      ],
      [
        () => this.closeModal(),
        () => this.openLevelSelectModal(),
        () => {
          this.closeModal();
          this.restartLevel();
        },
      ],
    );
  }

  /**
   * 选关面板（经典 20 关 / Step 3 挑战关分页 + 关卡状态 + 个人最佳用时）。
   *
   * 面板是模态的：打开时若物理在跑则暂停，HUD 常驻热区整体失效。
   */
  private openLevelSelectModal(): void {
    if (this.engine.currentPhase === 'PLAYING') {
      this.engine.pause();
      this.audio.setPaused(true);
      this.pausedByUi = true;
    }
    this.levelSelectTab = this.levelIndex >= BUILTIN_LEVEL_COUNT ? 'step3' : 'classic';
    this.modal = null;
    this.modalHandlers.length = 0;
    this.refreshLevelSelect();
  }

  /** 按当前分页重建选关模型与命中区（切页 / 选关后复用）。 */
  private refreshLevelSelect(): void {
    const tab = this.levelSelectTab;
    const isClassic = tab === 'classic';
    const start = isClassic ? 0 : BUILTIN_LEVEL_COUNT;
    const count = isClassic ? BUILTIN_LEVEL_COUNT : STEP3_DEMO_LEVEL_COUNT;
    const tiles: CanvasLevelTile[] = [];
    for (let i = 0; i < count; i += 1) {
      const index = start + i;
      const step3 = index >= BUILTIN_LEVEL_COUNT;
      const def = step3
        ? STEP3_DEMO_LEVELS[index - BUILTIN_LEVEL_COUNT] ?? STEP3_DEMO_LEVELS[0]!
        : getBuiltinLevel(index);
      const best = this.save.bestTimesSec[def.id];
      tiles.push({
        index,
        no: index + 1,
        name: def.name ?? `关卡 ${index + 1}`,
        // Step 3 挑战关是可选关：不做解锁校验。
        unlocked: step3 ? true : index + 1 <= this.save.unlockedLevel,
        cleared: best !== undefined,
        bestTimeSec: typeof best === 'number' ? best : null,
        current: index === this.levelIndex,
      });
    }
    const currentTile = tiles.find((tile) => tile.index === this.levelIndex) ?? null;
    this.levelSelect = {
      tab,
      currentName: currentTile ? currentTile.name : this.currentLevelName(),
      currentNo: this.levelIndex + 1,
      currentUnlocked: currentTile ? currentTile.unlocked : true,
      currentCleared: currentTile ? currentTile.cleared : false,
      currentBestTimeSec: currentTile ? currentTile.bestTimeSec : null,
      tiles,
    };
    this.hitTester.setOverlay(
      buildLevelSelectRegions(this.layout, tiles.map((tile) => tile.index)),
    );
  }

  /** 关闭选关面板（回到暂停面板）。 */
  private closeLevelSelect(): void {
    this.levelSelect = null;
    this.openPauseModal();
  }

  /** 在选关面板里点某一块关卡瓷砖。 */
  private pickLevel(index: number): void {
    if (index === this.levelIndex) {
      this.closeLevelSelect();
      return;
    }
    if (index >= BUILTIN_LEVEL_COUNT) {
      this.loadStep3Level(index - BUILTIN_LEVEL_COUNT);
      return;
    }
    if (index + 1 > this.save.unlockedLevel) return;
    this.switchLevel(index);
  }

  /** 可选关卡总数（20 关内置 + Step 3 挑战关）。 */
  private totalLevelCount(): number {
    return BUILTIN_LEVEL_COUNT + STEP3_DEMO_LEVEL_COUNT;
  }

  /** 当前关卡显示名（挑战局 / Step 3 挑战关 / 内置关）。 */
  private currentLevelName(): string {
    if (this.challengeSession) return '好友挑战关';
    if (this.levelIndex >= BUILTIN_LEVEL_COUNT) {
      return STEP3_DEMO_LEVELS[this.levelIndex - BUILTIN_LEVEL_COUNT]?.name ?? 'Step 3 挑战关';
    }
    return getBuiltinLevel(this.levelIndex).name;
  }

  /** 通关结算弹窗（含金币翻倍激励）。 */
  private showWinModal(elapsedSec: number, baseCoins: number, doubled: boolean): void {
    const hasNext = this.levelIndex + 1 < this.totalLevelCount();
    const baseBody = doubled
      ? `基础奖励 ${baseCoins} 金币已翻倍，额外到账 ${baseCoins} 金币（当前 ${this.save.coins} 金币）`
      : `用时 ${elapsedSec.toFixed(1)} 秒 · 获得 ${baseCoins} 金币`;
    const outcome = this.challengeOutcome;
    const actions: CanvasModalAction[] = [];
    const handlers: (() => void)[] = [];
    if (outcome) {
      // 挑战局：首要动作是「分享战绩」，把成绩变成新的挑战码发给好友。
      actions.push({ id: 'share', label: '分享战绩', primary: true });
      handlers.push(() => this.shareChallengeResult(elapsedSec));
    } else {
      // 普通关 / Step 3 / Studio 自定义关：主动发起第一条挑战的入口。
      actions.push({ id: 'challenge', label: '生成挑战码', primary: true });
      handlers.push(() => this.shareChallengeResult(elapsedSec));
    }
    if (!doubled) {
      actions.push({ id: 'double', label: '金币翻倍（观看激励）' });
      handlers.push(() => void this.watchDoubleCoins(baseCoins));
    }
    if (outcome || !hasNext) {
      // 挑战局不显示「下一关」；普通局有下一关时优先给「下一关」，
      // 「重开本关」在暂停面板里仍可触达。
      actions.push({ id: 'restart', label: '重开本关' });
      handlers.push(() => {
        this.closeModal();
        this.restartLevel();
      });
    } else {
      actions.push({ id: 'next', label: '下一关' });
      handlers.push(() => {
        this.closeModal();
        this.switchLevel(this.levelIndex + 1);
      });
    }
    const title = outcome ? outcome.title : '通关！';
    const body = outcome ? `${outcome.body}\n${baseBody}` : baseBody;
    this.showModal(title, body, actions, handlers);
  }

  /* ---------------------------------------------------------------- */
  /* Milestone 8 / Step 4：UGC 分享竞速闭环                            */
  /* ---------------------------------------------------------------- */

  /**
   * 处理带挑战码的启动参数（冷启动 query 或 `onShow` 带回的 query）。
   *
   * 分享码非法时静默忽略 —— 一条坏链接不能让游戏起不来。
   */
  private applyChallengeQuery(query: string | null): void {
    const code = extractChallengeCode(query);
    if (!code) return;
    const session = openChallenge(code);
    if (!session) return;
    this.loadChallengeSession(session);
    this.showModal(
      '好友挑战',
      `收到一份挑战：${session.referenceTimeSec !== null ? `${session.referenceTimeSec.toFixed(1)} 秒` : '成绩未知'}。破掉它！`,
      [{ id: 'start', label: '开始挑战', primary: true }],
      [() => this.closeModal()],
    );
  }

  /** 载入挑战会话。 */
  private loadChallengeSession(session: ChallengeSession): void {
    this.persistSkillStock();
    this.challengeSession = session;
    this.challengeOutcome = null;
    this.trialSkinId = null;
    this.engine = this.createEngine(session.config);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /** 当前关卡的可转发分享码（带我的用时）。 */
  private currentShareCode(elapsedSec: number | null): string | null {
    const session = this.challengeSession;
    if (session) {
      const builtinIndex = session.builtinLevelIndex;
      const config = session.config;
      return buildShareCode(config, builtinIndex, elapsedSec);
    }
    if (this.levelIndex >= BUILTIN_LEVEL_COUNT) {
      return buildShareCode(getStep3RuntimeConfig(this.levelIndex - BUILTIN_LEVEL_COUNT), null, elapsedSec);
    }
    return buildShareCode(getBuiltinRuntimeConfig(this.levelIndex), this.levelIndex, elapsedSec);
  }

  /**
   * 分享战绩：生成带我用时的挑战码，通过微信转发卡片发给好友。
   *
   * `shareAppMessage` 的 `query` 会随卡片一起传给对方，对方点开即可直接
   * 进入同一张图挑战。
   */
  private shareChallengeResult(elapsedSec: number): void {
    const code = this.currentShareCode(elapsedSec);
    if (!code) return;
    const title = `《碎砖大裂变》我用 ${elapsedSec.toFixed(1)} 秒破了这一关，来挑战我的纪录！`;
    this.adapter.shareAppMessage({ title, query: `challenge=${code}` });
    this.closeModal();
    this.showModal(
      '战绩已生成',
      `挑战码已随卡片发出。好友点开卡片即可挑战同一张图。`,
      [{ id: 'ok', label: '好', primary: true }],
      [() => this.closeModal()],
    );
  }

  /** 失败复活弹窗。 */
  private showLoseModal(remainingRatio: number): void {
    this.showModal(
      '球全部出界',
      `剩余可破坏砖块 ${(remainingRatio * 100).toFixed(1)}%`,
      [
        { id: 'revive', label: `复活续关（保留进度 + ${REVIVE_BALL_COUNT} 球）`, primary: true },
        { id: 'restart', label: '直接重开' },
      ],
      [
        () => void this.watchRevive(),
        () => {
          this.closeModal();
          this.restartLevel();
        },
      ],
    );
  }

  /* ---------------------------------------------------------------- */
  /* 皮肤商店                                                          */
  /* ---------------------------------------------------------------- */

  private openShop(): void {
    const entries: CanvasShopEntry[] = SKIN_CATALOG.map((skin) => ({
      id: skin.id,
      name: skin.displayName,
      price: skin.price,
      unlocked: isSkinUnlocked(this.save, skin.id),
      equipped: this.effectiveSkinId === skin.id,
      canTrial: canTrialSkin(skin.id),
    }));
    this.shop = { entries };
    this.shopRows.length = 0;
    for (const entry of entries) {
      const action: ShopRowState['action'] = entry.unlocked
        ? 'equip'
        : canAffordSkin(this.save, entry.id)
          ? 'unlock'
          : 'trial';
      this.shopRows.push({ id: entry.id, action });
    }
    if (this.engine.currentPhase === 'PLAYING') {
      this.engine.pause();
      this.audio.setPaused(true);
      this.pausedByUi = true;
    }
    this.modal = null;
    this.hitTester.setOverlay(buildShopRegions(this.layout, this.shopRows));
  }

  private closeShop(): void {
    this.shop = null;
    this.shopRows.length = 0;
    this.hitTester.setOverlay(null);
    if (this.pausedByUi) {
      this.pausedByUi = false;
      if (this.engine.currentPhase === 'PAUSED') {
        this.engine.resume();
        this.audio.setPaused(false);
      }
    }
  }

  /** 装备已解锁皮肤。 */
  private equipSkin(skinId: string): void {
    if (!isSkinUnlocked(this.save, skinId)) {
      this.openShop();
      return;
    }
    this.trialSkinId = null;
    this.renderer.setSkin(skinId);
    this.save.selectedPaddleSkin = skinId;
    this.adapter.writeSaveData(this.save);
    this.openShop();
  }

  /** 金币解锁皮肤（永久拥有）。 */
  private async buySkin(skinId: string): Promise<void> {
    const entry = findSkin(skinId);
    if (!entry) return;
    if (isSkinUnlocked(this.save, skinId)) {
      this.equipSkin(skinId);
      return;
    }
    if (!canAffordSkin(this.save, skinId)) return;
    if (!unlockSkin(this.save, skinId)) return;
    this.adapter.writeSaveData(this.save);
    this.trialSkinId = null;
    this.renderer.setSkin(skinId);
  }

  /** 激励广告免费试用皮肤（仅本局有效）。 */
  private async trialSkin(skinId: string): Promise<void> {
    const entry = findSkin(skinId);
    if (!entry || !canTrialSkin(skinId)) return;
    const { rewarded } = await this.adapter.showRewardedVideo('TRIAL_SKIN');
    if (!rewarded) return;
    this.trialSkinId = skinId;
    this.renderer.setSkin(skinId);
  }

  /* ---------------------------------------------------------------- */
  /* 商业化循环                                                        */
  /* ---------------------------------------------------------------- */

  /** 技能补给：观看激励 → 发放全局库存（期间自动暂停物理）。 */
  private async refillSkill(skill: 'MULTI_LAUNCH' | 'TRIPLE_SPLIT'): Promise<void> {
    const placement = skill === 'MULTI_LAUNCH' ? 'REFILL_SKILL_BLUE' : 'REFILL_SKILL_ORANGE';
    const wasPlaying = this.engine.currentPhase === 'PLAYING';
    if (wasPlaying) {
      this.engine.pause();
      this.audio.setPaused(true);
    }
    try {
      const { rewarded } = await this.adapter.showRewardedVideo(placement);
      if (rewarded) {
        this.engine.grantSkill(skill, SKILL_REFILL_COUNT);
        if (skill === 'MULTI_LAUNCH') {
          this.extraStock.multi += SKILL_REFILL_COUNT;
          this.save.multiLaunchStock = this.extraStock.multi;
        } else {
          this.extraStock.triple += SKILL_REFILL_COUNT;
          this.save.tripleSplitStock = this.extraStock.triple;
        }
        this.adapter.writeSaveData(this.save);
      }
    } finally {
      if (wasPlaying && this.engine.currentPhase === 'PAUSED') {
        this.engine.resume();
        this.audio.setPaused(false);
      }
    }
  }

  /** 失败复活：观看激励 → 保留进度 + 赠送 3 颗球。 */
  private async watchRevive(): Promise<void> {
    const { rewarded } = await this.adapter.showRewardedVideo('REVIVE_KEEP_PROGRESS');
    if (!rewarded) return;
    const ok = this.engine.revive(REVIVE_BALL_COUNT);
    if (!ok) return;
    this.resultShown = false;
    this.closeModal();
    this.audio.setPaused(false);
  }

  /** 过关金币翻倍：看完激励再发一份基础奖励，并重新弹出结算窗。 */
  private async watchDoubleCoins(baseCoins: number): Promise<void> {
    const { rewarded } = await this.adapter.showRewardedVideo('DOUBLE_CLEAR_REWARD');
    if (!rewarded) return;
    this.save.coins += baseCoins;
    this.adapter.writeSaveData(this.save);
    this.showWinModal(this.winElapsedSec, baseCoins, true);
  }

  /* ---------------------------------------------------------------- */
  /* 关卡与皮肤                                                        */
  /* ---------------------------------------------------------------- */

  private createEngine(level: LevelRuntimeConfig): GameEngine {
    this.levelQuota = {
      multi: level.initialSkills?.multiLaunchCount ?? 0,
      triple: level.initialSkills?.tripleSplitCount ?? 0,
    };
    this.extraStock = {
      multi: this.save.multiLaunchStock,
      triple: this.save.tripleSplitStock,
    };
    return new GameEngine({
      level,
      initialSkills: {
        multiLaunchCount: this.levelQuota.multi + this.extraStock.multi,
        tripleSplitCount: this.levelQuota.triple + this.extraStock.triple,
      },
    });
  }

  private persistSkillStock(): void {
    this.save.multiLaunchStock = this.extraStock.multi;
    this.save.tripleSplitStock = this.extraStock.triple;
    this.adapter.writeSaveData(this.save);
  }

  private consumeSkillCredit(skill: 'MULTI_LAUNCH' | 'TRIPLE_SPLIT'): void {
    const isBlue = skill === 'MULTI_LAUNCH';
    const next = consumeSkillCredit({
      quota: isBlue ? this.levelQuota.multi : this.levelQuota.triple,
      extra: isBlue ? this.extraStock.multi : this.extraStock.triple,
    });
    if (isBlue) {
      this.levelQuota.multi = next.quota;
      this.extraStock.multi = next.extra;
      if (next.usedExtra) {
        this.save.multiLaunchStock = next.extra;
        this.adapter.writeSaveData(this.save);
      }
    } else {
      this.levelQuota.triple = next.quota;
      this.extraStock.triple = next.extra;
      if (next.usedExtra) {
        this.save.tripleSplitStock = next.extra;
        this.adapter.writeSaveData(this.save);
      }
    }
  }

  /** 切换关卡（未解锁则忽略）。 */
  private switchLevel(index: number): void {
    const total = this.totalLevelCount();
    const safe = Math.max(0, Math.min(total - 1, index));
    // Step 3 演示关是**可选挑战关**：不做解锁校验，也不影响内置关卡进度。
    if (safe >= BUILTIN_LEVEL_COUNT) {
      this.loadStep3Level(safe - BUILTIN_LEVEL_COUNT);
      return;
    }
    if (safe + 1 > this.save.unlockedLevel) return;
    this.persistSkillStock();
    this.levelIndex = safe;
    this.trialSkinId = null;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.engine = this.createEngine(getBuiltinRuntimeConfig(safe));
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /**
   * Milestone 7 / Step 3：载入 Step 3 演示关（轻肉鸽 / Boss / 旋转靶心）。
   *
   * 公开方法，供 UI 入口与 Node 伪宿主测试直接调用。
   */
  loadStep3Level(index: number): void {
    const safe = Math.max(0, Math.min(STEP3_DEMO_LEVEL_COUNT - 1, index));
    this.persistSkillStock();
    this.levelIndex = BUILTIN_LEVEL_COUNT + safe;
    this.trialSkinId = null;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.engine = this.createEngine(getStep3RuntimeConfig(safe));
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /** 重开本关。 */
  private restartLevel(): void {
    this.persistSkillStock();
    this.trialSkinId = null;
    const level = this.challengeSession
      ? this.challengeSession.config
      : this.levelIndex >= BUILTIN_LEVEL_COUNT
        ? getStep3RuntimeConfig(this.levelIndex - BUILTIN_LEVEL_COUNT)
        : getBuiltinRuntimeConfig(this.levelIndex);
    this.engine = this.createEngine(level);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  private afterLevelReload(): void {
    this.resultShown = false;
    this.dirtyBricks.length = 0;
    this.modal = null;
    this.shop = null;
    this.levelSelect = null;
    this.modalHandlers.length = 0;
    this.shopRows.length = 0;
    this.hitTester.setOverlay(null);
    this.pausedByUi = false;
    this.audio.setPaused(false);
    // 切关：砖阵已换，旧关卡的网格/贴图引用无人使用，主动回收一次内存。
    this.releaseMemory();
  }

  /** 当前生效皮肤（试用优先于存档选中项）。 */
  private get effectiveSkinId(): string {
    return this.trialSkinId ?? this.save.selectedPaddleSkin;
  }

  /* ---------------------------------------------------------------- */
  /* 结算                                                              */
  /* ---------------------------------------------------------------- */

  private onLevelWon(elapsedSec: number): void {
    if (this.resultShown) return;
    this.resultShown = true;
    const levelId = this.engine.levelId;

    // Milestone 8 / Step 4：挑战局先算结论（要在写最佳成绩**之前**取旧值）。
    const challenge = this.challengeSession;
    const previousBest = challenge ? this.save.bestTimesSec[challenge.levelId] : undefined;
    this.challengeOutcome = challenge
      ? evaluateChallenge(challenge, elapsedSec, previousBest)
      : null;

    const firstClear = this.save.bestTimesSec[levelId] === undefined;
    recordBestTime(this.save, levelId, elapsedSec);
    // 挑战局是「别人发起的关卡」，不影响内置关卡解锁进度。
    if (!challenge) {
      unlockNextLevel(this.save, this.levelIndex);
    }

    const remainingRatio = 1 - this.engine.remainingRatio;
    const baseCoins = grantClearReward(this.save, {
      remainingRatio: Math.max(0, Math.min(1, remainingRatio)),
      firstClear,
      doubled: false,
    });
    this.persistSkillStock();
    this.adapter.writeSaveData(this.save);

    this.winElapsedSec = elapsedSec;
    this.winBaseCoins = baseCoins;
    this.showWinModal(elapsedSec, baseCoins, false);
  }

  private onLevelLost(remainingRatio: number): void {
    if (this.resultShown) return;
    this.resultShown = true;
    this.persistSkillStock();
    this.showLoseModal(remainingRatio);
  }

  /* ---------------------------------------------------------------- */
  /* HUD 模型                                                         */
  /* ---------------------------------------------------------------- */

  private buildHudModel(): CanvasHudModel {
    const inv = this.engine.skillInventory;
    const fever = this.engine.feverSnapshot;
    return {
      phase: this.engine.currentPhase,
      levelNo: this.levelIndex + 1,
      levelName: this.currentLevelName(),
      remainingBreakable: this.engine.remainingBreakable,
      totalBreakable: this.engine.grid.totalBreakable,
      coins: this.save.coins,
      speedMultiplier: this.engine.currentSpeedMultiplier,
      muted: this.muted,
      paused: this.engine.currentPhase === 'PAUSED',
      fever,
      boss: this.engine.bossSnapshot,
      rogue: this.rogue,
      multiLaunchCount: inv.multiLaunchCount,
      tripleSplitCount: inv.tripleSplitCount,
      aimHint: this.engine.currentPhase === 'READY_AIM' ? '拖动瞄准，松手发球' : '',
      modal: this.modal,
      shop: this.shop,
      levelSelect: this.levelSelect,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Banner / 布局                                                     */
  /* ---------------------------------------------------------------- */

  /**
   * Banner 广告位可见性变化：底部可点击元素整体上移，
   * 避免落在 Banner 禁区内（微信合规红线）。
   */
  setBannerVisible(visible: boolean): void {
    this.applyBannerLayout(visible);
    this.adapter.setBannerVisible(visible);
  }

  /**
   * 只按 Banner 可见性重建 HUD 布局与命中区。
   *
   * 与 {@link setBannerVisible} 分开，是为了断开「外壳广播 → 适配器 → 外壳回调」
   * 的环形引用：适配器的 `onBannerVisibilityChange` 只走这里，不再回灌适配器。
   */
  private applyBannerLayout(visible: boolean): void {
    this.bannerVisible = visible;
    this.rebuildLayout(this.adapter.getSystemMetrics());
  }

  /**
   * 由设备指标 + 胶囊矩形重建 HUD 布局、命中区与 HUD 绘制器。
   *
   * **设备 CSS 像素 → 720×1280 逻辑坐标**的映射与等比 contain 变换一致：
   * `logical = (device - offset) / scale`。
   *
   * - `safeAreaTop` 是**坐标**（状态栏下边界）→ 需减去纵向偏移再除缩放；
   * - `safeAreaBottom` 是**长度**（底部不安全区高度）→ 直接除缩放；
   * - 胶囊矩形是**四个边界坐标**→ 分别映射后按宽高重建。
   */
  private rebuildLayout(metrics: SystemMetrics): void {
    const viewport = this.containViewport();
    const safeAreaTop = Math.max(0, mapDeviceYToLogical(metrics.safeAreaTop, viewport));
    const safeAreaBottom = Math.max(0, mapDeviceLengthToLogical(metrics.safeAreaBottom, viewport));
    const rect = this.capsuleDeviceRect;
    this.capsuleLogicalRect = rect ? mapDeviceRectToLogical(rect, viewport) : null;
    this.layout = computeHudLayout({
      safeAreaTop,
      safeAreaBottom,
      bannerVisible: this.bannerVisible,
      capsuleRect: this.capsuleLogicalRect,
    });
    // 圆角底板 / 图标在布局变化时预烘焙到离屏小画布，主循环只 drawImage。
    // 构造函数阶段主画布尚未创建（宿主第 1 次 createCanvas 才是主画布），
    // 此时不烘焙，避免抢占主画布的创建次序。
    const factory = this.mainCanvas
      ? (w: number, h: number): AnyCanvas => this.adapter.createOffscreenCanvas(w, h)
      : undefined;
    this.hud = new CanvasHudRenderer({ layout: this.layout, createOffscreenCanvas: factory });
    this.hitTester = new CanvasHitTester(this.layout);
    this.restoreOverlay();
    // 布局（安全区 / 胶囊 / Banner）变了 → 画面必须重画一次。
    this.lastStaticFrame = false;
  }

  /** 当前等比 contain 视口（设备 px ↔ 逻辑坐标的唯一映射来源）。 */
  private containViewport(): ContainViewport {
    return computeContainViewport(
      { width: this.screenWidth, height: this.screenHeight },
      WORLD_WIDTH,
      WORLD_HEIGHT,
    );
  }

  /** 布局重建后恢复当前弹窗 / 商店的覆盖层命中区。 */
  private restoreOverlay(): void {
    if (this.rogue) {
      this.hitTester.setOverlay(buildRogueRegions(this.layout, this.rogue.options.map((c) => c.id)));
    } else if (this.levelSelect) {
      this.hitTester.setOverlay(
        buildLevelSelectRegions(this.layout, this.levelSelect.tiles.map((tile) => tile.index)),
      );
    } else if (this.modal) {
      this.hitTester.setOverlay(buildModalRegions(this.layout, this.modal.actions.length));
    } else if (this.shop) {
      this.hitTester.setOverlay(buildShopRegions(this.layout, this.shopRows));
    } else {
      this.hitTester.setOverlay(null);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 只读状态（供测试与调试）                                          */
  /* ---------------------------------------------------------------- */

  /** 当前引擎（只读用途）。 */
  get currentEngine(): GameEngine {
    return this.engine;
  }

  /** 当前弹窗标题（空串表示无弹窗）。 */
  get currentModalTitle(): string {
    return this.modal?.title ?? '';
  }

  /** 选关面板是否打开。 */
  get currentLevelSelectVisible(): boolean {
    return this.levelSelect !== null;
  }

  /** 当前商店条目数（0 表示未打开）。 */
  get currentShopEntryCount(): number {
    return this.shop?.entries.length ?? 0;
  }

  /** 当前命中的 HUD 布局（供测试断言）。 */
  get currentLayout(): HudLayout {
    return this.layout;
  }

  /**
   * 渲染层调试计数器（只读，供测试与调试）。
   *
   * 微信端没有 DOM 探针，这里暴露同一份计数器，
   * 便于验证「旋转靶心」会触发砖层整层重建（`brickLayerRebuilds`）。
   */
  get debugCounters(): Readonly<RendererDebugCounters> {
    return this.renderer.getDebugCounters();
  }

  /**
   * 命中测试（只读）：返回命中区域的 id，未命中返回 null。
   *
   * 供单测与调试使用，**不改变任何游戏状态**。
   */
  hitTest(x: number, y: number): string | null {
    const region = this.hitTester.hitTest(x, y);
    return region ? region.id : null;
  }

  /** 逻辑坐标 → 屏幕坐标（测试与调试用，便于构造触摸点）。 */
  toClient(x: number, y: number): { x: number; y: number } {
    return {
      x: x * this.viewScale + this.viewOffsetX,
      y: y * this.viewScale + this.viewOffsetY,
    };
  }

  /** 最近一次通关基础金币。 */
  get lastWinBaseCoins(): number {
    return this.winBaseCoins;
  }

  /**
   * Milestone 8 / Step 4：当前挑战会话（只读，供测试与调试）。
   *
   * `active` 表示当前是好友挑战局；`referenceTimeSec` 是发起者的参考用时。
   */
  get currentChallengeInfo(): {
    active: boolean;
    referenceTimeSec: number | null;
    levelId: string | null;
    shareCode: string | null;
  } {
    return {
      active: this.challengeSession !== null,
      referenceTimeSec: this.challengeSession?.referenceTimeSec ?? null,
      levelId: this.challengeSession?.levelId ?? null,
      shareCode: this.currentShareCode(this.winElapsedSec || null),
    };
  }
}

/* ------------------------------------------------------------------ */
/* 辅助函数                                                            */
/* ------------------------------------------------------------------ */

/** 取第一个触点（优先 changedTouches）。 */
function firstTouch(event: WechatTouchEvent): WechatTouchPoint | null {
  const changed = event.changedTouches;
  if (changed && changed.length > 0) return changed[0] ?? null;
  const touches = event.touches;
  if (touches && touches.length > 0) return touches[0] ?? null;
  return null;
}

/**
 * 微信小游戏启动入口。
 *
 * 宿主对象缺失时**不抛错**（例如在浏览器里误打开产物），
 * 只打印提示，避免白屏崩溃。
 */
export function bootstrapWechatGame(): WechatGameApp | null {
  const host = (globalThis as { wx?: WechatApi & WechatTouchApi }).wx;
  if (!host) {
    // eslint-disable-next-line no-console
    console.warn('[BrickFission] 未检测到微信宿主 globalThis.wx，跳过启动。');
    return null;
  }
  return new WechatGameApp({ api: host, touchApi: host });
}

/*
 * 打包入口：`scripts/build-wechat.ts` 以本文件为唯一入口打成单文件 IIFE，
 * 微信小游戏加载 `game.js` 时即执行此行，自动启动游戏。
 * Node 测试环境没有 `globalThis.wx`，此处会自动跳过（只打印一行提示）。
 */
bootstrapWechatGame();
