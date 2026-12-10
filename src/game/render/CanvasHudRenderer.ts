/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏 Canvas HUD 渲染器（商业级视觉版）
 *
 * 微信端**没有任何 DOM / CSS**，因此 Web 端的 `HudController`（DOM HUD）不可用，
 * 这里用同一套语义在 Canvas 上重画：
 *   - 顶部微玻璃圆角胶囊条：关卡徽标 + 进度微条 / 剩余砖数、金币图标 + 数值、图标按钮；
 *   - 6px 纤细荧光 Fever 能量轨（未积攒时不挂任何文字）与 Boss 血条；
 *   - 底部街机立体技能按键（矢量图标 + 小字 + 圆形角标）与右下角喇叭图标键；
 *   - READY_AIM 瞄准提示（挡板上方安全空白区，带微光描边与向上箭头）；
 *   - 圆角玻璃拟态弹窗：暂停 / 结算 / 复活 / 皮肤商店（带皮肤缩略预览）/
 *     选关面板（经典 20 关 / Step 3 挑战关分页 + 最佳用时）/ 三选一词条卡片。
 *
 * 纪律（与 `Canvas2DRenderer` 的精灵预烘焙铁律同源）：
 *   1. **每帧零 arc / 零渐变 / 零路径**：圆角底板、立体按钮与全部图标都在
 *      「构造 / 布局变更」时预烘焙到离屏小画布，主循环只 `drawImage` + `fillText`；
 *   2. **无离屏工厂时自动降级**：仅传 `Mock2DCtx` 的单测走「纯 fillRect 切角立体」
 *      降级路径，视觉退化但语义与命中区完全一致；
 *   3. **零运行期分配**：数值到字符串的转换做了脏值缓存，只有数值真的变化才重建；
 *   4. **布局与命中区同源**：所有矩形都来自 `CanvasHitTester` 导出的布局函数。
 */
import type { BossSnapshot, FeverSnapshot, GamePhase } from '../core/types.js';
import type { AnyCanvas } from '../platform/AnyCanvas.js';
import {
  HUD_ACTION_ROW_HEIGHT,
  LEVEL_GRID_COLS,
  LEVEL_GRID_ROWS,
  LEVEL_INFO_HEIGHT,
  LEVEL_INFO_TOP_OFFSET,
  LEVEL_PANEL,
  MODAL_ACTION_GAP,
  MODAL_ACTION_HEIGHT,
  MODAL_ACTION_TOP_OFFSET,
  MODAL_ACTION_WIDTH,
  MODAL_PANEL,
  ROGUE_CARD_GAP,
  ROGUE_CARD_HEIGHT,
  ROGUE_CARD_TOP_OFFSET,
  ROGUE_CARD_WIDTH,
  ROGUE_PANEL,
  SHOP_ACTION_HEIGHT,
  SHOP_ACTION_WIDTH,
  SHOP_PANEL,
  SHOP_ROW_GAP,
  SHOP_ROW_HEIGHT,
  SHOP_ROW_TOP_OFFSET,
  SIDE_BUTTON_SIZE,
  bossBarRect,
  feverBarRect,
  hudTopBar,
  levelTabRect,
  levelTileRect,
  sideButtonRect,
  skillButtonRects,
  type HudLayout,
  type HudRect,
  type HudTopBar,
} from '../platform/CanvasHitTester.js';
import { PADDLE_SKIN_IDS, SkinRegistry, roundedRectPath, type SkinDrawContext } from './SkinRegistry.js';
import { rogueBadgeFor } from './rogueBadges.js';

/* ------------------------------------------------------------------ */
/* 数据模型                                                            */
/* ------------------------------------------------------------------ */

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
}

/** 选关面板模型。 */
export interface CanvasLevelSelectModel {
  /** 当前分页：经典 20 关 / Step 3 挑战关。 */
  tab: 'classic' | 'step3';
  /** 当前关卡显示名。 */
  currentName: string;
  currentNo: number;
  currentUnlocked: boolean;
  currentCleared: boolean;
  currentBestTimeSec: number | null;
  tiles: readonly CanvasLevelTile[];
}

