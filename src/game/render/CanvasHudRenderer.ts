/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏 Canvas HUD 渲染器（商业级视觉版）
 *
 * 微信端**没有任何 DOM / CSS**，因此 Web 端的 `HudController`（DOM HUD）不可用，
 * 这里用同一套语义在 Canvas 上重画：
 *   - 标题页：品牌徽标 + 预烘焙渐变主标题 + 开始 / 选关 / 商店 + 星级与金币统计；
 *   - 顶部微玻璃圆角胶囊条：关卡徽标 + 进度微条 / 剩余砖数、金币图标 + 数值、图标按钮；
 *   - 6px 纤细荧光 Fever 能量轨（未积攒时不挂任何文字）、Boss 血条与机制徽章；
 *   - 局内掉落道具的**效果徽章行**（图标 + 名称 + 层数 + 剩余时间进度条，
 *     奖励与惩罚异色，纯展示、不可点击）；
 *   - READY_AIM 瞄准提示（挡板上方安全空白区，带微光描边与向上箭头）；
 *   - 圆角玻璃拟态弹窗：暂停 / 结算（星级逐颗弹入）/ 复活 / 设置 / 皮肤商店
 *     （带皮肤缩略预览）/ 选关面板（经典 20 关 / 试炼关分页 + 星级 + 最佳用时）/
 *     三选一词条卡片。
 *
 * 动效（`update(dt)` 驱动）：
 *   - 面板进出场（缩放 + 位移 + 透明度，进场带轻微回弹、退场干脆）；
 *   - 按钮按下反馈（按下瞬间下沉 + 轻微变暗）；
 *   - 标题页元素错峰上浮淡入、主标题轻微悬浮、主按钮呼吸光晕；
 *   - 结算星级逐颗弹出、金币数字滚动。
 *
 * 纪律（与 `Canvas2DRenderer` 的精灵预烘焙铁律同源）：
 *   1. **每帧零 arc / 零渐变 / 零路径**：圆角底板、立体按钮与全部图标都在
 *      「构造 / 布局变更」时预烘焙到离屏小画布，主循环只 `drawImage` + `fillText`；
 *   2. **无离屏工厂时自动降级**：仅传 `Mock2DCtx` 的单测走「纯 fillRect 切角立体」
 *      降级路径，视觉退化但语义与命中区完全一致；
 *   3. **零运行期分配**：数值到字符串的转换做了脏值缓存，只有数值真的变化才重建；
 *      动效全部走标量计时器与定长 `Animator`；
 *   4. **布局与命中区同源**：所有矩形都来自 `CanvasHitTester` 导出的布局函数。
 */
import type { BossSnapshot, DropId, DropKind, DropSnapshot, FeverSnapshot, GamePhase } from '../core/types.js';
import { findDrop } from '../core/DropSystem.js';
import type { AnyCanvas } from '../platform/AnyCanvas.js';
import {
  DROP_BADGE_MAX,
  DROP_BADGE_OVERFLOW_WIDTH,
  DROP_BADGE_ROW_HEIGHT,
  DROP_BADGE_WIDTH,
  HUD_ACTION_ROW_HEIGHT,
  INFO_ACTION_HEIGHT,
  INFO_ACTION_TOP_OFFSET,
  INFO_ACTION_WIDTH,
  INFO_BODY_LINE_HEIGHT,
  INFO_BODY_MAX_LINES,
  INFO_BODY_TOP_OFFSET,
  INFO_PANEL,
  INFO_TEXT_PADDING,
  LEVEL_GRID_COLS,
  LEVEL_GRID_ROWS,
  LEVEL_INFO_HEIGHT,
  LEVEL_INFO_TOP_OFFSET,
  LEVEL_PANEL,
  LEVEL_TAB_HEIGHT,
  LEVEL_TAB_WIDTH,
  LEVEL_TILE_HEIGHT,
  LEVEL_TILE_WIDTH,
  MECHANIC_PILL_HEIGHT,
  MECHANIC_PILL_WIDTH,
  MODAL_ACTION_GAP,
  MODAL_ACTION_HEIGHT,
  MODAL_ACTION_TOP_OFFSET,
  MODAL_ACTION_WIDTH,
  MODAL_PANEL,
  MODAL_RESULT_ACTION_TOP_OFFSET,
  ROGUE_CARD_GAP,
  ROGUE_CARD_HEIGHT,
  ROGUE_CARD_TOP_OFFSET,
  ROGUE_CARD_WIDTH,
  ROGUE_PANEL,
  SETTINGS_LINK_ROW_HEIGHT,
  SETTINGS_PANEL,
  SETTINGS_ROW_HEIGHT,
  SETTINGS_TOGGLE_HEIGHT,
  SETTINGS_TOGGLE_WIDTH,
  SHOP_ACTION_HEIGHT,
  SHOP_ACTION_WIDTH,
  SHOP_PANEL,
  SHOP_ROW_GAP,
  SHOP_ROW_HEIGHT,
  SHOP_ROW_TOP_OFFSET,
  TITLE_BADGE_RECT,
  TITLE_LOGO_RECT,
  TITLE_SECONDARY_HEIGHT,
  TITLE_SECONDARY_WIDTH,
  TITLE_SETTINGS_SIZE,
  TITLE_START_BUTTON,
  TITLE_STATS_RECT,
  TITLE_SUBTITLE_Y,
  TUTORIAL_HINT_HEIGHT,
  TUTORIAL_HINT_WIDTH,
  bossBarRect,
  dropBadgeOverflowRect,
  dropBadgeRect,
  feverBarRect,
  hudTopBar,
  infoCloseRect,
  levelTabRect,
  levelTileRect,
  mechanicPillRect,
  mechanicPillsWidth,
  settingsActionRect,
  settingsLinkRowRect,
  settingsRowRect,
  settingsToggleRect,
  titleSecondaryRect,
  titleSettingsRect,
  tutorialHintRect,
  type HudLayout,
  type HudRect,
  type HudTopBar,
} from '../platform/CanvasHitTester.js';
import { PADDLE_SKIN_IDS, SkinRegistry, roundedRectPath, type SkinDrawContext } from './SkinRegistry.js';
import { Animator, EASE_IN_CUBIC, EASE_OUT_BACK, EASE_OUT_CUBIC, clamp01, ease } from './motion.js';
import { rogueBadgeFor } from './rogueBadges.js';
import {
  LEVEL_TAB_COUNT,
  LEVEL_TAB_LABELS,
  TRIAL_TAB_INDEX,
  chapterName,
} from '../levels/chapters.js';

/* ------------------------------------------------------------------ */
/* 数据模型                                                            */
/* ------------------------------------------------------------------ */

/** 机制徽章位掩码（选关瓷砖与当前关卡信息卡用）。 */
export const MECH_BADGE_LASER = 1;
export const MECH_BADGE_NET = 2;
export const MECH_BADGE_REGEN = 4;
export const MECH_BADGE_BOSS = 8;
export const MECH_BADGE_ROGUE = 16;

/** 弹窗动作按钮。 */
export interface CanvasModalAction {
  id: string;
  label: string;
  primary?: boolean;
}

/** 通用弹窗模型。 */
export interface CanvasModalModel {
  title: string;
  body: string;
  actions: readonly CanvasModalAction[];
}

/** 皮肤商店条目。 */
export interface CanvasShopEntry {
  id: string;
  name: string;
  price: number;
  unlocked: boolean;
  equipped: boolean;
  canTrial: boolean;
}

/** 皮肤商店模型。 */
export interface CanvasShopModel {
  entries: readonly CanvasShopEntry[];
}

/** Milestone 7 / Step 3：三选一词条卡片。 */
export interface CanvasRogueCard {
  id: string;
  name: string;
  description: string;
}

/** Milestone 7 / Step 3：三选一模型（pending 时展示卡片面板）。 */
export interface CanvasRogueModel {
  options: readonly CanvasRogueCard[];
}

/** 标题页模型（`screen === 'title'` 时非空）。 */
export interface CanvasTitleModel {
  /** 「开始游戏」副文案（例如「第 01 关 · 精选关卡 01」）。 */
  startSubLabel: string;
  /** 已获得星数 / 总星数。 */
  starsEarned: number;
  starsTotal: number;
}

/** 设置面板模型（音效 / 音乐 / 震动 + 隐私政策 / 联系客服 / 重看引导 + 返回）。 */
export interface CanvasSettingsModel {
  sfxOn: boolean;
  musicOn: boolean;
  hapticsOn: boolean;
  /** 底部动作按钮文案（「返回标题」/「继续游戏」）。 */
  backLabel: string;
}

/**
 * 长文本弹窗模型（隐私政策 / 帮助与反馈）。
 *
 * 正文按「段落」给出，由绘制层按面板宽度折行；
 * 动作按钮恒 ≤ 3（docs/04 §11.2），本项目只用 1 个「关闭」。
 */
export interface CanvasInfoModel {
  /** 标题。 */
  title: string;
  /** 正文段落（每项一段，段间自动留白）。 */
  paragraphs: readonly string[];
}

/** 过关结算模型（弹窗带星级时非空）。 */
export interface CanvasResultModel {
  /** 本局星级（1~3）。 */
  stars: number;
  elapsedSec: number;
  bestTimeSec: number | null;
  /** 是否刷新了最佳用时。 */
  newBestTime: boolean;
  /** 基础结算金币（未翻倍）。 */
  baseCoins: number;
  /** 星级奖励金币（未翻倍）。 */
  starCoins: number;
  /** 本次实际到账金币。 */
  totalCoins: number;
  /** 是否已通过激励广告翻倍。 */
  doubled: boolean;
  /** 距下一档星级还差多少秒（已满星为 null）。 */
  nextStarGapSec: number | null;
}

/** 局内机制徽章状态（未开启的机制用 0 表示，绘制层不占位）。 */
export interface CanvasMechanicsModel {
  /** 激光挡板：当前充能 / 发射所需接球次数（`laserEvery === 0` 表示未开启）。 */
  laserCharge: number;
  laserEvery: number;
  /** 能量护网：剩余 / 初始充能（`netMaxCharges === 0` 表示未开启）。 */
  netCharges: number;
  netMaxCharges: number;
  /** 再生护盾是否开启。 */
  regen: boolean;
}

/** 选关面板的一块关卡瓷砖。 */
export interface CanvasLevelTile {
  /** 全局关卡索引（0-based）。 */
  index: number;
  /** 显示用的关卡序号（1-based）。 */
  no: number;
  name: string;
  unlocked: boolean;
  cleared: boolean;
  bestTimeSec: number | null;
  current: boolean;
  /** 已得星级（0~3）。 */
  stars: number;
  /** 机制徽章位掩码（`MECH_BADGE_*`）。 */
  badges: number;
}

/** 选关面板模型。 */
export interface CanvasLevelSelectModel {
  /** 当前页签：0~3 = 第 1~4 章，4 = 试炼关（Step 3 + 裂变试炼）。 */
  tab: number;
  /** 当前页签已得星数 / 星数上限（章节页签用）。 */
  chapterStarsEarned: number;
  chapterStarsTotal: number;
  /** 当前关卡显示名。 */
  currentName: string;
  currentNo: number;
  currentUnlocked: boolean;
  currentCleared: boolean;
  currentBestTimeSec: number | null;
  /** 当前关卡已得星级（0~3）。 */
  currentStars: number;
  /** 当前关卡的机制徽章位掩码。 */
  currentBadges: number;
  tiles: readonly CanvasLevelTile[];
}

/** Canvas HUD 的完整只读状态。 */
export interface CanvasHudModel {
  /** 当前界面：标题页 / 局内。 */
  screen: 'title' | 'game';
  phase: GamePhase;
  levelNo: number;
  levelName: string;
  remainingBreakable: number;
  totalBreakable: number;
  coins: number;
  speedMultiplier: number;
  muted: boolean;
  paused: boolean;
  fever: FeverSnapshot;
  /** Milestone 7 / Step 3：Boss 快照（null 表示本关没有 Boss）。 */
  boss: BossSnapshot | null;
  /** Milestone 7 / Step 3：三选一模型（null 表示当前没有待选词条）。 */
  rogue: CanvasRogueModel | null;
  /**
   * 局内掉落道具快照（null / 缺省表示本关没有掉落效果）。
   *
   * 绘制层只读取「正在生效的持续效果」（`stacks > 0`），
   * 画成一排效果徽章（图标 + 名称 + 层数 + 剩余时间进度条）。
   */
  drops?: DropSnapshot;
  /** READY_AIM 阶段的提示文案（空串表示不显示）。 */
  aimHint: string;
  /**
   * 新手引导提示文案（空串表示不显示）。
   *
   * 与 `aimHint` 互斥：READY_AIM 的瞄准提示已经存在时，引导不再叠第二层。
   */
  tutorialHint: string;
  /** 局内机制徽章状态。 */
  mechanics: CanvasMechanicsModel;
  /** 标题页模型（`screen === 'title'` 时非空）。 */
  title: CanvasTitleModel | null;
  /** 设置面板（null 表示未打开）。 */
  settings: CanvasSettingsModel | null;
  /** 长文本弹窗（隐私政策 / 帮助与反馈；null 表示未打开）。 */
  info: CanvasInfoModel | null;
  /** 过关结算信息（null 表示当前弹窗不是结算弹窗）。 */
  result: CanvasResultModel | null;
  modal: CanvasModalModel | null;
  shop: CanvasShopModel | null;
  /** 选关面板（null 表示未打开）。 */
  levelSelect: CanvasLevelSelectModel | null;
}

/* ------------------------------------------------------------------ */
/* 配色                                                                */
/* ------------------------------------------------------------------ */

const COLOR_PANEL_SOLID = 'rgba(14, 19, 34, 0.96)';
const COLOR_TEXT = '#f2f6ff';
const COLOR_TEXT_DIM = '#9fb2d8';
const COLOR_ACCENT = '#4ecdc4';
const COLOR_GOLD = '#f4b740';
const COLOR_DANGER = '#ef1d1d';
const COLOR_FEVER = '#ff4f8b';
const COLOR_GLASS = 'rgba(22, 34, 72, 0.72)';
const COLOR_GLASS_DARK = 'rgba(16, 24, 52, 0.9)';
/** 奖励效果徽章的主色（青绿）。 */
const COLOR_DROP_REWARD = '#4ade80';
/** 惩罚效果徽章的主色（赤红）。 */
const COLOR_DROP_PENALTY = '#fb7185';

/** 机制徽章小图标（顺序 = `MECH_BADGE_*` 的位序）。 */
const BADGE_SPRITES: readonly string[] = ['badgeLaser', 'badgeNet', 'badgeRegen', 'badgeBoss', 'badgeRogue'];

