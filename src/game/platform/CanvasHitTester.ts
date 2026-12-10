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
 *
 * 设计约束：
 *   1. **零 DOM**：本模块不引用 window / document / navigator，可直接进微信小游戏包；
 *   2. **零运行期分配**：`buildHudRegions` 等函数只在「布局变化」时调用一次，
 *     每帧的命中测试只做数值比较，不产生临时对象；
 *   3. **单一真相源**：绘制层 `CanvasHudRenderer` 直接复用本模块导出的布局函数，
 *     保证「画的」和「点的」永远一致。
 */
import { ARENA_TOP } from '../core/constants.js';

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
export type HudRegionKind = 'hud' | 'modal' | 'shop' | 'rogue' | 'level';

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
/** 金币胶囊宽度。 */
export const COIN_CHIP_WIDTH = 92;

/** Fever 能量轨（未积攒时就是一条 6px 纤细荧光轨）与上方间距。 */
export const FEVER_BAR_HEIGHT = 6;
export const FEVER_BAR_GAP = 5;
/** Boss 血条高度与上方间距（Boss 关用它顶替 Fever 轨，绝不额外占用砖区上方空间）。 */
export const BOSS_BAR_HEIGHT = 12;
export const BOSS_BAR_GAP = 5;

/** 底部技能按钮尺寸与位置。 */
export const SKILL_BUTTON_SIZE = 88;
export const SKILL_BUTTON_LEFT_CENTER = 92;
export const SKILL_BUTTON_RIGHT_CENTER = 212;
/** 技能按钮圆心到画布底部的距离（无 Banner、无底部安全区时）。 */
export const SKILL_BUTTON_BOTTOM_OFFSET = 120;
/** 底部右侧小按钮（音效）尺寸与中心距右边距。 */
export const SIDE_BUTTON_SIZE = 56;
export const SIDE_BUTTON_RIGHT_CENTER = 64;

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

/* 选关面板（经典 20 关 / Step 3 挑战关 分页） */

/** 选关面板。 */
export const LEVEL_PANEL: HudRect = { x: 40, y: 300, width: 640, height: 660 };
export const LEVEL_CLOSE_SIZE = { width: 56, height: 48 };
/** 分页切换按钮。 */
export const LEVEL_TAB_WIDTH = 280;
export const LEVEL_TAB_HEIGHT = 52;
export const LEVEL_TAB_GAP = 16;
export const LEVEL_TAB_TOP_OFFSET = 92;
/** 当前关卡信息卡。 */
export const LEVEL_INFO_TOP_OFFSET = 164;
export const LEVEL_INFO_HEIGHT = 96;
/** 关卡瓷砖网格（5 列 × 4 行 = 20 关）。 */
export const LEVEL_GRID_TOP_OFFSET = 284;
export const LEVEL_TILE_WIDTH = 108;
export const LEVEL_TILE_HEIGHT = 60;
export const LEVEL_TILE_GAP = 10;
export const LEVEL_GRID_COLS = 5;
export const LEVEL_GRID_ROWS = 4;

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
  if (capsuleRect) {
    safeAreaTop = Math.max(safeAreaTop, capsuleRect.y + capsuleRect.height + CAPSULE_CLEARANCE);
  }
  return { width, height, safeAreaTop, safeAreaBottom, bannerVisible, capsuleRect };
}

/** 顶栏块（胶囊条 + 能量轨 / Boss 血条）的总高度。 */
export function hudTopBlockHeight(): number {
  return HUD_ACTION_ROW_HEIGHT + HUD_ROW_GAP + Math.max(FEVER_BAR_HEIGHT, BOSS_BAR_HEIGHT);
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
  const maxTop = hudMaxBottom() - hudTopBlockHeight();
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
  const minButtonsWidth = TOP_BUTTON_WIDTH * 3 + TOP_BUTTON_GAP * 2;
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
    return Math.max(HUD_HORIZONTAL_INSET + TOP_BUTTON_WIDTH * 3 + TOP_BUTTON_GAP * 2, capsule.x - CAPSULE_SIDE_CLEARANCE);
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
  const compact = available < 420;
  const btnW = compact ? 40 : TOP_BUTTON_WIDTH;
  const gap = compact ? 4 : TOP_BUTTON_GAP;

  const shopX = right - btnW;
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
  };
}

/** 顶栏块下沿（胶囊条 + 能量轨）。硬约束：`<= ARENA_TOP - ARENA_CLEARANCE`。 */
export function hudBottomEdge(layout: HudLayout): number {
  return hudActionRowTop(layout) + hudTopBlockHeight();
}