/** Canvas HUD 的完整只读状态。 */
export interface CanvasHudModel {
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
  multiLaunchCount: number;
  tripleSplitCount: number;
  /** READY_AIM 阶段的提示文案（空串表示不显示）。 */
  aimHint: string;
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
const COLOR_SKILL_BLUE = '#2f6fed';
const COLOR_SKILL_ORANGE = '#ff7b54';
const COLOR_DANGER = '#ef1d1d';
const COLOR_FEVER = '#ff4f8b';
const COLOR_GLASS = 'rgba(22, 34, 72, 0.72)';
const COLOR_GLASS_DARK = 'rgba(16, 24, 52, 0.9)';

/** 精灵贴图超采样倍率（烘焙 2x，drawImage 缩回逻辑尺寸，边缘顺滑）。 */
const SPRITE_SCALE = 2;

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
 */
export class CanvasHudRenderer {
  readonly layout: HudLayout;

  // —— 预计算几何（构造期一次，绘制与命中同源）——
  private readonly topBar: HudTopBar;
  private readonly feverRect: HudRect;
  private readonly bossRect: HudRect;
  private readonly skills: { multi: HudRect; triple: HudRect };
  private readonly sideRect: HudRect;

  /** 预烘焙贴图表（key → 离屏画布）；无工厂时为空表，走降级路径。 */
  private readonly plates = new Map<string, AnyCanvas>();
  private readonly skins = new SkinRegistry();

  // —— 脏值缓存 ——
  private lastLevelNo = -1;
  private lastLevelName = '';
  private lastRemaining = -1;
  private lastTotal = -1;
  private lastCoins = -1;
  private lastSpeed = -1;
  private lastMuted = false;
  private lastPaused = false;
  private lastFeverPercent = -1;
  private lastFeverActive = false;
  private lastMulti = -1;
  private lastTriple = -1;
  private lastBossHp = -1;
  private lastBossPhase = -1;
  private lastBossActive = false;

  // —— 文本缓存 ——
  private levelText = '';
  private remainingText = '';
  private coinsText = '';
  private speedText = '';
  private feverText = '';
  private multiBadge = '';
  private tripleBadge = '';
  private bossText = '';
  /** 弹窗正文行缓存（弹窗打开期间不重复 split）。 */
  private lastModalBody = '';
  private modalLines: string[] = [];

  constructor(options: CanvasHudRendererOptions) {
    this.layout = options.layout;
    this.topBar = hudTopBar(options.layout);
    this.feverRect = feverBarRect(options.layout);
    this.bossRect = bossBarRect(options.layout);
    this.skills = skillButtonRects(options.layout);
    this.sideRect = sideButtonRect(options.layout);
    this.bakeAll(options.createOffscreenCanvas);
  }

  /* ---------------------------------------------------------------- */
  /* 主入口                                                            */
  /* ---------------------------------------------------------------- */

  draw(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    this.syncTextCache(model);
    this.drawTopBar(ctx, model);
    this.drawEnergyRail(ctx, model);
    this.drawSkillButtons(ctx, model);
    this.drawAimHint(ctx, model);
    if (model.rogue) this.drawRogueChoice(ctx, model.rogue);
    else if (model.levelSelect) this.drawLevelSelect(ctx, model.levelSelect);
    else if (model.shop) this.drawShop(ctx, model.shop);
    else if (model.modal) this.drawModal(ctx, model.modal);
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
    if (model.coins !== this.lastCoins) {
      this.lastCoins = model.coins;
      this.coinsText = `${model.coins}`;
    }
    if (model.speedMultiplier !== this.lastSpeed) {
      this.lastSpeed = model.speedMultiplier;
      this.speedText = `${model.speedMultiplier}×`;
    }
    if (model.multiLaunchCount !== this.lastMulti) {
      this.lastMulti = model.multiLaunchCount;
      this.multiBadge = `${model.multiLaunchCount}`;
    }
    if (model.tripleSplitCount !== this.lastTriple) {
      this.lastTriple = model.tripleSplitCount;
      this.tripleBadge = `${model.tripleSplitCount}`;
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
    this.lastMuted = model.muted;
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

    // 图标按钮：暂停 / 倍速 / 皮肤
    this.paintPlate(ctx, 'btnIcon', bar.pause, COLOR_GLASS_DARK);
    this.paintSprite(ctx, 'iconPause', bar.pause.x + bar.pause.width / 2 - 8, bar.pause.y + 12, 16, 16);
    if (this.lastPaused) {
      ctx.fillStyle = COLOR_DANGER;
      ctx.fillRect(bar.pause.x + bar.pause.width / 2 - 10, bar.pause.y + bar.pause.height - 4, 20, 2);
    }

    this.paintPlate(ctx, 'btnIcon', bar.speed, COLOR_GLASS_DARK);
    ctx.font = 'bold 16px sans-serif';
    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.speedText, bar.speed.x + bar.speed.width / 2, bar.speed.y + bar.speed.height / 2 + 1);

    this.paintPlate(ctx, 'btnIcon', bar.shop, COLOR_GLASS_DARK);
    this.paintSprite(ctx, 'iconShop', bar.shop.x + bar.shop.width / 2 - 9, bar.shop.y + 11, 18, 18);
  }