/** 设置面板的三行开关（静态表，绘制时零分配）。 */
const SETTINGS_ROWS: readonly { icon: string; label: string; hint: string; id: string }[] = [
  { icon: 'iconSfx', label: '音效', hint: '击碎、弹射与技能音', id: 'settings.toggle.sfx' },
  { icon: 'iconMusic', label: '音乐', hint: '动态背景音乐', id: 'settings.toggle.music' },
  { icon: 'iconHaptic', label: '震动', hint: '接球与爆破触感反馈', id: 'settings.toggle.haptics' },
];

/**
 * 设置面板的三行入口（静态表，绘制时零分配）。
 *
 * - `隐私政策`：优先跳宿主隐私协议页，不可用时回退内置文本弹窗；
 * - `联系客服`：优先跳宿主客服会话，不可用时回退内置「帮助与反馈」；
 * - `重看引导`：把存档里的 `tutorialDone` 复位，重放一次新手引导。
 */
const SETTINGS_LINK_ROWS: readonly { label: string; hint: string; id: string }[] = [
  { label: '隐私政策', hint: '查看数据收集与隐私说明', id: 'settings.privacy' },
  { label: '联系客服', hint: '问题反馈与常见问题', id: 'settings.support' },
  { label: '重看引导', hint: '重新播放新手引导', id: 'settings.tutorial' },
];

/** 精灵贴图超采样倍率（烘焙 2x，drawImage 缩回逻辑尺寸，边缘顺滑）。 */
const SPRITE_SCALE = 2;

/* ------------------------------------------------------------------ */
/* 动效常量                                                            */
/* ------------------------------------------------------------------ */

/** 覆盖层类型（进出场动画与退场快照用）。 */
const OVERLAY_NONE = 0;
const OVERLAY_ROGUE = 1;
const OVERLAY_LEVEL = 2;
const OVERLAY_SHOP = 3;
const OVERLAY_MODAL = 4;
const OVERLAY_SETTINGS = 5;
/** 长文本弹窗（隐私政策 / 帮助与反馈）。 */
const OVERLAY_INFO = 6;

/** 动画槽位。 */
const ANIM_OVERLAY_IN = 0;
const ANIM_OVERLAY_OUT = 1;
const ANIM_PRESS = 2;
const ANIM_SLOTS = 4;

/** 面板进场时长（秒）。 */
const PANEL_IN_SEC = 0.26;
/** 面板退场时长（秒）。 */
const PANEL_OUT_SEC = 0.16;
/** 按下反馈时长（秒）。 */
const PRESS_SEC = 0.2;
/** 标题页元素错峰间隔 / 单元素入场时长（秒）。 */
const TITLE_STAGGER_SEC = 0.07;
const TITLE_RISE_SEC = 0.42;
/** 标题页 ↔ 局内 的淡出 / 淡入时长（秒）。 */
const TITLE_FADE_SEC = 0.22;
const GAME_FADE_SEC = 0.3;
/** 结算星级：首颗延迟 / 逐颗间隔 / 单颗弹出时长（秒）。 */
const STAR_DELAY_SEC = 0.28;
const STAR_STAGGER_SEC = 0.18;
const STAR_POP_SEC = 0.36;
/** 结算文字行淡入起点 / 时长（秒）。 */
const RESULT_TEXT_DELAY_SEC = 1.0;
const RESULT_TEXT_FADE_SEC = 0.3;

/** 一份覆盖层视图（退场动画保留上一份，零分配复用同一个对象）。 */
interface OverlayView {
  kind: number;
  modal: CanvasModalModel | null;
  shop: CanvasShopModel | null;
  rogue: CanvasRogueModel | null;
  levelSelect: CanvasLevelSelectModel | null;
  settings: CanvasSettingsModel | null;
  info: CanvasInfoModel | null;
  result: CanvasResultModel | null;
}

/** 新建一份空覆盖层视图。 */
function emptyOverlayView(): OverlayView {
  return {
    kind: OVERLAY_NONE,
    modal: null,
    shop: null,
    rogue: null,
    levelSelect: null,
    settings: null,
    info: null,
    result: null,
  };
}

/** 线性逼近（`step` 为本帧应推进的量）。 */
function approach(value: number, target: number, step: number): number {
  if (value < target) return Math.min(target, value + step);
  return Math.max(target, value - step);
}

/** 把秒数格式化为 `m:ss`（选关瓷砖用；零分配不追求，调用方按脏值缓存）。 */
function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/* ------------------------------------------------------------------ */
/* 渲染器                                                              */
/* ------------------------------------------------------------------ */

export interface CanvasHudRendererOptions {
  /** 布局（与命中区检测器保持同一份）。 */
  layout: HudLayout;
  /**
   * 离屏画布工厂（预烘焙圆角底板 / 图标用）。
   *
   * 缺失时（例如只传 `Mock2DCtx` 的单测）自动走纯 `fillRect` 切角立体降级路径。
   */
  createOffscreenCanvas?: (width: number, height: number) => AnyCanvas | null;
}

/**
 * Canvas 版 HUD 渲染器。
 *
 * 每帧调用 `draw()` 一次；内部对所有会转成字符串的数值做脏值缓存，
 * 避免每帧重复拼接（微信端低端机上字符串拼接是可见开销）。
 *
 * 动效由外壳每帧先调用 `update(dt)` 推进计时，再调用 `draw()`。
 */
export class CanvasHudRenderer {
  readonly layout: HudLayout;

  // —— 预计算几何（构造期一次，绘制与命中同源）——
  private readonly topBar: HudTopBar;
  private readonly feverRect: HudRect;
  private readonly bossRect: HudRect;

  /** 预烘焙贴图表（key → 离屏画布）；无工厂时为空表，走降级路径。 */
  private readonly plates = new Map<string, AnyCanvas>();
  private readonly skins = new SkinRegistry();

  // —— 动效状态（标量计时器 + 定长动画器，零分配）——
  private readonly anim = new Animator(ANIM_SLOTS);
  private lastDt = 0;
  /** 全局时间（秒），驱动标题悬浮 / 呼吸光晕等循环动效。 */
  private clock = 0;
  private titleElapsed = 0;
  private titleBlend = 0;
  private gameBlend = 0;
  private resultElapsed = 0;
  private coinDisplay = 0;
  private coinReady = false;
  private pressedId = '';
  private lastScreen: 'title' | 'game' = 'game';
  /** 首帧是否已落位（首帧不做界面淡入，避免启动时闪一下空舞台）。 */
  private motionReady = false;
  private readonly currentView: OverlayView = emptyOverlayView();
  private readonly exitingView: OverlayView = emptyOverlayView();
  private lastTitle: CanvasTitleModel | null = null;

  // —— 脏值缓存 ——
  private lastLevelNo = -1;
  private lastLevelName = '';
  private lastRemaining = -1;
  private lastTotal = -1;
  private lastCoins = -1;
  private lastSpeed = -1;
  private lastPaused = false;
  private lastFeverPercent = -1;
  private lastFeverActive = false;
  private lastBossHp = -1;
  private lastBossPhase = -1;
  private lastBossActive = false;
  private lastLaserCharge = -1;
  private lastLaserEvery = -1;
  private lastNetCharges = -1;
  private lastNetMax = -1;
  private lastStarsEarned = -1;
  private lastStarsTotal = -1;

  // —— 文本缓存 ——
  private levelText = '';
  private remainingText = '';
  private coinsText = '';
  private speedText = '';
  private feverText = '';
  private bossText = '';
  private starsText = '';
  private laserText = '';
  private netText = '';
  /** 弹窗正文行缓存（弹窗打开期间不重复 split）。 */
  private lastModalBody = '';
  private modalLines: string[] = [];
  /** 长文本弹窗的折行缓存（段落数组不变则不重新折行）。 */
  private infoSource: readonly string[] | null = null;
  private infoWidth = 0;
  private infoWrapped: string[] = [];

  // —— 效果徽章文本缓存（层数变化时才重建字符串，运行期零分配）——
  private readonly badgeStackTexts: string[] = [];
  private readonly badgeStackIds: string[] = [];
  private readonly badgeStackCounts: number[] = [];
  /** 「+N」汇总徽章的文本缓存。 */
  private badgeOverflowText = '';
  private badgeOverflowCount = -1;

  constructor(options: CanvasHudRendererOptions) {
    this.layout = options.layout;
    this.topBar = hudTopBar(options.layout);
    this.feverRect = feverBarRect(options.layout);
    this.bossRect = bossBarRect(options.layout);
    for (let i = 0; i < DROP_BADGE_MAX; i += 1) {
      this.badgeStackTexts.push('');
      this.badgeStackIds.push('');
      this.badgeStackCounts.push(-1);
    }
    this.bakeAll(options.createOffscreenCanvas);
  }

  /* ---------------------------------------------------------------- */
  /* 动效入口                                                          */
  /* ---------------------------------------------------------------- */

  /**
   * 推进动效计时（外壳每帧在 `draw()` 之前调用）。
   *
   * 零分配：只推进标量计时器与定长动画槽。
   */
  update(dtSec: number): void {
    const dt = dtSec > 0 ? dtSec : 0;
    this.lastDt = dt;
    this.anim.update(dt);
    this.clock += dt;
    this.titleElapsed += dt;
    this.resultElapsed += dt;
  }

  /**
   * 触发按下反馈（外壳在命中区被点中时调用）。
   *
   * @param regionId 命中区 id（与 `CanvasHitTester` 的 region id 一致）。
   */
  press(regionId: string): void {
    this.pressedId = regionId;
    this.anim.start(ANIM_PRESS, 1, 0, PRESS_SEC, EASE_OUT_CUBIC);
  }

  /**
   * 是否仍有动效在播放（外壳的静态帧跳帧必须让位）。
   *
   * 标题页有持续的悬浮 / 呼吸动效，因此只要停在标题页就恒为 true。
   */
  hasActiveMotion(): boolean {
    if (this.anim.hasActive) return true;
    if (this.lastScreen === 'title') return true;
    if (this.titleBlend > 0 || this.gameBlend < 1) return true;
    if (this.currentView.kind !== OVERLAY_NONE && this.resultElapsed < RESULT_TEXT_DELAY_SEC + RESULT_TEXT_FADE_SEC) {
      return true;
    }
    return this.coinReady && Math.round(this.coinDisplay) !== this.lastCoinsTarget;
  }

  private lastCoinsTarget = 0;

  /* ---------------------------------------------------------------- */
  /* 主入口                                                            */
  /* ---------------------------------------------------------------- */

  draw(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    this.syncMotion(model);
    this.syncTextCache(model);

    if (this.titleBlend > 0 && this.lastTitle) {
      this.drawTitle(ctx, this.lastTitle);
    }

    if (this.gameBlend > 0) {
      ctx.globalAlpha = this.gameBlend;
      this.drawTopBar(ctx, model);
      this.drawEnergyRail(ctx, model);
      this.drawMechanicPills(ctx, model);
      this.drawDropBadges(ctx, model);
      this.drawAimHint(ctx, model);
      this.drawTutorialHint(ctx, model);
      ctx.globalAlpha = 1;
    }

    this.drawOverlays(ctx);
  }

  /**
   * 同步动效状态：界面切换淡入淡出、覆盖层进出场、金币滚动。
   *
   * 全部只改写标量与定长槽位；覆盖层模型只保留引用（外壳在面板打开期间复用同一对象）。
   */
  private syncMotion(model: CanvasHudModel): void {
    const dt = this.lastDt;

    // 1) 标题页 ↔ 局内
    if (!this.motionReady) {
      // 首帧直接落到当前界面（不做淡入）：启动后的第一屏就是完整画面，
      // 只有之后的界面切换才走淡入淡出。标题页的元素错峰上浮仍照常播放。
      this.motionReady = true;
      this.lastScreen = model.screen;
      this.titleBlend = model.screen === 'title' ? 1 : 0;
      this.gameBlend = 1 - this.titleBlend;
    }
    if (model.screen !== this.lastScreen) {
      this.lastScreen = model.screen;
      if (model.screen === 'title') this.titleElapsed = 0;
    }
    const titleTarget = model.screen === 'title' ? 1 : 0;
    this.titleBlend = approach(this.titleBlend, titleTarget, dt / TITLE_FADE_SEC);
    this.gameBlend = approach(this.gameBlend, 1 - titleTarget, dt / GAME_FADE_SEC);
    if (model.title) this.lastTitle = model.title;

    // 2) 覆盖层切换：旧面板退场 + 新面板进场
    const kind = this.overlayKindOf(model);
    if (kind !== this.currentView.kind) {
      if (this.currentView.kind !== OVERLAY_NONE) {
        this.copyOverlay(this.exitingView, this.currentView);
        this.anim.start(ANIM_OVERLAY_OUT, 0, 1, PANEL_OUT_SEC, EASE_IN_CUBIC);
      } else {
        this.exitingView.kind = OVERLAY_NONE;
      }
      this.currentView.kind = kind;
      if (kind !== OVERLAY_NONE) {
        this.anim.start(ANIM_OVERLAY_IN, 0, 1, PANEL_IN_SEC, EASE_OUT_BACK);
      }
      if (kind === OVERLAY_MODAL && model.result) this.resultElapsed = 0;
    }
    this.currentView.modal = model.modal;
    this.currentView.shop = model.shop;
    this.currentView.rogue = model.rogue;
    this.currentView.levelSelect = model.levelSelect;
    this.currentView.settings = model.settings;
    this.currentView.info = model.info;
    this.currentView.result = model.result;

    // 3) 金币数字滚动
    this.lastCoinsTarget = model.coins;
    if (!this.coinReady) {
      this.coinDisplay = model.coins;
      this.coinReady = true;
    } else if (this.coinDisplay !== model.coins) {
      const diff = model.coins - this.coinDisplay;
      const move = Math.max(1, Math.abs(diff) * Math.min(1, dt * 9));
      this.coinDisplay = move >= Math.abs(diff) ? model.coins : this.coinDisplay + Math.sign(diff) * move;
    }
  }

  /** 当前覆盖层类型（优先级与绘制顺序一致）。 */
  private overlayKindOf(model: CanvasHudModel): number {
    if (model.rogue) return OVERLAY_ROGUE;
    if (model.levelSelect) return OVERLAY_LEVEL;
    if (model.shop) return OVERLAY_SHOP;
    if (model.modal) return OVERLAY_MODAL;
    // 隐私政策 / 帮助与反馈：从设置面板进入，优先级高于设置面板本身。
    if (model.info) return OVERLAY_INFO;
    if (model.settings) return OVERLAY_SETTINGS;
    return OVERLAY_NONE;
  }

