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
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../game/core/constants.js';
import type { DropKind, GameEvent, LevelRuntimeConfig, RogueBuffId } from '../game/core/types.js';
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
import {
  STEP4_TRIAL_LEVEL_COUNT,
  STEP4_TRIAL_LEVELS,
  getStep4RuntimeConfig,
} from '../game/levels/step4Levels.js';
import type { LevelDefinition } from '../game/levels/LevelSchema.js';
import type { IAudioEngine } from '../game/audio/IAudioEngine.js';
import { WebAudioEngine } from '../game/audio/WebAudioEngine.js';
import {
  CanvasHitTester,
  TUTORIAL_HINT_DURATION_SEC,
  buildInfoRegions,
  buildLevelSelectRegions,
  buildModalRegions,
  buildRogueRegions,
  buildSettingsRegions,
  buildShopRegions,
  buildTitleRegions,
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
  LEVELS_PER_CHAPTER,
  LEVEL_TAB_COUNT,
  TRIAL_TAB_INDEX,
  chapterOfLevelIndex,
  chapterStartIndex,
} from '../game/levels/chapters.js';
import {
  SKIN_CATALOG,
  canAffordSkin,
  canTrialSkin,
  findSkin,
  isSkinUnlocked,
  nextStarGapSec,
  settleClear,
  starsOf,
  unlockNextLevel,
  unlockSkin,
  type ClearSettlement,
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
  MECH_BADGE_BOSS,
  MECH_BADGE_LASER,
  MECH_BADGE_NET,
  MECH_BADGE_REGEN,
  MECH_BADGE_ROGUE,
  type CanvasHudModel,
  type CanvasInfoModel,
  type CanvasLevelSelectModel,
  type CanvasLevelTile,
  type CanvasMechanicsModel,
  type CanvasModalAction,
  type CanvasModalModel,
  type CanvasResultModel,
  type CanvasRogueCard,
  type CanvasRogueModel,
  type CanvasSettingsModel,
  type CanvasShopEntry,
  type CanvasShopModel,
  type CanvasTitleModel,
} from '../game/render/CanvasHudRenderer.js';
import type { DirtyBrickUpdate, GameSnapshot, RenderContextData } from '../game/render/IRenderer.js';
import { RING_COLOR_CYAN, RING_COLOR_GOLD, RING_COLOR_ROSE } from '../game/render/RingEffectPool.js';
import { HINT_FEVER, HINT_PRECISE } from '../game/render/HintPool.js';
import { resolveRewardedAdUnitId } from './wechatPackConfig.js';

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
/** 裂变试炼（Step 4）关卡在全局关卡序号里的起点（20 内置 + 3 个 Step 3 演示关）。 */
const STEP4_START_INDEX = BUILTIN_LEVEL_COUNT + STEP3_DEMO_LEVEL_COUNT;
/** 标题页最低渲染间隔（毫秒）：标题页只有缓慢的悬浮 / 呼吸动效，≈30fps 足够，省一半填充率。 */
const TITLE_MIN_FRAME_MS = 31;
/** 通关后先让庆祝爆裂播完、再弹结算窗的延迟（秒）。 */
const WIN_MODAL_DELAY_SEC = 0.55;

/* ------------------------------------------------------------------ */
/* 新手引导（4 步，非阻塞提示式）                                        */
/* ------------------------------------------------------------------ */

/**
 * 第 1 步文案：与 READY_AIM 的**既有**瞄准提示同一句。
 *
 * 引导第 1 步直接复用这条提示（绘制层在 `aimHint` 存在时不再画引导提示条），
 * 因此不会出现「两层气泡叠在一起」。
 */
const AIM_HINT_TEXT = '拖动瞄准，松手发球';
/** 第 2 步：首次出现奖励胶囊。 */
const TUTORIAL_HINT_REWARD_TEXT = '接住青色或金色胶囊获得强化';
/** 第 3 步：首次出现惩罚胶囊。 */
const TUTORIAL_HINT_PENALTY_TEXT = '绯红或紫色胶囊要躲开';
/** 第 4 步：首次接住任意胶囊。 */
const TUTORIAL_HINT_CAUGHT_TEXT = '效果有时限，同类可叠加';

/** 里程碑位：瞄准（由既有提示承载，不单独画提示条）。 */
const TUTORIAL_MILESTONE_AIM = 1;
/** 里程碑位：出现过奖励胶囊。 */
const TUTORIAL_MILESTONE_REWARD = 2;
/** 里程碑位：出现过惩罚胶囊。 */
const TUTORIAL_MILESTONE_PENALTY = 4;
/** 里程碑位：接住过任意胶囊。 */
const TUTORIAL_MILESTONE_CAUGHT = 8;
/** 需要用提示条承载的里程碑（第 1 步复用既有瞄准提示，不在其中）。 */
const TUTORIAL_HINT_MILESTONES =
  TUTORIAL_MILESTONE_REWARD | TUTORIAL_MILESTONE_PENALTY | TUTORIAL_MILESTONE_CAUGHT;

/** 里程碑位 → 提示文案（运行期零分配：全部是模块级常量）。 */
function tutorialHintTextOf(bit: number): string {
  if (bit === TUTORIAL_MILESTONE_REWARD) return TUTORIAL_HINT_REWARD_TEXT;
  if (bit === TUTORIAL_MILESTONE_PENALTY) return TUTORIAL_HINT_PENALTY_TEXT;
  if (bit === TUTORIAL_MILESTONE_CAUGHT) return TUTORIAL_HINT_CAUGHT_TEXT;
  return '';
}

/* ------------------------------------------------------------------ */
/* 隐私政策 / 帮助与反馈（宿主能力不可用时的内置回退文本）                */
/* ------------------------------------------------------------------ */

/**
 * 内置隐私政策（`wx.openPrivacyContract` 不可用时的回退）。
 *
 * 内容必须**如实**描述本项目的实际行为，不得编造公司名、地址、邮箱或联系方式：
 * 本项目不请求任何网络域名、没有后端、存档只写本地存储、不收集个人身份信息，
 * 唯一的第三方能力是微信激励视频广告。
 */
export const PRIVACY_POLICY_PARAGRAPHS: readonly string[] = [
  '《碎砖大裂变》是一款完全离线运行的小游戏。游戏不请求任何网络域名，也没有后端服务器；你的设备信息、位置、通讯录、相册与麦克风都不会被上传到任何服务器。',
  '游戏进度、关卡解锁记录、金币与皮肤解锁状态等存档数据，只通过微信小游戏的本地存储接口（wx.setStorageSync）写入你自己的设备本地存储。它们不会同步到微信账号或其它设备；卸载小游戏或清除缓存后，这些数据会被一并删除。',
  '游戏不收集姓名、电话号码、证件号码、邮箱地址等个人身份信息，也不建立用户账号体系。你在游戏中的操作（击碎砖块、接住道具、分数与用时）只在本机用于计算关卡结算与个人最佳成绩。',
  '游戏唯一的第三方能力是微信激励视频广告：只有你在「复活续关」「金币翻倍」「皮肤试用」时主动点击观看，才会由微信广告平台展示。除这一项由微信平台承接的广告展示外，游戏不接入、不使用任何其它第三方服务。',
];

/**
 * 内置「帮助与反馈」（`wx.openCustomerServiceConversation` 不可用时的回退）。
 *
 * 只写**微信平台自带**的反馈入口，绝不编造客服电话、邮箱或微信号。
 */
