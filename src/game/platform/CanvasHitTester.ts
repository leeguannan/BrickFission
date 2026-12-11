/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏无 DOM 命中区检测（纯逻辑）
 *
 * 对应 `docs/04_WECHAT_ADAPTATION_AND_ROADMAP.md` §2「微信合规红线」与 Milestone 6 需求：
 *   - 微信端没有 DOM / CSS，所有 HUD 与弹窗按钮都是画在 Canvas 上的，
 *     因此必须有一份**纯逻辑**的命中区表，把「点到了 UI」和「在战场上拖动瞄准/控板」区分开；
 *   - 布局必须避开**右上角胶囊按钮**（微信原生按钮）与**底部 Banner 广告区**，
 *     否则会构成诱导点击违规；
 *   - 顶部 HUD **永不压挡砖区**：`hudBottomEdge(layout) <= ARENA_TOP - ARENA_CLEARANCE`
 *     是硬约束（单测与 `validate()` 都会检查）。
 *   - 局内掉落道具的「效果徽章行」是**纯展示**元素（不可点击、无命中区）：
 *     它只在「本关开启掉落」时于顶栏块内预留一行空间，因此整块 HUD 的下沿
 *     依旧停在砖阵上方。
 *
 * 设计约束：
 *   1. **零 DOM**：本模块不引用 window / document / navigator，可直接进微信小游戏包；
 *   2. **零运行期分配**：`buildHudRegions` 等函数只在「布局变化」时调用一次，
 *     每帧的命中测试只做数值比较，不产生临时对象；
 *   3. **单一真相源**：绘制层 `CanvasHudRenderer` 直接复用本模块导出的布局函数，
 *     保证「画的」和「点的」永远一致。
 */
import { ARENA_TOP, WORLD_WIDTH } from '../core/constants.js';
import { LEVEL_TAB_COUNT } from '../levels/chapters.js';

/* ------------------------------------------------------------------ */
/* 基础类型                                                            */
/* ------------------------------------------------------------------ */

/** 逻辑矩形（坐标单位 = 逻辑画布像素，720×1280）。 */
export interface HudRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 命中区类别。 */
export type HudRegionKind =
  | 'hud'
  | 'modal'
  | 'shop'
  | 'rogue'
  | 'level'
  | 'title'
  | 'settings'
  | 'info';

/** 带标识的命中区。 */
export interface HudHitRegion extends HudRect {
  /** 唯一标识，回调按此 id 分派。 */
  id: string;
  kind: HudRegionKind;
}

/** HUD 布局参数。 */
export interface HudLayout {
  /** 逻辑画布宽（默认 720）。 */
  width: number;
  /** 逻辑画布高（默认 1280）。 */
  height: number;
  /** 顶部安全区（微信胶囊避让区起始高度，逻辑像素）。 */
  safeAreaTop: number;
  /** 底部安全区（Home Indicator 避让，逻辑像素）。 */
  safeAreaBottom: number;
  /** 底部 Banner 广告位是否可见。 */
  bannerVisible: boolean;
  /**
   * 右上角胶囊按钮的真实矩形（**已映射到逻辑坐标**）。
   *
   * 为 null 时回退到 {@link CAPSULE_ZONE_WIDTH} / {@link CAPSULE_ZONE_HEIGHT} 的保守估计。
   */
  capsuleRect: HudRect | null;
  /**
   * 本关是否开启「局内掉落道具」。
   *
   * 开启时顶栏块里会多出一行**效果徽章行**（纯展示，不可点击），
   * 整块 HUD 的下沿依旧被夹在砖阵上方。
   */
  dropBadges: boolean;
}

/* ------------------------------------------------------------------ */
/* 布局常量（单一真相源，绘制层与命中层共用）                            */
/* ------------------------------------------------------------------ */

/**
 * 顶部紧凑胶囊条高度（单行：关卡徽标 + 金币 + 图标按钮）。
 *
 * 旧版是「标题行 + 按钮行」两行共 100+ px，直接压住砖阵顶部；
 * 现在压成 40px 的微玻璃圆角胶囊条。
 */
export const HUD_ACTION_ROW_HEIGHT = 40;
/** @deprecated 旧两行布局的标题行高度；新布局只有一行，保留导出仅为兼容既有引用。 */
export const HUD_TITLE_ROW_HEIGHT = 0;
/** 顶部左右留白。 */
export const HUD_HORIZONTAL_INSET = 16;
/** 胶囊条与下方能量轨之间的间距。 */
export const HUD_ROW_GAP = 5;
/** 顶栏允许的最小 y（长屏机型胶囊落在舞台上方时，顶栏贴舞台顶部）。 */
export const HUD_TOP_MIN = 8;
/** 顶栏下沿与砖阵顶边（`ARENA_TOP`）之间的最小留白 —— 第 1 排砖块上方永远干净。 */
export const ARENA_CLEARANCE = 10;
/** 顶栏右侧与微信胶囊左缘之间的最小间隙。 */
export const CAPSULE_SIDE_CLEARANCE = 10;

/** 微信右上角胶囊按钮的**保守估计**尺寸（实测约 87×32，这里留冗余）。 */
export const CAPSULE_ZONE_WIDTH = 96;
export const CAPSULE_ZONE_HEIGHT = 40;
export const CAPSULE_ZONE_TOP_INSET = 4;
export const CAPSULE_ZONE_RIGHT_INSET = 8;
/** 顶部按钮行与胶囊底边之间的最小间隙（逻辑像素）。 */
export const CAPSULE_CLEARANCE = 8;

/** 顶部图标按钮宽度与间距。 */
export const TOP_BUTTON_WIDTH = 48;
export const TOP_BUTTON_GAP = 6;
/** 顶部图标按钮数量（暂停 / 倍速 / 皮肤 / 设置）。 */
export const TOP_BUTTON_COUNT = 4;
/** 金币胶囊宽度。 */
export const COIN_CHIP_WIDTH = 92;

/** Fever 能量轨（未积攒时就是一条 6px 纤细荧光轨）与上方间距。 */
export const FEVER_BAR_HEIGHT = 6;
export const FEVER_BAR_GAP = 5;
/** Boss 血条高度与上方间距（Boss 关用它顶替 Fever 轨，绝不额外占用砖区上方空间）。 */
export const BOSS_BAR_HEIGHT = 12;
export const BOSS_BAR_GAP = 5;

/* 局内掉落道具：效果徽章行（纯展示，无命中区） */

