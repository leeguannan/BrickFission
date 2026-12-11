/**
 * 《碎砖大裂变》(Brick Fission) — 自动游玩导演（Web 端演示 / 录制用）
 *
 * 职责：把 {@link HumanPilot} 产出的「手指在哪、按没按」翻译成外壳的**真实输入路径**
 * （相对位移控板 / 瞄准角 / 松手发球 / 点技能键），并在舞台上画出
 * 一个跟着手指走的触摸点与一枚「AI 演示」角标。
 *
 * 仅在 URL 带 `?autoplay=1` 时启用；正常访问不创建任何 DOM、不改动任何行为。
 *
 * 录制（`?capture=1`）时由 `scripts/record-autoplay.ts` 逐帧驱动，
 * 因此这里所有逻辑都必须是**帧驱动**的：不依赖真实时钟、不依赖 rAF。
 */

import type { GameEngine } from '../game/core/GameEngine.js';
import { HumanPilot } from '../game/ai/HumanPilot.js';
import type { BotStrategy } from '../game/ai/BotBrain.js';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../game/core/constants.js';

/** 外壳提供给导演的能力（避免与 `main.ts` 循环依赖）。 */
export interface AutoplayHost {
  /** 当前引擎。 */
  engine(): GameEngine;
  /** READY_AIM 跟手瞄准（逻辑坐标）。 */
  aim(x: number, y: number): void;
  /** 挡板相对位移（逻辑像素）。 */
  paddleDelta(dx: number): void;
  /** 松手发球。 */
  release(): void;
  /** 使用蓝标连发。 */
  useMulti(): void;
  /** 使用橙标分裂。 */
  useTriple(): void;
  /** 复活续关（**不弹激励广告**：录制画面里不能出现广告弹窗）。 */
  revive(): void;
  /** 额外发放技能库存（演示加成：让画面里的球群更热闹）。 */
  grantSkills(multi: number, triple: number): void;
}

/** 导演参数（来自 URL 查询串）。 */
export interface AutoplayOptions {
  seed: number;
  human: number;
  /** 是否显示「AI 演示」角标。 */
  badge: boolean;
  /** 是否允许点技能键。 */
  useSkills: boolean;
  /** 目标选取打法（按关卡推荐打法传入）。 */
  strategy: BotStrategy;
  /** 接球 vs 瞄准权重。 */
  aimWeight: number;
  /** 球群规模：场上球数低于它就补球。 */
  minGroupBalls: number;
  /** 演示加成：开局额外发放的连发 / 分裂库存。 */
  assistMulti: number;
  assistTriple: number;
}

const FINGER_ID = 'ai-finger';
const BADGE_ID = 'ai-badge';

export class AutoplayDirector {
  private readonly host: AutoplayHost;
  private readonly pilot: HumanPilot;
  private readonly assistMulti: number;
  private readonly assistTriple: number;
  private readonly finger: HTMLDivElement;
  private readonly badge: HTMLDivElement | null;
  private lastFingerX = WORLD_WIDTH / 2;
  private frame = 0;
  /** 弹窗 / 三选一的处理冷却（帧），避免同一帧连点。 */
  private uiCooldown = 0;

  constructor(host: AutoplayHost, options: AutoplayOptions) {
    this.host = host;
    this.pilot = new HumanPilot({
      seed: options.seed,
      human: options.human,
      useSkills: options.useSkills,
      strategy: options.strategy,
      aimWeight: options.aimWeight,
      minGroupBalls: options.minGroupBalls,
    });
    this.assistMulti = Math.max(0, Math.floor(options.assistMulti));
    this.assistTriple = Math.max(0, Math.floor(options.assistTriple));
    this.host.grantSkills(this.assistMulti, this.assistTriple);
    const stage = document.getElementById('stage-frame');
    if (!stage) throw new Error('自动游玩需要 #stage-frame');
    // 录制 / 演示时隐藏 Web 试玩版的调试控件（底部选关 / 皮肤下拉）。
    stage.classList.add('autoplay');

    // 触摸点：半透明圆点 + 一圈涟漪边，位置按逻辑坐标百分比定位。
    const finger = document.createElement('div');
    finger.id = FINGER_ID;
    finger.className = 'ai-finger';
    stage.appendChild(finger);
    this.finger = finger;

    if (options.badge) {
      const badge = document.createElement('div');
      badge.id = BADGE_ID;
      badge.className = 'ai-badge';
      badge.textContent = 'AI 演示';
      stage.appendChild(badge);
      this.badge = badge;
    } else {
      this.badge = null;
    }
    this.refreshAnchors();
  }