/** Fever 能量轨的矩形（6px 纤细荧光轨，未积攒时不画任何文字）。 */
export function feverBarRect(layout: HudLayout): HudRect {
  const top = hudActionRowTop(layout) + HUD_ACTION_ROW_HEIGHT + HUD_ROW_GAP;
  return {
    x: HUD_HORIZONTAL_INSET,
    y: top,
    width: Math.max(0, hudRowRight(layout) - HUD_HORIZONTAL_INSET),
    height: FEVER_BAR_HEIGHT,
  };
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

/** 底部技能按钮圆心的 y 坐标。 */
export function skillButtonCenterY(layout: HudLayout): number {
  const bottomInset = Math.max(0, layout.safeAreaBottom);
  // Banner 可见时，可交互区底部 = Banner 顶 - 80px（内核口径），按钮整体上移。
  const interactiveBottom = layout.bannerVisible ? layout.height - 100 - 80 : layout.height - bottomInset;
  const preferred = layout.height - bottomInset - SKILL_BUTTON_BOTTOM_OFFSET;
  return Math.min(preferred, interactiveBottom - SKILL_BUTTON_SIZE / 2 - 8);
}

/** 底部技能按钮（蓝 / 橙）的矩形。 */
export function skillButtonRects(layout: HudLayout): { multi: HudRect; triple: HudRect } {
  const cy = skillButtonCenterY(layout);
  const half = SKILL_BUTTON_SIZE / 2;
  return {
    multi: {
      x: SKILL_BUTTON_LEFT_CENTER - half,
      y: cy - half,
      width: SKILL_BUTTON_SIZE,
      height: SKILL_BUTTON_SIZE,
    },
    triple: {
      x: SKILL_BUTTON_RIGHT_CENTER - half,
      y: cy - half,
      width: SKILL_BUTTON_SIZE,
      height: SKILL_BUTTON_SIZE,
    },
  };
}

/** 右下角音效按钮矩形。 */
export function sideButtonRect(layout: HudLayout): HudRect {
  const cy = skillButtonCenterY(layout);
  const half = SIDE_BUTTON_SIZE / 2;
  return {
    x: layout.width - SIDE_BUTTON_RIGHT_CENTER - half,
    y: cy - half,
    width: SIDE_BUTTON_SIZE,
    height: SIDE_BUTTON_SIZE,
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
 * 构建 HUD 常驻命中区（暂停 / 倍速 / 商店 / 蓝技能 / 橙技能 / 音效）。
 *
 * 顶部三个按钮右对齐到 `hudRowRight`，天然避开右上角胶囊；
 * 底部按钮落在 Banner 禁区之上。
 */
export function buildHudRegions(layout: HudLayout): HudHitRegion[] {
  const bar = hudTopBar(layout);
  const skills = skillButtonRects(layout);
  return [
    region('hud.pause', 'hud', bar.pause),
    region('hud.speed', 'hud', bar.speed),
    region('hud.shop', 'hud', bar.shop),
    region('hud.skill.multi', 'hud', skills.multi),
    region('hud.skill.triple', 'hud', skills.triple),
    region('hud.sound', 'hud', sideButtonRect(layout)),
  ];
}

/**
 * 构建通用弹窗的命中区（关闭 + 若干动作按钮）。
 *
 * @param actionCount 动作按钮数量（0~3）。
 */
export function buildModalRegions(layout: HudLayout, actionCount: number): HudHitRegion[] {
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
  const count = Math.max(0, Math.min(3, actionCount));
  for (let i = 0; i < count; i += 1) {
    regions.push(
      region(`modal.action.${i}`, 'modal', {
        x: actionX,
        y: MODAL_PANEL.y + MODAL_ACTION_TOP_OFFSET + i * (MODAL_ACTION_HEIGHT + MODAL_ACTION_GAP),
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
  const tabX = LEVEL_PANEL.x + Math.round((LEVEL_PANEL.width - LEVEL_TAB_WIDTH * 2 - LEVEL_TAB_GAP) / 2);
  const tabY = LEVEL_PANEL.y + LEVEL_TAB_TOP_OFFSET;
  regions.push(
    region('level.tab.classic', 'level', { x: tabX, y: tabY, width: LEVEL_TAB_WIDTH, height: LEVEL_TAB_HEIGHT }),
    region('level.tab.step3', 'level', {
      x: tabX + LEVEL_TAB_WIDTH + LEVEL_TAB_GAP,
      y: tabY,
      width: LEVEL_TAB_WIDTH,
      height: LEVEL_TAB_HEIGHT,
    }),
  );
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

/** 选关面板分页按钮矩形（`index`：0 = 经典 20 关，1 = Step 3 挑战关）。 */
export function levelTabRect(index: number): HudRect {
  const tabX = LEVEL_PANEL.x + Math.round((LEVEL_PANEL.width - LEVEL_TAB_WIDTH * 2 - LEVEL_TAB_GAP) / 2);
  return {
    x: tabX + index * (LEVEL_TAB_WIDTH + LEVEL_TAB_GAP),
    y: LEVEL_PANEL.y + LEVEL_TAB_TOP_OFFSET,
    width: LEVEL_TAB_WIDTH,
    height: LEVEL_TAB_HEIGHT,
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
 * 弹窗打开时 HUD 全部失效 —— 这既是模态语义，也避免「点弹窗按钮时顺手触发了技能」。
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
