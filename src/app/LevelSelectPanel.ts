/**
 * 《碎砖大裂变》(Brick Fission) — Web 选关面板
 *
 * 五个页签：4 个章节（每章 10 关）+ 1 个试炼页签。
 *
 * - 章节页签：显示该章 10 关的卡片（全局序号 01~40、关卡名、已得星级、
 *   最佳用时、锁定状态）；
 * - 试炼页签：3 个 Step 3 演示关 + 4 个裂变试炼关，显示关卡名、
 *   机制徽章（激光 / 护网 / 再生 / Boss / 肉鸽）、星级与最佳用时。
 *
 * 页签文案、章节归属、章节名一律取自 `src/game/levels/chapters.ts`
 * （微信端 Canvas HUD 共用同一份划分），Web 端不再自造章节数据。
 *
 * 面板本身不含任何存档读写，锁定判定与星级查询由宿主（`main.ts`）提供。
 */
import {
  LEVEL_TAB_COUNT,
  LEVEL_TAB_LABELS,
  TRIAL_TAB_INDEX,
  chapterName,
} from '../game/levels/chapters.js';
import { formatDuration } from './format.js';

/** 一个可选关卡条目。 */
export interface LevelSelectEntry {
  /** 全局关卡序号（0 基：0~39 内置 / 40~42 Step 3 / 43~46 裂变试炼）。 */
  index: number;
  /** 卡片上的序号文案（章节关为全局编号 01~40，试炼关为「试炼 01」）。 */
  no: string;
  /** 关卡名。 */
  name: string;
  /** 是否锁定（锁定卡片不可点击）。 */
  locked: boolean;
  /** 已得星级（0~3）。 */
  stars: number;
  /** 最佳用时（秒）；未通关为 null。 */
  bestTimeSec: number | null;
  /** 机制徽章文案。 */
  chips: readonly string[];
}

export interface LevelSelectCallbacks {
  /** 玩家选中一关。 */
  onSelect(index: number): void;
  /** 关闭面板。 */
  onClose(): void;
}

/** 打开面板时的一次性参数。 */
export interface LevelSelectOpenOptions {
  /** 每章的关卡条目（顺序对应第 1~4 章）。 */
  chapters: readonly (readonly LevelSelectEntry[])[];
  /** 试炼关条目（Step 3 演示关 + 裂变试炼关）。 */
  trial: readonly LevelSelectEntry[];
  /** 已获得星数（全关卡口径）。 */
  earnedStars: number;
  /** 星数上限（全关卡口径）。 */
  totalStars: number;
  /** 底部按钮文案（返回标题 / 返回游戏）。 */
  backLabel: string;
  /** 打开时选中的页签（章节索引；`TRIAL_TAB_INDEX` 表示试炼页签）。 */
  tab: number;
}

/** 试炼页签的章节名（试炼关不在内置章节划分内，单独给一个标题）。 */
const TRIAL_TAB_TITLE = '裂变试炼';

export class LevelSelectPanel {
  private readonly root: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly summary: HTMLElement;
  private readonly chapterNameEl: HTMLElement;
  private readonly chapterStarsEl: HTMLElement;
  private readonly tabButtons: HTMLButtonElement[] = [];
  private readonly closeBtn: HTMLButtonElement;
  private readonly callbacks: LevelSelectCallbacks;
  private tab = 0;
  private chapters: readonly (readonly LevelSelectEntry[])[] = [];
  private trialEntries: readonly LevelSelectEntry[] = [];

