/**
 * 《碎砖大裂变》(Brick Fission) — DOM HUD 控制器
 *
 * 集中管理顶部栏、底栏 select 与结算弹窗的全部 DOM 访问，
 * `main.ts` 只面对语义方法。遵守 docs/04 红线：
 * 游戏 UI 禁止动态代码执行与字符串注入式 DOM 写入，弹窗按钮一律 createElement。
 */
import { PADDLE_SKIN_IDS, SkinRegistry } from '../game/render/SkinRegistry.js';
import { rogueBadgeFor } from '../game/render/rogueBadges.js';
import { formatDuration } from './format.js';
import { rollNumber } from './rollNumber.js';

export interface HudCallbacks {
  onSpeedCycle(): void;
  onRestart(): void;
  onPauseToggle(): void;
  onLevelChange(index: number): void;
  onSkinChange(skinId: string): void;
  onShopOpen(): void;
  onSettingsOpen(): void;
}

export interface ModalAction {
  label: string;
  primary?: boolean;
  onClick(): void;
}

/**
 * 结算明细（过关弹窗专用）。
 *
 * 星级逐颗弹入，用时 / 最佳 / 金币明细在星级之后展示。
 */
export interface ModalDetail {
  /** 本局星级（0~3）。 */
  stars: number;
  /** 本局用时（秒）。 */
  elapsedSec: number;
  /** 结算后的最佳用时（秒）；无则 null。 */
  bestTimeSec: number | null;
  /** 是否刷新了最佳用时纪录。 */
  newBestTime: boolean;
  /** 金币明细：基础（通关底薪）+ 剩余奖励（剩余比例 / 首通 / 全清）+ 星级奖励 = 到账总额。 */
  coinBreakdown: { base: number; remaining: number; star: number; total: number };
  /** 可选的额外入口（如「生成挑战码」）；为 null 时不渲染。 */
  extraLabel?: string | null;
  /** 额外入口回调。 */
  onExtra?: () => void;
}

/**
 * 弹窗动作按钮数量上限（微信端 Canvas 弹窗同口径：≤ 3）。
 */
const MAX_MODAL_ACTIONS = 3;

/** 皮肤商店条目（`docs/04` §3.1 商业化循环 ③）。 */
export interface SkinShopEntry {
  id: string;
  name: string;
  price: number;
  unlocked: boolean;
  equipped: boolean;
  canTrial: boolean;
}

/** Milestone 7 / Step 3：三选一词条卡片（Web HUD 与 Canvas HUD 共用同一份语义）。 */
export interface RogueCard {
  id: string;
  name: string;
  description: string;
}

export interface SkinShopActions {
  onUnlock(skinId: string): void;
  onTrial(skinId: string): void;
  onEquip(skinId: string): void;
  onClose(): void;
}

export class HudController {
  private readonly btnSpeed: HTMLButtonElement;
  private readonly btnRestart: HTMLButtonElement;
  private readonly btnPause: HTMLButtonElement;
  /** 暂停标签上次写入值，用于跳过无变化的 DOM 写入。 */
  private lastPaused: boolean | null = null;
  /** 脏值缓存：金币数未变化时不触碰 DOM（每帧同步场景）。 */
  private lastCoins: number | null = null;
  private readonly levelNo: HTMLElement;
  private readonly levelName: HTMLElement;
  private readonly comboPulse: HTMLElement;
  private readonly skins = new SkinRegistry();
  /** 连击脉冲：上一次写入的连击数与隐藏定时器。 */
  private lastCombo = 0;
  private comboTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly levelSelect: HTMLSelectElement;
  private readonly skinSelect: HTMLSelectElement;
  private readonly coinCount: HTMLElement;
  private readonly btnShop: HTMLButtonElement;
  private readonly modalMask: HTMLElement;
  private readonly modalTitle: HTMLElement;
  private readonly modalBody: HTMLElement;
  private readonly modalActions: HTMLElement;
  private readonly modalStars: HTMLElement;
  private readonly modalDetail: HTMLElement;
  private readonly starEls: HTMLElement[];
  private readonly shopPanel: HTMLElement;
  /* Milestone 5 / Step 2：Fever 能量条 */
  private readonly feverBar: HTMLElement;
  private readonly feverFill: HTMLElement;
  private readonly feverLabel: HTMLElement;
  private lastFeverPercent = -1;
  private lastFeverActive: boolean | null = null;
  private lastFeverLabel = '';
  /* Milestone 7 / Step 3：Boss 血条与三选一卡片面板 */
  private readonly bossBar: HTMLElement;
  private readonly bossFill: HTMLElement;
  private readonly bossShieldFill: HTMLElement;
  private readonly bossLabel: HTMLElement;
  private lastBossHp = -1;
  private lastBossShield = -1;
  private lastBossLabel = '';
  private lastBossVisible: boolean | null = null;
  private readonly roguePanel: HTMLElement;
  private readonly rogueCards: HTMLElement;

