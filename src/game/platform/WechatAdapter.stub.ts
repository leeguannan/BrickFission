/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏平台适配器（Stub 模板）
 *
 * 实现 `docs/04_WECHAT_ADAPTATION_AND_ROADMAP.md` §1.3「微信端对接清单」：
 *   - 窗口信息用 `wx.getWindowInfo()`（不再使用已废弃的 `wx.getSystemInfoSync`）；
 *   - 离屏画布用 `wx.createCanvas()`；
 *   - 音频用 `wx.createWebAudioContext()`（小程序 WebAudioContext 兼容层）；
 *   - 激励视频 `wx.createRewardedVideoAd()` **单例复用**，`onClose(res => res.isEnded)` 判定是否完整观看，并做**防重入**；
 *   - 前后台 `wx.onShow` / `wx.onHide`，音频被打断时 `wx.onAudioInterruptionBegin` 挂起音频；
 *   - 转发文案默认带《碎砖大裂变》品牌词；
 *   - 存档走 `wx.getStorageSync` / `wx.setStorageSync`，Key 与 Web 端一致（`brick_fission_save_v1`）。
 *
 * ⚠️ 本文件是 **stub 模板**：它只在运行时通过 `globalThis.wx` 探测宿主对象，
 * 因此在 Web 构建 / TypeScript 编译期 **不会**引入任何微信全局类型报错，
 * 也不会让 Web 端打包体积变大（仅在真正切换到微信端时注入 `wx` 即可）。
 *
 * 接入微信端时的最小步骤：
 *   1. `game.json` / 项目配置里注册 `wx.createRewardedVideoAd` 的广告位 ID；
 *   2. 在微信开发者工具中把 `new WechatAdapter({ adUnitId: 'adunit-xxxx' })` 作为平台适配器注入；
 *   3. 用 `wx.onShareAppMessage` 注册分享（见下方 `shareAppMessage`）。
 */
import type { AnyCanvas } from './AnyCanvas.js';
import { SAVE_DATA_KEY } from './IPlatformAdapter.js';
import type {
  AdPlacement,
  IPlatformAdapter,
  PlayerSaveData,
  SystemMetrics,
} from './IPlatformAdapter.js';
import { normalizeSaveData, recordBestTime } from './Progression.js';

/* ------------------------------------------------------------------ */
/* 微信宿主 API 的最小结构类型（不引用任何全局类型）                     */
/* ------------------------------------------------------------------ */

/** `wx.getWindowInfo()` 返回值。 */
export interface WechatWindowInfo {
  windowWidth: number;
  windowHeight: number;
  screenWidth: number;
  screenHeight: number;
  pixelRatio: number;
  safeArea: { top: number; bottom: number; left: number; right: number };
}

/** 微信 2D 画布上下文（本 stub 只声明用到的方法）。 */
export interface WechatCanvasContext {
  // 具体绘制方法由渲染层按需扩展；此处仅保留结构性占位。
  [key: string]: unknown;
}

/** 微信画布对象。 */
export interface WechatCanvas {
  width: number;
  height: number;
  getContext(type: '2d'): WechatCanvasContext | null;
}

/**
 * 微信右上角胶囊按钮的真实矩形（设备 CSS 像素，原点为屏幕左上角）。
 *
 * 由 `wx.getMenuButtonBoundingClientRect()` 提供；不同机型 / 系统版本差异较大
 * （典型约 87×32，位于右上角），因此真机前瞻加固要求**探测真实坐标**而不是
 * 一律使用保守估计值。
 */
export interface WechatMenuButtonRect {
  top: number;
  right: number;
  bottom: number;
  left: number;
  width: number;
  height: number;
}

/** 激励视频广告位。 */
export interface WechatRewardedVideoAd {
  load(): Promise<void>;
  show(): Promise<void>;
  onClose(cb: (res: { isEnded: boolean }) => void): void;
  offClose(cb: (res: { isEnded: boolean }) => void): void;
}

/**
 * 微信更新管理器（`wx.getUpdateManager()`）。
 *
 * 真机上宿主检测到新版本时回调 `onUpdateReady`，此时必须调用 `applyUpdate()`
 * 才会真正应用更新（否则要等到下次冷启动）。老基础库可能不提供本 API。
 */
export interface WechatUpdateManager {
  onUpdateReady?(cb: () => void): void;
  onUpdateFailed?(cb: (res: { errMsg: string }) => void): void;
  applyUpdate?(): void;
}