  /** 复制一份覆盖层视图（零分配：只改写目标对象的字段）。 */
  private copyOverlay(target: OverlayView, source: OverlayView): void {
    target.kind = source.kind;
    target.modal = source.modal;
    target.shop = source.shop;
    target.rogue = source.rogue;
    target.levelSelect = source.levelSelect;
    target.settings = source.settings;
    target.info = source.info;
    target.result = source.result;
  }

  /* ---------------------------------------------------------------- */
  /* 文本缓存                                                          */
  /* ---------------------------------------------------------------- */

  private syncTextCache(model: CanvasHudModel): void {
    if (model.levelNo !== this.lastLevelNo || model.levelName !== this.lastLevelName) {
      this.lastLevelNo = model.levelNo;
      this.lastLevelName = model.levelName;
      const no = String(model.levelNo).padStart(2, '0');
      this.levelText = model.levelName ? `第 ${no} 关 · ${model.levelName}` : `第 ${no} 关`;
    }
    if (model.remainingBreakable !== this.lastRemaining || model.totalBreakable !== this.lastTotal) {
      this.lastRemaining = model.remainingBreakable;
      this.lastTotal = model.totalBreakable;
      this.remainingText = `${model.remainingBreakable}/${model.totalBreakable}`;
    }
    // 金币：显示值随滚动动画变化，只有整数真的变了才重建字符串。
    const shownCoins = Math.round(this.coinDisplay);
    if (shownCoins !== this.lastCoins) {
      this.lastCoins = shownCoins;
      this.coinsText = `${shownCoins}`;
    }
    if (model.speedMultiplier !== this.lastSpeed) {
      this.lastSpeed = model.speedMultiplier;
      this.speedText = `${model.speedMultiplier}×`;
    }
    const percent = model.fever.maxEnergy > 0
      ? Math.round((model.fever.energy / model.fever.maxEnergy) * 100)
      : 0;
    if (percent !== this.lastFeverPercent || model.fever.active !== this.lastFeverActive) {
      this.lastFeverPercent = percent;
      this.lastFeverActive = model.fever.active;
      this.feverText = model.fever.active
        ? `FEVER ${model.fever.remainingSec.toFixed(1)}s`
        : '';
    }
    this.lastPaused = model.paused;
    const boss = model.boss;
    const bossActive = !!(boss && boss.active);
    const bossHp = bossActive ? Math.max(0, Math.round(boss!.hp)) : 0;
    const bossPhase = bossActive ? boss!.phase : 0;
    if (
      bossHp !== this.lastBossHp ||
      bossPhase !== this.lastBossPhase ||
      bossActive !== this.lastBossActive
    ) {
      this.lastBossHp = bossHp;
      this.lastBossPhase = bossPhase;
      this.lastBossActive = bossActive;
      this.bossText = bossActive && boss
        ? `${boss.name} P${Math.max(1, boss.phase)} ${bossHp}/${boss.maxHp}`
        : '';
    }
    // 标题页星数统计
    const title = model.title;
    const earned = title ? title.starsEarned : 0;
    const total = title ? title.starsTotal : 0;
    if (earned !== this.lastStarsEarned || total !== this.lastStarsTotal) {
      this.lastStarsEarned = earned;
      this.lastStarsTotal = total;
      this.starsText = `${earned} / ${total}`;
    }
    // 机制徽章（充能超过 5 格时改用数字文本）
    const mech = model.mechanics;
    if (mech.laserCharge !== this.lastLaserCharge || mech.laserEvery !== this.lastLaserEvery) {
      this.lastLaserCharge = mech.laserCharge;
      this.lastLaserEvery = mech.laserEvery;
      this.laserText = mech.laserEvery > 0 ? `${mech.laserCharge}/${mech.laserEvery}` : '';
    }
    if (mech.netCharges !== this.lastNetCharges || mech.netMaxCharges !== this.lastNetMax) {
      this.lastNetCharges = mech.netCharges;
      this.lastNetMax = mech.netMaxCharges;
      this.netText = mech.netMaxCharges > 0 ? `${mech.netCharges}/${mech.netMaxCharges}` : '';
    }
  }

  /* ---------------------------------------------------------------- */
  /* 顶部微玻璃胶囊条                                                  */
  /* ---------------------------------------------------------------- */

  private drawTopBar(ctx: CanvasRenderingContext2D, _model: CanvasHudModel): void {
    const bar = this.topBar;

    // 关卡徽标胶囊：关卡名 + 进度微条 + 剩余砖数
    if (bar.info.width > 40) {
      this.paintPlate(ctx, 'topInfo', bar.info, COLOR_GLASS);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillStyle = COLOR_TEXT;
      ctx.fillText(this.levelText, bar.info.x + 12, bar.info.y + 13);

      // 进度微条（已击碎比例）
      const trackX = bar.info.x + 12;
      const trackY = bar.info.y + 26;
      const trackW = Math.max(20, bar.info.width - 24 - 64);
      ctx.fillStyle = 'rgba(124,162,255,0.22)';
      ctx.fillRect(trackX, trackY, trackW, 4);
      const done = this.lastTotal > 0
        ? Math.max(0, Math.min(1, 1 - this.lastRemaining / this.lastTotal))
        : 0;
      if (done > 0) {
        ctx.fillStyle = COLOR_ACCENT;
        ctx.fillRect(trackX, trackY, Math.round(trackW * done), 4);
      }
      ctx.font = '12px sans-serif';
      ctx.fillStyle = COLOR_TEXT_DIM;
      ctx.textAlign = 'right';
      ctx.fillText(this.remainingText, bar.info.x + bar.info.width - 12, trackY + 2);
    }

    // 金币胶囊：绘制的金色硬币图标 + 数值
    if (bar.coin.width > 30) {
      this.paintPlate(ctx, 'topCoin', bar.coin, COLOR_GLASS);
      const cx = bar.coin.x + 18;
      const cy = bar.coin.y + bar.coin.height / 2;
      this.paintSprite(ctx, 'iconCoin', cx - 10, cy - 10, 20, 20);
      ctx.font = 'bold 16px sans-serif';
      ctx.fillStyle = COLOR_GOLD;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.coinsText, bar.coin.x + 32, cy + 1);
    }

    // 图标按钮：暂停 / 倍速 / 皮肤 / 设置（全部带按下反馈）
    this.drawIconButton(ctx, 'btnIcon', bar.pause, 'hud.pause', 'iconPause', 16);
    if (this.lastPaused) {
      ctx.fillStyle = COLOR_DANGER;
      ctx.fillRect(bar.pause.x + bar.pause.width / 2 - 10, bar.pause.y + bar.pause.height - 4, 20, 2);
    }

