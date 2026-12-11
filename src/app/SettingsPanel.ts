/**
 * 《碎砖大裂变》(Brick Fission) — Web 设置面板
 *
 * 三行开关：音效（`save.muted`）、音乐（`save.musicMuted`）、震动（`save.haptics`）。
 * 每次切换立即回调宿主，由宿主写盘（存档是唯一事实源）。
 *
 * 底部额外提供三个入口：隐私政策、帮助与反馈、重看引导（重新走一遍新手引导）。
 * 最后一个动作按钮：标题页打开时为「返回标题」，局内打开时为「继续游戏」。
 */
export interface SettingsState {
  /** 音效开关。 */
  muted: boolean;
  /** 背景音乐开关。 */
  musicMuted: boolean;
  /** 震动开关。 */
  haptics: boolean;
}

export interface SettingsCallbacks {
  onToggleSfx(next: boolean): void;
  onToggleMusic(next: boolean): void;
  onToggleHaptics(next: boolean): void;
  /** 打开隐私政策弹窗。 */
  onOpenPrivacy(): void;
  /** 打开帮助与反馈弹窗。 */
  onOpenHelp(): void;
  /** 重看新手引导（把存档里的 `tutorialDone` 复位并重新武装引导）。 */
  onReplayTutorial(): void;
  /** 底部动作按钮（返回标题 / 继续游戏）。 */
  onBack(): void;
}

/** 面板打开场景。 */
export type SettingsContext = 'title' | 'game';

export class SettingsPanel {
  private readonly root: HTMLElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly sfxSwitch: HTMLButtonElement;
  private readonly musicSwitch: HTMLButtonElement;
  private readonly hapticsSwitch: HTMLButtonElement;
  private readonly privacyBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private readonly tutorialBtn: HTMLButtonElement;
  private state: SettingsState = { muted: false, musicMuted: false, haptics: true };

  constructor(callbacks: SettingsCallbacks) {
    const $ = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`设置面板缺少必需元素 #${id}`);
      return el as T;
    };
    this.root = $('settings-panel');
    this.backBtn = $<HTMLButtonElement>('btn-settings-back');
    this.sfxSwitch = $<HTMLButtonElement>('toggle-sfx');
    this.musicSwitch = $<HTMLButtonElement>('toggle-music');
    this.hapticsSwitch = $<HTMLButtonElement>('toggle-haptics');
    this.privacyBtn = $<HTMLButtonElement>('btn-settings-privacy');
    this.helpBtn = $<HTMLButtonElement>('btn-settings-help');
    this.tutorialBtn = $<HTMLButtonElement>('btn-settings-tutorial');

    this.sfxSwitch.addEventListener('click', () => {
      this.state.muted = !this.state.muted;
      this.applySwitch(this.sfxSwitch, this.state.muted);
      callbacks.onToggleSfx(this.state.muted);
    });
    this.musicSwitch.addEventListener('click', () => {
      this.state.musicMuted = !this.state.musicMuted;
      this.applySwitch(this.musicSwitch, this.state.musicMuted);
      callbacks.onToggleMusic(this.state.musicMuted);
    });
    this.hapticsSwitch.addEventListener('click', () => {
      this.state.haptics = !this.state.haptics;
      this.applySwitch(this.hapticsSwitch, this.state.haptics);
      callbacks.onToggleHaptics(this.state.haptics);
    });
    this.privacyBtn.addEventListener('click', () => callbacks.onOpenPrivacy());
    this.helpBtn.addEventListener('click', () => callbacks.onOpenHelp());
    this.tutorialBtn.addEventListener('click', () => callbacks.onReplayTutorial());
    this.backBtn.addEventListener('click', () => callbacks.onBack());
  }

  /** 打开面板（场景决定底部按钮文案）。 */
  open(context: SettingsContext, state: SettingsState): void {
    this.state = { ...state };
    this.applySwitch(this.sfxSwitch, this.state.muted);
    this.applySwitch(this.musicSwitch, this.state.musicMuted);
    this.applySwitch(this.hapticsSwitch, this.state.haptics);
    this.backBtn.textContent = context === 'title' ? '返回标题' : '继续游戏';
    this.root.classList.add('show');
  }

  /** 关闭面板。 */
  close(): void {
    this.root.classList.remove('show');
  }

  get isVisible(): boolean {
    return this.root.classList.contains('show');
  }

  /** 同步开关外观与无障碍属性。 */
  private applySwitch(el: HTMLButtonElement, on: boolean): void {
    el.classList.toggle('on', on);
    el.setAttribute('aria-checked', on ? 'true' : 'false');
  }
}