/** 效果徽章行高度（图标 + 名称 + 层数 + 剩余时间进度条）。 */
export const DROP_BADGE_ROW_HEIGHT = 26;
/** 效果徽章行与上方顶栏 / 下方能量轨之间的间距。 */
export const DROP_BADGE_ROW_GAP = 4;
/** 单个效果徽章的宽度。 */
export const DROP_BADGE_WIDTH = 104;
/** 效果徽章之间的间距。 */
export const DROP_BADGE_GAP = 6;
/** 同时显示的徽章上限（超出的用「+N」汇总徽章收尾）。 */
export const DROP_BADGE_MAX = 5;
/** 「+N」汇总徽章的宽度。 */
export const DROP_BADGE_OVERFLOW_WIDTH = 44;

/** 通用弹窗面板。 */
export const MODAL_PANEL: HudRect = { x: 56, y: 340, width: 608, height: 560 };
export const MODAL_CLOSE_SIZE = { width: 56, height: 48 };
export const MODAL_ACTION_WIDTH = 428;
export const MODAL_ACTION_HEIGHT = 76;
export const MODAL_ACTION_GAP = 24;
export const MODAL_ACTION_TOP_OFFSET = 160;

/** 皮肤商店面板。 */
export const SHOP_PANEL: HudRect = { x: 56, y: 300, width: 608, height: 680 };
export const SHOP_CLOSE_SIZE = { width: 56, height: 48 };
export const SHOP_ROW_HEIGHT = 150;
export const SHOP_ROW_GAP = 20;
export const SHOP_ROW_TOP_OFFSET = 80;
export const SHOP_ACTION_WIDTH = 236;
export const SHOP_ACTION_HEIGHT = 64;

/* Milestone 7 / Step 3：三选一词条面板与 Boss 血条 */

/**
 * 三选一面板（模态覆盖战场）。
 *
 * 高度必须容得下 3 张卡片：`TOP_OFFSET + 3 × CARD_HEIGHT + 2 × CARD_GAP + 底部留白`
 * = 120 + 396 + 32 + 28 = 576（底边 896，仍远高于挡板与底部控制台）。
 */
export const ROGUE_PANEL: HudRect = { x: 56, y: 320, width: 608, height: 576 };
/** 单张词条卡片高度。 */
export const ROGUE_CARD_HEIGHT = 132;
/** 卡片之间的间距。 */
export const ROGUE_CARD_GAP = 16;
/** 面板标题下方的第一张卡片偏移。 */
export const ROGUE_CARD_TOP_OFFSET = 120;
/** 卡片宽度（相对面板左右各留 24px）。 */
export const ROGUE_CARD_WIDTH = 560;

/* 选关面板（4 个章节页签 + 试炼页签） */

/** 选关面板。 */
export const LEVEL_PANEL: HudRect = { x: 40, y: 372, width: 640, height: 500 };
export const LEVEL_CLOSE_SIZE = { width: 56, height: 48 };
/** 分页切换按钮（5 个页签：4 章 + 试炼）。 */
export const LEVEL_TAB_WIDTH = 112;
export const LEVEL_TAB_HEIGHT = 52;
export const LEVEL_TAB_GAP = 10;
export const LEVEL_TAB_TOP_OFFSET = 92;
/** 当前关卡信息卡。 */
export const LEVEL_INFO_TOP_OFFSET = 164;
export const LEVEL_INFO_HEIGHT = 96;
/** 关卡瓷砖网格（5 列 × 2 行 = 每章 10 关）。 */
export const LEVEL_GRID_TOP_OFFSET = 284;
export const LEVEL_TILE_WIDTH = 112;
export const LEVEL_TILE_HEIGHT = 76;
export const LEVEL_TILE_GAP = 12;
export const LEVEL_GRID_COLS = 5;
export const LEVEL_GRID_ROWS = 2;

/* 结算弹窗（带星级） */

/**
 * 结算弹窗的动作按钮起始偏移。
 *
 * 普通弹窗的正文只有两行（`MODAL_ACTION_TOP_OFFSET = 160`），
 * 结算弹窗要多放一行星级 + 三行成绩 / 金币明细，因此动作按钮整体下移：
 * `252 + 3 × 76 + 2 × 24 = 528 ≤ 560`（面板高度），三个按钮仍不溢出。
 */
export const MODAL_RESULT_ACTION_TOP_OFFSET = 252;

/* 标题页（品牌时刻：徽标 + 主标题 + 开始 / 选关 / 商店 + 统计条） */

/** 品牌小徽标（BRICK FISSION 胶囊）。 */
export const TITLE_BADGE_RECT: HudRect = { x: 240, y: 232, width: 240, height: 36 };
/** 主标题「碎砖大裂变」的烘焙贴图区域。 */
export const TITLE_LOGO_RECT: HudRect = { x: 90, y: 286, width: 540, height: 140 };
/** 副标题基线。 */
export const TITLE_SUBTITLE_Y = 452;
/** 主按钮「开始游戏」。 */
export const TITLE_START_BUTTON: HudRect = { x: 110, y: 600, width: 500, height: 112 };
/** 次按钮（「选择关卡」「皮肤商店」）。 */
export const TITLE_SECONDARY_TOP = 740;
export const TITLE_SECONDARY_WIDTH = 240;
export const TITLE_SECONDARY_HEIGHT = 76;
export const TITLE_SECONDARY_GAP = 20;
/** 底部统计条（星级 / 金币，非交互）。 */
export const TITLE_STATS_RECT: HudRect = { x: 150, y: 852, width: 420, height: 64 };
/** 标题页设置按钮边长（落在左上角，天然避开右上角胶囊）。 */
export const TITLE_SETTINGS_SIZE = 56;

/* 设置面板（音效 / 音乐 / 震动 + 隐私政策 / 联系客服 / 重看引导 + 返回） */

/**
 * 设置面板。
 *
 * 面板高度按「3 行开关 + 3 行入口 + 1 个返回按钮」重新计算：
 * `96 + 3×80 + 2×8 + 12 + 3×64 + 2×8 + 26 + 76 + 26 = 700`，
 * 底边 `240 + 700 = 940`，既不溢出画布（1280）也不落进底部 Banner 禁区（1180）。
 */
export const SETTINGS_PANEL: HudRect = { x: 56, y: 240, width: 608, height: 700 };
export const SETTINGS_CLOSE_SIZE = { width: 56, height: 48 };
/** 设置开关行（图标 + 名称 + 说明 + 开关）高度。 */
export const SETTINGS_ROW_HEIGHT = 80;
export const SETTINGS_ROW_GAP = 8;
/** 开关行顶部相对面板的偏移。 */
export const SETTINGS_ROW_TOP_OFFSET = 96;
/** 开关行数量（音效 / 音乐 / 震动）。 */
export const SETTINGS_TOGGLE_ROW_COUNT = 3;
/** 入口行（隐私政策 / 联系客服 / 重看引导）高度：没有开关，矮一点。 */
export const SETTINGS_LINK_ROW_HEIGHT = 64;
export const SETTINGS_LINK_ROW_GAP = 8;
/** 入口行顶部相对面板的偏移。 */
export const SETTINGS_LINK_ROW_TOP_OFFSET = 364;
/** 开关按钮。 */
export const SETTINGS_TOGGLE_WIDTH = 96;
export const SETTINGS_TOGGLE_HEIGHT = 48;
/** 底部动作按钮（返回）。 */
export const SETTINGS_ACTION_WIDTH = 428;
export const SETTINGS_ACTION_HEIGHT = 76;
export const SETTINGS_ACTION_TOP_OFFSET = 598;