/**
 * 微信隐私协议 / 客服会话 / 分享图导出（**全部按「可缺失」处理**）。
 *
 * 这些 API 的可用性取决于基础库版本与账号配置：
 *   - `openPrivacyContract`：基础库 2.32.3+；
 *   - `openCustomerServiceConversation`：需要在微信后台开通客服能力；
 *   - `canvasToTempFilePath`：部分开发者工具 / 模拟器不提供。
 * 因此调用方**必须**准备内置回退路径，绝不能因为缺失而让功能不可用。
 */
export interface WechatPrivacyContractApi {
  openPrivacyContract?(options: {
    success?(): void;
    fail?(res: { errMsg: string }): void;
  }): void;
}

export interface WechatCustomerServiceApi {
  openCustomerServiceConversation?(options: {
    sessionFrom?: string;
    success?(): void;
    fail?(res: { errMsg: string }): void;
  }): void;
}

export interface WechatCanvasToTempFilePathApi {
  canvasToTempFilePath?(options: {
    /** 目标画布（微信小游戏的主画布通过 `canvas` 传入）。 */
    canvas?: WechatCanvas;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    /** 输出宽度（分享图按 5:4 裁切）。 */
    destWidth?: number;
    /** 输出高度（分享图按 5:4 裁切）。 */
    destHeight?: number;
    fileType?: 'jpg' | 'png';
    quality?: number;
    success?(res: { tempFilePath: string }): void;
    fail?(res: { errMsg: string }): void;
  }): void;
}

/** 微信宿主对象（只列本项目用到的 API）。 */
export interface WechatApi {
  /**
   * 窗口信息（**可选**）。
   *
   * 基础库 2.20.1+ 提供 `wx.getWindowInfo()`；更老的基础库只有已废弃的
   * `getSystemInfoSync()`，此时由适配器自动回退（见 `getSystemMetrics`）。
   */
  getWindowInfo?(): WechatWindowInfo;
  /**
   * 已废弃的旧版窗口信息 API（**可选**）。
   *
   * 仅作为 `getWindowInfo` 缺失时的回退路径。
   */
  getSystemInfoSync?(): WechatWindowInfo;
  createCanvas(): WechatCanvas;
  createWebAudioContext(): unknown;
  createRewardedVideoAd(options: { adUnitId: string }): WechatRewardedVideoAd;
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: unknown): void;
  removeStorageSync(key: string): void;
  vibrateShort(options: { type: 'light' | 'medium' | 'heavy' }): void;
  shareAppMessage(options: { title: string; imageUrl?: string; query?: string }): void;
  /**
   * 小游戏回到前台。
   *
   * `res.query` 是**本次进入时携带的启动参数**（好友转发时微信会把它塞进来），
   * Step 4 的挑战码就走这条路进入游戏。
   *
   * 注意：真机上的 `query` 通常是**对象**（如 `{ challenge: 'xxx' }`），
   * 少数场景才是字符串，故类型同时接受两者。
   */
  onShow(cb: (res: { scene?: number; query?: WechatLaunchQuery }) => void): void;
  offShow(cb: (res: { scene?: number; query?: WechatLaunchQuery }) => void): void;
  onHide(cb: () => void): void;
  offHide(cb: () => void): void;
  onAudioInterruptionBegin(cb: () => void): void;
  offAudioInterruptionBegin(cb: () => void): void;
  /**
   * 音频打断**结束**（**可选**）。
   *
   * iOS 17.5+ 的来电 / 其他 App 抢占结束后微信会回调该事件，
   * 此时音频上下文可恢复（iOS 上状态是 `'interrupted'`，需要显式 resume）。
   * 老基础库不提供，调用方必须按「可缺失」处理。
   */
  onAudioInterruptionEnd?(cb: () => void): void;
  offAudioInterruptionEnd?(cb: () => void): void;
  /**
   * 内存告警（**可选**）。
   *
   * 系统内存吃紧时宿主回调该事件（`res.level` 越大越紧急），
   * 收到后应释放大对象并主动触发一次 GC。
   */
  onMemoryWarning?(cb: (res?: { level?: number }) => void): void;
  offMemoryWarning?(cb: (res?: { level?: number }) => void): void;
  /**
   * 主动触发一次 GC（**可选**）。
   *
   * 微信小游戏在部分机型上提供该能力，用于切关 / 内存告警后主动回收。
   */
  triggerGC?(): void;
  /**
   * 更新管理器（**可选**）。
   *
   * 宿主检测到新版本时回调 `onUpdateReady`，此时调用 `applyUpdate()` 才会应用更新。
   */
  getUpdateManager?(): WechatUpdateManager;
  /**
   * 右上角胶囊按钮矩形（可选）。
   *
   * 老版本基础库与部分开发者工具模拟器不提供该 API，调用方必须按「可缺失」处理。
   */
  getMenuButtonBoundingClientRect?(): WechatMenuButtonRect;
  /**
   * 冷启动时的启动参数（可选）。
   *
   * 好友转发进入小游戏时，挑战码在 `query` 字段里；老基础库可能不提供本 API，
   * 调用方必须按「可缺失」处理。`query` 可能是对象或字符串，见 `WechatLaunchQuery`。
   */
  getLaunchOptionsSync?(): { scene?: number; query?: WechatLaunchQuery };
  /**
   * 打开宿主隐私协议页（**可选**，基础库 2.32.3+）。
   *
   * 缺失或调用失败时，调用方必须回退到内置的隐私政策文本弹窗。
   */
  openPrivacyContract?(options: {
    success?(): void;
    fail?(res: { errMsg: string }): void;
  }): void;
  /**
   * 打开宿主客服会话（**可选**，需在微信后台开通客服能力）。
   *
   * 缺失或调用失败时，调用方必须回退到内置的「帮助与反馈」文本弹窗。
   */
  openCustomerServiceConversation?(options: {
    sessionFrom?: string;
    success?(): void;
    fail?(res: { errMsg: string }): void;
  }): void;
  /**
   * 把画布导出为临时文件（**可选**，用于分享图）。
   *
   * 缺失或导出失败时，调用方必须静默回退为「不带图分享」。
   */
  canvasToTempFilePath?(options: {
    canvas?: WechatCanvas;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    destWidth?: number;
    destHeight?: number;
    fileType?: 'jpg' | 'png';
    quality?: number;
    success?(res: { tempFilePath: string }): void;
    fail?(res: { errMsg: string }): void;
  }): void;
}