  constructor(callbacks: HudCallbacks) {
    const $ = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`HUD 缺少必需元素 #${id}`);
      return el as T;
    };

    this.btnSpeed = $<HTMLButtonElement>('btn-speed');
    this.btnRestart = $<HTMLButtonElement>('btn-restart');
    this.btnPause = $<HTMLButtonElement>('btn-pause');
    this.levelNo = $('level-no');
    this.levelName = $('level-name');
    this.comboPulse = $('combo-pulse');
    this.levelSelect = $<HTMLSelectElement>('level-select');
    this.skinSelect = $<HTMLSelectElement>('skin-select');
    this.coinCount = $('coin-count');
    this.btnShop = $<HTMLButtonElement>('btn-shop');
    this.modalMask = $('modal-mask');
    this.modalTitle = $('modal-title');
    this.modalBody = $('modal-body');
    this.modalActions = $('modal-actions');
    this.modalStars = $('modal-stars');
    this.modalDetail = $('modal-detail');
    this.starEls = Array.from(this.modalStars.querySelectorAll<HTMLElement>('.clear-star'));
    this.shopPanel = $('shop-panel');
    this.feverBar = $('fever-bar');
    this.feverFill = $('fever-fill');
    this.feverLabel = $('fever-label');
    this.bossBar = $('boss-bar');
    this.bossFill = $('boss-fill');
    this.bossShieldFill = $('boss-shield-fill');
    this.bossLabel = $('boss-label');
    this.roguePanel = $('rogue-panel');
    this.rogueCards = $('rogue-cards');

    this.btnSpeed.addEventListener('click', callbacks.onSpeedCycle);
    this.btnRestart.addEventListener('click', callbacks.onRestart);
    this.btnPause.addEventListener('click', callbacks.onPauseToggle);
    this.levelSelect.addEventListener('change', () => {
      callbacks.onLevelChange(this.levelSelect.selectedIndex);
    });
    this.skinSelect.addEventListener('change', () => {
      callbacks.onSkinChange(this.skinSelect.value);
    });
    this.btnShop.addEventListener('click', () => callbacks.onShopOpen());
    document.getElementById('btn-settings')?.addEventListener('click', () => callbacks.onSettingsOpen());
  }

  /**
   * 填充选关下拉（不触发 change 事件）。
   *
   * @param unlockedCount 已解锁关卡数（1-based 语义：unlockedLevel = N 表示前 N 关可玩）。
   */
  fillLevelSelect(names: readonly string[], selectedIndex: number, unlockedCount = names.length): void {
    this.levelSelect.replaceChildren();
    names.forEach((name, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      const locked = i >= unlockedCount;
      opt.textContent = locked
        ? `${String(i + 1).padStart(2, '0')} · 🔒 ${name}`
        : `${String(i + 1).padStart(2, '0')} · ${name}`;
      opt.disabled = locked;
      this.levelSelect.appendChild(opt);
    });
    this.levelSelect.selectedIndex = selectedIndex;
  }

  /**
   * 填充皮肤下拉。
   *
   * @param unlockedSkins 已解锁皮肤 ID 列表；未解锁项显示 🔒 并禁用（引导玩家去商店）。
   */
  fillSkinSelect(
    labels: Readonly<Record<string, string>>,
    selectedId: string,
    unlockedSkins: readonly string[] = PADDLE_SKIN_IDS,
  ): void {
    this.skinSelect.replaceChildren();
    for (const id of PADDLE_SKIN_IDS) {
      const opt = document.createElement('option');
      opt.value = id;
      const locked = !unlockedSkins.includes(id);
      opt.textContent = locked ? `🔒 ${labels[id] ?? id}` : (labels[id] ?? id);
      opt.disabled = locked;
      this.skinSelect.appendChild(opt);
    }
    this.skinSelect.value = selectedId;
  }

  setLevelNo(no: number): void {
    this.levelNo.textContent = String(no).padStart(2, '0');
  }

  /** 顶栏关卡名（与关卡序号拼成「第 01 关 · 蝴蝶」徽标）。 */
  setLevelName(name: string): void {
    if (this.levelName.textContent === name) return;
    this.levelName.textContent = name;
  }

  /**
   * 街机连击脉冲（舞台中下侧，不挡砖阵与挡板）。
   *
   * 只有连击**增长**且达到 5 才打出 `×N`；数值未变时不触碰 DOM。
   */
  setCombo(combo: number): void {
    if (combo === this.lastCombo) return;
    const increased = combo > this.lastCombo;
    this.lastCombo = combo;
    if (!increased || combo < 5) return;
    this.comboPulse.textContent = `×${combo}`;
    this.comboPulse.classList.add('show');
    if (this.comboTimer !== null) clearTimeout(this.comboTimer);
    this.comboTimer = setTimeout(() => {
      this.comboPulse.classList.remove('show');
      this.comboTimer = null;
    }, 650);
  }

  setSpeedLabel(multiplier: 1 | 2 | 3): void {
    this.btnSpeed.textContent = `${multiplier}x`;
  }

  setPausedLabel(paused: boolean): void {
    // 每帧同步时避免重复写 DOM（文本未变则不触碰）。
    if (this.lastPaused === paused) return;
    this.lastPaused = paused;
    this.btnPause.textContent = paused ? '▶' : '||';
  }

  /** 金币数（`docs/04` §3.1：解锁皮肤与过关奖励使用）。 */
  setCoins(coins: number): void {
    const value = Math.max(0, Math.floor(coins));
    if (this.lastCoins === value) return;
    this.lastCoins = value;
    rollNumber(this.coinCount, value);
  }

  /**
   * 显示结算/提示弹窗。
   *
   * @param detail 过关结算明细（星级 / 用时 / 最佳 / 金币明细）；省略则不渲染明细区。
   *
   * 弹窗动作上限为 3（多出的动作会被丢弃），保证弹窗不会挤成按钮墙。
   */
  showModal(
    title: string,
    body: string,
    actions: readonly ModalAction[],
    detail?: ModalDetail,
  ): void {
    this.modalTitle.textContent = title;
    this.modalBody.textContent = body;
    this.modalBody.classList.toggle('hidden', body.length === 0);
    this.modalActions.replaceChildren();
    for (const action of actions.slice(0, MAX_MODAL_ACTIONS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = action.primary ? 'modal-btn primary' : 'modal-btn';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        this.hideModal();
        action.onClick();
      });
      this.modalActions.appendChild(btn);
    }
    this.renderStars(detail);
    this.renderDetail(detail);
    this.modalMask.classList.remove('hidden');
  }

  /**
   * 渲染星级（逐颗弹入，间隔约 180ms；未达成星为暗玻璃）。
   */
  private renderStars(detail?: ModalDetail): void {
    if (!detail) {
      this.modalStars.classList.add('hidden');
      return;
    }
    this.modalStars.classList.remove('hidden');
    const stars = Math.max(0, Math.min(3, Math.round(detail.stars)));
    this.starEls.forEach((el, i) => {
      el.classList.remove('on', 'off', 'pop');
      el.classList.add(i < stars ? 'on' : 'off');
      el.style.animationDelay = `${i * 180}ms`;
    });
    // 强制重排后触发弹入动画（保证每次弹窗都重放）
    void this.modalStars.offsetWidth;
    this.starEls.forEach((el) => el.classList.add('pop'));
  }

  /** 渲染结算明细（用时 / 最佳 / 金币明细 + 可选额外入口）。 */
  private renderDetail(detail?: ModalDetail): void {
    if (!detail) {
      this.modalDetail.classList.add('hidden');
      this.modalDetail.replaceChildren();
      return;
    }
    this.modalDetail.classList.remove('hidden');
    this.modalDetail.replaceChildren();

    const timeRow = document.createElement('div');
    timeRow.className = 'detail-row';
    timeRow.append(
      this.detailKey('用时'),
      this.detailValue(formatDuration(detail.elapsedSec)),
    );
    this.modalDetail.appendChild(timeRow);

    const bestRow = document.createElement('div');
    bestRow.className = 'detail-row';
    const bestValue = this.detailValue(
      detail.bestTimeSec !== null ? formatDuration(detail.bestTimeSec) : '--:--',
    );
    if (detail.newBestTime) {
      const tag = document.createElement('em');
      tag.className = 'record-tag';
      tag.textContent = '新纪录！';
      bestValue.appendChild(tag);
    }
    bestRow.append(this.detailKey('最佳'), bestValue);
    this.modalDetail.appendChild(bestRow);

    const coinRow = document.createElement('div');
    coinRow.className = 'detail-row';
    coinRow.append(
      this.detailKey('金币'),
      this.detailValue(
        `+${detail.coinBreakdown.total} = 基础 ${detail.coinBreakdown.base} + 剩余奖励 ${detail.coinBreakdown.remaining} + 星级 ${detail.coinBreakdown.star}`,
      ),
    );
    this.modalDetail.appendChild(coinRow);

    if (detail.extraLabel) {
      const extra = document.createElement('button');
      extra.type = 'button';
      extra.className = 'detail-link';
      extra.id = 'modal-extra';
      extra.textContent = detail.extraLabel;
      extra.addEventListener('click', () => {
        this.hideModal();
        detail.onExtra?.();
      });
      this.modalDetail.appendChild(extra);
    }
  }

  /** 明细行左列。 */
  private detailKey(label: string): HTMLElement {
    const el = document.createElement('span');
    el.className = 'detail-key';
    el.textContent = label;
    return el;
  }

  /** 明细行右列。 */
  private detailValue(text: string): HTMLElement {
    const el = document.createElement('span');
    el.className = 'detail-val';
    el.textContent = text;
    return el;
  }

  hideModal(): void {
    this.modalMask.classList.add('hidden');
    this.modalStars.classList.add('hidden');
    this.modalDetail.classList.add('hidden');
  }

  /**
   * Milestone 5 / Step 2：Fever 能量条同步。
   *
   * @param energy 当前能量（0 ~ maxEnergy）
   * @param maxEnergy 能量上限
   * @param active Fever 是否处于暴走状态
   */
  setFever(energy: number, maxEnergy: number, active: boolean): void {
    const ratio = maxEnergy > 0 ? Math.max(0, Math.min(1, energy / maxEnergy)) : 0;
    const percent = Math.round(ratio * 100);
    if (percent !== this.lastFeverPercent) {
      this.lastFeverPercent = percent;
      this.feverFill.style.width = `${percent}%`;
    }
    if (active !== this.lastFeverActive) {
      this.lastFeverActive = active;
      this.feverBar.classList.toggle('active', active);
    }
    // 能量为 0 且未激活时隐藏整条进度条（保持画面干净）
    this.feverBar.classList.toggle('visible', active || percent > 0);
    const label = active ? 'FEVER 暴走中' : 'FEVER';
    if (label !== this.lastFeverLabel) {
      this.lastFeverLabel = label;
      this.feverLabel.textContent = label;
    }
  }

  /**
   * Milestone 7 / Step 3：像素 Boss 血条同步。
   *
   * @param snapshot Boss 快照；传 null 表示本关没有 Boss（隐藏血条）。
   */
  setBoss(snapshot: {
    name: string;
    hp: number;
    maxHp: number;
    shieldHp: number;
    shieldMaxHp: number;
    phase: number;
    active: boolean;
  } | null): void {
    if (!snapshot || !snapshot.active || snapshot.maxHp <= 0) {
      if (this.lastBossVisible !== false) {
        this.lastBossVisible = false;
        this.bossBar.classList.remove('visible');
      }
      return;
    }
    if (this.lastBossVisible !== true) {
      this.lastBossVisible = true;
      this.bossBar.classList.add('visible');
    }
    const hp = Math.max(0, Math.round(snapshot.hp));
    if (hp !== this.lastBossHp) {
      this.lastBossHp = hp;
      const ratio = snapshot.maxHp > 0 ? Math.max(0, Math.min(1, hp / snapshot.maxHp)) : 0;
      this.bossFill.style.width = `${Math.round(ratio * 100)}%`;
    }
    const shield = Math.max(0, Math.round(snapshot.shieldHp));
    if (shield !== this.lastBossShield) {
      this.lastBossShield = shield;
      const ratio = snapshot.shieldMaxHp > 0 ? Math.max(0, Math.min(1, shield / snapshot.shieldMaxHp)) : 0;
      this.bossShieldFill.style.width = `${Math.round(ratio * 100)}%`;
    }
    const label = `${snapshot.name} · 阶段 ${snapshot.phase} · ${hp}/${snapshot.maxHp}`;
    if (label !== this.lastBossLabel) {
      this.lastBossLabel = label;
      this.bossLabel.textContent = label;
    }
  }

  /**
   * Milestone 7 / Step 3：显示「三选一」词条卡片面板。
   *
   * 面板是模态的（覆盖战场），玩家点击一张卡片后立即回调 `onPick`，
   * 引擎恢复战斗。
   */
  showRogueChoice(cards: readonly RogueCard[], onPick: (id: string) => void): void {
    this.rogueCards.replaceChildren();
    for (const card of cards) {
      const badge = rogueBadgeFor(card.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rogue-card';
      btn.dataset.buffId = card.id;

      const icon = document.createElement('span');
      icon.className = 'rogue-badge';
      icon.style.background = badge.color;
      icon.textContent = badge.tag.slice(0, 1);

      const head = document.createElement('span');
      head.className = 'rogue-card-head';
      const name = document.createElement('span');
      name.className = 'rogue-card-name';
      name.textContent = card.name;
      const tag = document.createElement('span');
      tag.className = 'rogue-tag';
      tag.style.background = badge.color;
      tag.textContent = badge.tag;
      head.appendChild(name);
      head.appendChild(tag);

      const desc = document.createElement('span');
      desc.className = 'rogue-card-desc';
      desc.textContent = card.description;

      btn.appendChild(icon);
      btn.appendChild(head);
      btn.appendChild(desc);
      btn.addEventListener('click', () => {
        this.hideRogueChoice();
        onPick(card.id);
      });
      this.rogueCards.appendChild(btn);
    }
    this.roguePanel.classList.remove('hidden');
  }

  /** 隐藏三选一面板。 */
  hideRogueChoice(): void {
    this.roguePanel.classList.add('hidden');
  }

  /** 三选一面板是否可见。 */
  get isRogueChoiceVisible(): boolean {
    return !this.roguePanel.classList.contains('hidden');
  }

  get isModalVisible(): boolean {
    return !this.modalMask.classList.contains('hidden');
  }

  /**
   * 显示皮肤商店（`docs/04` §3.1 商业化循环 ③）。
   *
   * 规则：
   *   - 已解锁 → 直接装备；
   *   - 未解锁且金币足够 → 金币解锁（扣币后永久拥有）；
   *   - 未解锁且金币不足 → 可观看激励广告免费试用 1 局（试用不写入存档）。
   */
  showSkinShop(entries: readonly SkinShopEntry[], shopActions: SkinShopActions): void {
    const title = document.createElement('h2');
    title.className = 'shop-title';
    title.textContent = '皮肤商店';

    const list = document.createElement('div');
    list.className = 'shop-list';
    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'shop-row';

      // 直接预览绘制出该款挡板皮肤缩略样式
      row.appendChild(this.makeSkinPreview(entry.id));

      const name = document.createElement('span');
      name.className = 'shop-name';
      name.textContent = entry.name;
      row.appendChild(name);

      const price = document.createElement('span');
      price.className = 'shop-price';
      price.textContent = entry.unlocked
        ? (entry.equipped ? '已装备' : '已解锁')
        : `${entry.price} 金币`;
      row.appendChild(price);

      const actions = document.createElement('div');
      actions.className = 'shop-actions';

      if (entry.unlocked) {
        const equip = document.createElement('button');
        equip.type = 'button';
        equip.className = entry.equipped ? 'shop-btn disabled' : 'shop-btn';
        equip.textContent = entry.equipped ? '使用中' : '装备';
        equip.addEventListener('click', () => {
          this.hideSkinShop();
          shopActions.onEquip(entry.id);
        });
        actions.appendChild(equip);
      } else {
        const unlock = document.createElement('button');
        unlock.type = 'button';
        unlock.className = 'shop-btn';
        unlock.textContent = `解锁 ${entry.price}`;
        unlock.addEventListener('click', () => {
          this.hideSkinShop();
          shopActions.onUnlock(entry.id);
        });
        actions.appendChild(unlock);

        if (entry.canTrial) {
          const trial = document.createElement('button');
          trial.type = 'button';
          trial.className = 'shop-btn ghost';
          trial.textContent = '看激励试用';
          trial.addEventListener('click', () => {
            this.hideSkinShop();
            shopActions.onTrial(entry.id);
          });
          actions.appendChild(trial);
        }
      }
      row.appendChild(actions);
      list.appendChild(row);
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'shop-btn ghost';
    close.textContent = '关闭';
    close.addEventListener('click', () => {
      this.hideSkinShop();
      shopActions.onClose();
    });

    this.shopPanel.replaceChildren(title, list, close);
    this.shopPanel.classList.remove('hidden');
  }

  /** 用 SkinRegistry 在小画布上直接画出该款挡板皮肤缩略预览。 */
  private makeSkinPreview(skinId: string): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.className = 'shop-preview';
    canvas.width = 232;
    canvas.height = 36;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      this.skins.get(skinId).draw(ctx, 116, 18);
    }
    return canvas;
  }

  hideSkinShop(): void {
    this.shopPanel.classList.add('hidden');
  }

  get isShopVisible(): boolean {
    return !this.shopPanel.classList.contains('hidden');
  }
}