/* 隐私政策 / 帮助与反馈 等长文本弹窗 */

/**
 * 长文本弹窗面板（隐私政策、帮助与反馈）。
 *
 * 底边 `168 + 940 = 1108`：不溢出画布（1280），也不落进底部 Banner 禁区（1180）。
 */
export const INFO_PANEL: HudRect = { x: 56, y: 168, width: 608, height: 940 };
export const INFO_CLOSE_SIZE = { width: 56, height: 48 };
/** 标题下方的正文起始偏移（相对面板）。 */
export const INFO_BODY_TOP_OFFSET = 100;
/** 正文行距。 */
export const INFO_BODY_LINE_HEIGHT = 30;
/** 正文最多行数（超出部分不绘制，避免压住底部按钮）。 */
export const INFO_BODY_MAX_LINES = 22;
/** 正文左右留白。 */
export const INFO_TEXT_PADDING = 28;
/** 底部动作按钮（关闭）。 */
export const INFO_ACTION_WIDTH = 428;
export const INFO_ACTION_HEIGHT = 72;
export const INFO_ACTION_TOP_OFFSET = 824;

/* 新手引导提示条（非阻塞提示，纯展示、无命中区） */

/**
 * 新手引导提示条。
 *
 * 位置落在「砖阵下沿（780）~ 挡板（1090）」之间的空白带里：
 * 不遮砖阵、不遮挡板，也不压顶栏（顶栏下沿 ≤ `ARENA_TOP - 10`）、
 * 不碰右上角胶囊、不落进底部 Banner 禁区。
 */
export const TUTORIAL_HINT_WIDTH = 460;
export const TUTORIAL_HINT_HEIGHT = 52;
/** 提示条顶部（逻辑像素）。 */
export const TUTORIAL_HINT_Y = 856;
/** 提示条持续时间（秒）：到点自动消失，玩家可无视继续游戏。 */
export const TUTORIAL_HINT_DURATION_SEC = 3.6;

/** 新手引导提示条的矩形（纯展示，无命中区）。 */
export function tutorialHintRect(): HudRect {
  return {
    x: Math.round((WORLD_WIDTH - TUTORIAL_HINT_WIDTH) / 2),
    y: TUTORIAL_HINT_Y,
    width: TUTORIAL_HINT_WIDTH,
    height: TUTORIAL_HINT_HEIGHT,
  };
}

/* 局内机制徽章（激光 / 护网 / 再生，与能量轨同一行、右对齐） */

/** 单个机制徽章尺寸。 */
export const MECHANIC_PILL_WIDTH = 92;
export const MECHANIC_PILL_HEIGHT = 16;
export const MECHANIC_PILL_GAP = 6;

/* ------------------------------------------------------------------ */
/* 布局计算                                                            */
/* ------------------------------------------------------------------ */

export interface HudLayoutOptions {
  width?: number;
  height?: number;
  safeAreaTop?: number;
  safeAreaBottom?: number;
  bannerVisible?: boolean;
  /** 胶囊按钮真实矩形（逻辑坐标，720×1280 坐标系内）。 */
  capsuleRect?: HudRect | null;
  /** 本关是否开启局内掉落道具（开启时预留一行效果徽章空间）。 */
  dropBadges?: boolean;
}

/**
 * 计算 HUD 布局。
 *
 * 顶部安全区按微信规范夹到合理区间；若提供了**真实胶囊矩形**（`capsuleRect`），
 * `safeAreaTop` 会被进一步抬高到 `胶囊底边 + CAPSULE_CLEARANCE`。
 *
 * 注意：真正决定顶栏位置的是 {@link hudActionRowTop}（它会把顶栏**夹在砖区之上**），
 * `safeAreaTop` 只是「希望顶栏落在哪里」的输入。
 */
export function computeHudLayout(options: HudLayoutOptions = {}): HudLayout {
  const width = options.width ?? 720;
  const height = options.height ?? 1280;
  let safeAreaTop = Math.max(0, options.safeAreaTop ?? 100);
  const safeAreaBottom = Math.max(0, options.safeAreaBottom ?? 0);
  const bannerVisible = options.bannerVisible ?? false;
  const capsuleRect = options.capsuleRect ?? null;
  const dropBadges = options.dropBadges ?? false;
  if (capsuleRect) {
    safeAreaTop = Math.max(safeAreaTop, capsuleRect.y + capsuleRect.height + CAPSULE_CLEARANCE);
  }
  return { width, height, safeAreaTop, safeAreaBottom, bannerVisible, capsuleRect, dropBadges };
}

/**
 * 顶栏块（胶囊条 + 效果徽章行 + 能量轨 / Boss 血条）的总高度。
 *
 * 掉落道具关卡会多出一行效果徽章（纯展示），整块高度随之变高，
 * 但顶栏仍会被 {@link hudActionRowTop} 夹在砖阵之上。
 */
export function hudTopBlockHeight(layout: HudLayout): number {
  const badgeRow = layout.dropBadges ? DROP_BADGE_ROW_HEIGHT + DROP_BADGE_ROW_GAP : 0;
  return (
    HUD_ACTION_ROW_HEIGHT + HUD_ROW_GAP + badgeRow + Math.max(FEVER_BAR_HEIGHT, BOSS_BAR_HEIGHT)
  );
}

/** 顶栏块允许的下沿（砖阵上方必须留出的最小通透区）。 */
export function hudMaxBottom(): number {
  return ARENA_TOP - ARENA_CLEARANCE;
}

/**
 * 顶部胶囊条的 y 起点。
 *
 * 规则：优先落在胶囊下方（`胶囊底边 + CAPSULE_CLEARANCE`）或安全区，
 * 但**下沿永远不得越过 `ARENA_TOP - ARENA_CLEARANCE`** —— 宁可与胶囊同一水平带、
 * 把按钮全部排在胶囊左侧，也绝不压住第 1 排砖块。
 */