    this.drawIconButton(ctx, 'btnIcon', bar.speed, 'hud.speed', '', 0);
    ctx.font = 'bold 16px sans-serif';
    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.speedText, bar.speed.x + bar.speed.width / 2, bar.speed.y + bar.speed.height / 2 + 1);

    this.drawIconButton(ctx, 'btnIcon', bar.shop, 'hud.shop', 'iconShop', 18);
    this.drawIconButton(ctx, 'btnIcon', bar.settings, 'hud.settings', 'iconGear', 18);
  }

  /** 图标按钮：底板 + 图标 + 按下反馈。 */
  private drawIconButton(
    ctx: CanvasRenderingContext2D,
    plateKey: string,
    rect: HudRect,
    id: string,
    iconKey: string,
    iconSize: number,
  ): void {
    const press = this.pressAmount(id);
    const y = rect.y + Math.round(press * 2);
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * (1 - 0.25 * press);
    this.paintPlate(ctx, plateKey, { x: rect.x, y, width: rect.width, height: rect.height }, COLOR_GLASS_DARK);
    if (iconKey) {
      const size = iconSize;
      this.paintSprite(ctx, iconKey, rect.x + rect.width / 2 - size / 2, y + rect.height / 2 - size / 2, size, size);
    }
    ctx.globalAlpha = alpha;
  }

  /** 指定命中区的按下强度（0~1；未按下为 0）。 */
  private pressAmount(id: string): number {
    return id !== '' && id === this.pressedId ? this.anim.value(ANIM_PRESS) : 0;
  }

  /* ---------------------------------------------------------------- */
  /* Fever 能量轨 / Boss 血条（同一槽位，永不下探到砖区）              */
  /* ---------------------------------------------------------------- */

  private drawEnergyRail(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    // 机制徽章与能量轨同一行、右对齐：有徽章时轨道让出右侧宽度。
    const pills = this.mechanicPillCount(model.mechanics);
    const shrink = pills > 0 ? mechanicPillsWidth(pills) + 10 : 0;
    const boss = model.boss;
    if (boss && boss.active && boss.maxHp > 0) {
      const rect = this.bossRect;
      const width = Math.max(40, rect.width - shrink);
      ctx.fillStyle = 'rgba(24, 18, 40, 0.92)';
      ctx.fillRect(rect.x, rect.y, width, rect.height);
      const hpRatio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
      ctx.fillStyle = '#ff5f5f';
      ctx.fillRect(rect.x, rect.y, Math.round(width * hpRatio), rect.height);
      if (boss.shieldMaxHp > 0 && boss.shieldHp > 0) {
        const shieldRatio = Math.max(0, Math.min(1, boss.shieldHp / boss.shieldMaxHp));
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(rect.x, rect.y, Math.round(width * shieldRatio), Math.round(rect.height / 2));
      }
      ctx.fillStyle = COLOR_TEXT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(this.bossText, rect.x + width / 2, rect.y + rect.height / 2);
      return;
    }

    const rect = this.feverRect;
    const width = Math.max(40, rect.width - shrink);
    // 未积攒时只是一条 6px 纤细荧光轨：不挂黑灰长条，也不写任何文字。
    ctx.fillStyle = this.lastFeverActive ? 'rgba(255, 214, 102, 0.28)' : 'rgba(255, 79, 139, 0.16)';
    ctx.fillRect(rect.x, rect.y, width, rect.height);
    const percent = this.lastFeverPercent < 0 ? 0 : this.lastFeverPercent;
    const filled = Math.round((width * percent) / 100);
    if (filled > 0) {
      ctx.fillStyle = this.lastFeverActive ? COLOR_GOLD : COLOR_FEVER;
      ctx.fillRect(rect.x, rect.y, filled, rect.height);
      // 亮头
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(Math.max(rect.x, rect.x + filled - 3), rect.y, 3, rect.height);
    }
    if (this.lastFeverActive && this.feverText) {
      ctx.fillStyle = COLOR_TEXT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(this.feverText, rect.x + width / 2, rect.y + rect.height / 2);
    }
  }

  /** 本帧要显示的机制徽章数量。 */
  private mechanicPillCount(mech: CanvasMechanicsModel): number {
    return (mech.laserEvery > 0 ? 1 : 0) + (mech.netMaxCharges > 0 ? 1 : 0) + (mech.regen ? 1 : 0);
  }

  /* ---------------------------------------------------------------- */
  /* 机制徽章（激光充能 / 护网次数 / 再生护盾）                        */
  /* ---------------------------------------------------------------- */

  private drawMechanicPills(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    const mech = model.mechanics;
    const count = this.mechanicPillCount(mech);
    if (count === 0) return;
    let slot = 0;
    if (mech.laserEvery > 0) {
      this.drawMechanicPill(
        ctx,
        mechanicPillRect(this.layout, slot, count),
        'iconLaser',
        '激光',
        mech.laserCharge,
        mech.laserEvery,
        '#fb923c',
        this.laserText,
      );
      slot += 1;
    }
    if (mech.netMaxCharges > 0) {
      this.drawMechanicPill(
        ctx,
        mechanicPillRect(this.layout, slot, count),
        'iconNet',
        '护网',
        mech.netCharges,
        mech.netMaxCharges,
        '#38bdf8',
        this.netText,
      );
      slot += 1;
    }
    if (mech.regen) {
      const rect = mechanicPillRect(this.layout, slot, count);
      this.drawMechanicPill(ctx, rect, 'iconRegen', '再生', 0, 0, '#4ade80', '');
    }
  }

  /** 单个机制徽章：图标 + 名称 + 充能格（超过 5 格改用数字）。 */
  private drawMechanicPill(
    ctx: CanvasRenderingContext2D,
    rect: HudRect,
    iconKey: string,
    label: string,
    filled: number,
    total: number,
    color: string,
    fallbackText: string,
  ): void {
    this.paintPlate(ctx, 'mechPill', rect, 'rgba(18, 30, 68, 0.9)');
    this.paintSprite(ctx, iconKey, rect.x + 6, rect.y + 2, 12, 12);
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLOR_TEXT;
    ctx.fillText(label, rect.x + 21, rect.y + rect.height / 2 + 1);

    const pipX = rect.x + 46;
    const pipY = rect.y + 5;
    if (total <= 0) {
      // 常亮机制（再生）：一颗呼吸脉冲点。
      const alpha = ctx.globalAlpha;
      const pulse = 0.45 + 0.55 * Math.abs(Math.sin(this.clock * 3.2));
      ctx.globalAlpha = alpha * pulse;
      ctx.fillStyle = color;
      ctx.fillRect(pipX, pipY, 6, 6);
      ctx.globalAlpha = alpha;
      return;
    }
    if (total > 5) {
      ctx.fillStyle = color;
      ctx.fillText(fallbackText, pipX, rect.y + rect.height / 2 + 1);
      return;
    }
    for (let i = 0; i < total; i += 1) {
      ctx.fillStyle = i < filled ? color : 'rgba(255, 255, 255, 0.18)';
      ctx.fillRect(pipX + i * 8, pipY, 6, 6);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 局内掉落道具：效果徽章行（纯展示，不可点击）                      */
  /* ---------------------------------------------------------------- */

  /**
   * 效果徽章行：每个**正在生效**的持续效果一个徽章。
   *
   * 徽章内容：图标 + 道具名 + 层数（×N）+ 剩余时间进度条；
   * 奖励用青绿、惩罚用赤红。徽章超过上限时收尾画一个「+N」。
   */
  private drawDropBadges(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    const drops = model.drops;
    if (!drops || !drops.enabled) return;
    if (!this.layout.dropBadges) return;

    let slot = 0;
    let extra = 0;
    for (let i = 0; i < drops.effects.length; i += 1) {
      const effect = drops.effects[i]!;
      if (effect.stacks <= 0) continue;
      if (slot >= DROP_BADGE_MAX) {
        extra += 1;
        continue;
      }
      this.drawDropBadge(ctx, dropBadgeRect(this.layout, slot), slot, effect.id, effect.kind, effect.stacks, effect.remainingSec, effect.durationSec);
      slot += 1;
    }
    if (extra > 0) {
      this.drawDropOverflow(ctx, dropBadgeOverflowRect(this.layout, slot), extra);
    }
  }

  /** 单个效果徽章。 */
  private drawDropBadge(
    ctx: CanvasRenderingContext2D,
    rect: HudRect,
    slot: number,
    id: DropId,
    kind: DropKind,
    stacks: number,
    remainingSec: number,
    durationSec: number,
  ): void {
    const reward = kind === 'REWARD';
    const accent = reward ? COLOR_DROP_REWARD : COLOR_DROP_PENALTY;
    this.paintPlate(
      ctx,
      reward ? 'dropBadgeReward' : 'dropBadgePenalty',
      rect,
      reward ? 'rgba(14, 42, 34, 0.92)' : 'rgba(48, 16, 26, 0.92)',
    );
    this.paintSprite(ctx, reward ? 'dropIconReward' : 'dropIconPenalty', rect.x + 6, rect.y + 5, 14, 14);

    // 名称（目录里的静态文案，字符串引用稳定，运行期不新建）
    const def = findDrop(id);
    const name = def ? def.name : id;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLOR_TEXT;
    ctx.fillText(name, rect.x + 24, rect.y + 12);

    // 层数（×N）
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.fillText(this.badgeStackText(slot, id, stacks), rect.x + rect.width - 6, rect.y + 12);

    // 剩余时间进度条
    const trackX = rect.x + 6;
    const trackY = rect.y + DROP_BADGE_ROW_HEIGHT - 7;
    const trackW = rect.width - 12;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(trackX, trackY, trackW, 3);
    const ratio = durationSec > 0 ? Math.max(0, Math.min(1, remainingSec / durationSec)) : 0;
    if (ratio > 0) {
      ctx.fillStyle = accent;
      ctx.fillRect(trackX, trackY, Math.round(trackW * ratio), 3);
    }
  }

  /** 「+N」汇总徽章（徽章数超过上限时收尾）。 */
  private drawDropOverflow(ctx: CanvasRenderingContext2D, rect: HudRect, extra: number): void {
    this.paintPlate(ctx, 'dropBadgeOverflow', rect, 'rgba(16, 24, 52, 0.92)');
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLOR_TEXT_DIM;
    ctx.fillText(this.badgeOverflowLabel(extra), rect.x + rect.width / 2, rect.y + rect.height / 2);
  }

  /** 层数文本（脏值缓存：只有道具或层数变了才重建字符串）。 */
  private badgeStackText(slot: number, id: DropId, stacks: number): string {
    if (this.badgeStackIds[slot] === id && this.badgeStackCounts[slot] === stacks) {
      return this.badgeStackTexts[slot] ?? '';
    }
    this.badgeStackIds[slot] = id;
    this.badgeStackCounts[slot] = stacks;
    const text = `×${stacks}`;
    this.badgeStackTexts[slot] = text;
    return text;
  }

  /** 「+N」文本（脏值缓存）。 */
  private badgeOverflowLabel(extra: number): string {
    if (this.badgeOverflowCount === extra) return this.badgeOverflowText;
    this.badgeOverflowCount = extra;
    this.badgeOverflowText = `+${extra}`;
    return this.badgeOverflowText;
  }

  /* ---------------------------------------------------------------- */
  /* READY_AIM 提示（挡板上方安全空白区）                              */
  /* ---------------------------------------------------------------- */

  private drawAimHint(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    if (!model.aimHint) return;
    const w = 340;
    const h = 44;
    const x = Math.round((this.layout.width - w) / 2);
    const y = 952;
    this.paintPlate(ctx, 'aimHint', { x, y, width: w, height: h }, 'rgba(9, 12, 24, 0.62)');
    this.paintSprite(ctx, 'iconArrowUp', x + w / 2 - 9, y - 18, 18, 18);
    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '20px sans-serif';
    ctx.fillText(model.aimHint, x + w / 2, y + h / 2 + 1);
  }

  /* ---------------------------------------------------------------- */
  /* 新手引导提示条（非阻塞，纯展示）                                  */
  /* ---------------------------------------------------------------- */

  /**
   * 画新手引导提示条。
   *
   * 位置由 `CanvasHitTester.tutorialHintRect()` 给出（与命中区同源）：
   * 落在砖阵下沿与挡板之间的空白带，不遮砖阵、不遮挡板。
   * 提示到期后由外壳清空 `tutorialHint`，玩家全程可以无视它继续游戏。
   */
  private drawTutorialHint(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    if (!model.tutorialHint) return;
    // READY_AIM 的瞄准提示优先：同一时间最多一条提示，不叠两层。
    if (model.aimHint) return;
    const rect = tutorialHintRect();
    this.paintPlate(ctx, 'tutorialHint', rect, 'rgba(9, 12, 24, 0.72)');
    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '20px sans-serif';
    ctx.fillText(model.tutorialHint, rect.x + rect.width / 2, rect.y + rect.height / 2 + 1);
  }

  /* ---------------------------------------------------------------- */
  /* 通用弹窗（圆角玻璃拟态）                                          */
  /* ---------------------------------------------------------------- */

  private drawModal(ctx: CanvasRenderingContext2D, modal: CanvasModalModel): void {
    this.paintPlate(ctx, 'modalPanel', MODAL_PANEL, COLOR_PANEL_SOLID);

    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(modal.title, this.layout.width / 2, MODAL_PANEL.y + 32);

    ctx.fillStyle = COLOR_TEXT_DIM;
    ctx.font = '22px sans-serif';
    const lines = this.bodyLines(modal.body);
    for (let i = 0; i < lines.length && i < 2; i += 1) {
      ctx.fillText(lines[i]!, this.layout.width / 2, MODAL_PANEL.y + 92 + i * 28);
    }

    const actionX = Math.round((this.layout.width - MODAL_ACTION_WIDTH) / 2);
    for (let i = 0; i < modal.actions.length && i < 3; i += 1) {
      const action = modal.actions[i]!;
      const y = MODAL_PANEL.y + MODAL_ACTION_TOP_OFFSET + i * (MODAL_ACTION_HEIGHT + MODAL_ACTION_GAP);
      this.drawActionButton(
        ctx,
        actionX,
        y,
        MODAL_ACTION_WIDTH,
        MODAL_ACTION_HEIGHT,
        action.label,
        !!action.primary,
        `modal.action.${i}`,
      );
    }

    this.drawCloseButton(ctx, MODAL_PANEL.x + MODAL_PANEL.width - 64, MODAL_PANEL.y + 12, 'modal.close');
  }

  /* ---------------------------------------------------------------- */
  /* 过关结算（星级逐颗弹出 + 成绩 / 金币明细）                        */
  /* ---------------------------------------------------------------- */

  private drawResultModal(
    ctx: CanvasRenderingContext2D,
    modal: CanvasModalModel,
    result: CanvasResultModel,
  ): void {
    this.paintPlate(ctx, 'modalPanel', MODAL_PANEL, COLOR_PANEL_SOLID);
    const cx = this.layout.width / 2;

    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(modal.title, cx, MODAL_PANEL.y + 26);

    // 星级：达成的星逐颗回弹弹出，未达成的星以暗玻璃占位。
    const starSize = 64;
    const starGap = 18;
    const starLeft = cx - (starSize * 3 + starGap * 2) / 2;
    const starY = MODAL_PANEL.y + 76;
    for (let i = 0; i < 3; i += 1) {
      const achieved = i < result.stars;
      const sx = starLeft + i * (starSize + starGap);
      if (!achieved) {
        this.paintSprite(ctx, 'starOff', sx + 3, starY + 3, starSize - 6, starSize - 6);
        continue;
      }
      const p = clamp01((this.resultElapsed - STAR_DELAY_SEC - i * STAR_STAGGER_SEC) / STAR_POP_SEC);
      if (p <= 0) continue;
      const size = starSize * ease(EASE_OUT_BACK, p);
      this.paintSprite(ctx, 'starOn', sx + (starSize - size) / 2, starY + (starSize - size) / 2, size, size);
    }

    // 文字行：星级播完后整体淡入。
    const alpha = ctx.globalAlpha;
    const textAlpha = clamp01((this.resultElapsed - RESULT_TEXT_DELAY_SEC) / RESULT_TEXT_FADE_SEC);
    ctx.globalAlpha = alpha * textAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const lines = this.bodyLines(modal.body);
    let y = MODAL_PANEL.y + 150;
    if (lines.length > 0 && lines[0]) {
      ctx.fillStyle = COLOR_TEXT_DIM;
      ctx.font = '18px sans-serif';
      ctx.fillText(lines[0]!, cx, y);
      y += 26;
    }

    ctx.font = 'bold 21px sans-serif';
    ctx.fillStyle = COLOR_TEXT;
    const timeText = `用时 ${formatClock(result.elapsedSec)}.${Math.floor((result.elapsedSec % 1) * 10)}`;
    const bestText = result.bestTimeSec !== null
      ? `  最佳 ${formatClock(result.bestTimeSec)}.${Math.floor((result.bestTimeSec % 1) * 10)}`
      : '';
    ctx.fillText(timeText + bestText, cx, y);
    if (result.newBestTime) {
      ctx.font = 'bold 13px sans-serif';
      ctx.fillStyle = COLOR_GOLD;
      ctx.fillText('新纪录！', cx + 150, y + 4);
    }
    y += 27;

    ctx.font = 'bold 21px sans-serif';
    ctx.fillStyle = COLOR_GOLD;
    const coinText = result.doubled
      ? `金币 +${result.totalCoins} ×2（基础 ${result.baseCoins} · 星级 ${result.starCoins}）`
      : `金币 +${result.totalCoins}（基础 ${result.baseCoins} · 星级 ${result.starCoins}）`;
    ctx.fillText(coinText, cx, y);
    y += 27;

    ctx.font = '17px sans-serif';
    if (result.nextStarGapSec !== null && result.nextStarGapSec > 0) {
      ctx.fillStyle = COLOR_TEXT_DIM;
      ctx.fillText(`距 ${result.stars + 1} 星还差 ${result.nextStarGapSec.toFixed(1)} 秒`, cx, y);
    } else {
      ctx.fillStyle = COLOR_ACCENT;
      ctx.fillText('三星达成！', cx, y);
    }
    ctx.globalAlpha = alpha;

    const actionX = Math.round((this.layout.width - MODAL_ACTION_WIDTH) / 2);
    for (let i = 0; i < modal.actions.length && i < 3; i += 1) {
      const action = modal.actions[i]!;
      const by = MODAL_PANEL.y + MODAL_RESULT_ACTION_TOP_OFFSET + i * (MODAL_ACTION_HEIGHT + MODAL_ACTION_GAP);
      this.drawActionButton(
        ctx,
        actionX,
        by,
        MODAL_ACTION_WIDTH,
        MODAL_ACTION_HEIGHT,
        action.label,
        !!action.primary,
        `modal.action.${i}`,
      );
    }

    this.drawCloseButton(ctx, MODAL_PANEL.x + MODAL_PANEL.width - 64, MODAL_PANEL.y + 12, 'modal.close');
  }

  private drawActionButton(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    primary: boolean,
    id: string,
  ): void {
    const press = this.pressAmount(id);
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * (1 - 0.22 * press);
    this.paintPlate(
      ctx,
      primary ? 'btnPrimary' : 'btnSecondary',
      { x, y: y + Math.round(press * 3), width: w, height: h },
      primary ? COLOR_ACCENT : COLOR_GLASS_DARK,
    );
    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = primary ? 'bold 24px sans-serif' : '22px sans-serif';
    ctx.fillText(label, x + w / 2, y + h / 2 + Math.round(press * 3));
    ctx.globalAlpha = alpha;
  }

  private drawCloseButton(ctx: CanvasRenderingContext2D, x: number, y: number, id: string): void {
    const press = this.pressAmount(id);
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * (1 - 0.25 * press);
    const yy = y + Math.round(press * 2);
    this.paintPlate(ctx, 'btnClose', { x, y: yy, width: 56, height: 48 }, COLOR_GLASS_DARK);
    this.paintSprite(ctx, 'iconClose', x + 18, yy + 14, 20, 20);
    ctx.globalAlpha = alpha;
  }

  /* ---------------------------------------------------------------- */
  /* 皮肤商店（每行带皮肤缩略预览）                                    */
  /* ---------------------------------------------------------------- */

  private drawShop(ctx: CanvasRenderingContext2D, shop: CanvasShopModel): void {
    this.paintPlate(ctx, 'shopPanel', SHOP_PANEL, COLOR_PANEL_SOLID);

    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText('皮肤商店', this.layout.width / 2, SHOP_PANEL.y + 26);

    const actionX = SHOP_PANEL.x + SHOP_PANEL.width - 16 - SHOP_ACTION_WIDTH;
    for (let i = 0; i < shop.entries.length && i < 3; i += 1) {
      const entry = shop.entries[i]!;
      const rowTop = SHOP_PANEL.y + SHOP_ROW_TOP_OFFSET + i * (SHOP_ROW_HEIGHT + SHOP_ROW_GAP);
      this.paintPlate(
        ctx,
        'shopRow',
        { x: SHOP_PANEL.x + 16, y: rowTop, width: SHOP_PANEL.width - 32, height: SHOP_ROW_HEIGHT },
        'rgba(30, 40, 66, 0.92)',
      );

      // 皮肤缩略预览（预烘焙的挡板皮肤贴图）
      this.paintSprite(ctx, `skin:${entry.id}`, SHOP_PANEL.x + 34, rowTop + 30, 116, 18);
      ctx.fillStyle = 'rgba(124,162,255,0.18)';
      ctx.fillRect(SHOP_PANEL.x + 34, rowTop + 54, 116, 2);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = COLOR_TEXT;
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(entry.name, SHOP_PANEL.x + 34, rowTop + 68);

      ctx.fillStyle = entry.unlocked ? COLOR_ACCENT : COLOR_GOLD;
      ctx.font = '19px sans-serif';
      const status = entry.equipped
        ? '已装备'
        : entry.unlocked
          ? '已解锁'
          : `${entry.price} 金币`;
      ctx.fillText(status, SHOP_PANEL.x + 34, rowTop + 104);

      const action = entry.equipped ? 'equip' : entry.unlocked ? 'equip' : entry.canTrial ? 'trial' : 'unlock';
      const label = action === 'equip' ? '装备' : action === 'trial' ? '试用' : '解锁';
      const by = rowTop + Math.round((SHOP_ROW_HEIGHT - SHOP_ACTION_HEIGHT) / 2);
      this.drawActionButton(
        ctx,
        actionX,
        by,
        SHOP_ACTION_WIDTH,
        SHOP_ACTION_HEIGHT,
        label,
        action === 'equip',
        `shop.${entry.id}.${action}`,
      );
    }

    this.drawCloseButton(ctx, SHOP_PANEL.x + SHOP_PANEL.width - 64, SHOP_PANEL.y + 12, 'shop.close');
  }

  /* ---------------------------------------------------------------- */
  /* 三选一词条卡片（专属色块徽章 + 关键词高亮标签）                    */
  /* ---------------------------------------------------------------- */

  private drawRogueChoice(ctx: CanvasRenderingContext2D, rogue: CanvasRogueModel): void {
    this.paintPlate(ctx, 'roguePanel', ROGUE_PANEL, COLOR_PANEL_SOLID);

    ctx.fillStyle = COLOR_GOLD;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText('选择一枚词条', this.layout.width / 2, ROGUE_PANEL.y + 40);

    const cardX = ROGUE_PANEL.x + Math.round((ROGUE_PANEL.width - ROGUE_CARD_WIDTH) / 2);
    for (let i = 0; i < rogue.options.length && i < 3; i += 1) {
      const card = rogue.options[i]!;
      const y = ROGUE_PANEL.y + ROGUE_CARD_TOP_OFFSET + i * (ROGUE_CARD_HEIGHT + ROGUE_CARD_GAP);
      this.paintPlate(ctx, 'rogueCard', { x: cardX, y, width: ROGUE_CARD_WIDTH, height: ROGUE_CARD_HEIGHT }, 'rgba(22, 32, 68, 0.95)');

      const badge = rogueBadgeFor(card.id);
      // 徽章色块 + 图标
      ctx.fillStyle = badge.color;
      ctx.fillRect(cardX + 16, y + 20, 56, 56);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(cardX + 16, y + 20, 56, 12);
      this.paintSprite(ctx, `rogueGlyph:${badge.glyph}`, cardX + 26, y + 30, 36, 36);

      // 关键词高亮标签
      ctx.fillStyle = 'rgba(9, 12, 24, 0.78)';
      ctx.fillRect(cardX + 84, y + 22, 74, 26);
      ctx.fillStyle = badge.color;
      ctx.fillRect(cardX + 84, y + 46, 74, 2);
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge.tag, cardX + 121, y + 35);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = COLOR_TEXT;
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(card.name, cardX + 170, y + 20);

      ctx.fillStyle = COLOR_TEXT_DIM;
      ctx.font = '19px sans-serif';
      ctx.fillText(card.description, cardX + 84, y + 72);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 选关面板（经典 20 关 / 试炼关分页 + 星级 + 机制徽章 + 最佳用时）    */
  /* ---------------------------------------------------------------- */

  /** 瓷砖文本缓存（面板打开期间每帧零分配）。 */
  private tileTextModel: CanvasLevelSelectModel | null = null;
  private tileNoTexts: string[] = [];
  private tileNameTexts: string[] = [];
  private tileTimeTexts: string[] = [];

  private syncTileTexts(model: CanvasLevelSelectModel): void {
    if (model === this.tileTextModel) return;
    this.tileTextModel = model;
    this.tileNoTexts.length = 0;
    this.tileNameTexts.length = 0;
    this.tileTimeTexts.length = 0;
    for (let i = 0; i < model.tiles.length; i += 1) {
      const tile = model.tiles[i]!;
      this.tileNoTexts.push(String(tile.no).padStart(2, '0'));
      this.tileNameTexts.push(tile.name);
      this.tileTimeTexts.push(tile.bestTimeSec !== null ? formatClock(tile.bestTimeSec) : '');
    }
  }

  private drawLevelSelect(ctx: CanvasRenderingContext2D, model: CanvasLevelSelectModel): void {
    this.syncTileTexts(model);
    this.paintPlate(ctx, 'levelPanel', LEVEL_PANEL, COLOR_PANEL_SOLID);
    const cx = this.layout.width / 2;

    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 30px sans-serif';
    const isTrialTab = model.tab >= TRIAL_TAB_INDEX;
    ctx.fillText(isTrialTab ? '选择关卡 · 试炼' : `选择关卡 · ${chapterName(model.tab)}`, cx, LEVEL_PANEL.y + 28);
    if (model.chapterStarsTotal > 0) {
      ctx.textAlign = 'right';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillStyle = COLOR_GOLD;
      ctx.fillText(
        `★ ${model.chapterStarsEarned}/${model.chapterStarsTotal}`,
        LEVEL_PANEL.x + LEVEL_PANEL.width - 76,
        LEVEL_PANEL.y + 34,
      );
      ctx.textAlign = 'center';
      ctx.fillStyle = COLOR_TEXT;
    }

    // 页签切换（带按下反馈）
    for (let i = 0; i < LEVEL_TAB_COUNT; i += 1) {
      const rect = levelTabRect(i);
      const active = model.tab === i;
      const id = `level.tab.${i}`;
      const press = this.pressAmount(id);
      const off = Math.round(press * 3);
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * (1 - 0.22 * press);
      this.paintPlate(
        ctx,
        active ? 'levelTabActive' : 'levelTabIdle',
        { x: rect.x, y: rect.y + off, width: rect.width, height: rect.height },
        active ? COLOR_ACCENT : COLOR_GLASS_DARK,
      );
      ctx.fillStyle = active ? '#06281f' : COLOR_TEXT_DIM;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = active ? 'bold 17px sans-serif' : '16px sans-serif';
      ctx.fillText(LEVEL_TAB_LABELS[i] ?? '', rect.x + rect.width / 2, rect.y + rect.height / 2 + off);
      ctx.globalAlpha = alpha;
    }

    // 当前关卡信息卡
    const infoY = LEVEL_PANEL.y + LEVEL_INFO_TOP_OFFSET;
    this.paintPlate(
      ctx,
      'levelInfo',
      { x: LEVEL_PANEL.x + 24, y: infoY, width: LEVEL_PANEL.width - 48, height: LEVEL_INFO_HEIGHT },
      'rgba(22, 32, 68, 0.95)',
    );
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = COLOR_TEXT;
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(
      `第 ${String(model.currentNo).padStart(2, '0')} 关 · ${model.currentName}`,
      LEVEL_PANEL.x + 44,
      infoY + 18,
    );
    ctx.font = '19px sans-serif';
    const statusText = !model.currentUnlocked
      ? '尚未解锁'
      : model.currentCleared
        ? '已通关'
        : '未通关';
    ctx.fillStyle = !model.currentUnlocked ? COLOR_TEXT_DIM : model.currentCleared ? COLOR_ACCENT : COLOR_GOLD;
    ctx.fillText(statusText, LEVEL_PANEL.x + 44, infoY + 56);
    this.drawSmallStars(ctx, LEVEL_PANEL.x + 124, infoY + 60, model.currentStars);
    this.drawBadgeIcons(ctx, LEVEL_PANEL.x + 196, infoY + 59, model.currentBadges);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLOR_GOLD;
    const bestText = model.currentBestTimeSec !== null ? `最佳 ${model.currentBestTimeSec.toFixed(1)} 秒` : '暂无最佳用时';
    ctx.fillText(bestText, LEVEL_PANEL.x + LEVEL_PANEL.width - 44, infoY + 56);

    // 关卡瓷砖网格
    const count = Math.min(model.tiles.length, LEVEL_GRID_COLS * LEVEL_GRID_ROWS);
    for (let i = 0; i < count; i += 1) {
      const tile = model.tiles[i]!;
      const rect = levelTileRect(i);
      const key = tile.current ? 'levelTileCurrent' : tile.unlocked ? 'levelTileIdle' : 'levelTileLocked';
      const press = this.pressAmount(`level.pick.${tile.index}`);
      const off = Math.round(press * 2);
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * (1 - 0.22 * press);
      this.paintPlate(
        ctx,
        key,
        { x: rect.x, y: rect.y + off, width: rect.width, height: rect.height },
        tile.unlocked ? COLOR_GLASS_DARK : 'rgba(12, 16, 34, 0.9)',
      );
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = tile.unlocked ? COLOR_TEXT : COLOR_TEXT_DIM;
      // 左上角：全局关卡序号；其下：关卡名（章节关与试炼关都有名字）
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(this.tileNoTexts[i] ?? '', rect.x + 10, rect.y + 8 + off);
      ctx.font = '13px sans-serif';
      ctx.fillStyle = tile.unlocked ? COLOR_TEXT_DIM : 'rgba(148, 163, 184, 0.5)';
      ctx.fillText(this.tileNameTexts[i] ?? '', rect.x + 10, rect.y + 34 + off);
      ctx.fillStyle = tile.unlocked ? COLOR_TEXT : COLOR_TEXT_DIM;
      if (tile.cleared) {
        this.paintSprite(ctx, 'iconCheck', rect.x + rect.width - 26, rect.y + 10 + off, 16, 16);
      } else if (!tile.unlocked) {
        this.paintSprite(ctx, 'iconLock', rect.x + rect.width - 26, rect.y + 10 + off, 16, 16);
      }
      if (model.tab < TRIAL_TAB_INDEX) {
        this.drawSmallStars(ctx, rect.x + 10, rect.y + 54 + off, tile.stars);
        const time = this.tileTimeTexts[i] ?? '';
        if (time) {
          ctx.textAlign = 'right';
          ctx.font = '12px sans-serif';
          ctx.fillStyle = COLOR_TEXT_DIM;
          ctx.fillText(time, rect.x + rect.width - 10, rect.y + 53 + off);
        }
      } else {
        this.drawBadgeIcons(ctx, rect.x + 10, rect.y + 53 + off, tile.badges);
        this.drawSmallStars(ctx, rect.x + rect.width - 10 - 38, rect.y + 54 + off, tile.stars);
      }
      ctx.globalAlpha = alpha;
    }

    this.drawCloseButton(ctx, LEVEL_PANEL.x + LEVEL_PANEL.width - 64, LEVEL_PANEL.y + 12, 'level.close');
  }

  /** 三颗小星（已得金色、未得暗玻璃）。 */
  private drawSmallStars(ctx: CanvasRenderingContext2D, x: number, y: number, stars: number): void {
    for (let i = 0; i < 3; i += 1) {
      this.paintSprite(ctx, i < stars ? 'starOnSmall' : 'starOffSmall', x + i * 13, y, 12, 12);
    }
  }

  /** 机制徽章小图标（按位掩码从左到右排）。 */
  private drawBadgeIcons(ctx: CanvasRenderingContext2D, x: number, y: number, badges: number): void {
    let slot = 0;
    for (let bit = 0; bit < BADGE_SPRITES.length; bit += 1) {
      if ((badges & (1 << bit)) === 0) continue;
      this.paintSprite(ctx, BADGE_SPRITES[bit]!, x + slot * 17, y, 14, 14);
      slot += 1;
    }
  }

  /* ---------------------------------------------------------------- */
  /* 覆盖层：遮罩 + 进出场变换                                          */
  /* ---------------------------------------------------------------- */

  private drawOverlays(ctx: CanvasRenderingContext2D): void {
    // 退场中的旧面板（只画视觉，不参与命中）
    if (this.exitingView.kind !== OVERLAY_NONE && this.anim.isActive(ANIM_OVERLAY_OUT)) {
      const t = this.anim.value(ANIM_OVERLAY_OUT);
      this.drawOverlay(ctx, this.exitingView, 1 - t, 1 - 0.05 * t, 0);
    }
    if (this.currentView.kind === OVERLAY_NONE) return;
    const t = this.anim.value(ANIM_OVERLAY_IN);
    this.drawOverlay(ctx, this.currentView, clamp01(t * 1.5), 0.94 + 0.06 * t, (1 - t) * 26);
  }

  private drawOverlay(
    ctx: CanvasRenderingContext2D,
    view: OverlayView,
    alpha: number,
    scale: number,
    dy: number,
  ): void {
    const rect = this.overlayRect(view.kind);
    ctx.save();
    ctx.globalAlpha = clamp01(alpha);
    ctx.fillStyle = 'rgba(4, 6, 14, 0.72)';
    ctx.fillRect(0, 0, this.layout.width, this.layout.height);
    if (rect) {
      const cx = rect.x + rect.width / 2;
      const cy = rect.y + rect.height / 2;
      ctx.translate(cx, cy + dy);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
    }
    switch (view.kind) {
      case OVERLAY_ROGUE:
        if (view.rogue) this.drawRogueChoice(ctx, view.rogue);
        break;
      case OVERLAY_LEVEL:
        if (view.levelSelect) this.drawLevelSelect(ctx, view.levelSelect);
        break;
      case OVERLAY_SHOP:
        if (view.shop) this.drawShop(ctx, view.shop);
        break;
      case OVERLAY_MODAL:
        if (view.modal) {
          if (view.result) this.drawResultModal(ctx, view.modal, view.result);
          else this.drawModal(ctx, view.modal);
        }
        break;
      case OVERLAY_SETTINGS:
        if (view.settings) this.drawSettings(ctx, view.settings);
        break;
      case OVERLAY_INFO:
        if (view.info) this.drawInfo(ctx, view.info);
        break;
      default:
        break;
    }
    ctx.restore();
  }

  private overlayRect(kind: number): HudRect | null {
    switch (kind) {
      case OVERLAY_ROGUE:
        return ROGUE_PANEL;
      case OVERLAY_LEVEL:
        return LEVEL_PANEL;
      case OVERLAY_SHOP:
        return SHOP_PANEL;
      case OVERLAY_MODAL:
        return MODAL_PANEL;
      case OVERLAY_SETTINGS:
        return SETTINGS_PANEL;
      case OVERLAY_INFO:
        return INFO_PANEL;
      default:
        return null;
    }
  }

  /* ---------------------------------------------------------------- */
  /* 设置面板                                                          */
  /* ---------------------------------------------------------------- */

  private drawSettings(ctx: CanvasRenderingContext2D, settings: CanvasSettingsModel): void {
    this.paintPlate(ctx, 'settingsPanel', SETTINGS_PANEL, COLOR_PANEL_SOLID);
    const cx = this.layout.width / 2;

    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText('设置', cx, SETTINGS_PANEL.y + 28);

    for (let i = 0; i < SETTINGS_ROWS.length; i += 1) {
      const row = SETTINGS_ROWS[i]!;
      const rect = settingsRowRect(i);
      this.paintPlate(ctx, 'settingsRow', rect, 'rgba(22, 32, 68, 0.95)');
      this.paintSprite(ctx, row.icon, rect.x + 22, rect.y + Math.round((rect.height - 28) / 2), 28, 28);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = COLOR_TEXT;
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(row.label, rect.x + 66, rect.y + 18);
      ctx.fillStyle = COLOR_TEXT_DIM;
      ctx.font = '15px sans-serif';
      ctx.fillText(row.hint, rect.x + 66, rect.y + 50);

      const on = i === 0 ? settings.sfxOn : i === 1 ? settings.musicOn : settings.hapticsOn;
      const toggle = settingsToggleRect(i);
      const press = this.pressAmount(row.id);
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * (1 - 0.22 * press);
      this.paintPlate(
        ctx,
        on ? 'toggleOn' : 'toggleOff',
        { x: toggle.x, y: toggle.y + Math.round(press * 2), width: toggle.width, height: toggle.height },
        on ? COLOR_ACCENT : 'rgba(40, 52, 92, 0.95)',
      );
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = on ? '#06281f' : COLOR_TEXT_DIM;
      ctx.fillText(on ? '开' : '关', toggle.x + toggle.width / 2, toggle.y + toggle.height / 2 + 1 + Math.round(press * 2));
      ctx.globalAlpha = alpha;
    }

    // 入口行（隐私政策 / 联系客服 / 重看引导）：整行可点，右侧画一个「>」箭头。
    for (let i = 0; i < SETTINGS_LINK_ROWS.length; i += 1) {
      const row = SETTINGS_LINK_ROWS[i]!;
      const rect = settingsLinkRowRect(i);
      this.paintPlate(ctx, 'settingsLinkRow', rect, 'rgba(18, 28, 60, 0.95)');
      const press = this.pressAmount(row.id);
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * (1 - 0.22 * press);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLOR_TEXT;
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(row.label, rect.x + 24, rect.y + rect.height / 2 - 1);
      ctx.fillStyle = COLOR_TEXT_DIM;
      ctx.font = '15px sans-serif';
      ctx.fillText(row.hint, rect.x + 24, rect.y + rect.height / 2 + 18);
      ctx.textAlign = 'right';
      ctx.fillStyle = COLOR_ACCENT;
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('>', rect.x + rect.width - 20, rect.y + rect.height / 2);
      ctx.globalAlpha = alpha;
    }

    const action = settingsActionRect();
    this.drawActionButton(
      ctx,
      action.x,
      action.y,
      action.width,
      action.height,
      settings.backLabel,
      true,
      'settings.back',
    );
    this.drawCloseButton(ctx, SETTINGS_PANEL.x + SETTINGS_PANEL.width - 64, SETTINGS_PANEL.y + 12, 'settings.close');
  }

  /* ---------------------------------------------------------------- */
  /* 长文本弹窗（隐私政策 / 帮助与反馈）                                */
  /* ---------------------------------------------------------------- */

  /**
   * 画长文本弹窗：标题 + 折行后的正文段落 + 一个「关闭」动作按钮。
   *
   * 折行在**绘制时**按面板宽度做（`measureText`），但结果按段落数组做脏值缓存，
   * 面板打开期间不会重复折行（运行期零分配）。
   */
  private drawInfo(ctx: CanvasRenderingContext2D, info: CanvasInfoModel): void {
    this.paintPlate(ctx, 'infoPanel', INFO_PANEL, COLOR_PANEL_SOLID);
    const cx = this.layout.width / 2;

    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText(info.title, cx, INFO_PANEL.y + 30);

    const bodyX = INFO_PANEL.x + INFO_TEXT_PADDING;
    const bodyWidth = INFO_PANEL.width - INFO_TEXT_PADDING * 2;
    const lines = this.infoLines(ctx, info, bodyWidth);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = COLOR_TEXT_DIM;
    ctx.font = '20px sans-serif';
    let y = INFO_PANEL.y + INFO_BODY_TOP_OFFSET;
    let drawn = 0;
    for (let i = 0; i < lines.length && drawn < INFO_BODY_MAX_LINES; i += 1) {
      const line = lines[i]!;
      // 段落之间留一行空白（空串表示段落分隔）。
      if (line.length === 0) {
        y += INFO_BODY_LINE_HEIGHT;
        continue;
      }
      ctx.fillText(line, bodyX, y);
      y += INFO_BODY_LINE_HEIGHT;
      drawn += 1;
    }

    const action = {
      x: Math.round((this.layout.width - INFO_ACTION_WIDTH) / 2),
      y: INFO_PANEL.y + INFO_ACTION_TOP_OFFSET,
      width: INFO_ACTION_WIDTH,
      height: INFO_ACTION_HEIGHT,
    };
    this.drawActionButton(ctx, action.x, action.y, action.width, action.height, '关闭', true, 'info.action.0');
    // 关闭按钮与命中区同源（`infoCloseRect()`），保证「画的」和「点的」一致。
    const close = infoCloseRect();
    this.drawCloseButton(ctx, close.x, close.y, 'info.close');
  }

  /**
   * 长文本弹窗的正文折行结果（脏值缓存）。
   *
   * 段落数组不变时直接复用上次的折行结果，运行期零分配。
   */
  private infoLines(
    ctx: CanvasRenderingContext2D,
    info: CanvasInfoModel,
    maxWidth: number,
  ): readonly string[] {
    if (this.infoSource === info.paragraphs && this.infoWidth === maxWidth) {
      return this.infoWrapped;
    }
    this.infoSource = info.paragraphs;
    this.infoWidth = maxWidth;
    const out: string[] = [];
    for (let p = 0; p < info.paragraphs.length; p += 1) {
      if (p > 0) out.push(''); // 段落分隔（空行）
      const paragraph = info.paragraphs[p] ?? '';
      let line = '';
      for (let i = 0; i < paragraph.length; i += 1) {
        const ch = paragraph[i]!;
        const candidate = line + ch;
        if (line.length > 0 && ctx.measureText(candidate).width > maxWidth) {
          out.push(line);
          line = ch;
        } else {
          line = candidate;
        }
      }
      if (line.length > 0) out.push(line);
    }
    this.infoWrapped = out;
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* 标题页                                                            */
  /* ---------------------------------------------------------------- */

  private drawTitle(ctx: CanvasRenderingContext2D, title: CanvasTitleModel): void {
    const base = ctx.globalAlpha;
    const blend = this.titleBlend;
    const cx = this.layout.width / 2;

    // 左上角设置键
    const gear = titleSettingsRect(this.layout);
    const gearPress = this.pressAmount('title.settings');
    ctx.globalAlpha = base * blend * (1 - 0.25 * gearPress);
    const gy = gear.y + Math.round(gearPress * 2);
    this.paintPlate(ctx, 'titleGear', { x: gear.x, y: gy, width: gear.width, height: gear.height }, COLOR_GLASS_DARK);
    this.paintSprite(ctx, 'iconGear', gear.x + 19, gy + 19, 18, 18);

    // 0 品牌徽标
    const a0 = this.titleRiseAlpha(0, blend);
    if (a0 > 0) {
      ctx.globalAlpha = base * a0;
      const dy = this.titleRiseOffset(0);
      this.paintSprite(ctx, 'titleBadge', TITLE_BADGE_RECT.x, TITLE_BADGE_RECT.y + dy, TITLE_BADGE_RECT.width, TITLE_BADGE_RECT.height);
    }

    // 1 主标题（持续轻微悬浮 + 背后呼吸辉光）
    const a1 = this.titleRiseAlpha(1, blend);
    if (a1 > 0) {
      const float = Math.sin(this.clock * 1.5) * 4;
      const dy = this.titleRiseOffset(1) + float;
      ctx.globalAlpha = base * a1 * (0.55 + 0.25 * Math.sin(this.clock * 1.8));
      this.paintSprite(ctx, 'titleGlow', cx - 300, TITLE_LOGO_RECT.y - 50 + dy, 600, 240);
      ctx.globalAlpha = base * a1;
      this.paintSprite(ctx, 'titleLogo', TITLE_LOGO_RECT.x, TITLE_LOGO_RECT.y + dy, TITLE_LOGO_RECT.width, TITLE_LOGO_RECT.height);
    }

    // 2 副标题
    const a2 = this.titleRiseAlpha(2, blend);
    if (a2 > 0) {
      ctx.globalAlpha = base * a2;
      ctx.fillStyle = 'rgba(186, 230, 253, 0.92)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '22px sans-serif';
      ctx.fillText('一球裂变 · 碎尽星河', cx, TITLE_SUBTITLE_Y + this.titleRiseOffset(2));
    }

    // 3 主按钮「开始游戏」
    const a3 = this.titleRiseAlpha(3, blend);
    if (a3 > 0) {
      const start = TITLE_START_BUTTON;
      const press = this.pressAmount('title.start');
      const dy = this.titleRiseOffset(3) + Math.round(press * 4);
      ctx.globalAlpha = base * a3 * (0.35 + 0.2 * Math.sin(this.clock * 2.4));
      this.paintSprite(ctx, 'titleGlow', start.x - 30, start.y - 24 + dy, start.width + 60, start.height + 48);
      ctx.globalAlpha = base * a3 * (1 - 0.2 * press);
      this.paintPlate(ctx, 'titleStart', { x: start.x, y: start.y + dy, width: start.width, height: start.height }, COLOR_ACCENT);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 38px sans-serif';
      ctx.fillText('开始游戏', cx, start.y + 44 + dy);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
      ctx.font = '17px sans-serif';
      ctx.fillText(title.startSubLabel, cx, start.y + 84 + dy);
    }

    // 4 次按钮：选择关卡 / 皮肤商店
    const a4 = this.titleRiseAlpha(4, blend);
    if (a4 > 0) {
      const dy = this.titleRiseOffset(4);
      for (let i = 0; i < 2; i += 1) {
        const rect = titleSecondaryRect(i);
        const id = i === 0 ? 'title.levels' : 'title.shop';
        const press = this.pressAmount(id);
        const y = rect.y + dy + Math.round(press * 3);
        ctx.globalAlpha = base * a4 * (1 - 0.22 * press);
        this.paintPlate(ctx, 'titleSecondary', { x: rect.x, y, width: rect.width, height: rect.height }, COLOR_GLASS_DARK);
        this.paintSprite(ctx, i === 0 ? 'iconGrid' : 'iconShop', rect.x + 46, y + 27, 22, 22);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = COLOR_TEXT;
        ctx.font = 'bold 22px sans-serif';
        ctx.fillText(i === 0 ? '选择关卡' : '皮肤商店', rect.x + 80, y + rect.height / 2 + 1);
      }
    }

    // 5 统计条：星级 / 金币
    const a5 = this.titleRiseAlpha(5, blend);
    if (a5 > 0) {
      const stats = TITLE_STATS_RECT;
      const dy = this.titleRiseOffset(5);
      ctx.globalAlpha = base * a5;
      this.paintPlate(ctx, 'titleStats', { x: stats.x, y: stats.y + dy, width: stats.width, height: stats.height }, COLOR_GLASS);
      const cy = stats.y + stats.height / 2 + dy;
      this.paintSprite(ctx, 'starOn', stats.x + 46, cy - 16, 32, 32);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLOR_GOLD;
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(this.starsText, stats.x + 86, cy + 1);
      this.paintSprite(ctx, 'iconCoin', stats.x + 242, cy - 14, 28, 28);
      ctx.fillText(this.coinsText, stats.x + 278, cy + 1);
    }

    ctx.globalAlpha = base;
  }

  /** 标题页第 `k` 个元素的入场透明度（错峰淡入 × 整体淡出）。 */
  private titleRiseAlpha(k: number, blend: number): number {
    return blend * clamp01((this.titleElapsed - k * TITLE_STAGGER_SEC) / TITLE_RISE_SEC);
  }

  /** 标题页第 `k` 个元素的入场位移（先快后慢，从下方 26px 升起）。 */
  private titleRiseOffset(k: number): number {
    const p = clamp01((this.titleElapsed - k * TITLE_STAGGER_SEC) / TITLE_RISE_SEC);
    return (1 - ease(EASE_OUT_CUBIC, p)) * 26;
  }

  /** 弹窗正文按行拆分（脏值缓存，弹窗打开期间每帧零分配）。 */
  private bodyLines(body: string): readonly string[] {
    if (body !== this.lastModalBody) {
      this.lastModalBody = body;
      this.modalLines = body.split('\n');
    }
    return this.modalLines;
  }

  /* ---------------------------------------------------------------- */
  /* 贴图绘制（预烘焙优先，缺失时纯 fillRect 切角降级）                 */
  /* ---------------------------------------------------------------- */

  /** 画一块预烘焙底板；缺失贴图时用「切角立体」fillRect 降级。 */
  private paintPlate(ctx: CanvasRenderingContext2D, key: string, rect: HudRect, fallback: string): void {
    const sprite = this.plates.get(key);
    if (sprite) {
      ctx.drawImage(sprite as unknown as CanvasImageSource, rect.x, rect.y, rect.width, rect.height);
      return;
    }
    this.fillChamfer(ctx, rect.x, rect.y, rect.width, rect.height, fallback);
  }

  /** 画一枚预烘焙图标；缺失贴图时用 fillRect 像素块降级。 */
  private paintSprite(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, w: number, h: number): void {
    const sprite = this.plates.get(key);
    if (sprite) {
      ctx.drawImage(sprite as unknown as CanvasImageSource, x, y, w, h);
      return;
    }
    ctx.fillStyle = COLOR_TEXT;
    ctx.fillRect(x + w * 0.25, y + h * 0.25, w * 0.5, h * 0.5);
  }

  /** 切角立体底板（纯 fillRect，零路径 / 零渐变）。 */
  private fillChamfer(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
  ): void {
    const c = Math.min(4, Math.round(Math.min(w, h) * 0.12));
    // 底部厚底（立体挤出）
    ctx.fillStyle = 'rgba(3, 6, 18, 0.55)';
    ctx.fillRect(x + c, y + 3, w - c * 2, h - 3);
    ctx.fillStyle = color;
    ctx.fillRect(x + c, y, w - c * 2, h);
    ctx.fillRect(x, y + c, w, h - c * 2);
    // 顶部玻璃高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(x + c, y, w - c * 2, Math.max(1, Math.round(h * 0.12)));
  }

  /* ---------------------------------------------------------------- */
  /* 预烘焙（仅构造期执行，允许渐变与路径）                            */
  /* ---------------------------------------------------------------- */

  private bakeAll(factory?: (width: number, height: number) => AnyCanvas | null): void {
    if (!factory) return;
    const bar = this.topBar;
    const bake = (key: string, w: number, h: number, draw: (ctx: SkinDrawContext, w: number, h: number) => void): void => {
      const sprite = this.bakePlate(factory, w, h, draw);
      if (sprite) this.plates.set(key, sprite);
    };

    // —— 顶部胶囊条 ——
    bake('topInfo', Math.max(1, bar.info.width), HUD_ACTION_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 14, 'rgba(18, 30, 68, 0.78)', 'rgba(124, 162, 255, 0.55)');
    });
    bake('topCoin', Math.max(1, bar.coin.width), HUD_ACTION_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 14, 'rgba(30, 24, 12, 0.78)', 'rgba(244, 183, 64, 0.6)');
    });
    bake('btnIcon', Math.max(1, bar.pause.width), HUD_ACTION_ROW_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 12, '#1b2a5c', '#0c1638', 'rgba(150,190,255,0.55)');
    });

    // —— 底部控制台 ——
    bake('dropBadgeReward', DROP_BADGE_WIDTH, DROP_BADGE_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(12, 40, 32, 0.92)', 'rgba(74, 222, 128, 0.65)');
    });
    bake('dropBadgePenalty', DROP_BADGE_WIDTH, DROP_BADGE_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(48, 14, 24, 0.92)', 'rgba(251, 113, 133, 0.65)');
    });
    bake('dropBadgeOverflow', DROP_BADGE_OVERFLOW_WIDTH, DROP_BADGE_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(14, 22, 52, 0.92)', 'rgba(124, 162, 255, 0.45)');
    });

    // —— 图标 ——
    bake('iconPause', 16, 16, drawPauseIcon);
    bake('iconShop', 18, 18, drawShopIcon);
    bake('iconCoin', 20, 20, drawCoinIcon);
    bake('iconClose', 20, 20, drawCloseIcon);
    bake('iconCheck', 16, 16, drawCheckIcon);
    bake('iconLock', 16, 16, drawLockIcon);
    bake('iconArrowUp', 18, 18, drawArrowUpIcon);
    for (let i = 0; i < 6; i += 1) {
      bake(`rogueGlyph:${i}`, 36, 36, (ctx, w, h) => drawRogueGlyph(ctx, w, h, i));
    }

    // —— 弹窗面板与按钮 ——
    bake('modalPanel', MODAL_PANEL.width, MODAL_PANEL.height, (ctx, w, h) => {
      glassPanel(ctx, w, h, 26);
    });
    bake('shopPanel', SHOP_PANEL.width, SHOP_PANEL.height, (ctx, w, h) => {
      glassPanel(ctx, w, h, 26);
    });
    bake('roguePanel', ROGUE_PANEL.width, ROGUE_PANEL.height, (ctx, w, h) => {
      glassPanel(ctx, w, h, 26, 'rgba(255, 214, 102, 0.55)');
    });
    bake('levelPanel', LEVEL_PANEL.width, LEVEL_PANEL.height, (ctx, w, h) => {
      glassPanel(ctx, w, h, 26);
    });
    bake('btnPrimary', MODAL_ACTION_WIDTH, MODAL_ACTION_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 18, '#34d3c0', '#12796e', 'rgba(204, 251, 241, 0.9)');
    });
    bake('btnSecondary', MODAL_ACTION_WIDTH, MODAL_ACTION_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 18, '#22346e', '#0c1638', 'rgba(150,190,255,0.5)');
    });
    bake('btnClose', 56, 48, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 14, '#2a2f55', '#0c1030', 'rgba(150,190,255,0.45)');
    });
    bake('shopRow', SHOP_PANEL.width - 32, SHOP_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 18, 'rgba(20, 30, 66, 0.9)', 'rgba(124, 162, 255, 0.35)');
    });
    bake('rogueCard', ROGUE_CARD_WIDTH, ROGUE_CARD_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 18, 'rgba(20, 30, 66, 0.94)', 'rgba(125, 211, 252, 0.5)');
    });
    bake('levelInfo', LEVEL_PANEL.width - 48, LEVEL_INFO_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 16, 'rgba(20, 30, 66, 0.94)', 'rgba(124, 162, 255, 0.45)');
    });
    bake('levelTabActive', LEVEL_TAB_WIDTH, LEVEL_TAB_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 16, '#34d3c0', '#12796e', 'rgba(204, 251, 241, 0.9)');
    });
    bake('levelTabIdle', LEVEL_TAB_WIDTH, LEVEL_TAB_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 16, '#22346e', '#0c1638', 'rgba(150,190,255,0.45)');
    });
    bake('levelTileIdle', LEVEL_TILE_WIDTH, LEVEL_TILE_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(24, 36, 78, 0.92)', 'rgba(124, 162, 255, 0.4)');
    });
    bake('levelTileCurrent', LEVEL_TILE_WIDTH, LEVEL_TILE_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(18, 66, 78, 0.95)', 'rgba(78, 205, 196, 0.95)');
    });
    bake('levelTileLocked', LEVEL_TILE_WIDTH, LEVEL_TILE_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(12, 16, 34, 0.9)', 'rgba(124, 162, 255, 0.18)');
    });
    bake('aimHint', 340, 44, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 20, 'rgba(10, 18, 46, 0.62)', 'rgba(124, 162, 255, 0.7)');
    });
    bake('tutorialHint', TUTORIAL_HINT_WIDTH, TUTORIAL_HINT_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 20, 'rgba(10, 18, 46, 0.78)', 'rgba(78, 205, 196, 0.75)');
    });

    // —— 标题页 ——
    bake('titleBadge', TITLE_BADGE_RECT.width, TITLE_BADGE_RECT.height, drawTitleBadge);
    bake('titleLogo', TITLE_LOGO_RECT.width, TITLE_LOGO_RECT.height, drawTitleLogo);
    bake('titleGlow', 600, 240, drawTitleGlow);
    bake('titleStart', TITLE_START_BUTTON.width, TITLE_START_BUTTON.height, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 30, '#3fe0cc', '#0f7a6e', 'rgba(204, 251, 241, 0.95)');
    });
    bake('titleSecondary', TITLE_SECONDARY_WIDTH, TITLE_SECONDARY_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 20, '#22346e', '#0c1638', 'rgba(150,190,255,0.5)');
    });
    bake('titleGear', TITLE_SETTINGS_SIZE, TITLE_SETTINGS_SIZE, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 16, '#22346e', '#0c1638', 'rgba(150,190,255,0.5)');
    });
    bake('titleStats', TITLE_STATS_RECT.width, TITLE_STATS_RECT.height, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 20, 'rgba(18, 30, 68, 0.78)', 'rgba(244, 183, 64, 0.5)');
    });

    // —— 设置面板 ——
    bake('settingsPanel', SETTINGS_PANEL.width, SETTINGS_PANEL.height, (ctx, w, h) => {
      glassPanel(ctx, w, h, 26);
    });
    bake('settingsRow', SETTINGS_PANEL.width - 32, SETTINGS_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 18, 'rgba(20, 30, 66, 0.94)', 'rgba(124, 162, 255, 0.4)');
    });
    bake('settingsLinkRow', SETTINGS_PANEL.width - 32, SETTINGS_LINK_ROW_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 16, 'rgba(18, 28, 60, 0.95)', 'rgba(78, 205, 196, 0.45)');
    });
    bake('infoPanel', INFO_PANEL.width, INFO_PANEL.height, (ctx, w, h) => {
      glassPanel(ctx, w, h, 26);
    });
    bake('toggleOn', SETTINGS_TOGGLE_WIDTH, SETTINGS_TOGGLE_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 22, '#3fe0cc', '#12796e', 'rgba(204, 251, 241, 0.9)');
    });
    bake('toggleOff', SETTINGS_TOGGLE_WIDTH, SETTINGS_TOGGLE_HEIGHT, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 22, '#33457f', '#151d44', 'rgba(150,190,255,0.4)');
    });
    bake('iconSfx', 28, 28, (ctx, w, h) => drawSpeakerIcon(ctx, w, h, false));
    bake('iconMusic', 28, 28, drawMusicIcon);
    bake('iconHaptic', 28, 28, drawHapticIcon);

    // —— 星级 / 机制徽章 ——
    bake('starOn', 64, 64, (ctx, w, h) => drawStar(ctx, w, h, true));
    bake('starOff', 64, 64, (ctx, w, h) => drawStar(ctx, w, h, false));
    bake('starOnSmall', 12, 12, (ctx, w, h) => drawStar(ctx, w, h, true));
    bake('starOffSmall', 12, 12, (ctx, w, h) => drawStar(ctx, w, h, false));
    bake('mechPill', MECHANIC_PILL_WIDTH, MECHANIC_PILL_HEIGHT, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 8, 'rgba(14, 22, 52, 0.92)', 'rgba(124, 162, 255, 0.5)');
    });
    bake('iconLaser', 12, 12, drawLaserIcon);
    bake('iconNet', 12, 12, drawNetIcon);
    bake('iconRegen', 12, 12, drawRegenIcon);
    bake('dropIconReward', 14, 14, drawDropRewardIcon);
    bake('dropIconPenalty', 14, 14, drawDropPenaltyIcon);
    bake('badgeLaser', 14, 14, drawLaserIcon);
    bake('badgeNet', 14, 14, drawNetIcon);
    bake('badgeRegen', 14, 14, drawRegenIcon);
    bake('badgeBoss', 14, 14, drawCrownIcon);
    bake('badgeRogue', 14, 14, drawCardsIcon);
    bake('iconGear', 18, 18, drawGearIcon);
    bake('iconGrid', 22, 22, drawGridIcon);

    // —— 皮肤缩略预览 ——
    for (const id of PADDLE_SKIN_IDS) {
      bake(`skin:${id}`, 116, 18, (ctx, w, h) => {
        this.skins.get(id).draw(ctx, w, h);
      });
    }
  }

  /** 烘焙一块贴图（2x 超采样）；宿主不支持离屏画布时返回 null。 */
  private bakePlate(
    factory: (width: number, height: number) => AnyCanvas | null,
    w: number,
    h: number,
    draw: (ctx: SkinDrawContext, w: number, h: number) => void,
  ): AnyCanvas | null {
    const canvas = factory(Math.max(1, Math.ceil(w * SPRITE_SCALE)), Math.max(1, Math.ceil(h * SPRITE_SCALE)));
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(SPRITE_SCALE, 0, 0, SPRITE_SCALE, 0, 0);
    draw(ctx as unknown as SkinDrawContext, w, h);
    return canvas;
  }
}

