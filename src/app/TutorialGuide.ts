/**
 * 《碎砖大裂变》(Brick Fission) — Web 新手引导提示条
 *
 * 定位：**非阻塞、提示式**引导。
 *   - 只在 HUD 上显示一条短提示，不做遮罩、不暂停游戏，玩家可以完全无视提示继续玩；
 *   - 同一时间最多一条提示（多条待显示的提示排队依次出现，不会互相顶掉）；
 *   - DOM 只在提示内容变化时写入（按状态变化更新，不每帧重建）。
 *
 * 触发条件由宿主（`GameApp`）决定：存档 `tutorialDone === false` 且进入第 1 关，
 * 或玩家在设置面板主动点「重看引导」。引导本身**不碰存档**，完成时回调宿主写回。
 *
 * 四个里程碑提示：
 *   1. READY_AIM 阶段：拖动瞄准，松手发球
 *      （Web 端此前没有同类 DOM 提示，微信端那一条画在 Canvas HUD 上，两端互不影响）
 *   2. 首次出现奖励胶囊：接住青色或金色胶囊获得强化
 *   3. 首次出现惩罚胶囊：绯红或紫色胶囊要躲开
 *   4. 首次接住任意胶囊：效果有时限，同类可叠加 → 引导结束，宿主写回存档
 */
import type { DropKind, GamePhase } from '../game/core/types.js';

export interface TutorialGuideCallbacks {
  /** 引导走完（首次接住胶囊）：宿主写回存档 `tutorialDone = true`。 */
  onComplete(): void;
}

/** 里程碑 1：瞄准提示。 */
const TIP_AIM = '拖动瞄准，松手发球';
/** 里程碑 2：奖励胶囊提示。 */
const TIP_REWARD = '接住青色或金色胶囊获得强化';
/** 里程碑 3：惩罚胶囊提示。 */
const TIP_PENALTY = '绯红或紫色胶囊要躲开';
/** 里程碑 4：接住胶囊后的收尾提示。 */
const TIP_CAUGHT = '效果有时限，同类可叠加';

/**
 * 提示最短停留时长（毫秒）。
 *
 * 胶囊落下 → 被接住往往只隔一两秒，没有最短停留的话「接住青色或金色胶囊获得强化」
 * 会被下一条提示瞬间顶掉，玩家根本读不到。
 */
const MIN_DWELL_MS = 2200;

/** 收尾提示的停留时长（毫秒）：给玩家读完再撤下。 */
const COMPLETE_TIP_MS = 5000;

/**
 * 新手引导提示条控制器。
 *
 * 状态全部是「事件驱动」的：阶段变化 / 胶囊出现 / 胶囊被接住，
 * 每帧只做一次阶段比对，不产生任何 DOM 写入（除非提示文案真的变了）。
 */
export class TutorialGuide {
  private readonly root: HTMLElement;
  private readonly label: HTMLElement;
  private readonly callbacks: TutorialGuideCallbacks;
  /** 是否处于引导中（已武装）。 */
  private armed = false;
  /** 瞄准阶段是否已结束（发球后不再重复提示瞄准）。 */
  private aimDone = false;
  /** 里程碑 2 是否已出现过。 */
  private rewardSeen = false;
  /** 里程碑 3 是否已出现过。 */
  private penaltySeen = false;
  /** 待显示的提示队列（按触发顺序排队，逐条显示）。 */
  private readonly queue: string[] = [];
  /** 当前实际显示的提示（null = 未显示）。 */
  private displayed: string | null = null;
  /** 当前提示显示的时刻。 */
  private displayedAt = 0;
  /** 待执行的「换提示」定时器（最短停留未满时用）。 */
  private swapTimer: number | null = null;
  /** 收尾提示的自动隐藏定时器。 */
  private hideTimer: number | null = null;

  constructor(callbacks: TutorialGuideCallbacks) {
    const root = document.getElementById('tutorial-tip');
    if (!root) throw new Error('新手引导提示条缺少必需元素 #tutorial-tip');
    const label = root.querySelector<HTMLElement>('#tutorial-tip-text');
    if (!label) throw new Error('新手引导提示条缺少必需元素 #tutorial-tip-text');
    this.root = root;
    this.label = label;
    this.callbacks = callbacks;
  }

  /**
   * 武装引导（进入第 1 关且存档未完成，或玩家主动「重看引导」）。
   *
   * 重新武装会重置四个里程碑：重看引导就是从头再走一遍。
   */
  arm(): void {
    this.armed = true;
    this.aimDone = false;
    this.rewardSeen = false;
    this.penaltySeen = false;
    this.reset();
  }