export function hudActionRowTop(layout: HudLayout): number {
  const maxTop = hudMaxBottom() - hudTopBlockHeight(layout);
  // 真实胶囊优先；宿主不支持探测时用保守估计（两者语义一致：都是「必须避开」）。
  const capsule = capsuleZone(layout);
  const preferred = Math.max(layout.safeAreaTop, capsule.y + capsule.height + CAPSULE_CLEARANCE);
  const clamped = Math.max(HUD_TOP_MIN, Math.min(preferred, maxTop));
  // 极端兜底：顶栏被夹到与胶囊同一水平带、但胶囊左侧放不下按钮组时，
  // 只能落到胶囊下方（宁可顶栏略低，也绝不与胶囊重叠）。
  if (capsule && clamped < capsule.y + capsule.height && !canSitLeftOfCapsule(layout)) {
    return Math.max(clamped, capsule.y + capsule.height + CAPSULE_CLEARANCE);
  }
  return clamped;
}

/** 按钮组能否完整排在胶囊左侧（不能则必须落到胶囊下方）。 */
function canSitLeftOfCapsule(layout: HudLayout): boolean {
  const capsule = capsuleZone(layout);
  const minButtonsWidth = TOP_BUTTON_WIDTH * TOP_BUTTON_COUNT + TOP_BUTTON_GAP * (TOP_BUTTON_COUNT - 1);
  return capsule.x - CAPSULE_SIDE_CLEARANCE - HUD_HORIZONTAL_INSET >= minButtonsWidth;
}

/**
 * 顶部胶囊条可用右边界。
 *
 * 当胶囊与胶囊条**纵向重叠**时（顶栏被夹到砖区上方、只能与胶囊同高），
 * 右边界退到胶囊左缘之内；否则铺满画布。
 */
export function hudRowRight(layout: HudLayout): number {
  const top = hudActionRowTop(layout);
  const bottom = top + HUD_ACTION_ROW_HEIGHT;
  const capsule = capsuleZone(layout);
  if (capsule.y < bottom && top < capsule.y + capsule.height) {
    return Math.max(
      HUD_HORIZONTAL_INSET + TOP_BUTTON_WIDTH * TOP_BUTTON_COUNT + TOP_BUTTON_GAP * (TOP_BUTTON_COUNT - 1),
      capsule.x - CAPSULE_SIDE_CLEARANCE,
    );
  }
  return layout.width - HUD_HORIZONTAL_INSET;
}

/** 顶部胶囊条的几何分解（绘制层与命中层共用同一份）。 */
export interface HudTopBar {
  /** 胶囊条 y。 */
  y: number;
  /** 胶囊条高度。 */
  height: number;
  /** 可用右边界。 */
  right: number;
  /** 关卡徽标 + 进度微条（非交互）。 */
  info: HudRect;
  /** 金币胶囊（非交互）。 */
  coin: HudRect;
  /** 暂停按钮。 */
  pause: HudRect;
  /** 倍速按钮。 */
  speed: HudRect;
  /** 皮肤商店按钮。 */
  shop: HudRect;
  /** 设置按钮。 */
  settings: HudRect;
}

/**
 * 计算顶部胶囊条内各元素矩形。
 *
 * 按钮组**右对齐**到 `hudRowRight`（因此永远不可能压到微信胶囊），
 * 金币与关卡信息依次向左排布，空间不足时优先压缩关卡信息区。
 */
export function hudTopBar(layout: HudLayout): HudTopBar {
  const y = hudActionRowTop(layout);
  const height = HUD_ACTION_ROW_HEIGHT;
  const right = hudRowRight(layout);
  const available = right - HUD_HORIZONTAL_INSET;
  const compact = available < 460;
  const btnW = compact ? 40 : TOP_BUTTON_WIDTH;
  const gap = compact ? 4 : TOP_BUTTON_GAP;

  const settingsX = right - btnW;
  const shopX = settingsX - gap - btnW;
  const speedX = shopX - gap - btnW;
  const pauseX = speedX - gap - btnW;
  const coinW = Math.max(48, Math.min(compact ? 64 : COIN_CHIP_WIDTH, pauseX - gap - HUD_HORIZONTAL_INSET - 120));
  const coinX = pauseX - gap - coinW;
  const infoW = Math.max(0, coinX - gap - HUD_HORIZONTAL_INSET);

  return {
    y,
    height,
    right,
    info: { x: HUD_HORIZONTAL_INSET, y, width: infoW, height },
    coin: { x: coinX, y, width: coinW, height },
    pause: { x: pauseX, y, width: btnW, height },
    speed: { x: speedX, y, width: btnW, height },
    shop: { x: shopX, y, width: btnW, height },
    settings: { x: settingsX, y, width: btnW, height },
  };
}

/** 顶栏块下沿（胶囊条 + 效果徽章行 + 能量轨）。硬约束：`<= ARENA_TOP - ARENA_CLEARANCE`。 */
export function hudBottomEdge(layout: HudLayout): number {
  return hudActionRowTop(layout) + hudTopBlockHeight(layout);
}

/** Fever 能量轨的矩形（6px 纤细荧光轨，未积攒时不画任何文字）。 */
export function feverBarRect(layout: HudLayout): HudRect {
  const top = hudActionRowTop(layout) + HUD_ACTION_ROW_HEIGHT + HUD_ROW_GAP + badgeRowOffset(layout);
  return {
    x: HUD_HORIZONTAL_INSET,
    y: top,
    width: Math.max(0, hudRowRight(layout) - HUD_HORIZONTAL_INSET),
    height: FEVER_BAR_HEIGHT,
  };
}

/** 效果徽章行在顶栏块内额外占的高度（未开启掉落时为 0）。 */
function badgeRowOffset(layout: HudLayout): number {
  return layout.dropBadges ? DROP_BADGE_ROW_HEIGHT + DROP_BADGE_ROW_GAP : 0;
}

/** Boss 血条矩形（纯展示，无命中区）—— 与 Fever 轨共用同一槽位，绝不额外下探到砖区。 */
export function bossBarRect(layout: HudLayout): HudRect {
  const fever = feverBarRect(layout);
  return {
    x: fever.x,
    y: fever.y,
    width: fever.width,
    height: BOSS_BAR_HEIGHT,
  };
}

/**
 * 效果徽章行（局内掉落道具的持续效果，纯展示、不可点击）。
 *
 * 行内从左往右排：图标 + 名称 + 层数 + 剩余时间进度条；
 * 徽章本身**没有命中区**，这里只提供绘制层复用的几何。
 *
 * 未开启掉落时**不预留这一行**（高度为 0），顶栏块因此保持原有高度。
 */
export function dropBadgeRowRect(layout: HudLayout): HudRect {
  const top = hudActionRowTop(layout) + HUD_ACTION_ROW_HEIGHT + HUD_ROW_GAP;
  return {
    x: HUD_HORIZONTAL_INSET,
    y: top,
    width: Math.max(0, layout.width - HUD_HORIZONTAL_INSET * 2),
    height: layout.dropBadges ? DROP_BADGE_ROW_HEIGHT : 0,
  };
}