/* -------------------------------------------------------------------- */
/* 预烘焙绘制工具（仅离屏画布调用，允许渐变与路径）                        */
/* -------------------------------------------------------------------- */

function glassCapsule(
  ctx: SkinDrawContext,
  w: number,
  h: number,
  radius: number,
  fill: string,
  edge: string,
): void {
  roundedRectPath(ctx, 0.5, 0.5, w - 1, h - 1, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  // 顶光：上半部一层柔光
  const light = ctx.createLinearGradient(0, 0, 0, h);
  light.addColorStop(0, 'rgba(255,255,255,0.22)');
  light.addColorStop(0.45, 'rgba(255,255,255,0.04)');
  light.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = light;
  roundedRectPath(ctx, 1, 1, w - 2, h - 2, Math.max(1, radius - 1));
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  roundedRectPath(ctx, 0.75, 0.75, w - 1.5, h - 1.5, radius);
  ctx.stroke();
}

/** 圆角玻璃拟态大面板：深色玻璃 + 顶光边框 + 顶部光带。 */
function glassPanel(
  ctx: SkinDrawContext,
  w: number,
  h: number,
  radius: number,
  edge = 'rgba(150, 190, 255, 0.55)',
): void {
  const body = ctx.createLinearGradient(0, 0, 0, h);
  body.addColorStop(0, 'rgba(24, 36, 84, 0.97)');
  body.addColorStop(1, 'rgba(9, 13, 34, 0.98)');
  roundedRectPath(ctx, 0.5, 0.5, w - 1, h - 1, radius);
  ctx.fillStyle = body;
  ctx.fill();

  // 顶部高光带
  const sheen = ctx.createLinearGradient(0, 0, 0, h * 0.3);
  sheen.addColorStop(0, 'rgba(255,255,255,0.18)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  roundedRectPath(ctx, 1, 1, w - 2, h * 0.3, Math.max(1, radius - 1));
  ctx.fill();

  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.5;
  roundedRectPath(ctx, 1, 1, w - 2, h - 2, radius);
  ctx.stroke();
}

/** 圆角立体街机按键：底部厚底 + 主面渐变 + 顶部玻璃高光 + 亮边。 */
function arcadeKey(
  ctx: SkinDrawContext,
  w: number,
  h: number,
  radius: number,
  topColor: string,
  baseColor: string,
  edge: string,
): void {
  const thick = Math.max(3, Math.round(h * 0.07));
  // 底部立体厚底
  roundedRectPath(ctx, 0, thick, w, h - thick, radius);
  ctx.fillStyle = baseColor;
  ctx.fill();
  // 主面
  const face = ctx.createLinearGradient(0, 0, 0, h - thick);
  face.addColorStop(0, topColor);
  face.addColorStop(1, baseColor);
  ctx.fillStyle = face;
  roundedRectPath(ctx, 0, 0, w, h - thick, radius);
  ctx.fill();
  // 顶部玻璃高光
  const gloss = ctx.createLinearGradient(0, 0, 0, (h - thick) * 0.5);
  gloss.addColorStop(0, 'rgba(255,255,255,0.42)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gloss;
  roundedRectPath(ctx, 3, 2, w - 6, (h - thick) * 0.5, Math.max(1, radius - 3));
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.4;
  roundedRectPath(ctx, 0.75, 0.75, w - 1.5, h - thick - 1.5, radius);
  ctx.stroke();
}

function drawPauseIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#f2f6ff';
  roundedRectPath(ctx, w * 0.18, h * 0.12, w * 0.24, h * 0.76, 2);
  ctx.fill();
  roundedRectPath(ctx, w * 0.58, h * 0.12, w * 0.24, h * 0.76, 2);
  ctx.fill();
}

/**
 * 皮肤商店图标：挡板 + 小球。
 *
 * 不用「手提袋」造型 —— 18px 下提手 + 袋身会被读成挂锁，
 * 而商店卖的就是挡板皮肤，挡板 + 小球一眼可辨。
 */
function drawShopIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#ffd75e';
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.27, w * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f2f6ff';
  roundedRectPath(ctx, w * 0.06, h * 0.55, w * 0.88, h * 0.32, h * 0.16);
  ctx.fill();
  ctx.fillStyle = '#2f6fed';
  ctx.fillRect(w * 0.25, h * 0.67, w * 0.5, h * 0.08);
}

function drawCoinIcon(ctx: SkinDrawContext, w: number, h: number): void {
  const g = ctx.createRadialGradient(w * 0.35, h * 0.3, 1, w / 2, h / 2, w / 2);
  g.addColorStop(0, '#fff3c4');
  g.addColorStop(0.55, '#f4b740');
  g.addColorStop(1, '#b9741a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, w / 2 - 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 66, 8, 0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, w / 2 - 3.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(120, 66, 8, 0.9)';
  ctx.fillRect(w / 2 - 1, h * 0.3, 2, h * 0.4);
}

/** 喇叭图标（有声：喇叭 + 两道音波；静音：喇叭 + 斜杠）。 */
function drawSpeakerIcon(ctx: SkinDrawContext, w: number, h: number, muted: boolean): void {
  ctx.fillStyle = '#f2f6ff';
  ctx.beginPath();
  ctx.moveTo(w * 0.12, h * 0.38);
  ctx.lineTo(w * 0.32, h * 0.38);
  ctx.lineTo(w * 0.55, h * 0.18);
  ctx.lineTo(w * 0.55, h * 0.82);
  ctx.lineTo(w * 0.32, h * 0.62);
  ctx.lineTo(w * 0.12, h * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = muted ? '#ff6b6b' : '#f2f6ff';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  if (muted) {
    ctx.beginPath();
    ctx.moveTo(w * 0.66, h * 0.34);
    ctx.lineTo(w * 0.9, h * 0.66);
    ctx.moveTo(w * 0.9, h * 0.34);
    ctx.lineTo(w * 0.66, h * 0.66);
    ctx.stroke();
    return;
  }
  ctx.beginPath();
  ctx.arc(w * 0.55, h * 0.5, w * 0.16, -0.8, 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.55, h * 0.5, w * 0.32, -0.8, 0.8);
  ctx.stroke();
}

function drawCloseIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.strokeStyle = '#f2f6ff';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.22, h * 0.22);
  ctx.lineTo(w * 0.78, h * 0.78);
  ctx.moveTo(w * 0.78, h * 0.22);
  ctx.lineTo(w * 0.22, h * 0.78);
  ctx.stroke();
}

function drawCheckIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.strokeStyle = '#4ecdc4';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.16, h * 0.52);
  ctx.lineTo(w * 0.42, h * 0.76);
  ctx.lineTo(w * 0.84, h * 0.24);
  ctx.stroke();
}

function drawLockIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.strokeStyle = '#9fb2d8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.38, w * 0.22, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = '#9fb2d8';
  roundedRectPath(ctx, w * 0.18, h * 0.42, w * 0.64, h * 0.46, 2);
  ctx.fill();
}

function drawArrowUpIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = 'rgba(124, 162, 255, 0.95)';
  ctx.beginPath();
  ctx.moveTo(w / 2, h * 0.08);
  ctx.lineTo(w * 0.9, h * 0.62);
  ctx.lineTo(w * 0.64, h * 0.62);
  ctx.lineTo(w * 0.64, h * 0.94);
  ctx.lineTo(w * 0.36, h * 0.94);
  ctx.lineTo(w * 0.36, h * 0.62);
  ctx.lineTo(w * 0.1, h * 0.62);
  ctx.closePath();
  ctx.fill();
}

/** 奖励效果徽章图标：上箭头（增益）。 */
function drawDropRewardIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#4ade80';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.06);
  ctx.lineTo(w * 0.92, h * 0.52);
  ctx.lineTo(w * 0.66, h * 0.52);
  ctx.lineTo(w * 0.66, h * 0.94);
  ctx.lineTo(w * 0.34, h * 0.94);
  ctx.lineTo(w * 0.34, h * 0.52);
  ctx.lineTo(w * 0.08, h * 0.52);
  ctx.closePath();
  ctx.fill();
}