  /** 解除武装（离开引导范围时）：撤下提示并停止响应事件。 */
  disarm(): void {
    this.armed = false;
    this.reset();
  }

  /**
   * 每帧同步引擎阶段（只在提示状态变化时写 DOM）。
   *
   * @param phase 当前引擎阶段。
   */
  sync(phase: GamePhase): void {
    if (!this.armed) return;
    if (phase === 'READY_AIM') {
      if (!this.aimDone) this.requestTip(TIP_AIM);
      return;
    }
    // 已发球：瞄准提示立刻撤下（它已经过期，留着会误导玩家）。
    if (this.aimDone) return;
    this.aimDone = true;
    this.dropTip(TIP_AIM);
  }

  /** 掉落胶囊出现（奖励 / 惩罚）：推进里程碑 2 / 3。 */
  onDropSpawned(kind: DropKind): void {
    if (!this.armed) return;
    if (kind === 'REWARD') {
      if (this.rewardSeen) return;
      this.rewardSeen = true;
      this.requestTip(TIP_REWARD);
      return;
    }
    if (this.penaltySeen) return;
    this.penaltySeen = true;
    this.requestTip(TIP_PENALTY);
  }

  /** 接住任意胶囊：收尾提示 + 引导结束（宿主写回存档）。 */
  onDropCaught(): void {
    if (!this.armed) return;
    this.requestTip(TIP_CAUGHT);
    this.armed = false;
    this.callbacks.onComplete();
  }

  /**
   * 请求显示某条提示（排到队尾；同一条不重复排队）。
   *
   * 提示按触发顺序**依次**显示：每条至少停留 {@link MIN_DWELL_MS}，
   * 这样「奖励胶囊」「惩罚胶囊」「接住胶囊」三条不会被瞬间顶掉。
   */
  private requestTip(tip: string): void {
    if (this.displayed === tip) return;
    if (this.queue.includes(tip)) return;
    this.queue.push(tip);
    this.flush();
  }

  /** 撤下某条提示（瞄准提示过期时用）。 */
  private dropTip(tip: string): void {
    const index = this.queue.indexOf(tip);
    if (index >= 0) this.queue.splice(index, 1);
    if (this.displayed !== tip) return;
    // 正在显示的就是它：立刻撤下，不等最短停留。
    this.showTip(null);
    this.flush();
  }

  /** 按最短停留规则把队列里的提示依次放到 DOM 上。 */
  private flush(): void {
    this.clearSwapTimer();
    if (this.queue.length === 0) return;
    // 队首就是当前显示的那条（重复请求）：直接出队。
    if (this.queue[0] === this.displayed) {
      this.queue.shift();
      return;
    }
    if (this.displayed !== null) {
      const elapsed = performance.now() - this.displayedAt;
      if (elapsed < MIN_DWELL_MS) {
        // 当前这条还没读够久：等够时间再换下一条。
        this.swapTimer = window.setTimeout(() => {
          this.swapTimer = null;
          this.flush();
        }, MIN_DWELL_MS - elapsed);
        return;
      }
    }
    const next = this.queue.shift()!;
    this.showTip(next);
    // 队列里还有下一条：排好下一次切换。
    if (this.queue.length > 0) {
      this.swapTimer = window.setTimeout(() => {
        this.swapTimer = null;
        this.flush();
      }, MIN_DWELL_MS);
    }
  }

  /** 真正写入 DOM（内容未变则不碰）。 */
  private showTip(tip: string | null): void {
    if (this.displayed === tip) return;
    this.displayed = tip;
    this.displayedAt = performance.now();
    this.clearHideTimer();
    if (tip === null) {
      this.label.textContent = '';
      this.root.classList.remove('show');
      return;
    }
    this.label.textContent = tip;
    this.root.classList.add('show');
    if (tip === TIP_CAUGHT) {
      // 收尾提示停留一会儿再撤下（从真正显示出来的那一刻开始计时）。
      this.hideTimer = window.setTimeout(() => {
        this.hideTimer = null;
        this.dropTip(TIP_CAUGHT);
      }, COMPLETE_TIP_MS);
    }
  }

  /** 清空队列与所有定时器，并把提示撤下。 */
  private reset(): void {
    this.queue.length = 0;
    this.clearSwapTimer();
    this.clearHideTimer();
    this.showTip(null);
  }

  /** 清掉待执行的提示切换定时器。 */
  private clearSwapTimer(): void {
    if (this.swapTimer === null) return;
    window.clearTimeout(this.swapTimer);
    this.swapTimer = null;
  }

  /** 清掉收尾提示的隐藏定时器。 */
  private clearHideTimer(): void {
    if (this.hideTimer === null) return;
    window.clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }
}