/**
 * 微信启动参数 `query` 的可能形态。
 *
 * - 真机 `wx.onShow(res)` / `wx.getLaunchOptionsSync()`：通常是**对象**
 *   （如 `{ challenge: 'AbC-_123' }`），值都是字符串；
 * - 部分场景 / 转发链接：也可能是已经拼好的 query 串（如 `challenge=AbC-_123`）。
 */
export type WechatLaunchQuery = string | Record<string, string | undefined> | undefined;

/**
 * 把微信启动参数统一规整成 query 串。
 *
 * 对象形态会被序列化成 `k=v&k=v`（值做百分号编码）；字符串形态原样返回（去空白）。
 * 无法解析出任何参数时返回 null。
 */
export function normalizeWechatQuery(query: WechatLaunchQuery): string | null {
  if (typeof query === 'string') {
    const trimmed = query.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (query && typeof query === 'object') {
    const parts: string[] = [];
    for (const key of Object.keys(query)) {
      const value = query[key];
      if (typeof value !== 'string' || value.length === 0) continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    }
    return parts.length > 0 ? parts.join('&') : null;
  }
  return null;
}

/** 默认分享文案（带品牌词，符合 docs/04 §1.3 要求）。 */
export const WECHAT_DEFAULT_SHARE_TITLE = '《碎砖大裂变》— 一杆清空，裂变到底！';

export interface WechatAdapterOptions {
  /** 注入宿主对象（默认从 `globalThis.wx` 读取，便于测试替身）。 */
  api?: WechatApi;
  /** 激励视频广告位 ID（微信后台申请）。 */
  adUnitId?: string;
  /** 自定义分享文案（默认带《碎砖大裂变》品牌词）。 */
  shareTitle?: string;
}

/**
 * 微信小游戏平台适配器（stub 模板）。
 *
 * 与 WebAdapter 的差异：
 *   - 存档走微信同步存储（换设备不同步，但读取同步）；
 *   - 激励视频是真实广告位，单例复用 + 完整观看判定；
 *   - 切后台 / 音频被打断时统一派发 `'hide'`，由外壳暂停物理并挂起音频。
 */
export class WechatAdapter implements IPlatformAdapter {
  readonly platformName = 'wechat' as const;

  private readonly api: WechatApi;
  private readonly adUnitId: string;
  private readonly shareTitle: string;
  private readonly lifecycleCbs = new Set<(state: 'show' | 'hide') => void>();
  private readonly bannerCbs = new Set<(visible: boolean) => void>();
  /** Milestone 8 / Step 4：`onShow` 携带的启动参数订阅者（挑战码入口）。 */
  private readonly queryCbs = new Set<(query: string) => void>();
  /** 内存告警订阅者（收到宿主告警后应主动释放大对象 / 触发 GC）。 */
  private readonly memoryWarningCbs = new Set<() => void>();
  private bannerVisible = false;

  /** 激励视频广告位单例（微信侧要求复用同一实例）。 */
  private rewardedAd: WechatRewardedVideoAd | null = null;
  /** 防重入：同一时刻只允许一次激励视频流程。 */
  private adPending = false;

  private readonly onShow = (res?: { scene?: number; query?: WechatLaunchQuery }): void => {
    this.lifecycleCbs.forEach((cb) => cb('show'));
    // 真机 `res.query` 通常是对象（`{ challenge: 'xxx' }`），这里统一规整成 query 串。
    const query = normalizeWechatQuery(res?.query);
    if (query) {
      this.queryCbs.forEach((cb) => cb(query));
    }
  };
  private readonly onHide = (): void => {
    this.lifecycleCbs.forEach((cb) => cb('hide'));
  };
  private readonly onAudioInterruption = (): void => {
    // 音频被打断：按「切后台」处理 —— 外壳暂停物理并挂起音频。
    this.lifecycleCbs.forEach((cb) => cb('hide'));
  };
  /**
   * 音频打断结束（来电挂断 / 其他 App 退出）。
   *
   * 广播 `'show'` 让外壳把音频上下文从 `'interrupted'`（iOS 17.5+）
   * 恢复到 `'running'`；**物理仍保持暂停**，由玩家手动继续（与切后台一致）。
   */
  private readonly onAudioInterruptionEnd = (): void => {
    this.lifecycleCbs.forEach((cb) => cb('show'));
  };
  /** 内存告警：先主动触发一次 GC，再通知订阅者释放大对象。 */
  private readonly onMemoryWarningHandler = (_res?: { level?: number }): void => {
    this.triggerGarbageCollect();
    this.memoryWarningCbs.forEach((cb) => cb());
  };

  constructor(options: WechatAdapterOptions = {}) {
    this.api = options.api ?? WechatAdapter.resolveApi();
    this.adUnitId = options.adUnitId ?? 'adunit-brick-fission-rewarded';
    this.shareTitle = options.shareTitle ?? WECHAT_DEFAULT_SHARE_TITLE;
    this.api.onShow(this.onShow);
    this.api.onHide(this.onHide);
    this.api.onAudioInterruptionBegin(this.onAudioInterruption);
    // 以下均为**可选**宿主 API：老基础库 / 模拟器缺失时静默跳过。
    this.api.onAudioInterruptionEnd?.(this.onAudioInterruptionEnd);
    this.api.onMemoryWarning?.(this.onMemoryWarningHandler);
    this.setupUpdateManager();
  }

  /**
   * 窗口指标：优先 `getWindowInfo()`，缺失时回退已废弃的 `getSystemInfoSync()`，
   * 两者都不可用时返回一套保守默认值（保证游戏仍能启动，不抛异常）。
   */
  getSystemMetrics(): SystemMetrics {
    const info = this.resolveWindowInfo();
    if (!info) {
      return { width: 375, height: 667, dpr: 1, safeAreaTop: 0, safeAreaBottom: 0 };
    }
    const safeAreaBottom = Math.max(0, info.windowHeight - info.safeArea.bottom);
    return {
      width: info.windowWidth,
      height: info.windowHeight,
      dpr: info.pixelRatio > 0 ? info.pixelRatio : 1,
      safeAreaTop: Math.max(0, info.safeArea.top),
      safeAreaBottom,
    };
  }

  /**
   * 读取窗口信息：`getWindowInfo()` → `getSystemInfoSync()` → null。
   *
   * 两个 API 都可能缺失或抛异常（老基础库 / 模拟器），因此逐个 try/catch。
   */
  private resolveWindowInfo(): WechatWindowInfo | null {
    try {
      const probe = this.api.getWindowInfo;
      if (typeof probe === 'function') {
        const info = probe.call(this.api);
        if (info && typeof info.windowWidth === 'number' && info.windowWidth > 0) return info;
      }
    } catch {
      /* 回退到旧版 API */
    }
    try {
      const legacy = this.api.getSystemInfoSync;
      if (typeof legacy === 'function') {
        const info = legacy.call(this.api);
        if (info && typeof info.windowWidth === 'number' && info.windowWidth > 0) return info;
      }
    } catch {
      /* 两条路径都不可用 */
    }
    return null;
  }

  createOffscreenCanvas(width: number, height: number): AnyCanvas {
    const canvas = this.api.createCanvas();
    canvas.width = Math.max(1, Math.floor(width));
    canvas.height = Math.max(1, Math.floor(height));
    return canvas as unknown as AnyCanvas;
  }

  /**
   * 创建微信 WebAudio 上下文。
   *
   * 微信小游戏的 WebAudio 与浏览器 WebAudio 不完全一致，
   * 必须由 `wx.createWebAudioContext()` 提供；该方法作为
   * `contextFactory` 注入 `WebAudioEngine`（见 `src/wechat/main.ts`）。
   */
  createAudioContext(): unknown {
    try {
      return this.api.createWebAudioContext();
    } catch {
      return null;
    }
  }

  /**
   * 探测右上角胶囊按钮的真实矩形（**设备 CSS 像素**）。
   *
   * - 宿主不提供该 API（老基础库 / 模拟器）→ 返回 `null`，调用方回退到保守估计值；
   * - 宿主抛异常或返回非法矩形 → 同样返回 `null`（绝不把 NaN 传给布局计算）。
   *
   * 调用方负责把设备坐标映射回 720×1280 逻辑坐标（见 `src/wechat/main.ts`）。
   */
  getMenuButtonRect(): WechatMenuButtonRect | null {
    try {
      const probe = this.api.getMenuButtonBoundingClientRect;
      if (typeof probe !== 'function') return null;
      const rect = probe.call(this.api);
      if (!rect) return null;
      const { top, right, bottom, left } = rect;
      if (![top, right, bottom, left].every((v) => typeof v === 'number' && Number.isFinite(v))) {
        return null;
      }
      if (right <= left || bottom <= top) return null;
      return { top, right, bottom, left, width: right - left, height: bottom - top };
    } catch {
      return null;
    }
  }

  loadSaveData(): PlayerSaveData {
    try {
      const raw = this.api.getStorageSync(SAVE_DATA_KEY);
      if (raw === undefined || raw === null || raw === '') {
        return normalizeSaveData(null);
      }
      if (typeof raw === 'string') {
        return normalizeSaveData(JSON.parse(raw));
      }
      return normalizeSaveData(raw);
    } catch {
      return normalizeSaveData(null);
    }
  }

  writeSaveData(data: PlayerSaveData): void {
    try {
      this.api.setStorageSync(SAVE_DATA_KEY, JSON.stringify(data));
    } catch {
      // 存储配额异常：静默失败，不阻断游戏
    }
  }

  vibrateShort(type: 'light' | 'medium' | 'heavy' = 'light'): void {
    try {
      this.api.vibrateShort({ type });
    } catch {
      /* 部分机型不支持震动 */
    }
  }

  /**
   * 激励视频：单例复用 + 完整观看判定 + 防重入。
   *
   * 只有 `onClose` 回调里 `res.isEnded === true` 才算「完整观看」，
   * 中途退出（isEnded=false）不发放奖励。
   */
  showRewardedVideo(placement: AdPlacement): Promise<{ rewarded: boolean }> {
    if (this.adPending) {
      return Promise.resolve({ rewarded: false });
    }
    this.adPending = true;
    return new Promise<{ rewarded: boolean }>((resolve) => {
      const ad = this.ensureRewardedAd();
      let settled = false;
      const finish = (rewarded: boolean): void => {
        if (settled) return;
        settled = true;
        this.adPending = false;
        ad.offClose(onClose);
        resolve({ rewarded });
      };
      const onClose = (res: { isEnded: boolean }): void => {
        finish(Boolean(res && res.isEnded));
      };
      ad.onClose(onClose);
      // 记录语义位（微信侧埋点可用；本 stub 仅保留引用避免未使用告警）。
      void placement;
      ad.load()
        .then(() => ad.show())
        .catch(() => finish(false));
    });
  }

  setBannerVisible(visible: boolean): void {
    // 微信小游戏的 Banner 广告位由平台 SDK 控制，本适配器只负责把状态广播给外壳。
    this.bannerVisible = visible;
    this.bannerCbs.forEach((cb) => cb(visible));
  }

  /** 当前 Banner 是否可见。 */
  get isBannerVisible(): boolean {
    return this.bannerVisible;
  }

  /** 订阅 Banner 可见性变化。 */
  onBannerVisibilityChange(cb: (visible: boolean) => void): void {
    this.bannerCbs.add(cb);
  }

  shareAppMessage(params: { title: string; query?: string; imageUrl?: string }): void {
    try {
      const options: { title: string; query: string; imageUrl?: string } = {
        title: params.title || this.shareTitle,
        query: params.query ?? '',
      };
      // 分享图可有可无：只有拿到临时文件路径时才带上，绝不因为缺图而让分享失败。
      if (params.imageUrl) options.imageUrl = params.imageUrl;
      this.api.shareAppMessage(options);
    } catch {
      /* 分享失败不阻断游戏 */
    }
  }

  /* ---------------------------------------------------------------- */
  /* 隐私政策 / 联系客服（宿主能力可缺失，均有内置回退）                */
  /* ---------------------------------------------------------------- */

  /**
   * 打开宿主隐私协议页（`wx.openPrivacyContract`，基础库 2.32.3+）。
   *
   * @param onHostFail 宿主回调 `fail` 时的通知（宿主拒绝打开 → 调用方回退内置文本弹窗）。
   * @returns true = 宿主 API 存在并已接管；false = 宿主不支持（调用方**必须**回退内置文本弹窗）。
   */
  openPrivacyContract(onHostFail?: () => void): boolean {
    const probe = this.api.openPrivacyContract;
    if (typeof probe !== 'function') return false;
    try {
      probe.call(this.api, {
        success: () => undefined,
        fail: () => onHostFail?.(),
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 打开宿主客服会话（`wx.openCustomerServiceConversation`）。
   *
   * @param onHostFail 宿主回调 `fail` 时的通知（宿主拒绝打开 → 调用方回退内置帮助弹窗）。
   * @returns true = 宿主 API 存在并已接管；false = 宿主不支持（调用方**必须**回退内置帮助弹窗）。
   */
  openCustomerServiceConversation(onHostFail?: () => void): boolean {
    const probe = this.api.openCustomerServiceConversation;
    if (typeof probe !== 'function') return false;
    try {
      probe.call(this.api, {
        sessionFrom: 'settings',
        success: () => undefined,
        fail: () => onHostFail?.(),
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 把主画布当前画面导出为临时文件路径（分享图）。
   *
   * 分享是**同步**接口（`shareAppMessage`），因此图片必须**提前**异步生成并缓存；
   * 本方法返回 Promise，调用方在结算弹窗打开时预热，分享时直接取缓存。
   *
   * @returns 临时文件路径；宿主不支持或导出失败时返回 null（静默回退为不带图分享）。
   */
  exportShareImage(options: {
    canvas: WechatCanvas;
    /** 源矩形（画布像素坐标）。 */
    x: number;
    y: number;
    width: number;
    height: number;
    /** 输出尺寸（分享图按 5:4 裁切）。 */
    destWidth: number;
    destHeight: number;
  }): Promise<string | null> {
    const probe = this.api.canvasToTempFilePath;
    if (typeof probe !== 'function') return Promise.resolve(null);
    return new Promise<string | null>((resolve) => {
      let settled = false;
      const finish = (path: string | null): void => {
        if (settled) return;
        settled = true;
        resolve(path);
      };
      try {
        probe.call(this.api, {
          canvas: options.canvas,
          x: options.x,
          y: options.y,
          width: options.width,
          height: options.height,
          destWidth: options.destWidth,
          destHeight: options.destHeight,
          fileType: 'jpg',
          quality: 0.9,
          success: (res: { tempFilePath: string }) => {
            const path = typeof res?.tempFilePath === 'string' ? res.tempFilePath : null;
            finish(path && path.length > 0 ? path : null);
          },
          fail: () => finish(null),
        });
      } catch {
        finish(null);
      }
    });
  }

  submitRankScore(levelId: string, timeSec: number): void {
    const data = this.loadSaveData();
    if (recordBestTime(data, levelId, timeSec)) {
      this.writeSaveData(data);
    }
  }

  onLifecycleChange(cb: (state: 'show' | 'hide') => void): void {
    this.lifecycleCbs.add(cb);
  }

  /* ---------------------------------------------------------------- */
  /* Milestone 8 / Step 4：启动参数（挑战码入口）                        */
  /* ---------------------------------------------------------------- */

  /**
   * 读取冷启动时携带的启动参数 `query`。
   *
   * 好友转发进入小游戏时，微信会把转发参数放进 `query`；老基础库可能没有
   * `getLaunchOptionsSync`，此时返回 null（调用方按「无挑战码」处理）。
   *
   * 真机上的 `query` 通常是**对象**（如 `{ challenge: 'xxx' }`），这里统一
   * 规整成 query 串再交给上层解析。
   */
  getLaunchQuery(): string | null {
    try {
      const options = this.api.getLaunchOptionsSync?.();
      return normalizeWechatQuery(options?.query);
    } catch {
      return null;
    }
  }

  /**
   * 订阅「每次回到前台时携带的启动参数」。
   *
   * 好友在聊天里点开转发链接 → 小游戏从后台被唤起 → `wx.onShow` 带回 `query`，
   * 由此直接进入好友挑战局。
   */
  onShowQuery(cb: (query: string) => void): void {
    this.queryCbs.add(cb);
  }

  /* ---------------------------------------------------------------- */
  /* 真机平台能力（内存 / 更新）                                       */
  /* ---------------------------------------------------------------- */

  /**
   * 订阅宿主内存告警。
   *
   * 宿主回调 `onMemoryWarning` 时适配器已经主动触发过一次 GC，
   * 订阅者可在此释放大对象（例如丢弃离屏缓存、重建关卡网格）。
   */
  onMemoryWarning(cb: () => void): void {
    this.memoryWarningCbs.add(cb);
  }

  /**
   * 主动触发一次 GC（宿主不支持时静默跳过）。
   *
   * 用于「切关」与「内存告警」两个时机：此时旧关卡的网格 / 贴图已无人引用，
   * 主动回收可立刻把内存水位降下来，降低低端机被系统杀进程的概率。
   */
  triggerGarbageCollect(): void {
    try {
      this.api.triggerGC?.();
    } catch {
      /* 宿主不支持或抛异常：忽略 */
    }
  }

  /**
   * 接入微信更新管理器：新版本就绪时自动应用更新。
   *
   * 真机上宿主检测到新版本会回调 `onUpdateReady`，此时必须调用
   * `applyUpdate()` 才会真正生效（否则要等下次冷启动）。
   * 宿主不提供该 API 时静默跳过。
   */
  private setupUpdateManager(): void {
    try {
      const probe = this.api.getUpdateManager;
      if (typeof probe !== 'function') return;
      const manager = probe.call(this.api);
      if (!manager) return;
      manager.onUpdateReady?.(() => {
        try {
          manager.applyUpdate?.();
        } catch {
          /* 应用失败：等下次冷启动 */
        }
      });
      manager.onUpdateFailed?.(() => {
        /* 下载失败：忽略，等下次启动自动重试 */
      });
    } catch {
      /* 宿主不支持更新管理：忽略 */
    }
  }

  /** 释放生命周期监听（微信端切页面时调用）。 */
  dispose(): void {
    this.api.offShow(this.onShow);
    this.api.offHide(this.onHide);
    this.api.offAudioInterruptionBegin(this.onAudioInterruption);
    this.api.offAudioInterruptionEnd?.(this.onAudioInterruptionEnd);
    this.api.offMemoryWarning?.(this.onMemoryWarningHandler);
    this.lifecycleCbs.clear();
    this.bannerCbs.clear();
    this.queryCbs.clear();
    this.memoryWarningCbs.clear();
    this.rewardedAd = null;
    this.adPending = false;
  }

  /** 激励视频广告位单例（首次调用时创建）。 */
  private ensureRewardedAd(): WechatRewardedVideoAd {
    if (!this.rewardedAd) {
      this.rewardedAd = this.api.createRewardedVideoAd({ adUnitId: this.adUnitId });
    }
    return this.rewardedAd;
  }

  /** 从全局对象读取微信宿主（编译期不依赖任何 wx 类型声明）。 */
  private static resolveApi(): WechatApi {
    const host = (globalThis as { wx?: WechatApi }).wx;
    if (!host) {
      throw new Error(
        'WechatAdapter 需要微信宿主对象：请在微信小游戏环境注入 globalThis.wx，或通过 new WechatAdapter({ api }) 注入替身。',
      );
    }
    return host;
  }
}