/** 惩罚效果徽章图标：感叹号三角（减益）。 */
function drawDropPenaltyIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#fb7185';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.06);
  ctx.lineTo(w * 0.96, h * 0.9);
  ctx.lineTo(w * 0.04, h * 0.9);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(48, 14, 24, 0.95)';
  ctx.fillRect(w * 0.44, h * 0.34, w * 0.12, h * 0.32);
  ctx.fillRect(w * 0.44, h * 0.72, w * 0.12, h * 0.12);
}

/** 词条卡片徽章图标（6 种，纯矢量）。 */
function drawRogueGlyph(ctx: SkinDrawContext, w: number, h: number, kind: number): void {
  ctx.strokeStyle = '#08102e';
  ctx.fillStyle = '#08102e';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const cx = w / 2;
  const cy = h / 2;
  if (kind === 0) {
    // 穿透：箭头穿墙
    ctx.beginPath();
    ctx.moveTo(w * 0.14, cy);
    ctx.lineTo(w * 0.86, cy);
    ctx.moveTo(w * 0.62, h * 0.28);
    ctx.lineTo(w * 0.86, cy);
    ctx.lineTo(w * 0.62, h * 0.72);
    ctx.stroke();
    return;
  }
  if (kind === 1) {
    // 弹速：双 V 速度线
    for (let i = 0; i < 2; i += 1) {
      const x = w * (0.28 + i * 0.24);
      ctx.beginPath();
      ctx.moveTo(x, h * 0.24);
      ctx.lineTo(x + w * 0.2, cy);
      ctx.lineTo(x, h * 0.76);
      ctx.stroke();
    }
    return;
  }
  if (kind === 2) {
    // 挡板：胶囊条 + 双向箭头
    roundedRectPath(ctx, w * 0.14, h * 0.56, w * 0.72, h * 0.18, 4);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w * 0.2, h * 0.32);
    ctx.lineTo(w * 0.8, h * 0.32);
    ctx.moveTo(w * 0.32, h * 0.2);
    ctx.lineTo(w * 0.2, h * 0.32);
    ctx.lineTo(w * 0.32, h * 0.44);
    ctx.moveTo(w * 0.68, h * 0.2);
    ctx.lineTo(w * 0.8, h * 0.32);
    ctx.lineTo(w * 0.68, h * 0.44);
    ctx.stroke();
    return;
  }
  if (kind === 3) {
    // 充能：闪电
    ctx.beginPath();
    ctx.moveTo(w * 0.56, h * 0.12);
    ctx.lineTo(w * 0.28, h * 0.54);
    ctx.lineTo(w * 0.48, h * 0.54);
    ctx.lineTo(w * 0.42, h * 0.88);
    ctx.lineTo(w * 0.72, h * 0.44);
    ctx.lineTo(w * 0.52, h * 0.44);
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (kind === 4) {
    // 爆破：八角星
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI / 4) * i;
      const r = i % 2 === 0 ? w * 0.42 : w * 0.18;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    return;
  }
  // 连发：三颗小球
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(cx + (i - 1) * w * 0.26, cy, w * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* -------------------------------------------------------------------- */
/* 标题页 / 设置 / 星级 / 机制徽章的预烘焙绘制                             */
/* -------------------------------------------------------------------- */

/** 品牌小徽标：BRICK FISSION（字母间距用空格拉开，兼容旧版 Canvas）。 */
function drawTitleBadge(ctx: SkinDrawContext, w: number, h: number): void {
  glassCapsule(ctx, w, h, 18, 'rgba(10, 22, 54, 0.85)', 'rgba(56, 189, 248, 0.8)');
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('B R I C K   F I S S I O N', w / 2, h / 2 + 1);
}

/** 主标题「碎砖大裂变」：外发光 + 深色描边 + 纵向渐变填充 + 顶部高光 + 裂变能量线。 */
function drawTitleLogo(ctx: SkinDrawContext, w: number, h: number): void {
  const text = '碎砖大裂变';
  const cx = w / 2;
  const cy = h * 0.46;
  ctx.font = '900 96px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  // 外发光 + 深色描边底
  ctx.shadowColor = 'rgba(56, 189, 248, 0.9)';
  ctx.shadowBlur = 26;
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#0a1640';
  ctx.strokeText(text, cx, cy);
  ctx.shadowBlur = 0;

  // 渐变填充
  const fill = ctx.createLinearGradient(0, cy - 48, 0, cy + 48);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.5, '#e0f2fe');
  fill.addColorStop(1, '#38bdf8');
  ctx.fillStyle = fill;
  ctx.fillText(text, cx, cy);

  // 顶部高光带（只裁出上半截再叠一层白）
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, cy - 50, w, 26);
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.fillText(text, cx, cy);
  ctx.restore();

  // 裂变能量线 + 中心菱形节点
  const lineY = h - 16;
  const line = ctx.createLinearGradient(w * 0.08, 0, w * 0.92, 0);
  line.addColorStop(0, 'rgba(56, 189, 248, 0)');
  line.addColorStop(0.5, 'rgba(125, 211, 252, 0.95)');
  line.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = line;
  ctx.fillRect(w * 0.08, lineY, w * 0.84, 2);
  ctx.fillStyle = '#f4b740';
  ctx.beginPath();
  ctx.moveTo(cx, lineY - 6);
  ctx.lineTo(cx + 7, lineY + 1);
  ctx.lineTo(cx, lineY + 8);
  ctx.lineTo(cx - 7, lineY + 1);
  ctx.closePath();
  ctx.fill();
}