export const SUPPORT_ARTICLE_PARAGRAPHS: readonly string[] = [
  '常见问题：进度不见了怎么办？—— 存档保存在本机。卸载小游戏、清除小游戏缓存或更换设备都会导致进度丢失，重装后不会自动恢复旧进度。',
  '常见问题：金币翻倍 / 复活续关没有生效？—— 激励视频需要完整观看才会发放奖励，中途退出不发放；另外同一时刻只会播放一条广告，请等当前广告结束后再试。',
  '常见问题：关卡里掉下来的胶囊是什么？—— 青色或金色胶囊提供强化，绯红或紫色胶囊会造成惩罚。强化效果有持续时间，同类效果可以叠加，层数与剩余时间会显示在顶部的效果徽章上。',
  '反馈方式：客服会话能力需要开发者在微信公众平台后台开通；若当前版本尚未开通，可从微信右上角胶囊菜单的「帮助与反馈」提交问题与建议。',
];

/* ------------------------------------------------------------------ */
/* 分享图（微信分享卡片按 5:4 比例裁切）                                */
/* ------------------------------------------------------------------ */

/** 分享图宽高比（微信转发卡片的图片比例）。 */
const SHARE_IMAGE_ASPECT_W = 5;
const SHARE_IMAGE_ASPECT_H = 4;
/** 分享图输出尺寸（像素）。 */
const SHARE_IMAGE_WIDTH = 500;
const SHARE_IMAGE_HEIGHT = 400;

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
  /** 选关面板（4 个章节页签 + 试炼页签）。 */
  private levelSelect: CanvasLevelSelectModel | null = null;
  private levelSelectTab = 0;
  /** 选关面板是从哪一屏打开的（关闭时回到那一屏）。 */
  private levelSelectFrom: 'title' | 'game' = 'game';
  /** 当前界面：标题页 / 局内。 */
  private screen: 'title' | 'game' = 'title';
  /** 设置面板（null 表示未打开）。 */
  private settings: CanvasSettingsModel | null = null;
  /** 长文本弹窗（隐私政策 / 帮助与反馈；null 表示未打开）。 */
  private info: CanvasInfoModel | null = null;

  /* ---------------- 新手引导（零分配：位掩码 + 常量文案） ---------------- */

  /** 引导是否正在播放。 */
  private tutorialActive = false;
  /** 已达成的里程碑位掩码。 */
  private tutorialMilestones = 0;
  /** 已展示过提示的里程碑位掩码。 */
  private tutorialHintShown = 0;
  /** 当前提示文案（空串 = 无提示）。 */
  private tutorialHintText = '';
  /** 当前提示剩余时间（秒）；到点自动消失。 */
  private tutorialHintSec = 0;

  /** 分享图临时文件路径（空串 = 不带图分享）。 */
  private shareImagePath = '';
  /** 过关结算信息（null 表示当前弹窗不是结算弹窗）。 */
  private result: CanvasResultModel | null = null;
  /** 当前关卡的运行期配置（机制徽章判定用；引擎不暴露 level）。 */
  private levelConfig!: LevelRuntimeConfig;
  /** 最近一次通关结算（翻倍 / 延迟弹窗复用）。 */
  private winSettlement: ClearSettlement | null = null;
  /** 通关后距离弹出结算窗还剩多少秒（0 = 没有待弹结算）。 */
  private pendingWinSec = 0;
  /** 标题页上一帧的呈现时刻（rAF 时间戳，毫秒；用于 ≈30fps 隔帧）。 */
  private titleRenderedAt = Number.NEGATIVE_INFINITY;
  /** 局内机制徽章模型（跨帧复用，零分配）。 */
  private readonly mechanicsModel: CanvasMechanicsModel = {
    laserCharge: 0,
    laserEvery: 0,
    netCharges: 0,
    netMaxCharges: 0,
    regen: false,
  };
  /** 标题页模型（跨帧复用，零分配）。 */
  private readonly titleModel: CanvasTitleModel = {
    startSubLabel: '',
    starsEarned: 0,
    starsTotal: 0,
  };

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

    // 激励视频广告位：显式注入优先；未注入时用打包期注入值（都没有则适配器退回自身占位默认值）。
    this.adapter = new WechatAdapter({
      api: this.api,
      adUnitId: options.adUnitId ?? resolveRewardedAdUnitId(),
    });
    this.audio = new WebAudioEngine({
      contextFactory: () => this.adapter.createAudioContext() as unknown as AudioContext,
    });
    this.save = this.adapter.loadSaveData();
    this.muted = this.save.muted;
    this.engine = this.createEngine(getBuiltinRuntimeConfig(0));
    this.refreshTitleModel();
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
    this.audio.setMusicMuted(this.save.musicMuted);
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
    this.tickPendingWin(dt);
    this.tickTutorial(dt);
    this.renderFrameIfNeeded(dt, time);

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
    this.tickPendingWin(dtSec);
    this.tickTutorial(dtSec);
    this.renderFrameIfNeeded(dtSec, Number.NaN);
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
   * - `READY_AIM` 阶段瞄准角度未变化；
   * - **场上没有下落的胶囊、没有正在倒计时的掉落效果**（否则胶囊会卡住不刷新）。
   *
   * **边界保证**：一旦从「动」变「静」，仍会补画最后一帧（保证画面正确）；
   * 从「静」变「动」必然重画。渲染层的离屏砖层缓存与全部调试计数保持不变
   * （跳帧只是不重复画同样的像素，不影响砖层增量重绘语义）。
   */
  private renderFrameIfNeeded(dt: number, timeMs: number): void {
    // HUD 动效计时每帧都推进（即使本帧不重绘），保证动画速度与真实时间一致。
    this.hud.update(dt);

    if (this.screen === 'title') {
      // 标题页只有缓慢的悬浮 / 呼吸动效：真实帧循环里限制到 ≈30fps，省一半填充率。
      // 手动步进（timeMs 为 NaN）不做限制，保证测试逐帧确定。
      if (Number.isFinite(timeMs)) {
        if (timeMs - this.titleRenderedAt < TITLE_MIN_FRAME_MS) return;
        this.titleRenderedAt = timeMs;
      }
      this.renderFrame(dt);
      this.lastStaticFrame = false;
      this.lastStaticAimAngle = this.engine.currentAimAngle;
      return;
    }
    this.titleRenderedAt = Number.NEGATIVE_INFINITY;

    const staticNow = this.isStaticScene();
    if (!staticNow || !this.lastStaticFrame) {
      this.renderFrame(dt);
    }
    this.lastStaticFrame = staticNow;
    this.lastStaticAimAngle = this.engine.currentAimAngle;
  }

  /** 当前画面是否处于「完全静止」状态（可安全跳过重绘与全屏 blit）。 */
  private isStaticScene(): boolean {
    // 标题页有持续的悬浮 / 呼吸动效；HUD 动效（面板进出场、按下反馈、星级、金币滚动）期间也必须逐帧重绘。
    if (this.screen === 'title') return false;
    if (this.hud.hasActiveMotion()) return false;
    const phase = this.engine.currentPhase;
    if (phase !== 'READY_AIM' && phase !== 'PAUSED' && phase !== 'ROGUE_CHOICE') return false;
    if (this.modal || this.shop || this.rogue || this.levelSelect || this.settings || this.info) {
      return false;
    }
    if (this.renderer.getActiveParticleCount() > 0) return false;
    if (this.renderer.hasActiveShake()) return false;
    if (this.renderer.hasActiveEffects()) return false;
    // 局内掉落道具：胶囊在下落、效果在倒计时 → 画面仍在动，不能跳帧。
    const drops = this.engine.dropSnapshot;
    if (drops.activeCapsuleCount > 0 || drops.activeEffectCount > 0) return false;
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
    const inTitle = this.screen === 'title';

    const s = this.snapshot;
    s.phase = e.currentPhase;
    s.levelId = e.levelId;
    s.levelNo = this.levelIndex + 1;
    s.paddle = e.paddle;
    s.balls = e.physics.balls;
    s.activeBallCount = e.activeBallCount;
    // 标题页不画瞄准线（也不必每帧新建预测数组）。
    s.aim = !inTitle && e.currentPhase === 'READY_AIM' ? e.predictAim() : null;
    s.attractMode = inTitle;
    s.combo = e.combo;
    s.remainingBreakable = e.remainingBreakable;
    s.totalBreakable = e.grid.totalBreakable;
    s.speedMultiplier = e.currentSpeedMultiplier;
    s.damageMultiplier = e.damageMultiplier();
    s.endgameAssist = e.isEndgameAssistActive;
    s.paddleSkinId = this.effectiveSkinId;
    s.muted = this.muted;
    s.fever = e.feverSnapshot;
    // 裂变试炼：两个快照都是引擎内的缓存对象（零分配）。
    s.laser = e.laserSnapshot;
    s.safetyNet = e.safetyNetSnapshot;
    // 局内掉落道具：胶囊 / 效果快照（引擎内缓存对象，零分配）+ 挡板隐身标记。
    s.drops = e.dropSnapshot;
    s.paddleHidden = e.paddleHidden;

    const data: RenderContextData = {
      engineState: s,
      dirtyBricks: this.dirtyBricks,
      // Step 3「旋转靶心」会把整块砖阵重新排布，脏砖增量重绘不够用，
      // 必须按引擎的「砖阵布局已变」标记整层重建（与 Web 端保持一致）。
      fullRebuildBricks: e.consumeBrickLayoutDirty(),
    };
    this.renderer.render(data, dt);
    // 渲染器已同步完本帧脏砖：清空，避免下一帧重复重绘。
    // （清空必须放在 render 之后 —— 放在之前会把本帧事件上报的脏砖全部丢掉。）
    this.dirtyBricks.length = 0;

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

    // 长屏上下留白不再是「纯色黑条」：烘焙一层与舞台同调的星云 + 星点，
    // 让留白看起来是同一片深空的延伸（零运行期成本，仍是每帧 1 次 blit）。
    paintBackdropSpace(ctx, w, h, stageY, h - (stageY + stageH));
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
        this.vibrate('light');
        break;
      case 'SKILL_USED':
        if (event.skill === 'MULTI_LAUNCH') this.audio.playMultiLaunch();
        else this.audio.playTripleSplit();
        this.vibrate('medium');
        this.renderer.triggerScreenShake(6, 180);
        break;
      case 'DAMAGE_OVERLOAD':
        this.renderer.triggerScreenShake(10, 260);
        this.vibrate('heavy');
        break;
      case 'ENDGAME_ASSIST':
        this.renderer.triggerScreenShake(4, 160);
        break;
      case 'BALL_LOST':
        this.vibrate('light');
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
        this.vibrate('heavy');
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
        this.vibrate('heavy');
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
        this.vibrate('heavy');
        this.renderer.spawnRing(WORLD_WIDTH * 0.5, 420, RING_COLOR_GOLD, 30, 320, 0.7);
        this.renderer.triggerFlash(0.45, 260);
        break;
      /* ---------------- 裂变试炼（Step 4） ---------------- */
      case 'LASER_FIRED':
        // 挡板左右各一束：自挡板上沿射到命中砖底边（未命中则到顶部墙体）。
        this.renderer.spawnLaser(event.leftX, event.y, event.leftTopY);
        this.renderer.spawnLaser(event.rightX, event.y, event.rightTopY);
        this.audio.playPreciseCatch();
        this.renderer.triggerScreenShake(5, 160);
        this.vibrate('medium');
        break;
      case 'NET_SAVED':
        this.renderer.spawnNetSave(event.x, event.y);
        this.audio.playPaddleHit(0);
        this.vibrate('medium');
        break;
      case 'BRICK_REGEN': {
        // 再生回血：砖块外观随 hp 变化 → 增量重绘该格（不是受击，不闪白）+ 小光环。
        const cell = this.engine.grid.at(event.col, event.row);
        this.dirtyBricks.push({
          col: event.col,
          row: event.row,
          cell: cell ?? { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 },
          destroyed: false,
          flash: false,
        });
        this.renderer.spawnRegenPulse(event.x, event.y);
        break;
      }
      /* ---------------- 局内掉落道具 ---------------- */
      case 'DROP_SPAWNED':
        // 胶囊出现：只给一个轻量光环提示（不打断手感、不震动）。
        this.renderer.spawnRing(
          event.x,
          event.y,
          event.kind === 'REWARD' ? RING_COLOR_GOLD : RING_COLOR_ROSE,
          5,
          60,
          0.24,
        );
        // 新手引导：记录「首次出现奖励 / 惩罚胶囊」里程碑。
        this.markTutorialCapsuleSpawned(event.kind);
        break;
      case 'DROP_CAUGHT':
        // 接住：奖励 → 清脆音效 + 轻震动；惩罚 → 低沉音效 + 强震动。
        if (event.kind === 'REWARD') {
          this.audio.playPreciseCatch();
          this.vibrate('light');
          this.renderer.spawnRing(event.x, event.y, RING_COLOR_CYAN, 8, 90, 0.32);
        } else {
          this.audio.playWallHit();
          this.vibrate('heavy');
          this.renderer.spawnRing(event.x, event.y, RING_COLOR_ROSE, 10, 120, 0.42);
        }
        // 新手引导：首次接住任意胶囊 → 最后一步，引导到此结束。
        this.markTutorialCapsuleCaught();
        break;
      case 'DROP_MISSED':
        // 漏接：只给一个轻微提示（不震动）。
        this.audio.playPaddleHit(0);
        break;
      case 'DROP_EXPIRED':
        // 效果到期：无需额外反馈（徽章上的进度条已经走完）。
        break;
      default:
        break;
    }
  }

  /** 触感反馈（受「设置 → 震动」开关控制）。 */
  private vibrate(type: 'light' | 'medium' | 'heavy'): void {
    if (!this.save.haptics) return;
    this.adapter.vibrateShort(type);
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
    this.restoreOverlay();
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
    // 标题页不响应战场拖动（舞台只是背景）。
    if (this.screen === 'title') return;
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
    // 通关庆祝期间（结算窗尚未弹出）不响应任何 UI，避免叠出第二个面板。
    if (this.pendingWinSec > 0) return;
    this.hud.press(region.id);
    if (region.kind === 'title') {
      switch (region.id) {
        case 'title.start':
          this.startFromTitle();
          break;
        case 'title.levels':
          this.openLevelSelectModal();
          break;
        case 'title.shop':
          this.openShop();
          break;
        case 'title.settings':
          this.openSettings();
          break;
        default:
          break;
      }
      return;
    }
    if (region.kind === 'settings') {
      switch (region.id) {
        case 'settings.close':
        case 'settings.back':
          this.closeSettings();
          break;
        case 'settings.toggle.sfx':
          this.toggleSfx();
          break;
        case 'settings.toggle.music':
          this.toggleMusic();
          break;
        case 'settings.toggle.haptics':
          this.toggleHaptics();
          break;
        case 'settings.privacy':
          this.openPrivacyPolicy();
          break;
        case 'settings.support':
          this.openCustomerSupport();
          break;
        case 'settings.tutorial':
          this.restartTutorial();
          break;
        default:
          break;
      }
      return;
    }
    if (region.kind === 'hud') {
      switch (region.id) {
        case 'hud.pause':
          this.openPauseModal();
          break;
        case 'hud.settings':
          this.openSettings();
          break;
        case 'hud.speed':
          this.cycleSpeed();
          break;
        case 'hud.shop':
          this.openShop();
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
      if (region.id.startsWith('level.tab.')) {
        const tab = Number(region.id.slice('level.tab.'.length));
        if (Number.isInteger(tab) && tab >= 0 && tab < LEVEL_TAB_COUNT) {
          this.levelSelectTab = tab;
          this.refreshLevelSelect();
        }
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
    // 长文本弹窗（隐私政策 / 帮助与反馈）：只有一个「关闭」动作，右上角关闭按钮同义。
    if (region.kind === 'info') {
      this.closeInfo();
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

  /* ---------------------------------------------------------------- */
  /* 设置面板（音效 / 音乐 / 震动）                                     */
  /* ---------------------------------------------------------------- */

  /** 打开设置面板（局内打开会暂停战斗）。 */
  private openSettings(): void {
    if (this.engine.currentPhase === 'PLAYING') {
      this.engine.pause();
      this.audio.setPaused(true);
      this.pausedByUi = true;
    }
    this.settings = {
      sfxOn: !this.muted,
      musicOn: !this.save.musicMuted,
      hapticsOn: this.save.haptics,
      backLabel: this.screen === 'title' ? '返回标题' : '继续游戏',
    };
    this.hitTester.setOverlay(buildSettingsRegions());
  }

  /** 关闭设置面板（若因 UI 暂停了物理则恢复）。 */
  private closeSettings(): void {
    this.settings = null;
    this.restoreOverlay();
    this.resumeIfPausedByUi();
  }

  /** 音效开关（与音乐分离）。 */
  private toggleSfx(): void {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.save.muted = this.muted;
    this.adapter.writeSaveData(this.save);
    if (this.settings) this.settings.sfxOn = !this.muted;
    // 喇叭图标变了：静止帧状态下也必须立刻重绘一次。
    this.lastStaticFrame = false;
  }

  /** 音乐开关（与音效分离）。 */
  private toggleMusic(): void {
    this.save.musicMuted = !this.save.musicMuted;
    this.audio.setMusicMuted(this.save.musicMuted);
    this.adapter.writeSaveData(this.save);
    if (this.settings) this.settings.musicOn = !this.save.musicMuted;
    this.lastStaticFrame = false;
  }

  /** 震动开关。 */
  private toggleHaptics(): void {
    this.save.haptics = !this.save.haptics;
    this.adapter.writeSaveData(this.save);
    if (this.settings) this.settings.hapticsOn = this.save.haptics;
    this.lastStaticFrame = false;
  }

  /** 若物理是被 UI 面板暂停的，关闭面板时恢复。 */
  private resumeIfPausedByUi(): void {
    if (!this.pausedByUi) return;
    this.pausedByUi = false;
    if (this.engine.currentPhase === 'PAUSED') {
      this.engine.resume();
      this.audio.setPaused(false);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 新手引导（4 步，非阻塞提示式）                                    */
  /* ---------------------------------------------------------------- */

  /**
   * 新手引导触发条件：存档 `tutorialDone === false` 且**进入第 1 关**。
   *
   * 引导全程非阻塞：玩家可以无视提示条继续游戏，提示条到期自动消失。
   */
  private maybeStartTutorial(): void {
    if (this.save.tutorialDone) return;
    if (this.tutorialActive) return;
    if (this.levelIndex !== 0) return;
    this.startTutorial();
  }

  /**
   * 开始（或重播）新手引导。
   *
   * 第 1 步复用 READY_AIM 的既有瞄准提示：在瞄准阶段绘制层会跳过引导提示条，
   * 因此**不会出现两层气泡**；不在瞄准阶段（例如设置里点「重看引导」）时，
   * 第 1 步直接记为完成，提示条作为回顾展示。
   */
  private startTutorial(): void {
    this.tutorialActive = true;
    this.tutorialMilestones = 0;
    this.tutorialHintShown = 0;
    this.tutorialHintText = AIM_HINT_TEXT;
    this.tutorialHintSec = TUTORIAL_HINT_DURATION_SEC;
    if (this.engine.currentPhase !== 'READY_AIM') {
      this.tutorialMilestones |= TUTORIAL_MILESTONE_AIM;
    }
    this.lastStaticFrame = false;
  }

  /** 设置里的「重看引导」：复位引导状态并立刻重播。 */
  private restartTutorial(): void {
    this.save.tutorialDone = false;
    this.adapter.writeSaveData(this.save);
    this.startTutorial();
    // 关掉设置面板，让玩家直接看到引导提示条。
    this.closeSettings();
  }

  /**
   * 推进引导（每帧调用）。
   *
   * - 提示条到期自动消失；
   * - 同一时间最多一条提示：正在显示的提示没到期时，新里程碑只记账、不插队；
   * - 提示文案变化会强制重画一帧（静态跳帧判定里要能看到它）。
   */
  private tickTutorial(dt: number): void {
    const before = this.tutorialHintText;
    // 提示倒计时（引导结束后提示仍会自然淡出）。
    if (this.tutorialHintSec > 0) {
      this.tutorialHintSec -= dt;
      if (this.tutorialHintSec <= 0) {
        this.tutorialHintSec = 0;
        this.tutorialHintText = '';
      }
    }
    if (this.tutorialActive) {
      // 第 1 步：已发球（离开瞄准阶段）即视为完成。
      if (
        (this.tutorialMilestones & TUTORIAL_MILESTONE_AIM) === 0 &&
        this.engine.currentPhase !== 'READY_AIM'
      ) {
        this.tutorialMilestones |= TUTORIAL_MILESTONE_AIM;
        if (this.tutorialHintText === AIM_HINT_TEXT) {
          this.tutorialHintText = '';
          this.tutorialHintSec = 0;
        }
      }
      // 提示空出来时，按「奖励 → 惩罚 → 接住」的优先级补下一条待显示的提示。
      if (this.tutorialHintText === '') {
        const bit = this.nextTutorialHintBit();
        if (bit !== 0) {
          this.tutorialHintText = tutorialHintTextOf(bit);
          this.tutorialHintSec = TUTORIAL_HINT_DURATION_SEC;
          this.tutorialHintShown |= bit;
          // 最后一步展示完 → 引导结束，不再弹新提示。
          if (bit === TUTORIAL_MILESTONE_CAUGHT) this.tutorialActive = false;
        }
      }
    }
    if (this.tutorialHintText !== before) this.lastStaticFrame = false;
  }

  /** 下一个待显示的提示里程碑位（0 = 没有）。 */
  private nextTutorialHintBit(): number {
    const pending = this.tutorialMilestones & TUTORIAL_HINT_MILESTONES & ~this.tutorialHintShown;
    if ((pending & TUTORIAL_MILESTONE_REWARD) !== 0) return TUTORIAL_MILESTONE_REWARD;
    if ((pending & TUTORIAL_MILESTONE_PENALTY) !== 0) return TUTORIAL_MILESTONE_PENALTY;
    if ((pending & TUTORIAL_MILESTONE_CAUGHT) !== 0) return TUTORIAL_MILESTONE_CAUGHT;
    return 0;
  }

  /** 里程碑：首次出现某类胶囊。 */
  private markTutorialCapsuleSpawned(kind: DropKind): void {
    if (!this.tutorialActive) return;
    if (kind === 'REWARD') {
      if ((this.tutorialMilestones & TUTORIAL_MILESTONE_REWARD) !== 0) return;
      this.tutorialMilestones |= TUTORIAL_MILESTONE_REWARD;
      return;
    }
    if ((this.tutorialMilestones & TUTORIAL_MILESTONE_PENALTY) !== 0) return;
    this.tutorialMilestones |= TUTORIAL_MILESTONE_PENALTY;
  }

  /**
   * 里程碑：首次接住任意胶囊 —— 引导的最后一步。
   *
   * 达成后写回存档（`tutorialDone = true`），下次进入第 1 关不再自动播放。
   */
  private markTutorialCapsuleCaught(): void {
    if (!this.tutorialActive) return;
    if ((this.tutorialMilestones & TUTORIAL_MILESTONE_CAUGHT) !== 0) return;
    this.tutorialMilestones |= TUTORIAL_MILESTONE_CAUGHT;
    this.save.tutorialDone = true;
    this.adapter.writeSaveData(this.save);
  }

  /* ---------------------------------------------------------------- */
  /* 隐私政策 / 联系客服（宿主能力可缺失，均有内置回退）                */
  /* ---------------------------------------------------------------- */

  /**
   * 隐私政策入口。
   *
   * 优先 `wx.openPrivacyContract`（基础库 2.32.3+）；宿主不支持或调用失败时，
   * 回退到内置的隐私政策文本弹窗。
   */
  private openPrivacyPolicy(): void {
    const handled = this.adapter.openPrivacyContract(() => {
      this.showInfo('隐私政策', PRIVACY_POLICY_PARAGRAPHS);
    });
    if (!handled) this.showInfo('隐私政策', PRIVACY_POLICY_PARAGRAPHS);
  }

  /**
   * 联系客服入口。
   *
   * 优先 `wx.openCustomerServiceConversation`；宿主不支持或调用失败时，
   * 回退到内置的「帮助与反馈」文本弹窗。
   */
  private openCustomerSupport(): void {
    const handled = this.adapter.openCustomerServiceConversation(() => {
      this.showInfo('帮助与反馈', SUPPORT_ARTICLE_PARAGRAPHS);
    });
    if (!handled) this.showInfo('帮助与反馈', SUPPORT_ARTICLE_PARAGRAPHS);
  }

  /** 打开长文本弹窗（动作按钮只有 1 个「关闭」）。 */
  private showInfo(title: string, paragraphs: readonly string[]): void {
    this.info = { title, paragraphs };
    this.hitTester.setOverlay(buildInfoRegions(1));
    this.lastStaticFrame = false;
  }

  /** 关闭长文本弹窗（回到进入前的面板）。 */
  private closeInfo(): void {
    if (!this.info) return;
    this.info = null;
    this.restoreOverlay();
  }

  /* ---------------------------------------------------------------- */
  /* 标题页                                                            */
  /* ---------------------------------------------------------------- */

  /** 标题页「开始游戏」：进入最高已解锁的内置关。 */
  private startFromTitle(): void {
    const target = Math.max(0, Math.min(BUILTIN_LEVEL_COUNT, this.save.unlockedLevel) - 1);
    this.switchLevel(target);
    this.enterGame();
  }

  /** 从标题页进入局内（舞台接管 + 开局砖阵揭示）。 */
  private enterGame(): void {
    if (this.screen === 'game') return;
    this.screen = 'game';
    this.titleRenderedAt = Number.NEGATIVE_INFINITY;
    this.lastStaticFrame = false;
    // 新手引导：进入第 1 关且存档未标记完成时自动播放一次。
    this.maybeStartTutorial();
    this.restoreOverlay();
    this.renderer.startIntro();
  }

  /** 刷新标题页模型（开始按钮副文案 + 星级统计）。 */
  private refreshTitleModel(): void {
    const target = Math.max(0, Math.min(BUILTIN_LEVEL_COUNT, this.save.unlockedLevel) - 1);
    const def = getBuiltinLevel(target);
    const no = String(target + 1).padStart(2, '0');
    const total = this.totalLevelCount();
    let earned = 0;
    for (let i = 0; i < total; i += 1) earned += starsOf(this.save, this.levelDefAt(i).id);
    this.titleModel.startSubLabel = `第 ${no} 关 · ${def.name}`;
    this.titleModel.starsEarned = earned;
    this.titleModel.starsTotal = total * 3;
  }

  /* ---------------------------------------------------------------- */
  /* 弹窗                                                              */
  /* ---------------------------------------------------------------- */

  /** 打开弹窗（暂停物理，模态屏蔽 HUD）。 */
  private showModal(
    title: string,
    body: string,
    actions: CanvasModalAction[],
    handlers: (() => void)[],
    result = false,
  ): void {
    if (this.engine.currentPhase === 'PLAYING') {
      this.engine.pause();
      this.audio.setPaused(true);
      this.pausedByUi = true;
    }
    this.modal = { title, body, actions };
    if (!result) this.result = null;
    this.modalHandlers.length = 0;
    for (let i = 0; i < handlers.length; i += 1) this.modalHandlers.push(handlers[i]!);
    this.hitTester.setOverlay(buildModalRegions(this.layout, actions.length, result));
  }

  /** 关闭弹窗（若因 UI 暂停了物理则恢复）。 */
  private closeModal(): void {
    this.modal = null;
    this.result = null;
    this.modalHandlers.length = 0;
    this.restoreOverlay();
    this.resumeIfPausedByUi();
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
    this.levelSelectFrom = this.screen;
    this.levelSelectTab =
      this.levelIndex >= BUILTIN_LEVEL_COUNT ? TRIAL_TAB_INDEX : chapterOfLevelIndex(this.levelIndex);
    this.modal = null;
    this.result = null;
    this.modalHandlers.length = 0;
    this.refreshLevelSelect();
  }

  /** 按当前页签重建选关模型与命中区（切页 / 选关后复用）。 */
  private refreshLevelSelect(): void {
    const tab = this.levelSelectTab;
    const isTrial = tab >= TRIAL_TAB_INDEX;
    const start = isTrial ? BUILTIN_LEVEL_COUNT : chapterStartIndex(tab);
    const count = isTrial
      ? STEP3_DEMO_LEVEL_COUNT + STEP4_TRIAL_LEVEL_COUNT
      : Math.min(LEVELS_PER_CHAPTER, BUILTIN_LEVEL_COUNT - start);
    const tiles: CanvasLevelTile[] = [];
    let chapterStarsEarned = 0;
    for (let i = 0; i < count; i += 1) {
      const index = start + i;
      const def = this.levelDefAt(index);
      const best = this.save.bestTimesSec[def.id];
      const stars = starsOf(this.save, def.id);
      chapterStarsEarned += stars;
      tiles.push({
        index,
        no: index + 1,
        name: def.name || `关卡 ${index + 1}`,
        // 试炼关（Step 3 / Step 4）是可选关：默认全开，不做解锁校验。
        unlocked: isTrial ? true : index + 1 <= this.save.unlockedLevel,
        cleared: best !== undefined,
        bestTimeSec: typeof best === 'number' ? best : null,
        current: index === this.levelIndex,
        stars,
        badges: mechanicBadgesOf(def),
      });
    }
    const currentDef = this.levelDefAt(this.levelIndex);
    const currentBest = this.save.bestTimesSec[currentDef.id];
    const currentUnlocked = this.levelIndex >= BUILTIN_LEVEL_COUNT
      ? true
      : this.levelIndex + 1 <= this.save.unlockedLevel;
    this.levelSelect = {
      tab,
      chapterStarsEarned,
      chapterStarsTotal: count * 3,
      currentName: currentDef.name || this.currentLevelName(),
      currentNo: this.levelIndex + 1,
      currentUnlocked,
      currentCleared: currentBest !== undefined,
      currentBestTimeSec: typeof currentBest === 'number' ? currentBest : null,
      currentStars: starsOf(this.save, currentDef.id),
      currentBadges: mechanicBadgesOf(currentDef),
      tiles,
    };
    this.hitTester.setOverlay(
      buildLevelSelectRegions(this.layout, tiles.map((tile) => tile.index)),
    );
  }

  /** 关闭选关面板（回到暂停面板）。 */
  private closeLevelSelect(): void {
    this.levelSelect = null;
    if (this.levelSelectFrom === 'title') {
      // 标题页打开的选关面板：关掉后回到标题页。
      this.restoreOverlay();
      return;
    }
    this.openPauseModal();
  }

  /** 在选关面板里点某一块关卡瓷砖。 */
  private pickLevel(index: number): void {
    // 局内点当前关：只是关掉面板；从标题页点任何已解锁关：进入该关。
    if (index === this.levelIndex && this.screen === 'game') {
      this.closeLevelSelect();
      return;
    }
    if (index < BUILTIN_LEVEL_COUNT && index + 1 > this.save.unlockedLevel) return;
    this.switchLevel(index);
    this.enterGame();
  }

  /** 可选关卡总数（20 关内置 + 3 个 Step 3 演示关 + 4 个裂变试炼关）。 */
  private totalLevelCount(): number {
    return BUILTIN_LEVEL_COUNT + STEP3_DEMO_LEVEL_COUNT + STEP4_TRIAL_LEVEL_COUNT;
  }

  /** 全局关卡序号 → 关卡定义（内置 / Step 3 / Step 4）。 */
  private levelDefAt(index: number): LevelDefinition {
    if (index >= STEP4_START_INDEX) {
      return STEP4_TRIAL_LEVELS[index - STEP4_START_INDEX] ?? STEP4_TRIAL_LEVELS[0]!;
    }
    if (index >= BUILTIN_LEVEL_COUNT) {
      return STEP3_DEMO_LEVELS[index - BUILTIN_LEVEL_COUNT] ?? STEP3_DEMO_LEVELS[0]!;
    }
    return getBuiltinLevel(index);
  }

  /** 当前关卡显示名（挑战局 / 试炼关 / 内置关）。 */
  private currentLevelName(): string {
    if (this.challengeSession) return '好友挑战关';
    return this.levelDefAt(this.levelIndex).name;
  }

  /**
   * 通关结算弹窗（星级 + 成绩 + 金币明细 + 金币翻倍激励）。
   *
   * 动作按钮恒 ≤3（docs/04 §11.2）：
   *   - 挑战局：分享战绩 / 金币翻倍 / 重开本关；
   *   - 普通局有下一关：下一关 / 金币翻倍 / 生成挑战码；
   *   - 最后一关：金币翻倍 / 生成挑战码 / 重开本关。
   * 试炼关的机制（激光 / 护网 / 再生 / Boss / 肉鸽）无法随分享码携带，
   * 因此试炼关不提供「生成挑战码」，避免好友拿到一张没有机制的空壳图。
   */
  private showWinModal(settlement: ClearSettlement, doubled: boolean): void {
    const elapsedSec = this.winElapsedSec;
    const outcome = this.challengeOutcome;
    const hasNext = !outcome && this.levelIndex + 1 < this.totalLevelCount();
    const canShare = outcome !== null || this.levelIndex < BUILTIN_LEVEL_COUNT;
    const actions: CanvasModalAction[] = [];
    const handlers: (() => void)[] = [];
    const add = (id: string, label: string, primary: boolean, handler: () => void): void => {
      actions.push({ id, label, primary });
      handlers.push(handler);
    };
    const goNext = (): void => {
      this.closeModal();
      this.switchLevel(this.levelIndex + 1);
    };
    const restart = (): void => {
      this.closeModal();
      this.restartLevel();
    };
    const share = (): void => this.shareChallengeResult(elapsedSec);
    const double = (): void => void this.watchDoubleCoins();

    if (outcome) {
      // 挑战局：首要动作是「分享战绩」，把成绩变成新的挑战码发给好友。
      add('share', '分享战绩', true, share);
      if (!doubled) add('double', '金币翻倍（观看激励）', false, double);
      add('restart', '重开本关', false, restart);
    } else if (hasNext) {
      add('next', '下一关', true, goNext);
      if (!doubled) add('double', '金币翻倍（观看激励）', false, double);
      if (canShare) add('challenge', '生成挑战码', false, share);
      else add('restart', '重开本关', false, restart);
    } else {
      if (!doubled) add('double', '金币翻倍（观看激励）', true, double);
      if (canShare) add('challenge', '生成挑战码', doubled, share);
      add('restart', '重开本关', !canShare && doubled, restart);
    }

    const title = outcome ? outcome.title : '通关！';
    const body = outcome ? outcome.body : `第 ${this.levelIndex + 1} 关 · ${this.currentLevelName()}`;
    this.result = {
      stars: settlement.stars,
      elapsedSec,
      bestTimeSec: settlement.bestTimeSec,
      newBestTime: settlement.newBestTime,
      baseCoins: settlement.baseCoins,
      starCoins: settlement.starCoins,
      totalCoins: settlement.totalCoins,
      doubled,
      nextStarGapSec: nextStarGapSec(this.engine.levelId, elapsedSec),
    };
    // 分享是同步接口：分享图必须在这里（结算窗弹出时）**提前**异步生成并缓存。
    this.prefetchShareImage();
    this.showModal(title, body, actions, handlers, true);
  }

  /** 通关后延迟弹出结算窗（先让庆祝爆裂播完）。 */
  private tickPendingWin(dt: number): void {
    if (this.pendingWinSec <= 0) return;
    this.pendingWinSec -= dt;
    if (this.pendingWinSec > 0) return;
    this.pendingWinSec = 0;
    const settlement = this.winSettlement;
    if (settlement) this.showWinModal(settlement, false);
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
    this.challengeSession = session;
    this.challengeOutcome = null;
    this.trialSkinId = null;
    this.engine = this.createEngine(session.config);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
    // 好友挑战直接进局内（跳过标题页）。
    this.enterGame();
  }

  /** 当前关卡的可转发分享码（带我的用时）。 */
  private currentShareCode(elapsedSec: number | null): string | null {
    const session = this.challengeSession;
    if (session) {
      const builtinIndex = session.builtinLevelIndex;
      const config = session.config;
      return buildShareCode(config, builtinIndex, elapsedSec);
    }
    if (this.levelIndex >= STEP4_START_INDEX) {
      return buildShareCode(getStep4RuntimeConfig(this.levelIndex - STEP4_START_INDEX), null, elapsedSec);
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
    this.adapter.shareAppMessage({
      title,
      query: `challenge=${code}`,
      // 分享图可有可无：预生成失败 / 宿主不支持时为空串 → 适配器静默回退为不带图分享。
      imageUrl: this.shareImagePath,
    });
    this.closeModal();
    this.showModal(
      '战绩已生成',
      `挑战码已随卡片发出。好友点开卡片即可挑战同一张图。`,
      [{ id: 'ok', label: '好', primary: true }],
      [() => this.closeModal()],
    );
  }

  /**
   * 预生成分享图（结算窗弹出时调用）。
   *
   * 微信的 `shareAppMessage` 是**同步**接口，图片必须提前异步导出并缓存；
   * 导出失败或宿主不支持时静默回退为「不带图分享」，绝不报错、绝不卡住分享。
   */
  private prefetchShareImage(): void {
    this.shareImagePath = '';
    const canvas = this.mainCanvas;
    if (!canvas) return;
    const maxW = Math.max(1, canvas.width);
    const maxH = Math.max(1, canvas.height);
    // 按 5:4 裁切（微信转发卡片的图片比例）。
    let width = Math.min(maxW, Math.round((maxH * SHARE_IMAGE_ASPECT_W) / SHARE_IMAGE_ASPECT_H));
    let height = Math.round((width * SHARE_IMAGE_ASPECT_H) / SHARE_IMAGE_ASPECT_W);
    if (height > maxH) {
      height = maxH;
      width = Math.round((height * SHARE_IMAGE_ASPECT_W) / SHARE_IMAGE_ASPECT_H);
    }
    width = Math.max(1, Math.min(width, maxW));
    height = Math.max(1, Math.min(height, maxH));
    void this.adapter
      .exportShareImage({
        canvas,
        x: 0,
        y: 0,
        width,
        height,
        destWidth: SHARE_IMAGE_WIDTH,
        destHeight: SHARE_IMAGE_HEIGHT,
      })
      .then((path) => {
        this.shareImagePath = path ?? '';
      })
      .catch(() => {
        this.shareImagePath = '';
      });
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
    this.result = null;
    this.hitTester.setOverlay(buildShopRegions(this.layout, this.shopRows));
  }

  private closeShop(): void {
    this.shop = null;
    this.shopRows.length = 0;
    this.restoreOverlay();
    this.resumeIfPausedByUi();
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

  /*
   * 说明：局内掉落道具上线后，**不再有「观看激励视频补给技能」这条链路**。
   * 激励广告只剩两处用途：皮肤试用（`TRIAL_SKIN`）与复活续关 / 金币翻倍。
   */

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
  /** 过关金币翻倍：看完激励再发一份本次结算金币（基础 + 星级），并刷新结算窗。 */
  private async watchDoubleCoins(): Promise<void> {
    const settlement = this.winSettlement;
    if (!settlement) return;
    const { rewarded } = await this.adapter.showRewardedVideo('DOUBLE_CLEAR_REWARD');
    if (!rewarded) return;
    this.save.coins += settlement.totalCoins;
    this.adapter.writeSaveData(this.save);
    this.showWinModal(settlement, true);
  }

  /* ---------------------------------------------------------------- */
  /* 关卡与皮肤                                                        */
  /* ---------------------------------------------------------------- */

  private createEngine(level: LevelRuntimeConfig): GameEngine {
    this.levelConfig = level;
    return new GameEngine({
      level,
      // 技能（连发 / 分裂）已全部改为**局内掉落**获得：UI 不再有任何补给入口，
      // 这里只把关卡配置里的初始配额交给引擎（引擎内部仍可用于瞬发掉落物）。
      initialSkills: {
        multiLaunchCount: level.initialSkills?.multiLaunchCount ?? 0,
        tripleSplitCount: level.initialSkills?.tripleSplitCount ?? 0,
      },
    });
  }

  /** 切换关卡（未解锁则忽略）。 */
  private switchLevel(index: number): void {
    const total = this.totalLevelCount();
    const safe = Math.max(0, Math.min(total - 1, index));
    // 试炼关（Step 3 / Step 4）是**可选挑战关**：不做解锁校验，也不影响内置关卡进度。
    if (safe >= STEP4_START_INDEX) {
      this.loadStep4Level(safe - STEP4_START_INDEX);
      return;
    }
    if (safe >= BUILTIN_LEVEL_COUNT) {
      this.loadStep3Level(safe - BUILTIN_LEVEL_COUNT);
      return;
    }
    if (safe + 1 > this.save.unlockedLevel) return;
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
    this.levelIndex = BUILTIN_LEVEL_COUNT + safe;
    this.trialSkinId = null;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.engine = this.createEngine(getStep3RuntimeConfig(safe));
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /**
   * 裂变试炼（Step 4）：载入试炼关（激光回廊 / 护网深渊 / 再生矩阵 / 裂变终章）。
   *
   * 公开方法，供 UI 入口与 Node 伪宿主测试直接调用。
   */
  loadStep4Level(index: number): void {
    const safe = Math.max(0, Math.min(STEP4_TRIAL_LEVEL_COUNT - 1, index));
    this.levelIndex = STEP4_START_INDEX + safe;
    this.trialSkinId = null;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.engine = this.createEngine(getStep4RuntimeConfig(safe));
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /**
   * 载入一个自定义关卡运行配置（好友挑战 / 掉落试炼等扩展入口共用）。
   *
   * 公开方法，供 UI 入口与 Node 伪宿主测试直接调用；载入后直接进入局内。
   */
  loadRuntimeLevel(config: LevelRuntimeConfig): void {
    this.trialSkinId = null;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.engine = this.createEngine(config);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
    this.enterGame();
  }

  /** 重开本关。 */
  private restartLevel(): void {
    this.trialSkinId = null;
    // `levelConfig` 始终是当前引擎所用的那份配置（内置 / 试炼 / 挑战局都算）。
    this.engine = this.createEngine(this.levelConfig);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  private afterLevelReload(): void {
    this.resultShown = false;
    this.pendingWinSec = 0;
    this.winSettlement = null;
    this.dirtyBricks.length = 0;
    this.modal = null;
    this.result = null;
    this.shop = null;
    this.levelSelect = null;
    this.settings = null;
    this.rogue = null;
    this.rogueOptions = [];
    this.modalHandlers.length = 0;
    this.shopRows.length = 0;
    // 本关是否开启掉落道具变了 → HUD 要不要预留「效果徽章行」也随之变化。
    if (this.layout.dropBadges !== this.dropBadgesEnabled) {
      this.rebuildLayout(this.adapter.getSystemMetrics());
    }
    this.restoreOverlay();
    this.pausedByUi = false;
    this.audio.setPaused(false);
    // 开局砖阵揭示：每次（重）开一关都播一遍（砖层仍只有 1 次 blit）。
    this.renderer.startIntro();
    // 切关：砖阵已换，旧关卡的网格/贴图引用无人使用，主动回收一次内存。
    this.releaseMemory();
  }

  /** 当前生效皮肤（试用优先于存档选中项）。 */
  private get effectiveSkinId(): string {
    return this.trialSkinId ?? this.save.selectedPaddleSkin;
  }

  /**
   * 本关是否开启局内掉落道具（决定 HUD 是否预留一行「效果徽章」空间）。
   *
   * 关卡配置里 `mechanics.drops.chance > 0` 即视为开启。
   */
  private get dropBadgesEnabled(): boolean {
    const drops = this.levelConfig.mechanics?.drops;
    return !!drops && drops.chance > 0;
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
    // 星级 + 最佳用时 + 基础/星级金币一次入账（与 Web 端共用同一份结算口径）。
    const settlement = settleClear(this.save, {
      levelId,
      elapsedSec,
      remainingRatio: Math.max(0, Math.min(1, 1 - this.engine.remainingRatio)),
      firstClear,
    });
    // 挑战局与试炼关都不影响内置关卡解锁进度。
    if (!challenge && this.levelIndex < BUILTIN_LEVEL_COUNT) {
      unlockNextLevel(this.save, this.levelIndex);
    }
    this.adapter.writeSaveData(this.save);

    this.winElapsedSec = elapsedSec;
    this.winBaseCoins = settlement.totalCoins;
    this.winSettlement = settlement;
    // 通关庆祝：整场碎块与火花齐爆（定长池，零分配）。
    this.renderer.celebrate();
    // 先让庆祝播完，再弹结算窗。
    this.pendingWinSec = WIN_MODAL_DELAY_SEC;
  }

  private onLevelLost(remainingRatio: number): void {
    if (this.resultShown) return;
    this.resultShown = true;
    this.showLoseModal(remainingRatio);
  }

  /* ---------------------------------------------------------------- */
  /* HUD 模型                                                         */
  /* ---------------------------------------------------------------- */

  private buildHudModel(): CanvasHudModel {
    const fever = this.engine.feverSnapshot;
    const inTitle = this.screen === 'title';

    // 机制徽章：只上报本关真正开启的机制（未开启的填 0，绘制层不占位）。
    const mech = this.mechanicsModel;
    const laser = this.engine.laserSnapshot;
    const net = this.engine.safetyNetSnapshot;
    mech.laserCharge = laser.enabled ? laser.charge : 0;
    mech.laserEvery = laser.enabled ? laser.every : 0;
    mech.netCharges = net.enabled ? net.charges : 0;
    mech.netMaxCharges = net.enabled ? net.maxCharges : 0;
    mech.regen = (this.levelConfig.mechanics?.regenSec ?? 0) > 0;

    return {
      screen: this.screen,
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
      // 局内掉落道具：效果徽章行（纯展示，绘制层只取正在生效的持续效果）。
      drops: this.engine.dropSnapshot,
      aimHint: !inTitle && this.engine.currentPhase === 'READY_AIM' ? AIM_HINT_TEXT : '',
      tutorialHint: this.tutorialHintText,
      mechanics: mech,
      title: inTitle ? this.titleModel : null,
      settings: this.settings,
      info: this.info,
      result: this.result,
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
      // 开启掉落道具的关卡会多预留一行「效果徽章」空间（纯展示，不占砖区）。
      dropBadges: this.dropBadgesEnabled,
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
      this.hitTester.setOverlay(
        buildModalRegions(this.layout, this.modal.actions.length, this.result !== null),
      );
    } else if (this.shop) {
      this.hitTester.setOverlay(buildShopRegions(this.layout, this.shopRows));
    } else if (this.info) {
      // 长文本弹窗（隐私政策 / 帮助与反馈）：优先级高于设置面板本身。
      this.hitTester.setOverlay(buildInfoRegions(1));
    } else if (this.settings) {
      this.hitTester.setOverlay(buildSettingsRegions());
    } else if (this.screen === 'title') {
      // 标题页：只响应标题页命中区（顶栏 / 底栏热区整体失效）。
      this.hitTester.setOverlay(buildTitleRegions(this.layout));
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

  /** 当前界面：标题页 / 局内（只读，供测试与调试）。 */
  get currentScreen(): 'title' | 'game' {
    return this.screen;
  }

  /** 设置面板是否打开（只读，供测试与调试）。 */
  get currentSettingsVisible(): boolean {
    return this.settings !== null;
  }

  /** 当前长文本弹窗标题（空串 = 未打开；供测试与调试）。 */
  get currentInfoTitle(): string {
    return this.info?.title ?? '';
  }

  /** 当前新手引导提示文案（空串 = 无提示；供测试与调试）。 */
  get currentTutorialHint(): string {
    return this.tutorialHintText;
  }

  /** 当前分享图临时文件路径（空串 = 不带图分享；供测试与调试）。 */
  get currentShareImagePath(): string {
    return this.shareImagePath;
  }

  /** 最近一次通关结算（只读；未通关过为 null）。 */
  get lastSettlement(): ClearSettlement | null {
    return this.winSettlement;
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

/** 关卡定义 → 机制徽章位掩码（选关瓷砖与当前关卡信息卡用）。 */
function mechanicBadgesOf(def: LevelDefinition): number {
  const mechanics = def.mechanics;
  let badges = 0;
  if ((mechanics?.laserEvery ?? 0) > 0) badges |= MECH_BADGE_LASER;
  if ((mechanics?.safetyNet ?? 0) > 0) badges |= MECH_BADGE_NET;
  if ((mechanics?.regenSec ?? 0) > 0) badges |= MECH_BADGE_REGEN;
  if (mechanics?.bossMode === true) badges |= MECH_BADGE_BOSS;
  if (mechanics?.roguePoolId) badges |= MECH_BADGE_ROGUE;
  return badges;
}

/** 取第一个触点（优先 changedTouches）。 */
function firstTouch(event: WechatTouchEvent): WechatTouchPoint | null {
  const changed = event.changedTouches;
  if (changed && changed.length > 0) return changed[0] ?? null;
  const touches = event.touches;
  if (touches && touches.length > 0) return touches[0] ?? null;
  return null;
}

/** 确定性伪随机（LCG）：保证每次烘焙出的星点分布一致。 */
function makeBackdropRandom(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * 烘焙屏幕底板的深空层：留白带星云 + 全屏星点（**仅烘焙期调用**，允许渐变）。
 *
 * 舞台内部会被逻辑画布整体覆盖，因此这里只关心上下（及左右）留白带的观感：
 *  - 留白带里放 2~3 团柔和光雾，避免大面积纯色；
 *  - 全屏撒一层稀疏星点，少数亮星带十字星芒，与舞台内尘埃层同一套配色。
 *
 * @param bandTop 舞台上方的留白高度（设备 px）。
 * @param bandBottom 舞台下方的留白高度（设备 px）。
 */
function paintBackdropSpace(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  bandTop: number,
  bandBottom: number,
): void {
  const random = makeBackdropRandom(0x2f1a55);

  // 留白带光雾：只在确有留白时绘制。
  const bands: readonly { y: number; height: number }[] = [
    { y: 0, height: bandTop },
    { y: h - bandBottom, height: bandBottom },
  ];
  for (const band of bands) {
    if (band.height < 16) continue;
    for (let i = 0; i < 3; i++) {
      const x = w * (0.12 + random() * 0.76);
      const y = band.y + band.height * (0.25 + random() * 0.5);
      const r = Math.max(w * 0.34, band.height * 1.6);
      const t = random();
      const color = t < 0.4 ? '124,58,237' : t < 0.72 ? '37,99,235' : '13,148,136';
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${color},0.19)`);
      g.addColorStop(0.5, `rgba(${color},0.07)`);
      g.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  // 全屏星点：密度随面积走，封顶 260 颗（烘焙期一次性成本）。
  const count = Math.min(260, Math.round((w * h) / 5200));
  for (let i = 0; i < count; i++) {
    const x = random() * w;
    const y = random() * h;
    const bright = random();
    const color = bright > 0.86 ? '190,235,255' : bright > 0.62 ? '165,200,255' : '120,150,230';
    if (bright > 0.72) {
      // 亮星：柔光核 + 十字星芒
      const r = 1.6 + random() * 2.2;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, `rgba(${color},${0.55 + bright * 0.35})`);
      g.addColorStop(0.35, `rgba(${color},0.18)`);
      g.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r * 3.2, y - r * 3.2, r * 6.4, r * 6.4);
      if (bright > 0.9) {
        const arm = r * 4.2;
        ctx.fillStyle = `rgba(${color},0.28)`;
        ctx.fillRect(x - arm, y - 0.4, arm * 2, 0.8);
        ctx.fillRect(x - 0.4, y - arm, 0.8, arm * 2);
      }
    } else {
      // 暗星：1px 级小方点，省烘焙时间
      const size = 0.8 + random() * 0.9;
      ctx.fillStyle = `rgba(${color},${0.25 + bright * 0.45})`;
      ctx.fillRect(x - size * 0.5, y - size * 0.5, size, size);
    }
  }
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
