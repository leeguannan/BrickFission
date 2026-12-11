/**
 * 《碎砖大裂变》(Brick Fission) — 局内机制徽章（裂变试炼）
 *
 * 只显示**本关已开启**的机制，未开启的完全不显示、不占位：
 *   - 激光：充能格（`charge / every`）+ 「激光」；
 *   - 护网：剩余次数圆点（`charges / maxCharges`）+ 「护网」；
 *   - 再生：常亮「再生」徽章（带脉冲）。
 *
 * 徽章的「是否开启」来自**关卡配置**（`mechanics`），运行期数值
 * （充能 / 剩余次数）在引擎快照可用时覆盖，否则回落到配置值。
 * 这样即使内核快照尚未落地，徽章语义依然正确。
 *
 * 事件反馈（激光发射 / 护网救球 / 再生回血）走 DOM/CSS 特效层，
 * 不改动 Canvas 渲染器。
 */

/** 激光徽章状态。 */
export interface LaserBadgeState {
  /** 本关是否开启激光。 */
  enabled: boolean;
  /** 已累计接球次数。 */
  charge: number;
  /** 发射所需接球次数。 */
  every: number;
}

/** 护网徽章状态。 */
export interface NetBadgeState {
  /** 本关是否开启护网。 */
  enabled: boolean;
  /** 剩余次数。 */
  charges: number;
  /** 初始次数。 */
  maxCharges: number;
}

/** 再生徽章状态。 */
export interface RegenBadgeState {
  /** 本关是否开启再生。 */
  enabled: boolean;
  /** 回血间隔（秒）。 */
  sec: number;
}

/** 徽章总状态。 */
export interface MechanicBadgeState {
  laser: LaserBadgeState | null;
  net: NetBadgeState | null;
  regen: RegenBadgeState | null;
}

/** 特效层（护网闪光 / 再生回血闪光）。 */
export class MechanicBadges {
  private readonly root: HTMLElement;
  private readonly fxLayer: HTMLElement;
  private readonly laserBadge: HTMLElement;
  private readonly laserPips: HTMLElement;
  private readonly laserLabel: HTMLElement;
  private readonly netBadge: HTMLElement;
  private readonly netPips: HTMLElement;
  private readonly netLabel: HTMLElement;
  private readonly regenBadge: HTMLElement;
  /** 上一次写入的状态（用于跳过无变化的 DOM 写入）。 */
  private lastLaser = '';
  private lastNet = '';
  private lastRegen = '';
  /** 再生回血闪光的元素池（定长，运行期零分配）。 */
  private readonly regenPool: HTMLElement[] = [];
  private regenCursor = 0;

  constructor() {
    const $ = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`机制徽章缺少必需元素 #${id}`);
      return el as T;
    };
    this.root = $('mechanic-badges');
    this.fxLayer = $('fx-layer');

    this.laserBadge = document.createElement('span');
    this.laserBadge.className = 'mech-badge laser';
    this.laserPips = document.createElement('span');
    this.laserPips.className = 'mech-pips';
    this.laserLabel = document.createElement('span');
    this.laserLabel.className = 'mech-label';
    this.laserLabel.textContent = '激光';
    this.laserBadge.append(this.laserPips, this.laserLabel);

    this.netBadge = document.createElement('span');
    this.netBadge.className = 'mech-badge net';
    this.netPips = document.createElement('span');
    this.netPips.className = 'mech-pips';
    this.netLabel = document.createElement('span');
    this.netLabel.className = 'mech-label';
    this.netLabel.textContent = '护网';
    this.netBadge.append(this.netPips, this.netLabel);

    this.regenBadge = document.createElement('span');
    this.regenBadge.className = 'mech-badge regen hidden';
    const regenLabel = document.createElement('span');
    regenLabel.className = 'mech-label';
    regenLabel.textContent = '再生';
    this.regenBadge.appendChild(regenLabel);

    this.laserBadge.classList.add('hidden');
    this.netBadge.classList.add('hidden');
    this.root.append(this.laserBadge, this.netBadge, this.regenBadge);
    this.root.classList.add('empty');

    for (let i = 0; i < 6; i += 1) {
      const el = document.createElement('span');
      el.className = 'fx-regen';
      this.fxLayer.appendChild(el);
      this.regenPool.push(el);
    }
  }

  /** 同步徽章（仅在数值变化时写 DOM）。 */
  setState(state: MechanicBadgeState): void {
    const laserOn = Boolean(state.laser && state.laser.enabled);
    const netOn = Boolean(state.net && state.net.enabled);
    const regenOn = Boolean(state.regen && state.regen.enabled);

    if (state.laser && laserOn) {
      this.laserBadge.classList.remove('hidden');
      const key = `${state.laser.charge}/${state.laser.every}`;
      if (key !== this.lastLaser) {
        this.lastLaser = key;
        this.renderPips(this.laserPips, state.laser.every, state.laser.charge);
      }
    } else {
      this.laserBadge.classList.add('hidden');
      this.lastLaser = '';
    }

    if (state.net && netOn) {
      this.netBadge.classList.remove('hidden');
      const key = `${state.net.charges}/${state.net.maxCharges}`;
      if (key !== this.lastNet) {
        this.lastNet = key;
        this.renderPips(this.netPips, state.net.maxCharges, state.net.charges);
      }
    } else {
      this.netBadge.classList.add('hidden');
      this.lastNet = '';
    }

    if (state.regen && regenOn) {
      this.regenBadge.classList.remove('hidden');
      const key = String(state.regen.sec);
      if (key !== this.lastRegen) {
        this.lastRegen = key;
        this.regenBadge.dataset.sec = key;
      }
    } else {
      this.regenBadge.classList.add('hidden');
      this.lastRegen = '';
    }

    // 三个徽章都未开启时，整条容器不占位
    this.root.classList.toggle('empty', !laserOn && !netOn && !regenOn);
  }

  /** 激光发射：徽章轻闪。 */
  flashLaser(): void {
    this.laserBadge.classList.remove('flash');
    void this.laserBadge.offsetWidth;
    this.laserBadge.classList.add('flash');
  }

  /** 护网救球：底部护网闪光。 */
  flashNet(): void {
    const el = document.createElement('span');
    el.className = 'fx-net';
    this.fxLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 700);
  }

  /** 再生回血：该砖位置一个小回血闪光。 */
  flashRegen(logicalX: number, logicalY: number): void {
    const el = this.regenPool[this.regenCursor]!;
    this.regenCursor = (this.regenCursor + 1) % this.regenPool.length;
    el.style.left = `${(logicalX / 720) * 100}%`;
    el.style.top = `${(logicalY / 1280) * 100}%`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /** 渲染充能格 / 剩余圆点。 */
  private renderPips(container: HTMLElement, total: number, filled: number): void {
    const count = Math.max(0, Math.min(12, Math.round(total)));
    const active = Math.max(0, Math.min(count, Math.round(filled)));
    while (container.childElementCount > count) {
      container.lastElementChild?.remove();
    }
    while (container.childElementCount < count) {
      const pip = document.createElement('i');
      container.appendChild(pip);
    }
    for (let i = 0; i < count; i += 1) {
      const pip = container.children[i] as HTMLElement;
      pip.classList.toggle('on', i < active);
    }
  }
}