/** 柔光晕（主标题背后 / 主按钮呼吸光晕共用）。 */
function drawTitleGlow(ctx: SkinDrawContext, w: number, h: number): void {
  const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.min(w, h) / 2);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
  glow.addColorStop(0.5, 'rgba(56, 189, 248, 0.18)');
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
}

/** 五角星（达成：金色渐变 + 描边；未达成：暗玻璃）。 */
function drawStar(ctx: SkinDrawContext, w: number, h: number, on: boolean): void {
  const cx = w / 2;
  const cy = h * 0.53;
  const outer = w * 0.48;
  const inner = outer * 0.45;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (Math.PI / 5) * i;
    const radius = i % 2 === 0 ? outer : inner;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, w * 0.04);
  if (on) {
    const fill = ctx.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, '#fff7d6');
    fill.addColorStop(0.55, '#f4b740');
    fill.addColorStop(1, '#d97706');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 66, 8, 0.9)';
    ctx.stroke();
    return;
  }
  ctx.fillStyle = 'rgba(20, 30, 66, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(124, 162, 255, 0.35)';
  ctx.stroke();
}

/** 激光：闪电。 */
function drawLaserIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#fb923c';
  ctx.beginPath();
  ctx.moveTo(w * 0.58, h * 0.04);
  ctx.lineTo(w * 0.2, h * 0.56);
  ctx.lineTo(w * 0.46, h * 0.56);
  ctx.lineTo(w * 0.38, h * 0.96);
  ctx.lineTo(w * 0.82, h * 0.4);
  ctx.lineTo(w * 0.54, h * 0.4);
  ctx.closePath();
  ctx.fill();
}

/** 护网：上弧线 + 被托住的小球。 */
function drawNetIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = Math.max(1.4, w * 0.12);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.08, h * 0.5);
  ctx.quadraticCurveTo(w * 0.5, h * 1.02, w * 0.92, h * 0.5);
  ctx.stroke();
  ctx.fillStyle = '#f2f6ff';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.36, w * 0.18, 0, Math.PI * 2);
  ctx.fill();
}

/** 再生：环形回血箭头。 */
function drawRegenIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = Math.max(1.4, w * 0.13);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, w * 0.32, -Math.PI * 0.15, Math.PI * 1.25);
  ctx.stroke();
  ctx.fillStyle = '#4ade80';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.02);
  ctx.lineTo(w * 0.92, h * 0.26);
  ctx.lineTo(w * 0.56, h * 0.42);
  ctx.closePath();
  ctx.fill();
}

/** Boss：皇冠。 */
function drawCrownIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#f0abfc';
  ctx.beginPath();
  ctx.moveTo(w * 0.08, h * 0.82);
  ctx.lineTo(w * 0.08, h * 0.3);
  ctx.lineTo(w * 0.3, h * 0.56);
  ctx.lineTo(w * 0.5, h * 0.14);
  ctx.lineTo(w * 0.7, h * 0.56);
  ctx.lineTo(w * 0.92, h * 0.3);
  ctx.lineTo(w * 0.92, h * 0.82);
  ctx.closePath();
  ctx.fill();
}

/** 肉鸽：三张叠放的卡牌。 */
function drawCardsIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#a78bfa';
  roundedRectPath(ctx, w * 0.06, h * 0.3, w * 0.44, h * 0.6, 2);
  ctx.fill();
  ctx.fillStyle = '#c4b5fd';
  roundedRectPath(ctx, w * 0.5, h * 0.1, w * 0.44, h * 0.6, 2);
  ctx.fill();
}

/** 设置：齿轮。 */
function drawGearIcon(ctx: SkinDrawContext, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  ctx.fillStyle = '#f2f6ff';
  for (let i = 0; i < 8; i += 1) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((Math.PI / 4) * i);
    ctx.fillRect(-w * 0.07, -h * 0.48, w * 0.14, h * 0.2);
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1b2a5c';
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.13, 0, Math.PI * 2);
  ctx.fill();
}

/** 选关：2×2 圆角方格。 */
function drawGridIcon(ctx: SkinDrawContext, _w: number, h: number): void {
  ctx.fillStyle = '#f2f6ff';
  const size = h * 0.4;
  const gap = h * 0.2;
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      roundedRectPath(ctx, col * (size + gap), row * (size + gap), size, size, size * 0.25);
      ctx.fill();
    }
  }
}

/** 音乐：音符。 */
function drawMusicIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.fillStyle = '#7dd3fc';
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = Math.max(1.6, w * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.38, h * 0.72);
  ctx.lineTo(w * 0.38, h * 0.2);
  ctx.lineTo(w * 0.8, h * 0.12);
  ctx.lineTo(w * 0.8, h * 0.62);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.27, h * 0.74, w * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(w * 0.69, h * 0.64, w * 0.13, 0, Math.PI * 2);
  ctx.fill();
}

/** 震动：手机轮廓 + 两侧震动弧。 */
function drawHapticIcon(ctx: SkinDrawContext, w: number, h: number): void {
  ctx.strokeStyle = '#f4b740';
  ctx.lineWidth = Math.max(1.6, w * 0.07);
  ctx.lineCap = 'round';
  roundedRectPath(ctx, w * 0.34, h * 0.12, w * 0.32, h * 0.76, w * 0.08);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.3, h * 0.5, w * 0.16, Math.PI * 0.75, Math.PI * 1.25);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.7, h * 0.5, w * 0.16, -Math.PI * 0.25, Math.PI * 0.25);
  ctx.stroke();
}