  /* ---------------------------------------------------------------- */
  /* Fever 能量轨 / Boss 血条（同一槽位，永不下探到砖区）              */
  /* ---------------------------------------------------------------- */

  private drawEnergyRail(ctx: CanvasRenderingContext2D, model: CanvasHudModel): void {
    const boss = model.boss;
    if (boss && boss.active && boss.maxHp > 0) {
      const rect = this.bossRect;
      ctx.fillStyle = 'rgba(24, 18, 40, 0.92)';
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      const hpRatio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
      ctx.fillStyle = '#ff5f5f';
      ctx.fillRect(rect.x, rect.y, Math.round(rect.width * hpRatio), rect.height);
      if (boss.shieldMaxHp > 0 && boss.shieldHp > 0) {
        const shieldRatio = Math.max(0, Math.min(1, boss.shieldHp / boss.shieldMaxHp));
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(rect.x, rect.y, Math.round(rect.width * shieldRatio), Math.round(rect.height / 2));
      }
      ctx.fillStyle = COLOR_TEXT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(this.bossText, rect.x + rect.width / 2, rect.y + rect.height / 2);
      return;
    }

    const rect = this.feverRect;
    // 未积攒时只是一条 6px 纤细荧光轨：不挂黑灰长条，也不写任何文字。
    ctx.fillStyle = this.lastFeverActive ? 'rgba(255, 214, 102, 0.28)' : 'rgba(255, 79, 139, 0.16)';
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    const percent = this.lastFeverPercent < 0 ? 0 : this.lastFeverPercent;
    const width = Math.round((rect.width * percent) / 100);
    if (width > 0) {
      ctx.fillStyle = this.lastFeverActive ? COLOR_GOLD : COLOR_FEVER;
      ctx.fillRect(rect.x, rect.y, width, rect.height);
      // 亮头
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(Math.max(rect.x, rect.x + width - 3), rect.y, 3, rect.height);
    }
    if (this.lastFeverActive && this.feverText) {
      ctx.fillStyle = COLOR_TEXT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(this.feverText, rect.x + rect.width / 2, rect.y + rect.height / 2);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 底部控制台：街机立体技能键 + 喇叭图标键                            */
  /* ---------------------------------------------------------------- */

  private drawSkillButtons(ctx: CanvasRenderingContext2D, _model: CanvasHudModel): void {
    this.drawSkillButton(ctx, this.skills.multi, 'skillBlue', '连发', this.multiBadge);
    this.drawSkillButton(ctx, this.skills.triple, 'skillOrange', '分裂', this.tripleBadge);

    // 右下角音响图标键（全局唯一一处静音开关）
    const side = this.sideRect;
    this.paintPlate(ctx, 'btnSide', side, COLOR_GLASS_DARK);
    this.paintSprite(
      ctx,
      this.lastMuted ? 'iconSoundOff' : 'iconSoundOn',
      side.x + side.width / 2 - 12,
      side.y + side.height / 2 - 12,
      24,
      24,
    );
  }

  private drawSkillButton(
    ctx: CanvasRenderingContext2D,
    rect: HudRect,
    plateKey: string,
    label: string,
    badge: string,
  ): void {
    this.paintPlate(ctx, plateKey, rect, plateKey === 'skillBlue' ? COLOR_SKILL_BLUE : COLOR_SKILL_ORANGE);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rect.x + rect.width / 2, rect.y + rect.height - 18);

    // 右上角圆形数字角标
    const badgeSize = 28;
    const bx = rect.x + rect.width - badgeSize + 2;
    const by = rect.y - 2;
    this.paintSprite(ctx, 'badge', bx, by, badgeSize, badgeSize);
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = COLOR_TEXT;
    ctx.fillText(badge, bx + badgeSize / 2, by + badgeSize / 2 + 1);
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
  /* 通用弹窗（圆角玻璃拟态）                                          */
  /* ---------------------------------------------------------------- */

  private drawModal(ctx: CanvasRenderingContext2D, modal: CanvasModalModel): void {
    this.drawScrim(ctx);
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
      this.drawActionButton(ctx, actionX, y, MODAL_ACTION_WIDTH, MODAL_ACTION_HEIGHT, action.label, !!action.primary);
    }

    this.drawCloseButton(ctx, MODAL_PANEL.x + MODAL_PANEL.width - 64, MODAL_PANEL.y + 12);
  }

  private drawActionButton(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    primary: boolean,
  ): void {
    this.paintPlate(ctx, primary ? 'btnPrimary' : 'btnSecondary', { x, y, width: w, height: h }, primary ? COLOR_ACCENT : COLOR_GLASS_DARK);
    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = primary ? 'bold 24px sans-serif' : '22px sans-serif';
    ctx.fillText(label, x + w / 2, y + h / 2);
  }

  private drawCloseButton(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    this.paintPlate(ctx, 'btnClose', { x, y, width: 56, height: 48 }, COLOR_GLASS_DARK);
    this.paintSprite(ctx, 'iconClose', x + 18, y + 14, 20, 20);
  }

  /* ---------------------------------------------------------------- */
  /* 皮肤商店（每行带皮肤缩略预览）                                    */
  /* ---------------------------------------------------------------- */

  private drawShop(ctx: CanvasRenderingContext2D, shop: CanvasShopModel): void {
    this.drawScrim(ctx);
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
      this.drawActionButton(ctx, actionX, by, SHOP_ACTION_WIDTH, SHOP_ACTION_HEIGHT, label, action === 'equip');
    }

    this.drawCloseButton(ctx, SHOP_PANEL.x + SHOP_PANEL.width - 64, SHOP_PANEL.y + 12);
  }