/**
 * 第 `slot` 个效果徽章的矩形（从左往右排）。
 *
 * @param slot 槽位下标（0 起）。
 */
export function dropBadgeRect(layout: HudLayout, slot: number): HudRect {
  const row = dropBadgeRowRect(layout);
  return {
    x: row.x + slot * (DROP_BADGE_WIDTH + DROP_BADGE_GAP),
    y: row.y,
    width: DROP_BADGE_WIDTH,
    height: row.height,
  };
}

/** 「+N」汇总徽章的矩形（徽章数量超过上限时收尾用）。 */
export function dropBadgeOverflowRect(layout: HudLayout, slot: number): HudRect {
  const row = dropBadgeRowRect(layout);
  return {
    x: row.x + slot * (DROP_BADGE_WIDTH + DROP_BADGE_GAP),
    y: row.y,
    width: DROP_BADGE_OVERFLOW_WIDTH,
    height: row.height,
  };
}

/**
 * 右上角胶囊禁区。
 *
 * 优先使用**真实胶囊矩形**（已映射到逻辑坐标）；宿主不支持探测时回退到保守估计
 * （贴右上角，与新的顶栏布局同高带但不重叠）。
 */
export function capsuleZone(layout: HudLayout): HudRect {
  if (layout.capsuleRect) {
    return layout.capsuleRect;
  }
  return {
    x: layout.width - CAPSULE_ZONE_RIGHT_INSET - CAPSULE_ZONE_WIDTH,
    y: CAPSULE_ZONE_TOP_INSET,
    width: CAPSULE_ZONE_WIDTH,
    height: CAPSULE_ZONE_HEIGHT,
  };
}

/** 底部 Banner 禁区（Banner 不可见时返回 null）。 */
export function bannerZone(layout: HudLayout): HudRect | null {
  if (!layout.bannerVisible) return null;
  return { x: 0, y: layout.height - 100, width: layout.width, height: 100 };
}

/* ------------------------------------------------------------------ */
/* 设备坐标 → 逻辑坐标映射（真机前瞻加固）                              */
/* ------------------------------------------------------------------ */

/** 屏幕（设备 CSS 像素）尺寸。 */
export interface DeviceScreen {
  width: number;
  height: number;
}