  constructor(callbacks: LevelSelectCallbacks) {
    const $ = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`选关面板缺少必需元素 #${id}`);
      return el as T;
    };
    this.callbacks = callbacks;
    this.root = $('level-panel');
    this.grid = $('level-grid');
    this.summary = $('level-star-summary');
    this.chapterNameEl = $('level-chapter-name');
    this.chapterStarsEl = $('level-chapter-stars');
    this.closeBtn = $<HTMLButtonElement>('btn-level-close');

    for (let i = 0; i < LEVEL_TAB_COUNT; i += 1) {
      const isTrial = i === TRIAL_TAB_INDEX;
      const btn = $<HTMLButtonElement>(isTrial ? 'tab-trial' : `tab-chapter-${i + 1}`);
      // 页签文案只来自共享章节模块，HTML 里不写死第二份。
      btn.textContent = LEVEL_TAB_LABELS[i] ?? '';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', 'false');
      btn.addEventListener('click', () => this.setTab(i));
      this.tabButtons.push(btn);
    }

    this.closeBtn.addEventListener('click', () => callbacks.onClose());
  }

  /**
   * 打开面板。
   *
   * @param options 章节条目、试炼条目、星级统计、默认页签等。
   */
  open(options: LevelSelectOpenOptions): void {
    this.chapters = options.chapters;
    this.trialEntries = options.trial;
    this.summary.textContent = `已获得星数 ${options.earnedStars} / ${options.totalStars}`;
    this.closeBtn.textContent = options.backLabel;
    this.setTab(options.tab);
    this.root.classList.add('show');
  }

  close(): void {
    this.root.classList.remove('show');
  }

  get isVisible(): boolean {
    return this.root.classList.contains('show');
  }

  /** 当前选中的页签索引（章节索引；`TRIAL_TAB_INDEX` 表示试炼页签）。 */
  get currentTab(): number {
    return this.tab;
  }

  /** 切换页签并重绘网格。 */
  private setTab(tab: number): void {
    const safe = Math.max(0, Math.min(LEVEL_TAB_COUNT - 1, Math.trunc(tab)));
    this.tab = safe;
    for (let i = 0; i < this.tabButtons.length; i += 1) {
      const btn = this.tabButtons[i];
      if (!btn) continue;
      btn.classList.toggle('active', i === safe);
      btn.setAttribute('aria-selected', i === safe ? 'true' : 'false');
    }
    const isTrial = safe === TRIAL_TAB_INDEX;
    const entries = isTrial ? this.trialEntries : (this.chapters[safe] ?? []);
    this.renderChapterHead(isTrial ? TRIAL_TAB_TITLE : chapterName(safe), entries);
    this.render(entries, isTrial);
  }

  /** 渲染章节标题条：章节名 + 该章星数进度（如「星尘初裂 · ★ 12/30」）。 */
  private renderChapterHead(title: string, entries: readonly LevelSelectEntry[]): void {
    let earned = 0;
    for (const entry of entries) earned += entry.stars;
    const max = entries.length * 3;
    this.chapterNameEl.textContent = title;
    this.chapterStarsEl.textContent = `★ ${earned} / ${max}`;
  }

  /** 渲染关卡网格。 */
  private render(entries: readonly LevelSelectEntry[], isTrial: boolean): void {
    this.grid.replaceChildren();
    this.grid.classList.toggle('trial', isTrial);
    for (const entry of entries) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card';
      if (entry.locked) {
        card.classList.add('locked');
        card.setAttribute('aria-disabled', 'true');
      }
      card.dataset.levelIndex = String(entry.index);

      const no = document.createElement('span');
      no.className = 'level-card-no';
      // 锁定关仍显示全局序号（另附锁标），方便玩家知道自己在第几关。
      no.textContent = entry.no;
      if (entry.locked) {
        const lock = document.createElement('i');
        lock.className = 'level-card-lock';
        lock.textContent = '🔒';
        lock.setAttribute('aria-hidden', 'true');
        no.appendChild(lock);
      }

      const name = document.createElement('span');
      name.className = 'level-card-name';
      name.textContent = entry.name;

      const stars = document.createElement('span');
      stars.className = 'level-card-stars';
      for (let i = 0; i < 3; i += 1) {
        const star = document.createElement('i');
        if (i < entry.stars) star.classList.add('on');
        stars.appendChild(star);
      }

      const time = document.createElement('span');
      time.className = 'level-card-time';
      time.textContent =
        entry.bestTimeSec !== null ? formatDuration(entry.bestTimeSec) : '--:--';

      card.append(no, name);
      if (entry.chips.length > 0) {
        const chips = document.createElement('span');
        chips.className = 'level-card-chips';
        for (const chip of entry.chips) {
          const tag = document.createElement('i');
          tag.className = 'chip';
          tag.textContent = chip;
          chips.appendChild(tag);
        }
        card.appendChild(chips);
      }
      card.append(stars, time);

      if (!entry.locked) {
        card.addEventListener('click', () => {
          this.close();
          this.callbacks.onSelect(entry.index);
        });
      }
      this.grid.appendChild(card);
    }
  }
}