  /** 换关 / 重开后调用：手指归位、重新量一次技能键位置。 */
  reset(): void {
    this.pilot.reset();
    this.lastFingerX = WORLD_WIDTH / 2;
    this.refreshAnchors();
    this.host.grantSkills(this.assistMulti, this.assistTriple);
  }

  /** 推进一帧（在 `engine.update()` 之前调用）。 */
  update(dt: number): void {
    this.frame += 1;
    this.uiCooldown = Math.max(0, this.uiCooldown - 1);
    const engine = this.host.engine();

    // 掉球复活 / 三选一：像人一样隔一会儿处理一次（结算弹窗不点，留在片尾）。
    if (this.uiCooldown === 0 && this.handlePanels(engine)) {
      this.uiCooldown = 30;
      return;
    }

    this.hideAdActions();

    const frame = this.pilot.update(engine, dt);
    const dx = frame.x - this.lastFingerX;
    this.lastFingerX = frame.x;
    if (frame.action === 'release') this.host.release();
    else if (frame.action === 'tap-multi') this.host.useMulti();
    else if (frame.action === 'tap-triple') this.host.useTriple();
    if (engine.currentPhase === 'READY_AIM') this.host.aim(frame.x, frame.y);
    else if (dx !== 0) this.host.paddleDelta(dx);

    this.drawFinger(frame.x, frame.y, frame.down);
  }

  /** 拆除 DOM（页面卸载时调用）。 */
  dispose(): void {
    this.finger.remove();
    this.badge?.remove();
  }

  /* ---------------------------------------------------------------- */

  /** 触摸点跟随手指（按逻辑坐标百分比定位，与舞台缩放无关）。 */
  private drawFinger(x: number, y: number, down: boolean): void {
    const style = this.finger.style;
    style.left = `${(x / WORLD_WIDTH) * 100}%`;
    style.top = `${(y / WORLD_HEIGHT) * 100}%`;
    this.finger.classList.toggle('down', down);
  }

  /**
   * 处理掉球复活与三选一面板。
   *
   * 结算弹窗**故意不点**：样片要停在通关画面上。
   *
   * @returns 本帧是否处理了某个面板。
   */
  private handlePanels(engine: GameEngine): boolean {
    if (engine.currentPhase === 'LOST') {
      this.host.revive();
      return true;
    }
    const rogue = document.getElementById('rogue-panel');
    if (rogue && !rogue.classList.contains('hidden')) {
      const cards = rogue.querySelectorAll<HTMLButtonElement>('.rogue-card');
      if (cards.length > 0) {
        cards[this.frame % cards.length]?.click();
        return true;
      }
    }
    return false;
  }

  /**
   * 隐藏弹窗里与激励广告相关的按钮。
   *
   * 录制素材是要发到视频平台的：画面里出现「观看激励」既不像自然游玩，
   * 也有平台合规风险。按钮本身照常存在，只是自动游玩时不显示。
   */
  private hideAdActions(): void {
    const mask = document.getElementById('modal-mask');
    if (!mask || mask.classList.contains('hidden')) return;
    mask.querySelectorAll<HTMLButtonElement>('#modal-actions button').forEach((btn) => {
      if (btn.textContent?.includes('激励')) btn.style.display = 'none';
    });
  }

  /**
   * 技能键锚点。
   *
   * 连发 / 分裂已不再是 HUD 上的技能键（道具只能局内从天上获得），
   * 因此这里永远没有锚点：自动游玩不再「点技能键」，只走瞄准 / 控板 / 发球。
   */
  private refreshAnchors(): void {
    this.pilot.setSkillAnchors(null);
  }
}
