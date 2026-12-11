/**
 * 《碎砖大裂变》(Brick Fission) — Milestone 2 Web 试玩壳层装配入口
 *
 * 原生 TypeScript + DOM（无框架依赖，贴合微信迁端与极小包体目标）：
 *   GameEngine（纯逻辑） + Canvas2DRenderer（离屏缓存渲染）
 *   + WebAudioEngine（程序化音频） + WebAdapter（存档/震动/生命周期）
 *   + InputController（相对位移控板） + HudController（DOM HUD）。
 */
import {
  FIXED_DT,
  PADDLE_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../game/core/constants.js';
import { GameEngine } from '../game/core/GameEngine.js';
import type { GameEvent, RogueBuffId } from '../game/core/types.js';
import { findRogueBuff } from '../game/core/RogueSystem.js';
import { RING_COLOR_CYAN, RING_COLOR_GOLD, RING_COLOR_ROSE } from '../game/render/RingEffectPool.js';
import { HINT_FEVER, HINT_PRECISE } from '../game/render/HintPool.js';
import { WebAudioEngine } from '../game/audio/WebAudioEngine.js';
import type { IAudioEngine } from '../game/audio/IAudioEngine.js';
import {
  PADDLE_SKIN_BAMBOO_GREEN,
  PADDLE_SKIN_CAPSULE_BLUE,
  PADDLE_SKIN_MINIMAL_WHITE,
} from '../game/render/SkinRegistry.js';
import { Canvas2DRenderer } from '../game/render/Canvas2DRenderer.js';
import type {
  DirtyBrickUpdate,
  GameSnapshot,
  RenderContextData,
} from '../game/render/IRenderer.js';
import { AutoplayDirector } from './Autoplay.js';
import {
  DEFAULT_BUILTIN_LEVEL_STRATEGY,
  getBuiltinLevelStrategy,
} from '../game/levels/builtinLevelStrategies.js';
import { WebAdapter } from '../game/platform/WebAdapter.js';
import type { PlayerSaveData } from '../game/platform/IPlatformAdapter.js';
import {
  CLEAR_BASE_COINS,
  SKIN_CATALOG,
  canAffordSkin,
  canTrialSkin,
  findSkin,
  isSkinUnlocked,
  settleClear,
  starsOf,
  unlockNextLevel,
  unlockSkin,
} from '../game/platform/Progression.js';
import type { ClearSettlement } from '../game/platform/Progression.js';
import type { LevelRuntimeConfig } from '../game/core/types.js';
import type { DropRuntimeConfig } from '../game/core/types.js';
import { REVIVE_BALL_COUNT, BANNER_RESERVED_HEIGHT } from '../game/core/constants.js';
import { computeBannerLayout, computeSafeAreaPadding } from '../game/core/Layout.js';
import type { SystemMetrics } from '../game/platform/IPlatformAdapter.js';
import {
  BUILTIN_LEVELS,
  BUILTIN_LEVEL_COUNT,
  getBuiltinRuntimeConfig,
} from '../game/levels/builtinLevels.js';
import {
  STEP3_DEMO_LEVEL_COUNT,
  STEP3_DEMO_LEVELS,
  getStep3RuntimeConfig,
} from '../game/levels/step3Levels.js';
import {
  CHAPTER_COUNT,
  LEVELS_PER_CHAPTER,
  TRIAL_TAB_INDEX,
  chapterOfLevelIndex,
  chapterStartIndex,
} from '../game/levels/chapters.js';
import {
  STEP4_TRIAL_LEVEL_COUNT,
  STEP4_TRIAL_LEVELS,
  getStep4RuntimeConfig,
} from '../game/levels/step4Levels.js';
import {
  buildChallengeLink,
  buildShareCode,
  evaluateChallenge,
  openChallenge,
} from '../game/levels/challengeSession.js';
import { extractChallengeCode } from '../game/levels/challengeCode.js';
import type {
  ChallengeOutcome,
  ChallengeSession,
} from '../game/levels/challengeSession.js';
import { StudioController } from '../studio/StudioController.js';
import '../studio/studio.css';
import { HudController } from './HudController.js';
import type { ModalAction } from './HudController.js';
import { InputController } from './InputController.js';
import { installE2EProbe } from './e2eProbe.js';
import { TitleScreen } from './TitleScreen.js';
import { SettingsPanel } from './SettingsPanel.js';
import { LevelSelectPanel } from './LevelSelectPanel.js';
import type { LevelSelectEntry } from './LevelSelectPanel.js';
import { MechanicBadges } from './MechanicBadges.js';
import type { MechanicBadgeState } from './MechanicBadges.js';
import { DropBadges } from './DropBadges.js';
import { TutorialGuide } from './TutorialGuide.js';
import { LegalPanel } from './LegalPanel.js';

const SKIN_LABELS: Readonly<Record<string, string>> = {
  [PADDLE_SKIN_CAPSULE_BLUE]: '经典蓝胶囊',
  [PADDLE_SKIN_BAMBOO_GREEN]: '翠竹节',
  [PADDLE_SKIN_MINIMAL_WHITE]: '极简白',
};

/** 单帧 dt 上限：防止切后台回来后 rAF 大跳步。 */
const MAX_FRAME_DT = 1 / 20;
/** 击碎单砖的粒子数（docs/02 §2.2：2~3 粒）。 */
const PARTICLE_COUNTS = [2, 3] as const;
/** 全局关卡总数：40 内置 + 3 Step 3 + 4 裂变试炼 = 47。 */
const TOTAL_LEVEL_COUNT = BUILTIN_LEVEL_COUNT + STEP3_DEMO_LEVEL_COUNT + STEP4_TRIAL_LEVEL_COUNT;
/** 星数上限：47 关 × 3 星 = 141。 */
const TOTAL_STARS = TOTAL_LEVEL_COUNT * 3;
/** 裂变试炼关起始序号（40~42 为 Step 3 演示关）。 */
const TRIAL_LEVEL_START = BUILTIN_LEVEL_COUNT + STEP3_DEMO_LEVEL_COUNT;

/** 屏幕状态机：标题页 / 局内。 */
type Screen = 'title' | 'game';

class GameApp {
  private readonly adapter = new WebAdapter();
  private readonly audio: IAudioEngine = new WebAudioEngine();
  private readonly renderer: Canvas2DRenderer;
  private readonly hud: HudController;
  private readonly input: InputController;
  private readonly save: PlayerSaveData;
  private readonly title: TitleScreen;
  private readonly settings: SettingsPanel;
  private readonly levelPanel: LevelSelectPanel;
  private readonly badges: MechanicBadges;
  private readonly dropBadges: DropBadges;
  /** 新手引导提示条（非阻塞；引导进度由内核事件驱动）。 */
  private readonly tutorial: TutorialGuide;
  /** 隐私政策 / 帮助与反馈弹窗。 */
  private readonly legal: LegalPanel;

  private engine: GameEngine;
  private levelIndex = 0;
  private muted = false;
  private rafId = 0;
  /** 自动游玩导演（仅 `?autoplay=1` 时创建）。 */
  private autoplay: AutoplayDirector | null = null;
  /** 逐帧录制模式（`?capture=1`）：不跑 rAF，由外部脚本逐帧推进。 */
  private captureMode = false;
  private lastFrameAt = 0;
  private resultShown = false;
  /** 当前屏幕（标题页 / 局内）。 */
  private screen: Screen = 'title';
  /** 是否正在试玩 Studio 自定义关（切内置关时清除）。 */
  private playingCustom = false;
  /** 激励广告免费试用的皮肤 ID（仅本局有效，不写入存档）。 */
  private trialSkinId: string | null = null;
  /** 当前试玩的 Studio 自定义关卡运行时配置（重开时复用）。 */
  private customConfig: LevelRuntimeConfig | null = null;
  /** Milestone 8 / Step 4：当前挑战会话（由分享码还原的好友挑战局）。 */
  private challengeSession: ChallengeSession | null = null;
  /** 本次结算的挑战结论（挑战局才有）。 */
  private challengeOutcome: ChallengeOutcome | null = null;
  /** 最近一次通关用时（翻倍后重显结算窗时复用）。 */
  private winElapsedSec = 0;
  /** 最近一次过关结算（星级 / 金币明细；翻倍后重显结算窗时复用）。 */
  private settlement: ClearSettlement | null = null;
  /** 最近一次结算的金币拆分（基础 / 剩余奖励 / 星级）。 */
  private settlementBreakdown = { base: CLEAR_BASE_COINS, remaining: 0, star: 0 };
  /** 当前关卡的机制配置（决定局内机制徽章显示哪些机制）。 */
  private currentMechanics: LevelRuntimeConfig['mechanics'] | null = null;
  /**
   * 掉落系统调试覆写（`?drops=1`）。
   *
   * 关卡是否开启局内掉落由关卡配置 `mechanics.drops` 决定；
   * 该参数用于本地试玩 / E2E 在不改关卡数据的前提下强制开启掉落。
   */
  private dropOverride: DropRuntimeConfig | null = null;
  /** 机制徽章的脏值缓存（数值不变则不写 DOM、不分配）。 */
  private lastBadgeMechanics: LevelRuntimeConfig['mechanics'] | null = null;
  private lastLaserCharge = -1;
  private lastLaserEvery = -1;
  private lastNetCharges = -1;
  private lastNetMax = -1;
  private lastRegenSec = -1;
  private readonly studio: StudioController;

  /** 跨帧复用的脏砖缓冲（避免每帧分配，零 GC 红线在外壳层同样遵守）。 */
  private readonly dirtyBricks: DirtyBrickUpdate[] = [];
  private snapshot: GameSnapshot | null = null;
  private readonly canvas: HTMLCanvasElement;

  constructor() {
    this.save = this.adapter.loadSaveData();
    this.muted = this.save.muted;
    // 掉落调试覆写必须在建引擎**之前**读取（引擎构造时即决定掉落是否开启）。
    this.readDropOverride();

    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.engine = this.createEngine(getBuiltinRuntimeConfig(0));

    this.studio = new StudioController({
      onPlay: (config) => this.loadCustomLevel(config),
      onClose: () => undefined,
    });

    this.renderer = new Canvas2DRenderer({
      adapter: this.adapter,
      gridProvider: () => this.engine.grid,
    });

    this.hud = new HudController({
      onSpeedCycle: () => this.cycleSpeed(),
      onRestart: () => this.restartLevel(),
      onPauseToggle: () => this.togglePause(),
      onLevelChange: (i) => this.switchLevel(i),
      onSkinChange: (id) => this.switchSkin(id),
      onShopOpen: () => this.openShop(),
      onSettingsOpen: () => this.openSettings('game'),
    });

    this.title = new TitleScreen({
      onStart: () => this.startGame(),
      onOpenLevels: () => this.openLevelPanel(),
      onOpenShop: () => this.openShop(),
      onOpenSettings: () => this.openSettings('title'),
    });

    this.settings = new SettingsPanel({
      onToggleSfx: (next) => this.setMuted(next),
      onToggleMusic: (next) => this.setMusicMuted(next),
      onToggleHaptics: (next) => this.setHaptics(next),
      onOpenPrivacy: () => this.openLegal('privacy'),
      onOpenHelp: () => this.openLegal('help'),
      onReplayTutorial: () => this.replayTutorial(),
      onBack: () => this.closeSettings(),
    });

    this.levelPanel = new LevelSelectPanel({
      onSelect: (index) => this.selectLevel(index),
      onClose: () => undefined,
    });

    this.badges = new MechanicBadges();
    this.dropBadges = new DropBadges();
    this.tutorial = new TutorialGuide({
      onComplete: () => this.completeTutorial(),
    });
    this.legal = new LegalPanel();

    this.input = new InputController(this.canvas, {
      onPaddleDelta: (dx) => this.handlePaddleDelta(dx),
      onAimPoint: (x, y) => this.handleAimPoint(x, y),
      onRelease: () => this.handleRelease(),
      onUnlock: () => void this.audio.unlock(),
    });
  }

  start(): void {
    const metrics = this.adapter.getSystemMetrics();
    this.renderer.init(this.canvas, WORLD_WIDTH, WORLD_HEIGHT, metrics.dpr);
    this.renderer.setSkin(this.effectiveSkinId);
    this.applySafeArea(metrics);

    this.hud.fillLevelSelect(
      this.levelSelectNames(),
      this.levelIndex,
      this.selectableLevelCount(),
    );
    this.hud.fillSkinSelect(SKIN_LABELS, this.save.selectedPaddleSkin, this.save.unlockedSkins);
    this.bindStudioButton();
    this.hud.setLevelNo(1);
    this.hud.setLevelName(this.currentLevelLabel());
    this.hud.setSpeedLabel(1);
    this.hud.setCoins(this.save.coins);
    this.audio.setMuted(this.muted);
    // 背景音乐独立静音（存档字段 musicMuted，与音效开关分离）。
    this.audio.setMusicMuted(this.save.musicMuted);

    // 标题页：引擎停在 READY_AIM，画布继续渲染，标题层叠在上面。
    this.screen = 'title';
    this.title.show();
    this.refreshTitleStats();
    this.refreshBadges();

    // Milestone 8 / Step 4：启动参数 `?challenge=<分享码>` → 直接进入好友挑战局。
    this.applyLaunchChallenge();

    // 存档迁移落盘：旧存档经 `normalizeSaveData` 升级后立即写回，避免重复迁移。
    this.adapter.writeSaveData(this.save);

    this.input.attach();
    this.adapter.onLifecycleChange((state) => {
      this.audio.setBackground(state === 'hide');
      if (state === 'hide') {
        this.engine.pause();
        this.audio.setPaused(true);
        this.hud.setPausedLabel(true);
      }
    });
    this.adapter.onBannerVisibilityChange((visible) => this.applyBannerLayout(visible));

    this.installTestProbe();

    // 自动游玩 / 逐帧录制（仅 URL 显式开启；正常访问行为完全不变）。
    this.setupAutoplay();

    this.lastFrameAt = performance.now();
    if (!this.captureMode) this.rafId = requestAnimationFrame(this.frame);

    window.addEventListener('pagehide', this.dispose, { once: true });
  }

  /**
   * 自动游玩与逐帧录制的启动（`?autoplay=1&level=0&seed=1&human=0.6&badge=1`）。
   *
   * - `autoplay=1`：跳过标题页，由 {@link AutoplayDirector} 驱动真实输入路径；
   * - `capture=1`：不启动 rAF，由外部脚本通过 `window.__BF_CAPTURE__.step(dt)` 逐帧推进，
   *   保证录出来的视频帧帧精确、不受机器性能影响。
   */
  private setupAutoplay(): void {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autoplay') !== '1') return;
    this.captureMode = params.get('capture') === '1';

    const level = Math.max(0, Number(params.get('level') ?? 0) || 0);
    const seed = Number(params.get('seed') ?? 1) || 1;
    const human = Number(params.get('human') ?? 0.6);
    const useSkills = params.get('skills') !== '0';
    const badge = params.get('badge') !== '0';
    // 演示加成：`assist=连发,分裂` 额外发放技能库存（默认不加成）。
    const assist = (params.get('assist') ?? '').split(',').map((v) => Number(v) || 0);
    // 球群规模：默认按关卡推荐打法，录屏时可用 `balls=N` 压低（球少更像人、清得也快）。
    const strat =
      level < BUILTIN_LEVEL_COUNT ? getBuiltinLevelStrategy(level) : DEFAULT_BUILTIN_LEVEL_STRATEGY;
    const balls = Number(params.get('balls') ?? strat.minGroupBalls ?? 8);

    this.switchLevel(level);
    this.screen = 'game';
    this.title.hide();
    this.autoplay = new AutoplayDirector(
      {
        engine: () => this.engine,
        aim: (x, y) => this.handleAimPoint(x, y),
        paddleDelta: (dx) => this.handlePaddleDelta(dx),
        release: () => this.handleRelease(),
        // 连发 / 分裂不再是 UI 技能：这里只保留引擎直调用（演示 / 录制用），
        // 主界面没有任何入口，也没有库存与广告补给。
        useMulti: () => {
          this.engine.useMultiLaunch();
        },
        useTriple: () => {
          this.engine.useTripleSplit();
        },
        revive: () => this.reviveWithoutAd(),
        grantSkills: (multi, triple) => {
          if (multi > 0) this.engine.grantSkill('MULTI_LAUNCH', multi);
          if (triple > 0) this.engine.grantSkill('TRIPLE_SPLIT', triple);
        },
      },
      {
        seed,
        human,
        badge,
        useSkills,
        strategy: strat.strategy,
        aimWeight: strat.aimWeight ?? 1.2,
        minGroupBalls: Number.isFinite(balls) && balls > 0 ? balls : 8,
        assistMulti: assist[0] ?? 0,
        assistTriple: assist[1] ?? 0,
      },
    );

    if (this.captureMode) {
      // 逐帧录制接口：外部脚本每调用一次推进一帧，并拿到一个只读状态快照。
      (window as unknown as Record<string, unknown>)['__BF_CAPTURE__'] = {
        step: (dt: number = FIXED_DT) => {
          this.advance(dt, false);
          return {
            phase: this.engine.currentPhase,
            remaining: this.engine.remainingBreakable,
            total: this.engine.grid.totalBreakable,
            balls: this.engine.activeBallCount,
            elapsedSec: this.engine.elapsedTimeSec,
            resultShown: this.resultShown,
          };
        },
      };
    }
  }

  /**
   * 安装端到端测试探针。
   *
   * 仅当 URL 带 `?e2e=1` 时才在 `window.__BF_TEST__` 暴露只读快照与造局助手；
   * 正常访问不挂载任何全局变量（无作弊后门）。
   */
  private installTestProbe(): void {
    installE2EProbe({
      getEngine: () => this.engine,
      getCoins: () => this.save.coins,
      getLevelIndex: () => this.levelIndex,
      getDebugCounters: () => {
        const counters = this.renderer.getDebugCounters();
        return {
          frameCount: counters.frameCount,
          brickLayerBlits: counters.brickLayerBlits,
          dirtyCellRepaints: counters.dirtyCellRepaints,
          brickLayerRebuilds: counters.brickLayerRebuilds,
          mainThreadArcCalls: counters.mainThreadArcCalls,
        };
      },
      getBalls: () => this.engine.physics.balls,
      getChallengeInfo: () => ({
        active: this.challengeSession !== null,
        referenceTimeSec: this.challengeSession?.referenceTimeSec ?? null,
        levelId: this.challengeSession?.levelId ?? null,
        shareCode: this.currentShareCode(this.winElapsedSec || null),
      }),
    });
  }

  /** 页面卸载时停止循环并释放音频/输入资源。 */
  private readonly dispose = (): void => {
    cancelAnimationFrame(this.rafId);
    this.autoplay?.dispose();
    this.input.detach();
    void this.audio.dispose();
  };

  /**
   * 读取掉落系统调试覆写（`?drops=1&dropchance=1&droppenalty=0`）。
   *
   * 关卡是否掉落由关卡配置 `mechanics.drops` 决定；该参数只在显式开启时
   * 生效，用于本地试玩与 E2E（不改关卡数据也能看到道具效果）。
   */
  private readDropOverride(): void {
    const params = new URLSearchParams(window.location.search);
    if (params.get('drops') !== '1') return;
    const chance = Number(params.get('dropchance') ?? '1');
    const penalty = Number(params.get('droppenalty') ?? '0');
    this.dropOverride = {
      chance: Number.isFinite(chance) ? Math.max(0, Math.min(1, chance)) : 1,
      penaltyRatio: Number.isFinite(penalty) ? Math.max(0, Math.min(1, penalty)) : 0,
    };
  }

  /**
   * 安全区适配（`docs/04` §2：顶部避让胶囊 90~110px，底部避让 Banner/手势条）。
   *
   * 写入 CSS 变量 `--safe-top` / `--safe-bottom`，由 `styles.css` 的 HUD 层消费。
   */
  private applySafeArea(metrics: SystemMetrics): void {
    const padding = computeSafeAreaPadding({
      safeAreaTop: metrics.safeAreaTop,
      safeAreaBottom: metrics.safeAreaBottom,
    });
    const frame = document.getElementById('stage-frame');
    if (!frame) return;
    frame.style.setProperty('--safe-top', `${padding.top}px`);
    frame.style.setProperty('--safe-bottom', `${padding.bottom}px`);
  }

  /**
   * Banner 广告位预留（`docs/04` §2：Banner 高 100~140px 时，挡板操作线须在其上方 ≥80px）。
   *
   * Web 试玩版没有真 Banner，但保留完整钩子：外壳模拟 `setBannerVisible(true)` 时，
   * 底栏整体上移，避免误触；核心间距由 `computeBannerLayout` 统一校验。
   */
  private applyBannerLayout(visible: boolean): void {
    const layout = computeBannerLayout(visible);
    const frame = document.getElementById('stage-frame');
    if (!frame) return;
    frame.style.setProperty('--banner-reserve', visible ? `${BANNER_RESERVED_HEIGHT}px` : '0px');
    frame.classList.toggle('banner-visible', layout.visible);
  }

  /* ---------------------------------------------------------------- */
  /* 主循环                                                            */
  /* ---------------------------------------------------------------- */

  private readonly frame = (now: number): void => {
    this.rafId = requestAnimationFrame(this.frame);
    const dt = Math.min(MAX_FRAME_DT, (now - this.lastFrameAt) / 1000 || FIXED_DT);
    this.lastFrameAt = now;
    this.advance(dt, true);
  };

  /**
   * 推进一帧（rAF 循环与逐帧录制共用同一条路径）。
   *
   * @param dt 本帧时长（秒）。
   * @param withAudio 是否推进音频（逐帧录制时跳过：录制不需要声音，且音频上下文
   *                  在无手势的自动化环境里会被浏览器挂起）。
   */
  private advance(dt: number, withAudio: boolean): void {
    // 标题页期间引擎不推进（停在 READY_AIM），画布继续渲染，舞台若隐若现。
    if (this.screen === 'game') {
      // 自动游玩先出「手指」再推进引擎：这一帧的位移/瞄准才会在本帧生效。
      this.autoplay?.update(dt);
      this.engine.update(dt);
      this.consumeEvents();
    }
    this.renderFrame(dt);

    if (withAudio) {
      this.audio.setIntensity(this.engine.activeBallCount, this.engine.currentSpeedMultiplier);
      this.audio.update(dt);
    }
    this.syncHud();
  }

  private renderFrame(dt: number): void {
    const e = this.engine;
    // 脏砖在 consumeEvents 中已填充；快照直接引用引擎内部缓冲，不拷贝。
    // 注意：清空必须放在 renderer.render 之后 —— 放在之前会把本帧的脏砖全部丢掉
    // （砖块不会消失、不会掉血、也没有受击闪白）。
    this.snapshot = {
      phase: e.currentPhase,
      levelId: e.levelId,
      levelNo: this.levelIndex + 1,
      paddle: e.paddle,
      balls: e.physics.balls,
      activeBallCount: e.activeBallCount,
      aim: e.currentPhase === 'READY_AIM' ? e.predictAim() : null,
      combo: e.combo,
      remainingBreakable: e.remainingBreakable,
      totalBreakable: e.grid.totalBreakable,
      speedMultiplier: e.currentSpeedMultiplier,
      damageMultiplier: e.damageMultiplier(),
      endgameAssist: e.isEndgameAssistActive,
      paddleSkinId: this.effectiveSkinId,
      muted: this.muted,
      // Milestone 5 / Step 2：Fever 快照（可选字段，渲染层据此绘制拖尾与边框光效）
      fever: e.feverSnapshot,
      // Milestone 7 / Step 3：Boss / 三选一快照（可选字段，向后兼容）
      boss: e.bossSnapshot,
      rogue: e.rogueSnapshot,
      // 局内掉落道具：胶囊 / 效果槽与「挡板隐身」状态（渲染层据此绘制）
      drops: e.dropSnapshot,
      paddleHidden: e.paddleHidden,
    };
    const data: RenderContextData = {
      engineState: this.snapshot,
      dirtyBricks: this.dirtyBricks,
      // 旋转靶心会把砖块搬到别的格子，增量重绘无法表达 → 需要整层重建。
      fullRebuildBricks: e.consumeBrickLayoutDirty(),
    };
    this.renderer.render(data, dt);
    // 渲染器已同步完本帧脏砖：清空，避免下一帧重复重绘。
    this.dirtyBricks.length = 0;
  }

  /* ---------------------------------------------------------------- */
  /* 事件 → 音频 / 粒子 / 震屏 / 结算                                   */
  /* ---------------------------------------------------------------- */

  private consumeEvents(): void {
    const events = this.engine.drainEvents();
    for (const event of events) {
      this.routeEvent(event);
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
        // 关内击碎砖块充能得到的技能属于**关内收益**，不写入全局存档，
        // 因此这里只依赖 HUD 每帧同步库存，不做任何账本操作。
        break;
      /* ---------------- Milestone 5 / Step 2 ---------------- */
      case 'BOMB_EXPLODED':
        this.audio.playBombExplosion();
        this.renderer.triggerScreenShake(12, 320);
        this.vibrate('heavy');
        this.spawnBurstParticles(event.x, event.y, event.affectedCount + 6, 6);
        // 冲击波光环 + 极短柔闪白罩层（与微信外壳同口径）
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
        this.showRogueChoice(event.options);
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
      /* ---------------- 裂变试炼：激光 / 护网 / 再生 ---------------- */
      case 'LASER_FIRED':
        // 激光发射：画两束光柱（关卡机制与掉落道具共用同一事件）+ 徽章轻闪 + 清脆音 + 轻微震动
        this.renderer.spawnLaser(event.leftX, event.y, event.leftTopY);
        this.renderer.spawnLaser(event.rightX, event.y, event.rightTopY);
        this.badges.flashLaser();
        this.audio.playPreciseCatch();
        this.vibrate('light');
        break;
      case 'NET_SAVED':
        // 护网救球：底部护网闪光 + 轻微震动
        this.badges.flashNet();
        this.vibrate('light');
        break;
      case 'BRICK_REGEN': {
        // 再生回血：该砖位置一个小回血闪光
        this.badges.flashRegen(event.x, event.y);
        // 砖块外观随 hp 变化 → 增量重绘该格（不是受击，不闪白）。
        const cell = this.engine.grid.at(event.col, event.row);
        this.dirtyBricks.push({
          col: event.col,
          row: event.row,
          cell: cell ?? { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 },
          destroyed: false,
          flash: false,
        });
        break;
      }
      /* ---------------- 局内掉落道具：接住 / 漏接 / 到期 ---------------- */
      case 'DROP_SPAWNED':
        // 胶囊生成：只有视觉表现（画布层绘制），不出声。
        // 新手引导借这个事件推进「奖励 / 惩罚胶囊」两步提示。
        this.tutorial.onDropSpawned(event.kind);
        break;
      case 'DROP_CAUGHT':
        // 接住道具：奖励用清脆点音，惩罚用低沉闷响。
        if (event.kind === 'REWARD') {
          this.audio.playPreciseCatch();
          this.vibrate('light');
        } else {
          this.audio.playWallHit();
          this.vibrate('medium');
        }
        // 新手引导的最后一步：接住任意胶囊 → 收尾提示并写回存档。
        this.tutorial.onDropCaught();
        break;
      case 'DROP_MISSED':
        // 漏接：低沉闷响（胶囊掉出底线）。
        this.audio.playWallHit();
        break;
      case 'DROP_EXPIRED':
        // 效果到期：收束音。
        this.audio.playFeverEnd();
        break;
      default:
        break;
    }
  }

  /**
   * Milestone 7 / Step 3：弹出「三选一」词条面板。
   *
   * 词条名称/描述来自核心的 `ROGUE_BUFF_CATALOG`（单一真相源），
   * 选中后回调引擎 `chooseRogueBuff()` 立即生效并恢复战斗。
   */
  private showRogueChoice(options: readonly string[]): void {
    const cards = options.map((id) => {
      const def = findRogueBuff(id as RogueBuffId);
      return {
        id,
        name: def ? def.name : id,
        description: def ? def.description : '',
      };
    });
    this.hud.showRogueChoice(cards, (id) => {
      this.hud.hideRogueChoice();
      this.engine.chooseRogueBuff(id as RogueBuffId);
    });
  }

  /**
   * Milestone 5 / Step 2：特殊砖爆破 / 分裂 / 充能的粒子爆发。
   *
   * 复用 `ParticlePool` 定长对象池（零运行期分配），
   * 颜色直接用预烘焙碎块贴图索引区分语义。
   */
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
  /* 输入回调                                                           */
  /* ---------------------------------------------------------------- */

  private handlePaddleDelta(dx: number): void {
    // 标题页期间不响应游戏内指针输入
    if (this.screen !== 'game') return;
    this.engine.setPaddleTargetX(this.engine.paddle.targetX + dx);
  }

  private handleAimPoint(x: number, y: number): void {
    if (this.screen !== 'game') return;
    if (this.engine.currentPhase !== 'READY_AIM') return;
    const docked = this.engine.dockedBallPosition;
    const angleDeg = (Math.atan2(x - docked.x, -(y - docked.y)) * 180) / Math.PI;
    this.engine.setAimAngle(angleDeg);
  }

  private handleRelease(): void {
    if (this.screen !== 'game') return;
    if (this.engine.currentPhase !== 'READY_AIM') return;
    this.engine.releaseBall();
  }

  /* ---------------------------------------------------------------- */
  /* 标题页 / 设置 / 选关                                                 */
  /* ---------------------------------------------------------------- */

  /**
   * 「开始游戏」：进入当前最高已解锁的内置关（首次为第 1 关），
   * 并触发一次音频解锁（浏览器自动播放策略要求首次手势解锁音频上下文）。
   */
  private startGame(): void {
    // 好友挑战局：直接进入挑战关卡（不要覆盖挑战会话）。
    if (this.challengeSession) {
      this.screen = 'game';
      this.title.hide();
      void this.audio.unlock();
      return;
    }
    const target = this.highestUnlockedBuiltinIndex();
    this.levelIndex = target;
    this.playingCustom = false;
    this.customConfig = null;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.trialSkinId = null;
    this.engine = this.createEngine(getBuiltinRuntimeConfig(target));
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
    this.screen = 'game';
    this.title.hide();
    void this.audio.unlock();
  }

  /** 当前最高已解锁的内置关序号（0 基）。 */
  private highestUnlockedBuiltinIndex(): number {
    const unlocked = Math.max(1, Math.floor(this.save.unlockedLevel));
    return Math.max(0, Math.min(BUILTIN_LEVEL_COUNT - 1, unlocked - 1));
  }

  /** 刷新标题页统计条（星级 / 金币 / 下一关文案）。 */
  private refreshTitleStats(): void {
    this.title.setStats({
      stars: this.totalEarnedStars(),
      totalStars: TOTAL_STARS,
      coins: this.save.coins,
      nextLevelLabel: this.nextLevelLabel(),
    });
  }

  /** 「开始游戏」将要进入的关卡文案。 */
  private nextLevelLabel(): string {
    const index = this.highestUnlockedBuiltinIndex();
    const name = BUILTIN_LEVELS[index]?.name ?? '精选关卡';
    return `第 ${String(index + 1).padStart(2, '0')} 关 · ${name}`;
  }

  /** 存档中已获得的总星数。 */
  private totalEarnedStars(): number {
    let total = 0;
    for (const id of Object.keys(this.save.stars)) {
      total += starsOf(this.save, id);
    }
    return total;
  }

  /** 打开设置面板（标题页 / 局内）。 */
  private openSettings(context: 'title' | 'game'): void {
    this.settings.open(context, {
      muted: this.save.muted,
      musicMuted: this.save.musicMuted,
      haptics: this.save.haptics,
    });
    // 局内打开设置时暂停战斗（面板关闭后恢复）。
    if (context === 'game' && this.engine.currentPhase === 'PLAYING') {
      this.engine.pause();
      this.audio.setPaused(true);
      this.hud.setPausedLabel(true);
    }
  }

  /** 关闭设置面板：标题页场景回到标题页，局内场景继续游戏。 */
  private closeSettings(): void {
    this.settings.close();
    if (this.screen === 'title') {
      this.title.show();
      return;
    }
    if (this.engine.currentPhase === 'PAUSED') {
      this.engine.resume();
      this.audio.setPaused(false);
      this.hud.setPausedLabel(false);
    }
  }

  /** 音效开关（立即写盘）。 */
  private setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.setMuted(muted);
    this.save.muted = muted;
    this.adapter.writeSaveData(this.save);
  }

  /** 背景音乐开关（立即写盘，与音效分离）。 */
  private setMusicMuted(muted: boolean): void {
    this.audio.setMusicMuted(muted);
    this.save.musicMuted = muted;
    this.adapter.writeSaveData(this.save);
  }

  /** 震动开关（立即写盘，控制所有 `vibrateShort` 调用）。 */
  private setHaptics(enabled: boolean): void {
    this.save.haptics = enabled;
    this.adapter.writeSaveData(this.save);
  }

  /** 震动（受 `save.haptics` 控制）。 */
  private vibrate(type: 'light' | 'medium' | 'heavy'): void {
    if (!this.save.haptics) return;
    this.adapter.vibrateShort(type);
  }

  /** 打开选关面板（标题页入口）。 */
  private openLevelPanel(): void {
    const backLabel = this.screen === 'title' ? '返回标题' : '返回游戏';
    this.levelPanel.open({
      chapters: this.chapterLevelEntries(),
      trial: this.trialLevelEntries(),
      earnedStars: this.totalEarnedStars(),
      totalStars: TOTAL_STARS,
      backLabel,
      tab: this.currentLevelTab(),
    });
  }

  /**
   * 打开面板时的默认页签：当前关卡所在章节；当前是试炼关则停在试炼页签。
   */
  private currentLevelTab(): number {
    if (this.levelIndex >= BUILTIN_LEVEL_COUNT) return TRIAL_TAB_INDEX;
    return chapterOfLevelIndex(this.levelIndex);
  }

  /** 选关面板中选中一关：切换关卡并进入局内。 */
  private selectLevel(index: number): void {
    this.switchLevel(index);
    this.screen = 'game';
    this.title.hide();
  }

  /**
   * 章节关条目（4 章 × 10 关 = 40 关）。
   *
   * 序号为全局编号 01~40；章节划分取自共享模块 `chapters.ts`。
   */
  private chapterLevelEntries(): LevelSelectEntry[][] {
    const chapters: LevelSelectEntry[][] = [];
    for (let chapter = 0; chapter < CHAPTER_COUNT; chapter += 1) {
      const start = chapterStartIndex(chapter);
      const entries: LevelSelectEntry[] = [];
      for (let i = start; i < start + LEVELS_PER_CHAPTER && i < BUILTIN_LEVEL_COUNT; i += 1) {
        const def = BUILTIN_LEVELS[i]!;
        entries.push({
          index: i,
          no: String(i + 1).padStart(2, '0'),
          name: def.name,
          locked: i + 1 > this.save.unlockedLevel,
          stars: starsOf(this.save, def.id),
          bestTimeSec: this.save.bestTimesSec[def.id] ?? null,
          chips: this.levelChips(def.mechanics),
        });
      }
      chapters.push(entries);
    }
    return chapters;
  }

  /** 试炼关条目（3 个 Step 3 + 4 个裂变试炼；全部默认解锁）。 */
  private trialLevelEntries(): LevelSelectEntry[] {
    const entries: LevelSelectEntry[] = [];
    const sources: ReadonlyArray<{
      defs: readonly { id: string; name: string; mechanics?: { laserEvery?: number; safetyNet?: number; regenSec?: number; bossMode?: boolean; roguePoolId?: string } }[];
      start: number;
    }> = [
      { defs: STEP3_DEMO_LEVELS, start: BUILTIN_LEVEL_COUNT },
      { defs: STEP4_TRIAL_LEVELS, start: TRIAL_LEVEL_START },
    ];
    let ordinal = 0;
    for (const source of sources) {
      source.defs.forEach((def, i) => {
        const index = source.start + i;
        ordinal += 1;
        entries.push({
          index,
          no: `试炼 ${String(ordinal).padStart(2, '0')}`,
          name: def.name,
          locked: false,
          stars: starsOf(this.save, def.id),
          bestTimeSec: this.save.bestTimesSec[def.id] ?? null,
          chips: this.levelChips(def.mechanics),
        });
      });
    }
    return entries;
  }

  /** 机制徽章文案（按 `mechanics` 判定）。 */
  private levelChips(
    mechanics:
      | { laserEvery?: number; safetyNet?: number; regenSec?: number; bossMode?: boolean; roguePoolId?: string }
      | undefined,
  ): string[] {
    if (!mechanics) return [];
    const chips: string[] = [];
    if (mechanics.laserEvery && mechanics.laserEvery > 0) chips.push('激光');
    if (mechanics.safetyNet && mechanics.safetyNet > 0) chips.push('护网');
    if (mechanics.regenSec && mechanics.regenSec > 0) chips.push('再生');
    if (mechanics.bossMode) chips.push('Boss');
    if (mechanics.roguePoolId) chips.push('肉鸽');
    return chips;
  }

  /**
   * 刷新局内机制徽章。
   *
   * 「是否开启」来自关卡配置（`mechanics`）；运行期数值（充能 / 剩余次数）
   * 在引擎快照可用时覆盖，否则回落到配置值。
   *
   * 只有数值变化时才重建徽章状态对象并写 DOM，避免每帧分配。
   */
  private refreshBadges(): void {
    const mechanics = this.currentMechanics;
    const laser = this.engine.laserSnapshot;
    const net = this.engine.safetyNetSnapshot;
    const laserEvery = mechanics?.laserEvery ?? 0;
    const safetyNet = mechanics?.safetyNet ?? 0;
    const laserCharge = laser.enabled ? laser.charge : 0;
    const laserEveryNow = laser.enabled ? laser.every : laserEvery;
    const netCharges = net.enabled ? net.charges : safetyNet;
    const netMax = net.enabled ? net.maxCharges : safetyNet;
    const regenSec = mechanics?.regenSec ?? 0;

    if (
      laserCharge === this.lastLaserCharge &&
      laserEveryNow === this.lastLaserEvery &&
      netCharges === this.lastNetCharges &&
      netMax === this.lastNetMax &&
      regenSec === this.lastRegenSec &&
      mechanics === this.lastBadgeMechanics
    ) {
      return;
    }
    this.lastLaserCharge = laserCharge;
    this.lastLaserEvery = laserEveryNow;
    this.lastNetCharges = netCharges;
    this.lastNetMax = netMax;
    this.lastRegenSec = regenSec;
    this.lastBadgeMechanics = mechanics;

    const state: MechanicBadgeState = {
      laser:
        laserEvery > 0
          ? { enabled: true, charge: laserCharge, every: laserEveryNow }
          : null,
      net:
        safetyNet > 0
          ? { enabled: true, charges: netCharges, maxCharges: netMax }
          : null,
      regen: regenSec > 0 ? { enabled: true, sec: regenSec } : null,
    };
    this.badges.setState(state);
  }

  /* ---------------------------------------------------------------- */
  /* HUD 动作                                                           */
  /* ---------------------------------------------------------------- */

  private cycleSpeed(): void {
    const next = this.engine.currentSpeedMultiplier >= 3 ? 1 : this.engine.currentSpeedMultiplier + 1;
    this.engine.setSpeedMultiplier(next);
    this.hud.setSpeedLabel(next as 1 | 2 | 3);
  }

  private togglePause(): void {
    this.engine.togglePause();
    const paused = this.engine.currentPhase === 'PAUSED';
    this.audio.setPaused(paused);
    this.hud.setPausedLabel(paused);
  }

  /* ---------------------------------------------------------------- */
  /* 商业化循环（docs/04 §3.1）                                        */
  /* ---------------------------------------------------------------- */

  /** 失败复活（商业化循环 ①）：观看激励 → 保留已碎砖块进度 + 赠送 3 颗球。 */
  /**
   * 复活续关但不弹激励广告（自动游玩 / 录制专用）。
   *
   * 录制画面里不能出现「观看激励视频」弹窗；AI 掉球后直接续关即可。
   */
  private reviveWithoutAd(): void {
    this.hud.hideModal();
    if (!this.engine.revive(REVIVE_BALL_COUNT)) return;
    this.resultShown = false;
    this.hud.setPausedLabel(false);
    this.audio.setPaused(false);
  }

  private async watchRevive(): Promise<void> {
    const { rewarded } = await this.adapter.showRewardedVideo('REVIVE_KEEP_PROGRESS');
    if (!rewarded) return;
    const ok = this.engine.revive(REVIVE_BALL_COUNT);
    if (!ok) return;
    this.resultShown = false; // 复活后若再次失败，仍可弹复活窗
    this.hud.setPausedLabel(false);
    this.audio.setPaused(false);
  }

  /** 过关双倍金币（商业化循环 ①的结算分支）：看完激励再发一份结算金币。 */
  private async watchDoubleCoins(): Promise<void> {
    const settlement = this.settlement;
    if (!settlement) return;
    const { rewarded } = await this.adapter.showRewardedVideo('DOUBLE_CLEAR_REWARD');
    if (!rewarded) return;
    // 翻倍 = 再发一份本次结算金币（基础 + 星级），然后重新弹出结算窗。
    this.save.coins += settlement.totalCoins;
    this.adapter.writeSaveData(this.save);
    this.hud.setCoins(this.save.coins);
    this.refreshTitleStats();
    // 看完激励广告后必须**重新弹出结算窗**：
    // 原实现看完只加金币，弹窗已被隐藏 → 玩家看不到翻倍结果，也没有下一步入口。
    this.showWinModal(this.winElapsedSec, settlement, true);
  }

  /**
   * 通关结算弹窗。
   *
   * 弹窗动作 ≤ 3：主动作（下一关 / 分享战绩）+ 金币翻倍 + 重开本关；
   * 「生成挑战码」入口放在结算明细区（非弹窗动作）。
   *
   * @param doubled 是否已通过激励广告把金币翻倍（翻倍后不再提供"翻倍"入口）。
   */
  private showWinModal(elapsedSec: number, settlement: ClearSettlement, doubled: boolean): void {
    const hasNext =
      !this.playingCustom &&
      this.levelIndex + 1 < BUILTIN_LEVEL_COUNT;
    const outcome = this.challengeOutcome;
    const actions: ModalAction[] = [];
    if (outcome) {
      // 挑战局：首要动作是「分享战绩」，把这次成绩变成新的挑战码。
      actions.push({
        label: '分享战绩',
        primary: true,
        onClick: () => this.shareChallengeResult(elapsedSec),
      });
    } else if (hasNext) {
      actions.push({
        label: '下一关',
        primary: true,
        onClick: () => this.switchLevel(this.levelIndex + 1),
      });
    } else {
      actions.push({
        label: '重开本关',
        primary: true,
        onClick: () => this.restartLevel(),
      });
    }
    if (!doubled) {
      actions.push({ label: '金币翻倍（观看激励）', onClick: () => void this.watchDoubleCoins() });
    }
    if (hasNext || outcome) {
      actions.push({ label: '重开本关', onClick: () => this.restartLevel() });
    }

    const title = outcome ? outcome.title : '通关！';
    const note = doubled
      ? '已通过激励视频把金币翻倍（额外到账同额金币）。'
      : '剩余灰墙不计入目标';
    const body = outcome ? `${outcome.body}\n${note}` : note;

    // 金币明细：基础结算（基础 + 剩余比例 + 首通 + 全清）与星级奖励拆开显示。
    const breakdown = this.settlementBreakdown;
    const detail = {
      stars: settlement.stars,
      elapsedSec,
      bestTimeSec: settlement.bestTimeSec,
      newBestTime: settlement.newBestTime,
      coinBreakdown: {
        base: breakdown.base,
        remaining: breakdown.remaining,
        star: breakdown.star,
        total: settlement.totalCoins,
      },
      extraLabel: outcome ? null : '生成挑战码',
      onExtra: () => this.shareChallengeResult(elapsedSec),
    };
    this.hud.showModal(title, body, actions, detail);
  }

  /** 皮肤商店（商业化循环 ③）。 */
  private openShop(): void {
    const entries = SKIN_CATALOG.map((skin) => ({
      id: skin.id,
      name: skin.displayName,
      price: skin.price,
      unlocked: isSkinUnlocked(this.save, skin.id),
      equipped: this.effectiveSkinId === skin.id,
      canTrial: canTrialSkin(skin.id),
    }));
    this.hud.showSkinShop(entries, {
      onUnlock: (id) => void this.buySkin(id),
      onTrial: (id) => void this.trialSkin(id),
      onEquip: (id) => this.switchSkin(id),
      onClose: () => undefined,
    });
  }

  /** 金币解锁皮肤（永久拥有）。 */
  private async buySkin(skinId: string): Promise<void> {
    const entry = findSkin(skinId);
    if (!entry) return;
    if (isSkinUnlocked(this.save, skinId)) {
      this.switchSkin(skinId);
      return;
    }
    if (!canAffordSkin(this.save, skinId)) {
      this.hud.showModal('金币不足', `「${entry.displayName}」需要 ${entry.price} 金币`, [
        { label: '知道了', primary: true, onClick: () => undefined },
      ]);
      return;
    }
    if (!unlockSkin(this.save, skinId)) return;
    this.adapter.writeSaveData(this.save);
    this.trialSkinId = null;
    this.renderer.setSkin(skinId);
    this.hud.setCoins(this.save.coins);
    this.hud.fillSkinSelect(SKIN_LABELS, this.save.selectedPaddleSkin, this.save.unlockedSkins);
    this.hud.showModal('解锁成功', `已永久解锁「${entry.displayName}」`, [
      { label: '继续游戏', primary: true, onClick: () => undefined },
    ]);
  }

  /** 激励广告免费试用皮肤（仅本局有效）。 */
  private async trialSkin(skinId: string): Promise<void> {
    const entry = findSkin(skinId);
    if (!entry || !canTrialSkin(skinId)) return;
    const { rewarded } = await this.adapter.showRewardedVideo('TRIAL_SKIN');
    if (!rewarded) return;
    this.trialSkinId = skinId;
    this.renderer.setSkin(skinId);
    this.hud.showModal('试用中', `「${entry.displayName}」本局免费试用`, [
      { label: '开始体验', primary: true, onClick: () => undefined },
    ]);
  }

  /** 当前生效的皮肤（试用优先于存档选中项）。 */
  private get effectiveSkinId(): string {
    return this.trialSkinId ?? this.save.selectedPaddleSkin;
  }

  /**
   * 构造引擎。
   *
   * 技能（连发 / 分裂）不再由外壳发放：所有道具只能**本局内从天上获得**
   * （击碎砖块 → 掉落胶囊 → 挡板接住），引擎在结算瞬发道具时会自行充能。
   */
  private createEngine(level: LevelRuntimeConfig): GameEngine {
    // 记录本关机制配置（局内徽章据此判断显示哪些机制）。
    this.currentMechanics = level.mechanics ?? null;
    return new GameEngine({ level: this.applyDropOverride(level) });
  }

  /**
   * 掉落系统调试覆写（`?drops=1`）。
   *
   * 关卡是否掉落由关卡配置 `mechanics.drops` 决定；调试参数用于在不改
   * 关卡数据的前提下强制开启（本地试玩 / E2E 用）。
   */
  private applyDropOverride(level: LevelRuntimeConfig): LevelRuntimeConfig {
    const override = this.dropOverride;
    if (!override) return level;
    return {
      ...level,
      mechanics: { ...(level.mechanics ?? {}), drops: override },
    };
  }

  /** 选关下拉的完整列表：40 关内置关 + 3 个 Step 3 + 4 个裂变试炼。 */
  private levelSelectNames(): string[] {
    const names = BUILTIN_LEVELS.map((d) => d.name);
    for (const level of STEP3_DEMO_LEVELS) names.push(`★ ${level.name}`);
    for (const level of STEP4_TRIAL_LEVELS) names.push(`★ ${level.name}`);
    return names;
  }

  /** 选关下拉中可解锁的条目数（Step 3 / 裂变试炼关恒定解锁）。 */
  private selectableLevelCount(): number {
    return Math.max(this.save.unlockedLevel, BUILTIN_LEVEL_COUNT) + STEP3_DEMO_LEVEL_COUNT + STEP4_TRIAL_LEVEL_COUNT;
  }

  /** 按全局序号取关卡运行时配置（0~39 内置 / 40~42 Step 3 / 43~46 裂变试炼）。 */
  private runtimeConfigFor(index: number): LevelRuntimeConfig {
    if (index < BUILTIN_LEVEL_COUNT) return getBuiltinRuntimeConfig(index);
    if (index < TRIAL_LEVEL_START) return getStep3RuntimeConfig(index - BUILTIN_LEVEL_COUNT);
    return getStep4RuntimeConfig(index - TRIAL_LEVEL_START);
  }

  private switchLevel(index: number): void {
    const total = TOTAL_LEVEL_COUNT;
    const safe = Math.max(0, Math.min(total - 1, index));
    // Step 3 演示关与裂变试炼关是**可选挑战关**：不做解锁校验，也不影响内置关卡进度。
    if (safe >= BUILTIN_LEVEL_COUNT) {
      this.levelIndex = safe;
      this.playingCustom = false;
      this.customConfig = null;
      this.challengeSession = null;
      this.challengeOutcome = null;
      this.trialSkinId = null;
      this.engine = this.createEngine(this.runtimeConfigFor(safe));
      this.renderer.setSkin(this.effectiveSkinId);
      this.afterLevelReload();
      return;
    }
    if (safe + 1 > this.save.unlockedLevel) {
      this.hud.showModal('关卡未解锁', '请先通关前面的关卡，或点击 🛍 商店赚取金币。', [
        { label: '知道了', primary: true, onClick: () => undefined },
      ]);
      this.hud.fillLevelSelect(
        this.levelSelectNames(),
        this.levelIndex,
        this.selectableLevelCount(),
      );
      return;
    }
    this.levelIndex = safe;
    this.playingCustom = false;
    this.customConfig = null;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.trialSkinId = null;
    this.engine = this.createEngine(getBuiltinRuntimeConfig(safe));
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /** Studio 一键试玩：注入自定义关卡运行时配置并立即开局。 */
  private loadCustomLevel(config: LevelRuntimeConfig): void {
    this.playingCustom = true;
    this.customConfig = config;
    this.challengeSession = null;
    this.challengeOutcome = null;
    this.trialSkinId = null;
    this.engine = this.createEngine(config);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /* ---------------------------------------------------------------- */
  /* Milestone 8 / Step 4：UGC 分享竞速闭环                            */
  /* ---------------------------------------------------------------- */

  /**
   * 解析启动参数里的挑战码并进入挑战局。
   *
   * 支持 `?challenge=<code>` 与 `?c=<code>`；分享码非法时静默忽略，
   * 仍然正常进入第 1 关（不能让一条坏链接把游戏卡死）。
   */
  private applyLaunchChallenge(): void {
    const code = extractChallengeCode(window.location.search);
    if (!code) return;
    const session = openChallenge(code);
    if (!session) return;
    this.loadChallengeSession(session);
    this.hud.showModal(
      '好友挑战',
      `收到一份挑战：用时 ${session.referenceTimeSec !== null ? session.referenceTimeSec.toFixed(1) : '未知'} 秒。\n破掉它！`,
      [{ label: '开始挑战', primary: true, onClick: () => undefined }],
    );
  }

  /** 载入挑战会话（关卡配置已由 `openChallenge` 还原）。 */
  private loadChallengeSession(session: ChallengeSession): void {
    this.playingCustom = true;
    this.customConfig = session.config;
    this.challengeSession = session;
    this.challengeOutcome = null;
    this.trialSkinId = null;
    this.engine = this.createEngine(session.config);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /**
   * 当前关卡的可转发分享码（带我的用时；无成绩时为 null）。
   *
   * 三种来源都要能出码，否则玩家在普通关 / Step 3 关 / Studio 试玩里
   * 就没法「主动发起第一条挑战」：
   *   - 挑战局 → 复用挑战关卡（内置关只带序号，自定义关带网格）；
   *   - Studio 自定义关 → 带整张网格（对方本地没有这张图）；
   *   - 内置关 / Step 3 关 → 内置关只带关卡序号，Step 3 关带网格。
   */
  private currentShareCode(elapsedSec: number | null): string | null {
    const session = this.challengeSession;
    if (session) {
      return buildShareCode(session.config, session.builtinLevelIndex, elapsedSec);
    }
    if (this.playingCustom && this.customConfig) {
      return buildShareCode(this.customConfig, null, elapsedSec);
    }
    if (this.levelIndex >= BUILTIN_LEVEL_COUNT) {
      return buildShareCode(this.runtimeConfigFor(this.levelIndex), null, elapsedSec);
    }
    return buildShareCode(getBuiltinRuntimeConfig(this.levelIndex), this.levelIndex, elapsedSec);
  }

  /** 当前关卡的显示名（挑战局优先）。 */
  private currentLevelLabel(): string {
    if (this.challengeSession) return '好友挑战关';
    if (this.playingCustom) return this.customConfig?.name ?? '自定义关卡';
    if (this.levelIndex >= TRIAL_LEVEL_START) {
      return STEP4_TRIAL_LEVELS[this.levelIndex - TRIAL_LEVEL_START]?.name ?? '裂变试炼关';
    }
    if (this.levelIndex >= BUILTIN_LEVEL_COUNT) {
      return STEP3_DEMO_LEVELS[this.levelIndex - BUILTIN_LEVEL_COUNT]?.name ?? '挑战关卡';
    }
    return BUILTIN_LEVELS[this.levelIndex]?.name ?? `第 ${this.levelIndex + 1} 关`;
  }

  /**
   * 分享战绩：生成带我用时的分享码，走平台分享通道，并展示可手动复制的链接。
   *
   * Web 端 `WebAdapter.shareAppMessage` 会在 `navigator.share` 不可用时
   * **非阻塞**地把挑战链接写入剪贴板；这里再展示一次链接，保证任何环境下
   * 玩家都能复制到。
   */
  private shareChallengeResult(elapsedSec: number): void {
    const code = this.currentShareCode(elapsedSec);
    if (!code) {
      this.hud.showModal('无法生成分享码', '本关缺少可分享的关卡数据。', [
        { label: '知道了', primary: true, onClick: () => undefined },
      ]);
      return;
    }
    const label = this.currentLevelLabel();
    const title = `《碎砖大裂变》我在「${label}」用时 ${elapsedSec.toFixed(1)} 秒，来挑战我的纪录！`;
    this.adapter.shareAppMessage({ title, query: `challenge=${code}` });
    const link = buildChallengeLink(`${location.origin}${location.pathname}`, code);
    this.hud.showModal(
      '战绩已生成',
      `挑战码：${code}\n挑战链接：${link}\n（已尝试复制到剪贴板，也可手动复制上面的链接）`,
      [{ label: '好', primary: true, onClick: () => undefined }],
    );
  }

  private bindStudioButton(): void {
    const btn = document.getElementById('btn-studio');
    btn?.addEventListener('click', () => this.studio.open());
  }

  private restartLevel(): void {
    this.trialSkinId = null;
    // 重建引擎：本关重新开始（局内掉落的道具与效果全部复位）。
    const level =
      this.playingCustom && this.customConfig
        ? this.customConfig
        : this.runtimeConfigFor(this.levelIndex);
    this.engine = this.createEngine(level);
    this.renderer.setSkin(this.effectiveSkinId);
    this.afterLevelReload();
  }

  /** 重开/换关后的公共复位（renderer 靠 grid 引用变化自动整层重建）。 */
  private afterLevelReload(): void {
    this.resultShown = false;
    this.dirtyBricks.length = 0;
    this.hud.setLevelNo(this.levelIndex + 1);
    this.hud.setLevelName(this.currentLevelLabel());
    this.hud.setSpeedLabel(1);
    this.hud.setPausedLabel(false);
    this.audio.setPaused(false);
    // 底栏选关下拉跟随当前关卡
    this.hud.fillLevelSelect(
      this.levelSelectNames(),
      this.levelIndex,
      this.selectableLevelCount(),
    );
    this.refreshBadges();
    this.refreshTitleStats();
    this.autoplay?.reset();
    this.syncTutorialArming();
  }

  /**
   * 新手引导的武装判定。
   *
   * 只有**第 1 关**且存档 `tutorialDone === false` 时才武装引导；
   * 其它关卡一律解除武装（引导只在第 1 关出现，避免打扰其它关卡的正常游玩）。
   */
  private syncTutorialArming(): void {
    const isFirstLevel = !this.playingCustom && this.levelIndex === 0;
    if (isFirstLevel && !this.save.tutorialDone) {
      this.tutorial.arm();
    } else {
      this.tutorial.disarm();
    }
  }

  /** 新手引导走完：写回存档 `tutorialDone = true`（存档是唯一事实源）。 */
  private completeTutorial(): void {
    if (this.save.tutorialDone) return;
    this.save.tutorialDone = true;
    this.adapter.writeSaveData(this.save);
  }

  /**
   * 设置面板「重看引导」：把存档标记复位并重新武装引导。
   *
   * 引导只在第 1 关出现，因此这里同时切到第 1 关，玩家马上就能看到提示。
   */
  private replayTutorial(): void {
    this.save.tutorialDone = false;
    this.adapter.writeSaveData(this.save);
    this.closeSettings();
    // 切到第 1 关：`afterLevelReload` 会据此重新武装引导（存档标记已复位）。
    if (this.screen === 'title') {
      this.selectLevel(0);
      return;
    }
    this.switchLevel(0);
  }

  /** 打开隐私政策 / 帮助与反馈弹窗（模态，盖在设置面板之上）。 */
  private openLegal(kind: 'privacy' | 'help'): void {
    this.legal.open(kind);
  }

  private switchSkin(skinId: string): void {
    if (!isSkinUnlocked(this.save, skinId)) {
      // 未解锁：引导到商店（金币解锁 / 激励试用）。
      this.hud.fillSkinSelect(SKIN_LABELS, this.save.selectedPaddleSkin, this.save.unlockedSkins);
      this.openShop();
      return;
    }
    this.trialSkinId = null;
    this.renderer.setSkin(skinId);
    this.save.selectedPaddleSkin = skinId;
    this.adapter.writeSaveData(this.save);
  }

  /* ---------------------------------------------------------------- */
  /* 结算                                                               */
  /* ---------------------------------------------------------------- */

  private onLevelWon(elapsedSec: number): void {
    if (this.resultShown) return;
    this.resultShown = true;
    const levelId = this.engine.levelId;

    // Milestone 8 / Step 4：挑战局先算结论（要在写最佳成绩**之前**取旧值），
    // 否则「刷新纪录」永远判不出来。
    const challenge = this.challengeSession;
    const previousBest = challenge ? this.save.bestTimesSec[challenge.levelId] : undefined;
    this.challengeOutcome = challenge
      ? evaluateChallenge(challenge, elapsedSec, previousBest)
      : null;

    // 首通判定必须在结算写入最佳用时**之前**取。
    const firstClear = this.save.bestTimesSec[levelId] === undefined;
    const remainingRatio = Math.max(0, Math.min(1, 1 - this.engine.remainingRatio));

    // 过关结算（唯一入口）：评星 + 记录星级 / 最佳用时 + 基础金币与星级奖励入账。
    const settlement = settleClear(this.save, {
      levelId,
      elapsedSec,
      remainingRatio,
      firstClear,
    });
    this.settlement = settlement;
    this.settlementBreakdown = {
      base: CLEAR_BASE_COINS,
      remaining: Math.max(0, settlement.baseCoins - CLEAR_BASE_COINS),
      star: settlement.starCoins,
    };

    // 解锁下一关（Studio 自定义关 / Step 3 / 裂变试炼关都不参与内置关卡解锁）。
    if (!this.playingCustom && this.levelIndex < BUILTIN_LEVEL_COUNT) {
      unlockNextLevel(this.save, this.levelIndex);
    }

    this.adapter.writeSaveData(this.save);
    this.hud.setCoins(this.save.coins);
    this.hud.fillLevelSelect(
      this.levelSelectNames(),
      this.levelIndex,
      this.selectableLevelCount(),
    );
    this.refreshTitleStats();

    this.winElapsedSec = elapsedSec;
    this.showWinModal(elapsedSec, settlement, false);
  }

  private onLevelLost(remainingRatio: number): void {
    if (this.resultShown) return;
    this.resultShown = true;
    this.hud.showModal(
      '球全部出界',
      `剩余可破坏砖块 ${(remainingRatio * 100).toFixed(1)}%`,
      [
        {
          label: `复活续关（保留进度 + ${REVIVE_BALL_COUNT} 球）`,
          primary: true,
          onClick: () => void this.watchRevive(),
        },
        { label: '直接重开', onClick: () => this.restartLevel() },
      ],
    );
  }

  /* ---------------------------------------------------------------- */
  /* HUD 每帧同步（连击 / 暂停态 / 道具徽章）                             */
  /* ---------------------------------------------------------------- */

  private syncHud(): void {
    // 街机连击脉冲（舞台中下侧，不挡砖阵与挡板）
    this.hud.setCombo(this.engine.combo);
    // 暂停态每帧同步（含后台自动暂停/恢复），保证按钮图标与真实状态一致。
    this.hud.setPausedLabel(this.engine.currentPhase === 'PAUSED');
    this.hud.setCoins(this.save.coins);
    // Milestone 5 / Step 2：Fever 能量条
    const fever = this.engine.feverSnapshot;
    this.hud.setFever(fever.energy, fever.maxEnergy, fever.active);
    // Milestone 7 / Step 3：Boss 血条（无 Boss 关卡时传 null → 隐藏）
    this.hud.setBoss(this.engine.bossSnapshot);
    // 裂变试炼：局内机制徽章（数值不变则不触碰 DOM）
    this.refreshBadges();
    // 局内掉落道具：生效中的效果徽章（元素按道具 id 复用，不每帧重建）
    this.dropBadges.sync(this.engine.dropSnapshot);
    // 新手引导：只在阶段变化时改提示文案（内部有脏值缓存，不每帧重建 DOM）
    this.tutorial.sync(this.engine.currentPhase);
  }
}

// module 脚本默认 defer，DOM 已就绪
new GameApp().start();
