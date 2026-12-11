/**
 * 《碎砖大裂变》(Brick Fission) — Web 标题页
 *
 * 启动后先看到的 DOM 层：画布继续渲染（引擎停在 READY_AIM），标题层叠在上面，
 * 底部加深空渐变遮罩让舞台若隐若现。
 *
 * 结构（自上而下）：徽标胶囊 → 主标题 → 副标题 → 主按钮（开始游戏）→
 * 次按钮（选择关卡 / 皮肤商店）→ 底部统计条（星级 / 金币 / 设置）。
 */
import { rollNumber } from './rollNumber.js';

/** 标题页回调。 */
export interface TitleScreenCallbacks {
  /** 「开始游戏」：进入当前最高已解锁的内置关。 */
  onStart(): void;
  /** 「选择关卡」。 */
  onOpenLevels(): void;
  /** 「皮肤商店」。 */
  onOpenShop(): void;
  /** 底部设置图标。 */
  onOpenSettings(): void;
}

/** 标题页展示数据。 */
export interface TitleStats {
  /** 已获得星数。 */
  stars: number;
  /** 星数上限（内置 40 关 + 7 个试炼关 = 47 关 × 3 星 = 141）。 */
  totalStars: number;
  /** 金币余额。 */
  coins: number;
  /** 「开始游戏」将要进入的关卡文案。 */
  nextLevelLabel: string;
}

export class TitleScreen {
  private readonly root: HTMLElement;
  private readonly startSub: HTMLElement;
  private readonly starsLabel: HTMLElement;
  private readonly coinsLabel: HTMLElement;
  private lastCoins = 0;
  private visible = true;

  constructor(callbacks: TitleScreenCallbacks) {
    const $ = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`标题页缺少必需元素 #${id}`);
      return el as T;
    };
    this.root = $('title-screen');
    this.startSub = $('start-sub');
    this.starsLabel = $('title-stars');
    this.coinsLabel = $('title-coins');

    $('btn-start').addEventListener('click', () => callbacks.onStart());
    $('btn-title-levels').addEventListener('click', () => callbacks.onOpenLevels());
    $('btn-title-shop').addEventListener('click', () => callbacks.onOpenShop());
    $('btn-title-settings').addEventListener('click', () => callbacks.onOpenSettings());
  }

  /** 显示标题页（重新触发入场动效）。 */
  show(): void {
    this.visible = true;
    this.root.classList.remove('hidden');
    // 重新触发错峰上浮：先移除动画类，再强制重排后加回
    this.root.classList.remove('enter');
    void this.root.offsetWidth;
    this.root.classList.add('enter');
  }

  /** 隐藏标题页（进入局内）。 */
  hide(): void {
    this.visible = false;
    this.root.classList.add('hidden');
    this.root.classList.remove('enter');
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** 更新统计条与「开始游戏」副文案。 */
  setStats(stats: TitleStats): void {
    this.starsLabel.textContent = `已获得 ${stats.stars} / ${stats.totalStars}`;
    this.startSub.textContent = stats.nextLevelLabel;
    if (stats.coins !== this.lastCoins) {
      this.lastCoins = stats.coins;
      rollNumber(this.coinsLabel, stats.coins);
    } else {
      this.coinsLabel.textContent = String(stats.coins);
    }
  }
}