/** 等比 contain 视口：逻辑画布在屏幕中的缩放与居中偏移。 */
export interface ContainViewport {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * 计算等比 contain 视口。
 *
 * 微信端把 720×1280 的逻辑画布整体缩放绘制到屏幕主画布，
 * 因此「设备坐标 → 逻辑坐标」的映射是：
 * `logical = (device - offset) / scale`。
 */
export function computeContainViewport(
  screen: DeviceScreen,
  logicWidth = 720,
  logicHeight = 1280,
): ContainViewport {
  const scale = Math.min(screen.width / logicWidth, screen.height / logicHeight);
  const safeScale = scale > 0 ? scale : 1;
  return {
    scale: safeScale,
    offsetX: (screen.width - logicWidth * safeScale) / 2,
    offsetY: (screen.height - logicHeight * safeScale) / 2,
  };
}

/** 把设备 CSS 像素的矩形边界映射为逻辑坐标矩形。 */
export function mapDeviceRectToLogical(
  rect: { left: number; top: number; right: number; bottom: number },
  viewport: ContainViewport,
): HudRect {
  const scale = viewport.scale > 0 ? viewport.scale : 1;
  return {
    x: (rect.left - viewport.offsetX) / scale,
    y: (rect.top - viewport.offsetY) / scale,
    width: (rect.right - rect.left) / scale,
    height: (rect.bottom - rect.top) / scale,
  };
}

/** 把设备 CSS 像素的纵坐标映射为逻辑纵坐标。 */
export function mapDeviceYToLogical(deviceY: number, viewport: ContainViewport): number {
  const scale = viewport.scale > 0 ? viewport.scale : 1;
  return (deviceY - viewport.offsetY) / scale;
}

/** 把设备 CSS 像素的长度映射为逻辑长度。 */
export function mapDeviceLengthToLogical(deviceLength: number, viewport: ContainViewport): number {
  const scale = viewport.scale > 0 ? viewport.scale : 1;
  return deviceLength / scale;
}

/* ------------------------------------------------------------------ */
/* 命中区构建                                                          */
/* ------------------------------------------------------------------ */

/** 构造一个命中区。 */
function region(id: string, kind: HudRegionKind, rect: HudRect): HudHitRegion {
  return { id, kind, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

/**
 * 构建 HUD 常驻命中区（暂停 / 倍速 / 皮肤 / 设置）。
 *
 * 顶部按钮右对齐到 `hudRowRight`，天然避开右上角胶囊。
 * 局内掉落道具的「效果徽章」是纯展示元素，**没有命中区**；
 * 底部也不再有任何常驻按钮（技能已全部改为局内掉落获得）。
 */
export function buildHudRegions(layout: HudLayout): HudHitRegion[] {
  const bar = hudTopBar(layout);
  return [
    region('hud.pause', 'hud', bar.pause),
    region('hud.speed', 'hud', bar.speed),
    region('hud.shop', 'hud', bar.shop),
    region('hud.settings', 'hud', bar.settings),
  ];
}

/**
 * 构建通用弹窗的命中区（关闭 + 若干动作按钮）。
 *
 * @param actionCount 动作按钮数量（0~3）。
 * @param result 是否为结算弹窗（带星级，动作按钮整体下移）。
 */
export function buildModalRegions(
  layout: HudLayout,
  actionCount: number,
  result = false,
): HudHitRegion[] {
  const regions: HudHitRegion[] = [];
  const closeX = MODAL_PANEL.x + MODAL_PANEL.width - MODAL_CLOSE_SIZE.width - 8;
  const closeY = MODAL_PANEL.y + 12;
  regions.push(
    region('modal.close', 'modal', {
      x: closeX,
      y: closeY,
      width: MODAL_CLOSE_SIZE.width,
      height: MODAL_CLOSE_SIZE.height,
    }),
  );
  const actionX = Math.round((layout.width - MODAL_ACTION_WIDTH) / 2);
  const topOffset = result ? MODAL_RESULT_ACTION_TOP_OFFSET : MODAL_ACTION_TOP_OFFSET;
  const count = Math.max(0, Math.min(3, actionCount));
  for (let i = 0; i < count; i += 1) {
    regions.push(
      region(`modal.action.${i}`, 'modal', {
        x: actionX,
        y: MODAL_PANEL.y + topOffset + i * (MODAL_ACTION_HEIGHT + MODAL_ACTION_GAP),
        width: MODAL_ACTION_WIDTH,
        height: MODAL_ACTION_HEIGHT,
      }),
    );
  }
  return regions;
}

/** 皮肤商店的一行状态（决定该行显示哪个按钮）。 */
export interface ShopRowState {
  id: string;
  /** 已解锁 → 显示「装备」；未解锁且金币足够 → 「解锁」；否则 → 「试用」。 */
  action: 'equip' | 'unlock' | 'trial';
}

/**
 * 构建皮肤商店命中区（关闭 + 每行一个动作按钮）。
 */
export function buildShopRegions(_layout: HudLayout, rows: readonly ShopRowState[]): HudHitRegion[] {
  const regions: HudHitRegion[] = [];
  const closeX = SHOP_PANEL.x + SHOP_PANEL.width - SHOP_CLOSE_SIZE.width - 8;
  const closeY = SHOP_PANEL.y + 12;
  regions.push(
    region('shop.close', 'shop', {
      x: closeX,
      y: closeY,
      width: SHOP_CLOSE_SIZE.width,
      height: SHOP_CLOSE_SIZE.height,
    }),
  );
  const actionX = SHOP_PANEL.x + SHOP_PANEL.width - 16 - SHOP_ACTION_WIDTH;
  const count = Math.max(0, Math.min(3, rows.length));
  for (let i = 0; i < count; i += 1) {
    const row = rows[i]!;
    const rowTop = SHOP_PANEL.y + SHOP_ROW_TOP_OFFSET + i * (SHOP_ROW_HEIGHT + SHOP_ROW_GAP);
    regions.push(
      region(`shop.${row.id}.${row.action}`, 'shop', {
        x: actionX,
        y: rowTop + Math.round((SHOP_ROW_HEIGHT - SHOP_ACTION_HEIGHT) / 2),
        width: SHOP_ACTION_WIDTH,
        height: SHOP_ACTION_HEIGHT,
      }),
    );
  }
  return regions;
}

/**
 * 构建三选一词条卡片的命中区（每张卡片一个）。
 *
 * @param optionIds 候选词条 id（顺序与绘制一致），最多 3 张。
 */
export function buildRogueRegions(_layout: HudLayout, optionIds: readonly string[]): HudHitRegion[] {
  const regions: HudHitRegion[] = [];
  const cardX = ROGUE_PANEL.x + Math.round((ROGUE_PANEL.width - ROGUE_CARD_WIDTH) / 2);
  const count = Math.max(0, Math.min(3, optionIds.length));
  for (let i = 0; i < count; i += 1) {
    regions.push(
      region(`rogue.card.${i}`, 'rogue', {
        x: cardX,
        y: ROGUE_PANEL.y + ROGUE_CARD_TOP_OFFSET + i * (ROGUE_CARD_HEIGHT + ROGUE_CARD_GAP),
        width: ROGUE_CARD_WIDTH,
        height: ROGUE_CARD_HEIGHT,
      }),
    );
  }
  return regions;
}

/** 选关面板的一个关卡瓷砖。 */
export interface LevelTileState {
  /** 全局关卡索引（0-based）。 */
  index: number;
}

/**
 * 构建选关面板命中区（关闭 + 两个分页 + 每块关卡瓷砖）。
 *
 * @param tileIndexes 当前分页下要展示的关卡索引（顺序与绘制一致），最多 20 块。
 */
export function buildLevelSelectRegions(
  _layout: HudLayout,
  tileIndexes: readonly number[],
): HudHitRegion[] {
  const regions: HudHitRegion[] = [];
  const closeX = LEVEL_PANEL.x + LEVEL_PANEL.width - LEVEL_CLOSE_SIZE.width - 8;
  const closeY = LEVEL_PANEL.y + 12;
  regions.push(
    region('level.close', 'level', {
      x: closeX,
      y: closeY,
      width: LEVEL_CLOSE_SIZE.width,
      height: LEVEL_CLOSE_SIZE.height,
    }),
  );
  const tabX = LEVEL_PANEL.x + Math.round(
    (LEVEL_PANEL.width - (LEVEL_TAB_COUNT * LEVEL_TAB_WIDTH + (LEVEL_TAB_COUNT - 1) * LEVEL_TAB_GAP)) / 2,
  );
  const tabY = LEVEL_PANEL.y + LEVEL_TAB_TOP_OFFSET;
  for (let i = 0; i < LEVEL_TAB_COUNT; i += 1) {
    regions.push(
      region(`level.tab.${i}`, 'level', {
        x: tabX + i * (LEVEL_TAB_WIDTH + LEVEL_TAB_GAP),
        y: tabY,
        width: LEVEL_TAB_WIDTH,
        height: LEVEL_TAB_HEIGHT,
      }),
    );
  }
  const gridX = LEVEL_PANEL.x + Math.round(
    (LEVEL_PANEL.width - (LEVEL_GRID_COLS * LEVEL_TILE_WIDTH + (LEVEL_GRID_COLS - 1) * LEVEL_TILE_GAP)) / 2,
  );
  const count = Math.max(0, Math.min(LEVEL_GRID_COLS * LEVEL_GRID_ROWS, tileIndexes.length));
  for (let i = 0; i < count; i += 1) {
    const col = i % LEVEL_GRID_COLS;
    const row = Math.floor(i / LEVEL_GRID_COLS);
    regions.push(
      region(`level.pick.${tileIndexes[i]}`, 'level', {
        x: gridX + col * (LEVEL_TILE_WIDTH + LEVEL_TILE_GAP),
        y: LEVEL_PANEL.y + LEVEL_GRID_TOP_OFFSET + row * (LEVEL_TILE_HEIGHT + LEVEL_TILE_GAP),
        width: LEVEL_TILE_WIDTH,
        height: LEVEL_TILE_HEIGHT,
      }),
    );
  }
  return regions;
}

/** 选关面板第 `i` 块瓷砖的矩形（绘制层复用，保证与命中区一致）。 */
export function levelTileRect(i: number): HudRect {
  const gridX = LEVEL_PANEL.x + Math.round(
    (LEVEL_PANEL.width - (LEVEL_GRID_COLS * LEVEL_TILE_WIDTH + (LEVEL_GRID_COLS - 1) * LEVEL_TILE_GAP)) / 2,
  );
  const col = i % LEVEL_GRID_COLS;
  const row = Math.floor(i / LEVEL_GRID_COLS);
  return {
    x: gridX + col * (LEVEL_TILE_WIDTH + LEVEL_TILE_GAP),
    y: LEVEL_PANEL.y + LEVEL_GRID_TOP_OFFSET + row * (LEVEL_TILE_HEIGHT + LEVEL_TILE_GAP),
    width: LEVEL_TILE_WIDTH,
    height: LEVEL_TILE_HEIGHT,
  };
}

/** 选关面板分页按钮矩形（`index`：0~3 = 第 1~4 章，4 = 试炼关）。 */
export function levelTabRect(index: number): HudRect {
  const tabX = LEVEL_PANEL.x + Math.round(
    (LEVEL_PANEL.width - (LEVEL_TAB_COUNT * LEVEL_TAB_WIDTH + (LEVEL_TAB_COUNT - 1) * LEVEL_TAB_GAP)) / 2,
  );
  return {
    x: tabX + index * (LEVEL_TAB_WIDTH + LEVEL_TAB_GAP),
    y: LEVEL_PANEL.y + LEVEL_TAB_TOP_OFFSET,
    width: LEVEL_TAB_WIDTH,
    height: LEVEL_TAB_HEIGHT,
  };
}

/* ------------------------------------------------------------------ */
/* 标题页 / 设置面板 / 机制徽章（绘制层与命中层共用同一份几何）           */
/* ------------------------------------------------------------------ */

/** 标题页第 `index` 个次按钮（0 = 选择关卡，1 = 皮肤商店）。 */
export function titleSecondaryRect(index: number): HudRect {
  const total = TITLE_SECONDARY_WIDTH * 2 + TITLE_SECONDARY_GAP;
  const x = Math.round((WORLD_WIDTH - total) / 2) + index * (TITLE_SECONDARY_WIDTH + TITLE_SECONDARY_GAP);
  return { x, y: TITLE_SECONDARY_TOP, width: TITLE_SECONDARY_WIDTH, height: TITLE_SECONDARY_HEIGHT };
}

/** 标题页左上角设置按钮（与顶栏同一水平带，天然避开右上角胶囊）。 */
export function titleSettingsRect(layout: HudLayout): HudRect {
  const y = Math.max(HUD_TOP_MIN, Math.min(hudActionRowTop(layout), hudMaxBottom() - TITLE_SETTINGS_SIZE));
  return {
    x: HUD_HORIZONTAL_INSET,
    y,
    width: TITLE_SETTINGS_SIZE,
    height: TITLE_SETTINGS_SIZE,
  };
}

/** 标题页命中区（开始游戏 / 选择关卡 / 皮肤商店 / 设置）。 */
export function buildTitleRegions(layout: HudLayout): HudHitRegion[] {
  return [
    region('title.start', 'title', TITLE_START_BUTTON),
    region('title.levels', 'title', titleSecondaryRect(0)),
    region('title.shop', 'title', titleSecondaryRect(1)),
    region('title.settings', 'title', titleSettingsRect(layout)),
  ];
}

/** 设置面板第 `i` 个开关行的矩形（0 = 音效，1 = 音乐，2 = 震动）。 */
export function settingsRowRect(i: number): HudRect {
  return {
    x: SETTINGS_PANEL.x + 16,
    y: SETTINGS_PANEL.y + SETTINGS_ROW_TOP_OFFSET + i * (SETTINGS_ROW_HEIGHT + SETTINGS_ROW_GAP),
    width: SETTINGS_PANEL.width - 32,
    height: SETTINGS_ROW_HEIGHT,
  };
}

/** 设置面板第 `i` 行的开关的矩形。 */
export function settingsToggleRect(i: number): HudRect {
  const row = settingsRowRect(i);
  return {
    x: row.x + row.width - 20 - SETTINGS_TOGGLE_WIDTH,
    y: row.y + Math.round((row.height - SETTINGS_TOGGLE_HEIGHT) / 2),
    width: SETTINGS_TOGGLE_WIDTH,
    height: SETTINGS_TOGGLE_HEIGHT,
  };
}

/**
 * 设置面板第 `i` 个入口行的矩形（0 = 隐私政策，1 = 联系客服，2 = 重看引导）。
 *
 * 入口行整行可点（没有开关），因此命中区就是整行矩形。
 */
export function settingsLinkRowRect(i: number): HudRect {
  return {
    x: SETTINGS_PANEL.x + 16,
    y:
      SETTINGS_PANEL.y +
      SETTINGS_LINK_ROW_TOP_OFFSET +
      i * (SETTINGS_LINK_ROW_HEIGHT + SETTINGS_LINK_ROW_GAP),
    width: SETTINGS_PANEL.width - 32,
    height: SETTINGS_LINK_ROW_HEIGHT,
  };
}

/** 设置面板底部动作按钮（返回）的矩形。 */
export function settingsActionRect(): HudRect {
  return {
    x: Math.round((WORLD_WIDTH - SETTINGS_ACTION_WIDTH) / 2),
    y: SETTINGS_PANEL.y + SETTINGS_ACTION_TOP_OFFSET,
    width: SETTINGS_ACTION_WIDTH,
    height: SETTINGS_ACTION_HEIGHT,
  };
}

/**
 * 设置面板命中区（三个开关 + 三个入口 + 返回 + 关闭）。
 *
 * 入口行（隐私政策 / 联系客服 / 重看引导）是**整行**命中区，与绘制层
 * （`CanvasHudRenderer.drawSettings`）复用同一份 `settingsLinkRowRect`。
 */
export function buildSettingsRegions(): HudHitRegion[] {
  const closeX = SETTINGS_PANEL.x + SETTINGS_PANEL.width - SETTINGS_CLOSE_SIZE.width - 8;
  const closeY = SETTINGS_PANEL.y + 12;
  return [
    region('settings.close', 'settings', {
      x: closeX,
      y: closeY,
      width: SETTINGS_CLOSE_SIZE.width,
      height: SETTINGS_CLOSE_SIZE.height,
    }),
    region('settings.toggle.sfx', 'settings', settingsToggleRect(0)),
    region('settings.toggle.music', 'settings', settingsToggleRect(1)),
    region('settings.toggle.haptics', 'settings', settingsToggleRect(2)),
    region('settings.privacy', 'settings', settingsLinkRowRect(0)),
    region('settings.support', 'settings', settingsLinkRowRect(1)),
    region('settings.tutorial', 'settings', settingsLinkRowRect(2)),
    region('settings.back', 'settings', settingsActionRect()),
  ];
}

/* ------------------------------------------------------------------ */
/* 长文本弹窗（隐私政策 / 帮助与反馈）                                  */
/* ------------------------------------------------------------------ */

/** 长文本弹窗的关闭按钮矩形。 */
export function infoCloseRect(): HudRect {
  return {
    x: INFO_PANEL.x + INFO_PANEL.width - INFO_CLOSE_SIZE.width - 8,
    y: INFO_PANEL.y + 12,
    width: INFO_CLOSE_SIZE.width,
    height: INFO_CLOSE_SIZE.height,
  };
}

/** 长文本弹窗正文区域（用于按宽度折行）。 */
export function infoBodyRect(): HudRect {
  return {
    x: INFO_PANEL.x + INFO_TEXT_PADDING,
    y: INFO_PANEL.y + INFO_BODY_TOP_OFFSET,
    width: INFO_PANEL.width - INFO_TEXT_PADDING * 2,
    height: INFO_BODY_MAX_LINES * INFO_BODY_LINE_HEIGHT,
  };
}

/** 长文本弹窗底部动作按钮（关闭）的矩形。 */
export function infoActionRect(): HudRect {
  return {
    x: Math.round((WORLD_WIDTH - INFO_ACTION_WIDTH) / 2),
    y: INFO_PANEL.y + INFO_ACTION_TOP_OFFSET,
    width: INFO_ACTION_WIDTH,
    height: INFO_ACTION_HEIGHT,
  };
}

/**
 * 构建长文本弹窗的命中区（关闭按钮 + 底部动作按钮）。
 *
 * 动作按钮数量上限 3（docs/04 §11.2）；本项目只用 1 个「关闭」。
 */
export function buildInfoRegions(actionCount = 1): HudHitRegion[] {
  const regions: HudHitRegion[] = [];
  regions.push(region('info.close', 'info', infoCloseRect()));
  const count = Math.max(0, Math.min(3, actionCount));
  for (let i = 0; i < count; i += 1) {
    regions.push(
      region(`info.action.${i}`, 'info', {
        x: infoActionRect().x,
        y: infoActionRect().y + i * (INFO_ACTION_HEIGHT + 24),
        width: INFO_ACTION_WIDTH,
        height: INFO_ACTION_HEIGHT,
      }),
    );
  }
  return regions;
}

/**
 * 机制徽章占用的右侧宽度（0 个时为 0）。
 *
 * 徽章与 Fever 能量轨 / Boss 血条**同一行**、右对齐，因此不会额外下探到砖区。
 */
export function mechanicPillsWidth(count: number): number {
  if (count <= 0) return 0;
  return count * MECHANIC_PILL_WIDTH + (count - 1) * MECHANIC_PILL_GAP;
}

/**
 * 第 `slot` 个机制徽章的矩形（`slot` 从 0 开始，从左往右排）。
 *
 * @param count 本帧实际显示的徽章数量（决定整组右对齐的起点）。
 */
export function mechanicPillRect(layout: HudLayout, slot: number, count: number): HudRect {
  const rail = feverBarRect(layout);
  const right = rail.x + rail.width;
  const groupWidth = mechanicPillsWidth(count);
  return {
    x: right - groupWidth + slot * (MECHANIC_PILL_WIDTH + MECHANIC_PILL_GAP),
    y: rail.y + Math.round((Math.max(rail.height, BOSS_BAR_HEIGHT) - MECHANIC_PILL_HEIGHT) / 2),
    width: MECHANIC_PILL_WIDTH,
    height: MECHANIC_PILL_HEIGHT,
  };
}

/* ------------------------------------------------------------------ */
/* 命中检测器                                                          */
/* ------------------------------------------------------------------ */

/** 矩形相交（仅当**面积重叠**才算，边缘相接不算）。 */
export function rectsOverlap(a: HudRect, b: HudRect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + b.height
  );
}

/** 点是否落在矩形内（含边界）。 */
export function pointInRect(x: number, y: number, rect: HudRect): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

export interface CanvasHitTesterOptions extends HudLayoutOptions {
  /** 初始覆盖层命中区（通常是弹窗）。 */
  overlay?: readonly HudHitRegion[] | null;
}

/**
 * 命中区检测器。
 *
 * 命中优先级：**覆盖层（弹窗 / 商店 / 选关）> HUD 常驻**。
 * 弹窗打开时 HUD 全部失效 —— 这既是模态语义，也避免「点弹窗按钮时顺手误触了顶栏按钮」。
 */
export class CanvasHitTester {
  readonly layout: HudLayout;

  private readonly hudRegions: HudHitRegion[];
  private overlayRegions: HudHitRegion[];

  constructor(options: CanvasHitTesterOptions = {}) {
    this.layout = computeHudLayout(options);
    this.hudRegions = buildHudRegions(this.layout);
    this.overlayRegions = options.overlay ? [...options.overlay] : [];
  }

  /** HUD 常驻命中区（只读）。 */
  get hud(): readonly HudHitRegion[] {
    return this.hudRegions;
  }

  /** 当前覆盖层命中区（只读，空数组表示无弹窗）。 */
  get overlay(): readonly HudHitRegion[] {
    return this.overlayRegions;
  }

  /** 右上角胶囊禁区。 */
  get capsule(): HudRect {
    return capsuleZone(this.layout);
  }

  /** 底部 Banner 禁区（Banner 不可见时为 null）。 */
  get banner(): HudRect | null {
    return bannerZone(this.layout);
  }

  /** 设置覆盖层命中区（传 null 表示关闭弹窗）。 */
  setOverlay(regions: readonly HudHitRegion[] | null): void {
    this.overlayRegions = regions ? [...regions] : [];
  }

  /** 命中测试：返回命中的区域；未命中返回 null（交由战场拖动处理）。 */
  hitTest(x: number, y: number): HudHitRegion | null {
    const list = this.overlayRegions.length > 0 ? this.overlayRegions : this.hudRegions;
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i]!;
      if (pointInRect(x, y, item)) return item;
    }
    return null;
  }

