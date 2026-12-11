/**
 * 《碎砖大裂变》(Brick Fission) — 局内道具效果徽章（掉落系统）
 *
 * 展示**当前正在生效**的持续类道具：
 *   - 图标（道具名首字）+ 名称 + 层数（×N）+ 剩余时间进度条；
 *   - 奖励与惩罚两套配色（青绿 / 猩红），一眼可辨；
 *   - 徽章**不可点击**（纯展示层，不承担任何操作，交互全部走画布）。
 *
 * 数据来自内核的 `engine.dropSnapshot`（只读、零分配快照）。
 *
 * 刷新策略（避免每帧重建 DOM 造成抖动）：
 *   - 徽章元素按道具 id **复用**：只有「某个效果开始生效 / 结束」时才增删节点；
 *   - 层数文本只在层数变化时写入；
 *   - 进度条只在**整数百分比**变化时写入（约每秒一次）。
 */
import { findDrop } from '../game/core/DropSystem.js';
import type { DropEffectState, DropId, DropSnapshot } from '../game/core/types.js';

/** 单个徽章的 DOM 视图。 */
interface BadgeView {
  /** 徽章根节点。 */
  root: HTMLElement;
  /** 层数文本（×N）。 */
  stacks: HTMLElement;
  /** 进度条填充。 */
  fill: HTMLElement;
  /** 上次写入的层数（-1 = 未写入）。 */
  lastStacks: number;
  /** 上次写入的进度百分比（-1 = 未写入）。 */
  lastPercent: number;
  /** 本帧标记（用于清理已结束的效果）。 */
  tag: number;
}

export class DropBadges {
  private readonly root: HTMLElement;
  /** 生效中的徽章（按道具 id 索引）。 */
  private readonly views = new Map<DropId, BadgeView>();
  /** 帧标记：每次同步自增，用于识别「本帧没见到」的效果。 */
  private tag = 0;

  constructor() {
    const el = document.getElementById('drop-badges');
    if (!el) throw new Error('道具徽章缺少必需元素 #drop-badges');
    this.root = el;
    this.root.classList.add('empty');
  }

  /**
   * 同步徽章（每帧调用；内部只在必要时写 DOM）。
   *
   * @param snapshot 内核掉落快照（只读）。
   */
  sync(snapshot: DropSnapshot): void {
    this.tag += 1;
    const tag = this.tag;

    if (!snapshot.enabled) {
      this.clear();
      return;
    }

    let active = 0;
    const effects = snapshot.effects;
    for (let i = 0; i < effects.length; i++) {
      const effect = effects[i];
      if (!effect || effect.stacks <= 0) continue;
      active += 1;

      let view = this.views.get(effect.id);
      if (!view) {
        view = this.createView(effect);
        this.views.set(effect.id, view);
      }
      view.tag = tag;

      if (view.lastStacks !== effect.stacks) {
        view.lastStacks = effect.stacks;
        view.stacks.textContent = `×${effect.stacks}`;
      }

      const percent =
        effect.durationSec > 0
          ? Math.max(0, Math.min(100, Math.round((effect.remainingSec / effect.durationSec) * 100)))
          : 0;
      if (view.lastPercent !== percent) {
        view.lastPercent = percent;
        view.fill.style.width = `${percent}%`;
      }
    }

    // 清理已经结束（到期 / 被重置）的效果
    for (const [id, view] of this.views) {
      if (view.tag === tag) continue;
      view.root.remove();
      this.views.delete(id);
    }

    // 没有生效效果时整条容器不占位
    this.root.classList.toggle('empty', active === 0);
  }

  /** 清空全部徽章（掉落系统关闭 / 重开关卡时）。 */
  clear(): void {
    for (const view of this.views.values()) {
      view.root.remove();
    }
    this.views.clear();
    this.root.classList.add('empty');
  }

  /** 创建一个新徽章（首次生效时调用）。 */
  private createView(effect: DropEffectState): BadgeView {
    const def = findDrop(effect.id);
    const kindClass = effect.kind === 'REWARD' ? 'reward' : 'penalty';

    const root = document.createElement('span');
    root.className = `drop-badge ${kindClass}`;
    root.dataset['drop'] = effect.id;
    if (def) root.title = def.description;

    const icon = document.createElement('span');
    icon.className = 'drop-icon';
    icon.textContent = def ? def.name.slice(0, 1) : '?';

    const name = document.createElement('span');
    name.className = 'drop-name';
    name.textContent = def ? def.name : effect.id;

    const stacks = document.createElement('span');
    stacks.className = 'drop-stacks';
    stacks.textContent = `×${effect.stacks}`;

    const bar = document.createElement('span');
    bar.className = 'drop-bar';
    const fill = document.createElement('i');
    fill.className = 'drop-bar-fill';
    bar.appendChild(fill);

    root.append(icon, name, stacks, bar);
    this.root.appendChild(root);

    return { root, stacks, fill, lastStacks: effect.stacks, lastPercent: -1, tag: 0 };
  }
}