  /* ---------------------------------------------------------------- */
  /* 三选一词条卡片（专属色块徽章 + 关键词高亮标签）                    */
  /* ---------------------------------------------------------------- */

  private drawRogueChoice(ctx: CanvasRenderingContext2D, rogue: CanvasRogueModel): void {
    this.drawScrim(ctx);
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
  /* 选关面板（经典 20 关 / Step 3 挑战关分页 + 最佳用时）              */
  /* ---------------------------------------------------------------- */

  private drawLevelSelect(ctx: CanvasRenderingContext2D, model: CanvasLevelSelectModel): void {
    this.drawScrim(ctx);
    this.paintPlate(ctx, 'levelPanel', LEVEL_PANEL, COLOR_PANEL_SOLID);

    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText('选择关卡', this.layout.width / 2, LEVEL_PANEL.y + 28);

    // 分页切换
    const tabs: readonly { key: 'classic' | 'step3'; label: string }[] = [
      { key: 'classic', label: '经典 20 关' },
      { key: 'step3', label: 'Step 3 挑战关' },
    ];
    for (let i = 0; i < tabs.length; i += 1) {
      const tab = tabs[i]!;
      const rect = levelTabRect(i);
      const active = model.tab === tab.key;
      this.paintPlate(ctx, active ? 'levelTabActive' : 'levelTabIdle', rect, active ? COLOR_ACCENT : COLOR_GLASS_DARK);
      ctx.fillStyle = active ? '#06281f' : COLOR_TEXT_DIM;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = active ? 'bold 20px sans-serif' : '19px sans-serif';
      ctx.fillText(tab.label, rect.x + rect.width / 2, rect.y + rect.height / 2);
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
    ctx.fillText(`第 ${String(model.currentNo).padStart(2, '0')} 关 · ${model.currentName}`, LEVEL_PANEL.x + 44, infoY + 18);
    ctx.font = '19px sans-serif';
    const statusText = !model.currentUnlocked
      ? '尚未解锁'
      : model.currentCleared
        ? '已通关'
        : '未通关';
    ctx.fillStyle = !model.currentUnlocked ? COLOR_TEXT_DIM : model.currentCleared ? COLOR_ACCENT : COLOR_GOLD;
    ctx.fillText(statusText, LEVEL_PANEL.x + 44, infoY + 56);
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
      this.paintPlate(ctx, key, rect, tile.unlocked ? COLOR_GLASS_DARK : 'rgba(12, 16, 34, 0.9)');
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillStyle = tile.unlocked ? COLOR_TEXT : COLOR_TEXT_DIM;
      ctx.fillText(String(tile.no).padStart(2, '0'), rect.x + 10, rect.y + 8);
      if (tile.cleared) {
        this.paintSprite(ctx, 'iconCheck', rect.x + rect.width - 26, rect.y + 8, 16, 16);
      } else if (!tile.unlocked) {
        this.paintSprite(ctx, 'iconLock', rect.x + rect.width - 26, rect.y + 8, 16, 16);
      }
      ctx.font = '13px sans-serif';
      ctx.fillStyle = COLOR_TEXT_DIM;
      ctx.fillText(tile.name, rect.x + 10, rect.y + 34);
    }

    this.drawCloseButton(ctx, LEVEL_PANEL.x + LEVEL_PANEL.width - 64, LEVEL_PANEL.y + 12);
  }

  private drawScrim(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(4, 6, 14, 0.72)';
    ctx.fillRect(0, 0, this.layout.width, this.layout.height);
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
    bake('skillBlue', this.skills.multi.width, this.skills.multi.height, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 22, '#3b82f6', '#1d3f9e', 'rgba(191, 219, 254, 0.8)');
      drawMultiLaunchIcon(ctx, w / 2, h / 2 - 12, 30);
    });
    bake('skillOrange', this.skills.triple.width, this.skills.triple.height, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 22, '#fb923c', '#b3410f', 'rgba(254, 215, 170, 0.85)');
      drawTripleSplitIcon(ctx, w / 2, h / 2 - 12, 30);
    });
    bake('btnSide', SIDE_BUTTON_SIZE, SIDE_BUTTON_SIZE, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 18, '#22346e', '#0c1638', 'rgba(150,190,255,0.55)');
    });
    bake('badge', 28, 28, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w * 0.35, h * 0.3, 1, w / 2, h / 2, w / 2);
      g.addColorStop(0, '#2b3a78');
      g.addColorStop(1, '#0b1230');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 1.5, 0, Math.PI * 2);
      ctx.stroke();
    });

    // —— 图标 ——
    bake('iconPause', 16, 16, drawPauseIcon);
    bake('iconShop', 18, 18, drawShopIcon);
    bake('iconCoin', 20, 20, drawCoinIcon);
    bake('iconSoundOn', 24, 24, (ctx, w, h) => drawSpeakerIcon(ctx, w, h, false));
    bake('iconSoundOff', 24, 24, (ctx, w, h) => drawSpeakerIcon(ctx, w, h, true));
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
    bake('levelTabActive', 280, 52, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 16, '#34d3c0', '#12796e', 'rgba(204, 251, 241, 0.9)');
    });
    bake('levelTabIdle', 280, 52, (ctx, w, h) => {
      arcadeKey(ctx, w, h, 16, '#22346e', '#0c1638', 'rgba(150,190,255,0.45)');
    });
    bake('levelTileIdle', 108, 60, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(24, 36, 78, 0.92)', 'rgba(124, 162, 255, 0.4)');
    });
    bake('levelTileCurrent', 108, 60, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(18, 66, 78, 0.95)', 'rgba(78, 205, 196, 0.95)');
    });
    bake('levelTileLocked', 108, 60, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 12, 'rgba(12, 16, 34, 0.9)', 'rgba(124, 162, 255, 0.18)');
    });
    bake('aimHint', 340, 44, (ctx, w, h) => {
      glassCapsule(ctx, w, h, 20, 'rgba(10, 18, 46, 0.62)', 'rgba(124, 162, 255, 0.7)');
    });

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

/** 蓝技能图标：三颗球扇形连发。 */
function drawMultiLaunchIcon(ctx: SkinDrawContext, cx: number, cy: number, size: number): void {
  ctx.fillStyle = '#ffffff';
  const r = size * 0.16;
  const points: readonly [number, number][] = [
    [-0.36, 0.16],
    [0, -0.16],
    [0.36, 0.16],
  ];
  for (const [dx, dy] of points) {
    ctx.beginPath();
    ctx.arc(cx + dx * size, cy + dy * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (const [dx, dy] of points) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * size, cy + dy * size - r - 2);
    ctx.lineTo(cx + dx * size * 1.2, cy + dy * size - r - size * 0.22);
    ctx.stroke();
  }
}

/** 橙技能图标：一颗球三叉分裂。 */
function drawTripleSplitIcon(ctx: SkinDrawContext, cx: number, cy: number, size: number): void {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy + size * 0.22, size * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  const tips: readonly [number, number][] = [
    [-0.34, -0.3],
    [0, -0.44],
    [0.34, -0.3],
  ];
  for (const [dx, dy] of tips) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + size * 0.06);
    ctx.lineTo(cx + dx * size, cy + dy * size);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + dx * size, cy + dy * size, size * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }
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