  /** 点是否落在右上角胶囊禁区内。 */
  isInCapsuleZone(x: number, y: number): boolean {
    return pointInRect(x, y, this.capsule);
  }

  /** 点是否落在底部 Banner 禁区内。 */
  isInBannerZone(x: number, y: number): boolean {
    const zone = this.banner;
    return zone ? pointInRect(x, y, zone) : false;
  }

  /**
   * 自检：所有命中区两两不重叠，且都不落入胶囊 / Banner 禁区。
   *
   * 单测与 CI 都依赖它 —— 一旦有人挪动按钮导致重叠或越界，这里会立刻报出来。
   * 另外还会检查「顶部 HUD 不压砖区」这条硬约束。
   */
  validate(): { overlaps: string[]; forbidden: string[] } {
    const all = [...this.hudRegions, ...this.overlayRegions];
    const overlaps: string[] = [];
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        const a = all[i]!;
        const b = all[j]!;
        if (rectsOverlap(a, b)) overlaps.push(`${a.id}×${b.id}`);
      }
    }
    const forbidden: string[] = [];
    const capsule = this.capsule;
    const banner = this.banner;
    for (const item of all) {
      if (rectsOverlap(item, capsule)) forbidden.push(`${item.id}@capsule`);
      if (banner && rectsOverlap(item, banner)) forbidden.push(`${item.id}@banner`);
    }
    // 顶部 HUD 块（胶囊条 + 能量轨）下沿不得越过砖阵上方的通透区。
    const bottom = hudBottomEdge(this.layout);
    if (bottom > hudMaxBottom() + 1e-6) forbidden.push(`hud@arena(bottom=${bottom})`);
    return { overlaps, forbidden };
  }
}
