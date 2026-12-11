/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏运行时单测
 *
 * 在纯 Node 环境里构造一个**完整的 `globalThis.wx` 伪宿主**：
 *   - `createCanvas()` → 带 2D 上下文的画布（复用渲染层 mock）；
 *   - `createWebAudioContext()` → 伪 AudioContext（可挂起 / 恢复）；
 *   - `createRewardedVideoAd()` → 可「完整观看」的激励视频替身；
 *   - `getStorageSync / setStorageSync` → 内存存档；
 *   - `onTouchStart / onTouchMove / onTouchEnd` → 触摸回调；
 *   - `onShow / onHide / onAudioInterruptionBegin` → 前后台与音频打断。
 *
 * 然后直接驱动微信入口（`src/wechat/main.ts`）跑 300+ 帧，验证：
 *   启动发球 / 拖动控板 / 局内掉落道具（掉胶囊 → 接住生效 → HUD 徽章） /
 *   点击 HUD 暂停·商店·结算复活 / 切后台自动暂停并挂起音频，全程无异常。
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { makeMockCanvas, type MockCanvas } from '../../game/render/__tests__/mocks.js';
import {
  CAPSULE_CLEARANCE,
  TUTORIAL_HINT_DURATION_SEC,
  buildHudRegions,
  buildInfoRegions,
  buildModalRegions,
  buildSettingsRegions,
  buildTitleRegions,
  computeContainViewport,
  hudActionRowTop,
  mapDeviceRectToLogical,
  rectsOverlap,
} from '../../game/platform/CanvasHitTester.js';
import {
  WechatGameApp,
  PRIVACY_POLICY_PARAGRAPHS,
  SUPPORT_ARTICLE_PARAGRAPHS,
  type WechatTouchEvent,
} from '../main.js';
import { encodeBuiltinChallengeCode } from '../../game/levels/challengeCode.js';
import { DROP_CATALOG } from '../../game/core/DropSystem.js';
import type { BrickCell, LevelRuntimeConfig } from '../../game/core/types.js';
import type { WechatApi, WechatLaunchQuery } from '../../game/platform/WechatAdapter.stub.js';
import type { WechatTouchApi } from '../main.js';

/* ------------------------------------------------------------------ */
/* 伪 WebAudio                                                         */
/* ------------------------------------------------------------------ */

interface FakeParam {
  value: number;
  setValueAtTime(v: number): void;
  linearRampToValueAtTime(v: number): void;
  exponentialRampToValueAtTime(v: number): void;
  setTargetAtTime(v: number): void;
  cancelScheduledValues(): void;
}

function createParam(initial: number): FakeParam {
  return {
    value: initial,
    setValueAtTime(v: number): void {
      this.value = v;
    },
    linearRampToValueAtTime(v: number): void {
      this.value = v;
    },
    exponentialRampToValueAtTime(v: number): void {
      this.value = v;
    },
    setTargetAtTime(v: number): void {
      this.value = v;
    },
    cancelScheduledValues(): void {
      /* no-op */
    },
  };
}

interface FakeNode {
  connect(): void;
  disconnect(): void;
}

interface FakeSourceNode extends FakeNode {
  start(when?: number): void;
  stop(when?: number): void;
  onended: (() => void) | null;
}

function createNode(extra: Record<string, unknown> = {}): FakeNode {
  return {
    connect(): void {
      /* no-op */
    },
    disconnect(): void {
      /* no-op */
    },
    ...extra,
  };
}

/** 音源节点（振荡器 / 缓冲源）：补齐 `start` / `stop` / `onended`。 */
function createSourceNode(extra: Record<string, unknown> = {}): FakeSourceNode {
  return {
    connect(): void {
      /* no-op */
    },
    disconnect(): void {
      /* no-op */
    },
    start(_when?: number): void {
      /* no-op */
    },
    stop(_when?: number): void {
      /* no-op */
    },
    onended: null,
    ...extra,
  };
}

interface FakeAudioContext {
  /**
   * 音频上下文状态。
   *
   * `'interrupted'` 是 **iOS 17.5+ / 微信 WebAudio** 的非标准态：
   * 来电或切后台后上下文被系统打断时就是它（不是标准的 `'suspended'`）。
   */
  state: 'running' | 'suspended' | 'interrupted' | 'closed';
  currentTime: number;
  sampleRate: number;
  destination: FakeNode;
  createGain(): FakeNode;
  createBiquadFilter(): FakeNode;
  createDynamicsCompressor(): FakeNode;
  createOscillator(): FakeNode;
  createBufferSource(): FakeNode;
  createBuffer(channels: number, length: number, sampleRate: number): unknown;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
  suspendCount: number;
  resumeCount: number;
}

function createFakeAudioContext(): FakeAudioContext {
  const ctx: FakeAudioContext = {
    state: 'running',
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    suspendCount: 0,
    resumeCount: 0,
    createGain: () => createNode({ gain: createParam(1) }),
    createBiquadFilter: () =>
      createNode({
        type: 'lowpass',
        frequency: createParam(350),
        Q: createParam(1),
        gain: createParam(0),
        detune: createParam(0),
      }),
    createDynamicsCompressor: () =>
      createNode({
        threshold: createParam(-24),
        knee: createParam(30),
        ratio: createParam(12),
        attack: createParam(0.003),
        release: createParam(0.25),
        reduction: 0,
      }),
    createOscillator: () =>
      createSourceNode({ type: 'sine', frequency: createParam(440), detune: createParam(0) }),
    createBufferSource: () =>
      createSourceNode({ buffer: null, loop: false, playbackRate: createParam(1) }),
    createBuffer: (_channels: number, length: number, sampleRate: number) => ({
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => new Float32Array(length),
    }),
    resume: () => {
      ctx.state = 'running';
      ctx.resumeCount += 1;
      return Promise.resolve();
    },
    suspend: () => {
      ctx.state = 'suspended';
      ctx.suspendCount += 1;
      return Promise.resolve();
    },
    close: () => {
      ctx.state = 'closed';
      return Promise.resolve();
    },
  };
  return ctx;
}

/* ------------------------------------------------------------------ */
/* 伪微信宿主                                                          */
/* ------------------------------------------------------------------ */

const WINDOW_WIDTH = 375;
const WINDOW_HEIGHT = 812;
const SAFE_AREA_TOP = 44;
/** 伪宿主默认提供的胶囊矩形（375×812 机型的典型位置，设备 CSS px）。 */
const DEFAULT_CAPSULE = { left: 295, top: 47, right: 367, bottom: 79 };

interface FakeWx {
  api: WechatApi;
  touch: WechatTouchApi;
  audio: FakeAudioContext;
  canvases: MockCanvas[];
  storage: Map<string, unknown>;
  vibrateCount: number;
  /** 收到的分享消息（Milestone 8 / Step 4 挑战战绩分享）。 */
  shared: Array<{ title: string; query?: string; imageUrl?: string }>;
  /** 触发一次「完整观看」的激励视频。 */
  completeRewardedAd(isEnded: boolean): void;
  /** 模拟切后台。 */
  emitHide(): void;
  /** 模拟回前台（可携带启动参数 query：字符串或对象形态）。 */
  emitShow(query?: string | Record<string, string>): void;
  /** 模拟音频被打断（来电 / 其他 App 抢占）。 */
  emitAudioInterruption(): void;
  /** 模拟音频打断结束（iOS 回前台）。 */
  emitAudioInterruptionEnd(): void;
  /** 模拟系统内存告警。 */
  emitMemoryWarning(): void;
  /** 派发触摸事件。 */
  emitTouch(kind: 'start' | 'move' | 'end', x: number, y: number): void;
  /** 派发「触摸被系统取消」事件。 */
  emitTouchCancel(): void;
  /** 宿主 `triggerGC` 被调用的次数。 */
  readonly gcCount: number;
  /** 创建激励视频广告时用到的广告位 ID（按创建顺序）。 */
  readonly adUnitIds: string[];
}

/** 伪宿主的可配置项（用于模拟不同机型）。 */
interface FakeWxOptions {
  /** 屏幕宽（设备 CSS px）。 */
  width?: number;
  /** 屏幕高（设备 CSS px）。 */
  height?: number;
  /** 顶部安全区（safeArea.top）。 */
  safeAreaTop?: number;
  /**
   * 右上角胶囊按钮矩形（设备 CSS px）。
   * `undefined` → 宿主提供该 API（返回 null 表示调用失败）；
   * `null` → 宿主**不提供**该 API（老基础库 / 模拟器）。
   */
  capsule?: { left: number; top: number; right: number; bottom: number } | null;
  /**
   * 冷启动 query（Milestone 8 / Step 4 好友挑战入口）。
   * `undefined` → 宿主不提供 `getLaunchOptionsSync`。
   *
   * 真机通常传**对象**（`{ challenge: 'xxx' }`），字符串是少数场景；
   * 两种都要能进挑战局。
   */
  launchQuery?: string | Record<string, string>;
  /**
   * 屏幕像素密度（默认 2）。
   *
   * 3× 机型用于验证微信端把 DPR 封顶到 2（避免填充率暴涨 2.25 倍导致发热）。
   */
  pixelRatio?: number;
  /**
   * 宿主**不提供** `getWindowInfo`（老基础库）。
   *
   * 此时只能走 `getSystemInfoSync` 回退路径。
   */
  omitWindowInfo?: boolean;
  /**
   * 宿主**不提供**任何新增的可选 API
   * （`onTouchCancel` / `onMemoryWarning` / `triggerGC` / `onAudioInterruptionEnd`）。
   *
   * 用于验证老基础库下游戏仍能正常启动与运行（全部按「可缺失」容错）。
   */
  omitModernApis?: boolean;
  /**
   * 宿主**提供** `wx.openPrivacyContract`（基础库 2.32.3+）。
   *
   * 不传 → 宿主不提供该 API（老基础库 / 模拟器），游戏必须回退内置隐私文本弹窗。
   */
  privacyContract?: boolean;
  /**
   * 宿主**提供** `wx.openCustomerServiceConversation`（需在微信后台开通客服）。
   *
   * 不传 → 宿主不提供该 API，游戏必须回退内置「帮助与反馈」弹窗。
   */
  customerService?: boolean;
  /**
   * 宿主**提供** `wx.canvasToTempFilePath`（分享图导出）。
   *
   * 不传 → 宿主不支持导出，分享静默回退为「不带图分享」。
   */
  canvasExport?: boolean;
  /** 预置的存档（写进本地存储的初始值）。 */
  save?: unknown;
}

function createFakeWx(options: FakeWxOptions = {}): FakeWx {
  const width = options.width ?? WINDOW_WIDTH;
  const height = options.height ?? WINDOW_HEIGHT;
  const safeAreaTop = options.safeAreaTop ?? SAFE_AREA_TOP;
  const capsule = options.capsule === undefined ? DEFAULT_CAPSULE : options.capsule;
  const storage = new Map<string, unknown>();
  if (options.save !== undefined) {
    storage.set('brick_fission_save_v1', JSON.stringify(options.save));
  }
  const canvases: MockCanvas[] = [];
  const audio = createFakeAudioContext();
  const shared: Array<{ title: string; query?: string; imageUrl?: string }> = [];
  const showCbs: ((res: { scene?: number; query?: WechatLaunchQuery }) => void)[] = [];
  const hideCbs: (() => void)[] = [];
  const interruptCbs: (() => void)[] = [];
  const touchStartCbs: ((e: WechatTouchEvent) => void)[] = [];
  const touchMoveCbs: ((e: WechatTouchEvent) => void)[] = [];
  const touchEndCbs: ((e: WechatTouchEvent) => void)[] = [];
  const adCloseCbs: ((res: { isEnded: boolean }) => void)[] = [];
  const touchCancelCbs: ((e?: WechatTouchEvent) => void)[] = [];
  const memoryWarningCbs: ((res?: { level?: number }) => void)[] = [];
  const interruptionEndCbs: (() => void)[] = [];
  let adIsEnded = true;
  let vibrateCount = 0;
  let gcCount = 0;
  const adUnitIds: string[] = [];

  const ad = {
    load: () => Promise.resolve(),
    show: () => {
      // 真实广告是异步关闭的；这里用微任务模拟「播放完成后回调」。
      Promise.resolve().then(() => {
        for (const cb of adCloseCbs.slice()) cb({ isEnded: adIsEnded });
      });
      return Promise.resolve();
    },
    onClose: (cb: (res: { isEnded: boolean }) => void) => {
      adCloseCbs.push(cb);
    },
    offClose: (cb: (res: { isEnded: boolean }) => void) => {
      const index = adCloseCbs.indexOf(cb);
      if (index >= 0) adCloseCbs.splice(index, 1);
    },
  };

  const api = {
    getWindowInfo: options.omitWindowInfo
      ? undefined
      : () => ({
          windowWidth: width,
          windowHeight: height,
          screenWidth: width,
          screenHeight: height,
          pixelRatio: options.pixelRatio ?? 2,
          safeArea: { top: safeAreaTop, bottom: height, left: 0, right: width },
        }),
    // 老基础库回退路径：没有 getWindowInfo 时只有这个（已废弃）API。
    getSystemInfoSync: () => ({
      windowWidth: width,
      windowHeight: height,
      screenWidth: width,
      screenHeight: height,
      pixelRatio: options.pixelRatio ?? 2,
      safeArea: { top: safeAreaTop, bottom: height, left: 0, right: width },
    }),
    createCanvas: () => {
      const canvas = makeMockCanvas(width, height);
      canvases.push(canvas);
      return canvas;
    },
    createWebAudioContext: () => audio,
    createRewardedVideoAd: (opts: { adUnitId: string }) => {
      adUnitIds.push(opts.adUnitId);
      return ad;
    },
    // 老基础库 / 模拟器不提供该 API 时，属性为 undefined（宿主调用方必须容错）。
    getMenuButtonBoundingClientRect: capsule
      ? () => ({
          left: capsule.left,
          top: capsule.top,
          right: capsule.right,
          bottom: capsule.bottom,
          width: capsule.right - capsule.left,
          height: capsule.bottom - capsule.top,
        })
      : undefined,
    getStorageSync: (key: string) => storage.get(key),
    setStorageSync: (key: string, value: unknown) => {
      storage.set(key, value);
    },
    removeStorageSync: (key: string) => {
      storage.delete(key);
    },
    vibrateShort: () => {
      vibrateCount += 1;
    },
    shareAppMessage: (opts: { title: string; query?: string; imageUrl?: string }) => {
      shared.push({ title: opts.title, query: opts.query, imageUrl: opts.imageUrl });
    },
    onShow: (cb: (res: { scene?: number; query?: WechatLaunchQuery }) => void) => showCbs.push(cb),
    offShow: (cb: (res: { scene?: number; query?: WechatLaunchQuery }) => void) => {
      const i = showCbs.indexOf(cb);
      if (i >= 0) showCbs.splice(i, 1);
    },
    onHide: (cb: () => void) => hideCbs.push(cb),
    offHide: (cb: () => void) => {
      const i = hideCbs.indexOf(cb);
      if (i >= 0) hideCbs.splice(i, 1);
    },
    onAudioInterruptionBegin: (cb: () => void) => interruptCbs.push(cb),
    offAudioInterruptionBegin: (cb: () => void) => {
      const i = interruptCbs.indexOf(cb);
      if (i >= 0) interruptCbs.splice(i, 1);
    },
    // 以下为新增的可选 API（老基础库缺失时属性为 undefined）。
    onAudioInterruptionEnd: options.omitModernApis
      ? undefined
      : (cb: () => void) => interruptionEndCbs.push(cb),
    offAudioInterruptionEnd: options.omitModernApis
      ? undefined
      : (cb: () => void) => {
          const i = interruptionEndCbs.indexOf(cb);
          if (i >= 0) interruptionEndCbs.splice(i, 1);
        },
    onMemoryWarning: options.omitModernApis
      ? undefined
      : (cb: (res?: { level?: number }) => void) => memoryWarningCbs.push(cb),
    offMemoryWarning: options.omitModernApis
      ? undefined
      : (cb: (res?: { level?: number }) => void) => {
          const i = memoryWarningCbs.indexOf(cb);
          if (i >= 0) memoryWarningCbs.splice(i, 1);
        },
    triggerGC: options.omitModernApis
      ? undefined
      : () => {
          gcCount += 1;
        },
    // —— 隐私协议 / 客服会话 / 画布导出（均为「可缺失」宿主能力）——
    openPrivacyContract: options.privacyContract
      ? (opts: { success?(): void }) => opts.success?.()
      : undefined,
    openCustomerServiceConversation: options.customerService
      ? (opts: { success?(): void }) => opts.success?.()
      : undefined,
    canvasToTempFilePath: options.canvasExport
      ? (opts: { success?(res: { tempFilePath: string }): void }) =>
          opts.success?.({ tempFilePath: 'wxfile://tmp/share.jpg' })
      : undefined,
  } as unknown as WechatApi;

  if (options.launchQuery !== undefined) {
    (api as unknown as { getLaunchOptionsSync: () => unknown }).getLaunchOptionsSync = () => ({
      scene: 1007,
      query: options.launchQuery,
    });
  }

  const touch = {
    onTouchStart: (cb: (e: WechatTouchEvent) => void) => touchStartCbs.push(cb),
    onTouchMove: (cb: (e: WechatTouchEvent) => void) => touchMoveCbs.push(cb),
    onTouchEnd: (cb: (e: WechatTouchEvent) => void) => touchEndCbs.push(cb),
    offTouchStart: () => undefined,
    offTouchMove: () => undefined,
    offTouchEnd: () => undefined,
    onTouchCancel: options.omitModernApis
      ? undefined
      : (cb: (e?: WechatTouchEvent) => void) => touchCancelCbs.push(cb),
    offTouchCancel: options.omitModernApis
      ? undefined
      : (cb: (e?: WechatTouchEvent) => void) => {
          const i = touchCancelCbs.indexOf(cb);
          if (i >= 0) touchCancelCbs.splice(i, 1);
        },
  } as unknown as WechatTouchApi;

  const emitTouch = (kind: 'start' | 'move' | 'end', x: number, y: number): void => {
    const event: WechatTouchEvent = {
      touches: [{ identifier: 1, clientX: x, clientY: y }],
      changedTouches: [{ identifier: 1, clientX: x, clientY: y }],
    };
    const list =
      kind === 'start' ? touchStartCbs : kind === 'move' ? touchMoveCbs : touchEndCbs;
    for (const cb of list.slice()) cb(event);
  };

  return {
    api,
    touch,
    audio,
    canvases,
    storage,
    shared,
    get vibrateCount(): number {
      return vibrateCount;
    },
    get gcCount(): number {
      return gcCount;
    },
    get adUnitIds(): string[] {
      return adUnitIds;
    },
    completeRewardedAd(isEnded: boolean): void {
      adIsEnded = isEnded;
      for (const cb of adCloseCbs.slice()) cb({ isEnded });
    },
    emitHide(): void {
      for (const cb of hideCbs.slice()) cb();
    },
    emitShow(query?: string | Record<string, string>): void {
      for (const cb of showCbs.slice()) {
        cb(query === undefined ? { scene: 1001 } : { scene: 1007, query });
      }
    },
    emitAudioInterruption(): void {
      for (const cb of interruptCbs.slice()) cb();
    },
    emitAudioInterruptionEnd(): void {
      for (const cb of interruptionEndCbs.slice()) cb();
    },
    emitMemoryWarning(): void {
      for (const cb of memoryWarningCbs.slice()) cb({ level: 10 });
    },
    emitTouch,
    emitTouchCancel(): void {
      const event: WechatTouchEvent = { touches: [], changedTouches: [] };
      for (const cb of touchCancelCbs.slice()) cb(event);
    },
  };
}

/* ------------------------------------------------------------------ */
/* 辅助                                                                */
/* ------------------------------------------------------------------ */

/** 逻辑坐标 → 屏幕坐标（与微信端 contain 缩放口径一致）。 */
function toClient(logicalX: number, logicalY: number): { x: number; y: number } {
  const scale = Math.min(WINDOW_WIDTH / 720, WINDOW_HEIGHT / 1280);
  const offsetX = (WINDOW_WIDTH - 720 * scale) / 2;
  const offsetY = (WINDOW_HEIGHT - 1280 * scale) / 2;
  return { x: logicalX * scale + offsetX, y: logicalY * scale + offsetY };
}

/** HUD 命中区矩形中心（逻辑坐标）。 */
/**
 * 从标题页点「开始游戏」进入局内。
 *
 * 标题页上线后，App 启动停在标题页：战场触摸与局内 HUD 热区都要先进入游戏才生效。
 */
function enterGame(app: WechatGameApp): void {
  const start = buildTitleRegions(app.currentLayout).find((r) => r.id === 'title.start');
  assert.ok(start, '标题页缺少 title.start 热区');
  const cx = start.x + start.width / 2;
  const cy = start.y + start.height / 2;
  // 挑战局冷启动等场景已经不在标题页：此时无需（也不能）再点开始游戏。
  if (app.hitTest(cx, cy) !== 'title.start') return;
  const client = toClient(cx, cy);
  app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
  app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
}

/** 弹窗第 `index` 个动作按钮的中心（与绘制层同源，避免写死坐标）。 */
function modalActionCenter(
  app: WechatGameApp,
  index: number,
  actions = 3,
  result = false,
): { x: number; y: number } {
  const region = buildModalRegions(app.currentLayout, actions, result).find(
    (r) => r.id === `modal.action.${index}`,
  );
  assert.ok(region, `弹窗缺少 modal.action.${index} 热区`);
  return { x: region.x + region.width / 2, y: region.y + region.height / 2 };
}

/** 通关后先播庆祝动画再弹结算窗：推进帧直到弹窗出现。 */
function stepUntilModal(app: WechatGameApp, maxFrames = 900): void {
  for (let i = 0; i < maxFrames && app.currentModalTitle === ''; i += 1) {
    app.stepFrame(1 / 60);
  }
}

function hudCenter(app: WechatGameApp, id: string): { x: number; y: number } {
  const regions = buildHudRegions(app.currentLayout);
  const region = regions.find((r) => r.id === id);
  assert.ok(region, `未找到命中区 ${id}`);
  return { x: region.x + region.width / 2, y: region.y + region.height / 2 };
}

/** 等待若干个微任务 + 一个宏任务（等激励视频异步链路走完）。 */
async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
}

/** 造一个已启动的微信端应用（不自动驱动帧循环，由测试手动 stepFrame）。 */
function createApp(
  options: FakeWxOptions = {},
  adUnitId?: string,
): { app: WechatGameApp; wx: FakeWx } {
  const wx = createFakeWx(options);
  const app = new WechatGameApp({
    api: wx.api,
    touchApi: wx.touch,
    raf: () => 0,
    caf: () => undefined,
    now: () => 0,
    adUnitId,
  });
  return { app, wx };
}

/**
 * 把当前关卡里所有可破坏砖直接打空（走 `BrickGrid.damage`，计数同步递减）。
 *
 * 用于快速触发「通关」结算分支，避免在单测里模拟完整对局。
 */
function clearAllBricks(app: WechatGameApp): void {
  const grid = app.currentEngine.grid;
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      grid.damage(col, row, 9999);
    }
  }
}

/**
 * 构造一个开启「局内掉落道具」的关卡配置。
 *
 * 网格中央偏左的第 20 列放一列砖：胶囊从那里掉下来正好落在挡板范围内。
 *
 * @param penaltyRatio 惩罚胶囊比例（0 = 只掉奖励胶囊，1 = 只掉惩罚胶囊）。
 */
function dropLevelConfig(penaltyRatio = 0): LevelRuntimeConfig {
  const cols = 42;
  const rows = 38;
  const cells: BrickCell[] = new Array<BrickCell>(cols * rows);
  for (let i = 0; i < cells.length; i += 1) {
    cells[i] = { role: 'EMPTY', hp: 0, maxHp: 0, colorIndex: 0 };
  }
  for (let row = 2; row < 6; row += 1) {
    cells[row * cols + 20] = { role: 'NORMAL', hp: 1, maxHp: 1, colorIndex: 0 };
  }
  return {
    id: 'wechat_drop_probe',
    name: '掉落试炼',
    cols,
    rows,
    cells,
    mechanics: { drops: { chance: 1, penaltyRatio } },
  };
}

/** 以逻辑坐标点一下（转屏幕坐标后派发触摸事件）。 */
function tapLogical(app: WechatGameApp, x: number, y: number): void {
  const client = toClient(x, y);
  app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
  app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
}

/** 发球（READY_AIM → PLAYING）。 */
function launchBall(app: WechatGameApp): void {
  tapLogical(app, 360, 600);
}

/** 推进若干帧直到条件成立（或到达上限）。 */
function advanceUntil(app: WechatGameApp, ok: () => boolean, maxFrames = 1800): void {
  for (let i = 0; i < maxFrames && !ok(); i += 1) app.stepFrame(1 / 60);
}

/** 推进指定秒数。 */
function advanceSeconds(app: WechatGameApp, seconds: number): void {
  const frames = Math.max(1, Math.round(seconds * 60));
  for (let i = 0; i < frames; i += 1) app.stepFrame(1 / 60);
}

/** 设置面板里某个入口行（隐私政策 / 联系客服 / 重看引导）的中心。 */
function settingsRowCenter(id: string): { x: number; y: number } {
  const region = buildSettingsRegions().find((r) => r.id === id);
  assert.ok(region, `设置面板缺少 ${id} 热区`);
  return { x: region.x + region.width / 2, y: region.y + region.height / 2 };
}

/** 长文本弹窗「关闭」动作按钮的中心。 */
function infoActionCenter(): { x: number; y: number } {
  const region = buildInfoRegions(1).find((r) => r.id === 'info.action.0');
  assert.ok(region, '长文本弹窗缺少 info.action.0 热区');
  return { x: region.x + region.width / 2, y: region.y + region.height / 2 };
}

/* ------------------------------------------------------------------ */
/* 测试                                                                */
/* ------------------------------------------------------------------ */

describe('微信小游戏运行时（无 DOM 宿主）', () => {
  it('启动后进入 READY_AIM，且不抛异常', () => {
    const { app } = createApp();
    assert.equal(app.currentEngine.currentPhase, 'READY_AIM');
    app.stop();
  });

  it('连续跑 320 帧不抛异常（帧循环 + 渲染 + 音频更新）', () => {
    const { app } = createApp();
    for (let i = 0; i < 320; i += 1) {
      app.stepFrame(1 / 60);
    }
    assert.equal(app.currentEngine.elapsedTimeSec >= 0, true);
    app.stop();
  });

  it('战场拖动瞄准 + 松手发球', () => {
    const { app } = createApp();
    enterGame(app);
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    const moved = toClient(480, 500);
    app.onTouchMove({ touches: [{ clientX: moved.x, clientY: moved.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: moved.x, clientY: moved.y }] });
    assert.equal(app.currentEngine.currentPhase, 'PLAYING');
    assert.equal(app.currentEngine.activeBallCount, 1);
    app.stop();
  });

  it('拖动控板：相对位移改变挡板目标位置', () => {
    const { app } = createApp();
    enterGame(app);
    const start = toClient(300, 900);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    const before = app.currentEngine.paddle.targetX;
    const moved = toClient(420, 900);
    app.onTouchMove({ touches: [{ clientX: moved.x, clientY: moved.y }] });
    assert.ok(
      Math.abs(app.currentEngine.paddle.targetX - before) > 1,
      '拖动后挡板目标位置未变化',
    );
    app.stop();
  });

  it('局内掉落道具：击碎砖块掉胶囊 → 接住后效果生效并震动，HUD 画出效果徽章', () => {
    const { app, wx } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    assert.equal(app.currentScreen, 'game');
    // 发球进入 PLAYING（掉落系统只在战斗阶段推进）。
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(app.currentEngine.currentPhase, 'PLAYING');

    // 击碎挡板正上方的砖 → 掉一个胶囊。
    app.currentEngine.onBrickDestroyed(20, 2);
    const drops = app.currentEngine.dropSnapshot;
    assert.equal(drops.activeCapsuleCount, 1, '击碎砖块没有掉落胶囊');

    // 把胶囊挪到挡板正上方 → 下一帧被接住（效果生效 + 轻震动）。
    // 掉落是**按权重随机**的，约 30% 会抽到「瞬发」道具（无持续效果，徽章也不出现）。
    // 这里固定成一个持续型奖励，让断言可复现。
    const capsule = drops.capsules[0]!;
    capsule.drop = 'PADDLE_WIDE';
    capsule.y = 1060;
    const vibrateBefore = wx.vibrateCount;
    app.stepFrame(1 / 60);
    assert.equal(app.currentEngine.dropSnapshot.activeEffectCount, 1, '接住胶囊后没有效果生效');
    assert.ok(wx.vibrateCount > vibrateBefore, '接住奖励没有震动反馈');

    // HUD 在逻辑画布上画出效果徽章（名称来自道具目录）。
    const logic = wx.canvases[1];
    assert.ok(logic, '缺少逻辑画布');
    const rewardNames = DROP_CATALOG.filter((d) => d.kind === 'REWARD').map((d) => d.name);
    const texts = logic.ctx.textCalls.map((c) => c.text);
    assert.ok(
      texts.some((t) => rewardNames.includes(t)),
      `HUD 没有画出效果徽章：${texts.join('|')}`,
    );
    app.stop();
  });

  it('局内掉落道具：漏接的胶囊不产生效果，HUD 也不画徽章', () => {
    const { app } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    app.currentEngine.onBrickDestroyed(20, 2);
    // 胶囊直接挪到挡板之下 → 漏接（掉出底线）。
    const capsule = app.currentEngine.dropSnapshot.capsules[0]!;
    capsule.y = 1250;
    app.stepFrame(1 / 60);
    assert.equal(app.currentEngine.dropSnapshot.activeEffectCount, 0, '漏接的胶囊不应产生效果');
    assert.equal(app.currentEngine.dropSnapshot.activeCapsuleCount, 0);
    app.stop();
  });

  it('点击暂停按钮弹出暂停面板并暂停物理', () => {
    const { app } = createApp();
    enterGame(app);
    // 先发球进入 PLAYING：READY_AIM 阶段本来就没有物理可暂停。
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(app.currentEngine.currentPhase, 'PLAYING');

    const center = hudCenter(app, 'hud.pause');
    const client = toClient(center.x, center.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    assert.equal(app.currentModalTitle, '已暂停');
    assert.equal(app.currentEngine.currentPhase, 'PAUSED');
    app.stop();
  });

  it('UI 点击不会误触发战场拖动（挡板目标位置不变）', () => {
    const { app } = createApp();
    const before = app.currentEngine.paddle.targetX;
    const center = hudCenter(app, 'hud.pause');
    const client = toClient(center.x, center.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchMove({ touches: [{ clientX: client.x + 120, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x + 120, clientY: client.y }] });
    assert.equal(app.currentEngine.paddle.targetX, before);
    app.stop();
  });

  it('暂停面板可进入选关面板', () => {
    const { app } = createApp();
    enterGame(app);
    const pause = hudCenter(app, 'hud.pause');
    const pauseClient = toClient(pause.x, pause.y);
    app.onTouchStart({ touches: [{ clientX: pauseClient.x, clientY: pauseClient.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: pauseClient.x, clientY: pauseClient.y }] });
    assert.equal(app.currentModalTitle, '已暂停');

    // 弹窗第 2 个动作按钮 = 「选关」
    const layout = app.currentLayout;
    const actionY = 340 + 160 + 1 * (76 + 24) + 38;
    const actionX = Math.round((layout.width - 428) / 2) + 214;
    const client = toClient(actionX, actionY);
    assert.equal(app.hitTest(actionX, actionY), 'modal.action.1');
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    assert.equal(app.currentLevelSelectVisible, true);
    assert.equal(app.currentModalTitle, '');
    app.stop();
  });

  it('点击商店按钮打开皮肤商店（3 款皮肤）', () => {
    const { app } = createApp();
    enterGame(app);
    const center = hudCenter(app, 'hud.shop');
    const client = toClient(center.x, center.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    assert.equal(app.currentShopEntryCount, 3);
    assert.equal(app.currentModalTitle, '');
    app.stop();
  });

  it('商店行的试用 / 解锁按钮可命中', () => {
    const { app } = createApp();
    enterGame(app);
    const center = hudCenter(app, 'hud.shop');
    const client = toClient(center.x, center.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    // 第 2 行 = 翠竹节（bamboo_green，未解锁但可试用）
    const rowTop = 300 + 80 + 1 * (150 + 20);
    const actionX = 56 + 608 - 16 - 236 + 118;
    const actionY = rowTop + Math.round((150 - 64) / 2) + 32;
    assert.equal(app.hitTest(actionX, actionY), 'shop.bamboo_green.trial');
    app.stop();
  });

  it('球全部出界后弹出复活面板，点击复活恢复游戏', async () => {
    const { app, wx } = createApp();
    enterGame(app);
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(app.currentEngine.activeBallCount, 1);

    // 把球直接送出底线，触发 GAME_LOST
    const ball = app.currentEngine.physics.balls.find((b) => b.active);
    assert.ok(ball);
    ball.y = 1250;
    ball.vy = 900;
    ball.vx = 0;
    app.stepFrame(1 / 60);
    assert.equal(app.currentModalTitle, '球全部出界');

    // 弹窗第 1 个动作 = 复活续关
    const layout = app.currentLayout;
    const actionY = 340 + 160 + 38;
    const actionX = Math.round((layout.width - 428) / 2) + 214;
    const client = toClient(actionX, actionY);
    assert.equal(app.hitTest(actionX, actionY), 'modal.action.0');
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    await flushAsync();
    assert.equal(app.currentEngine.activeBallCount, 3);
    assert.equal(app.currentEngine.currentPhase, 'PLAYING');
    assert.ok(wx.storage.size >= 0);
    app.stop();
  });

  it('切后台自动暂停物理并挂起音频', () => {
    const { app, wx } = createApp();
    enterGame(app);
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(wx.audio.state, 'running');
    wx.emitHide();
    assert.equal(app.currentEngine.currentPhase, 'PAUSED');
    assert.equal(wx.audio.state, 'suspended');
    wx.emitShow();
    app.stop();
  });

  it('音频被打断（来电）同样按切后台处理', () => {
    const { app, wx } = createApp();
    enterGame(app);
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    wx.emitAudioInterruption();
    assert.equal(app.currentEngine.currentPhase, 'PAUSED');
    assert.equal(wx.audio.state, 'suspended');
    app.stop();
  });

  it('Banner 可见时 HUD 热区整体避开广告禁区', () => {
    const { app } = createApp();
    enterGame(app);
    app.setBannerVisible(true);
    // 常驻热区只剩顶栏四个按钮（技能键已移除），全部远离底部 Banner 禁区。
    const regions = buildHudRegions(app.currentLayout);
    assert.deepEqual(
      regions.map((r) => r.id),
      ['hud.pause', 'hud.speed', 'hud.shop', 'hud.settings'],
    );
    for (const region of regions) {
      assert.ok(
        region.y + region.height <= 1280 - 100,
        `${region.id} 落入了 Banner 禁区`,
      );
    }
    app.stop();
  });

  it('存档通过 wx.setStorageSync 落盘（微信存储键一致）', () => {
    const { app, wx } = createApp();
    app.onTouchStart({ touches: [{ clientX: 10, clientY: 10 }] });
    app.onTouchEnd({ changedTouches: [{ clientX: 10, clientY: 10 }] });
    assert.equal(wx.storage.has('brick_fission_save_v1'), true);
    app.stop();
  });

  /* ---------------------------------------------------------------- */
  /* 真机前瞻加固：右上角胶囊按钮的真实坐标避让                        */
  /* ---------------------------------------------------------------- */

  /* ---------------------------------------------------------------- */
  /* Milestone 7 / Step 3：三选一词条 + 像素 Boss（微信端仿真）          */
  /* ---------------------------------------------------------------- */

  it('载入 Step3 Boss 演示关：Boss 快照（血量 / 护盾 / 阶段）可读', () => {
    const { app } = createApp();
    app.loadStep3Level(1); // step3_boss
    const boss = app.currentEngine.bossSnapshot;
    assert.equal(boss.active, true);
    assert.ok(boss.maxHp > 5);
    assert.equal(boss.hp, boss.maxHp);
    assert.ok(boss.shieldMaxHp > 0);
    assert.equal(boss.phase, 1);
    app.stop();
  });

  it('载入 Step3 轻肉鸽演示关：击碎掉落砖后弹出三选一卡片', () => {
    const { app } = createApp();
    enterGame(app);
    app.loadStep3Level(0); // step3_rogue
    const engine = app.currentEngine;
    assert.equal(engine.rogueEnabled, true);

    // 发球进入 PLAYING
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(engine.currentPhase, 'PLAYING');

    // 击碎带 buff_3choose1 标签的砖
    const config = engine.grid;
    let target = { col: -1, row: -1 };
    for (let row = 0; row < config.rows && target.col < 0; row += 1) {
      for (let col = 0; col < config.cols; col += 1) {
        const cell = config.at(col, row);
        if (cell && cell.dropTag === 'buff_3choose1') {
          target = { col, row };
          break;
        }
      }
    }
    assert.ok(target.col >= 0, '演示关应含 buff_3choose1 掉落砖');
    config.damage(target.col, target.row, 99);
    engine.onBrickDestroyed(target.col, target.row);
    app.stepFrame(1 / 60);

    assert.equal(engine.currentPhase, 'ROGUE_CHOICE');
    assert.equal(engine.rogueSnapshot.pending, true);
    assert.equal(engine.rogueSnapshot.options.length, 3);

    // 第一张卡片的逻辑坐标（ROGUE_PANEL 居中排布）
    const cardX = 56 + Math.round((608 - 560) / 2);
    const cardY = 320 + 120;
    assert.equal(app.hitTest(cardX + 280, cardY + 66), 'rogue.card.0');
    app.stop();
  });

  it('点击三选一卡片后词条生效并恢复战斗', () => {
    const { app } = createApp();
    enterGame(app);
    app.loadStep3Level(0);
    const engine = app.currentEngine;
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });

    const config = engine.grid;
    let target = { col: -1, row: -1 };
    for (let row = 0; row < config.rows && target.col < 0; row += 1) {
      for (let col = 0; col < config.cols; col += 1) {
        const cell = config.at(col, row);
        if (cell && cell.dropTag === 'buff_3choose1') {
          target = { col, row };
          break;
        }
      }
    }
    config.damage(target.col, target.row, 99);
    engine.onBrickDestroyed(target.col, target.row);
    app.stepFrame(1 / 60);
    assert.equal(engine.currentPhase, 'ROGUE_CHOICE');

    const cardX = 56 + Math.round((608 - 560) / 2);
    const cardY = 320 + 120;
    const client = toClient(cardX + 280, cardY + 66);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });

    assert.equal(engine.currentPhase, 'PLAYING');
    assert.equal(engine.rogueSnapshot.pending, false);
    assert.equal(engine.rogueSnapshot.buffs.length, 1);
    assert.equal(engine.rogueSnapshot.buffs[0]!.stacks, 1);
    app.stop();
  });

  it('长屏机型：真实胶囊坐标被映射到逻辑坐标，顶部按钮不与胶囊重叠', () => {
    const screen = { width: 393, height: 852 };
    const device = { left: 306, top: 51, right: 381, bottom: 83 };
    const { app } = createApp({
      width: screen.width,
      height: screen.height,
      safeAreaTop: 59,
      capsule: device,
    });

    const layout = app.currentLayout;
    assert.ok(layout.capsuleRect, '未记录真实胶囊矩形');
    const capsule = layout.capsuleRect;
    // 与微信入口使用同一套映射函数（此处独立复算一遍，确保换算一致）。
    const viewport = computeContainViewport(screen);
    const expected = mapDeviceRectToLogical(device, viewport);
    assert.ok(Math.abs(capsule.x - expected.x) < 1e-6);
    assert.ok(Math.abs(capsule.y - expected.y) < 1e-6);
    assert.ok(Math.abs(capsule.width - expected.width) < 1e-6);
    assert.ok(Math.abs(capsule.height - expected.height) < 1e-6);

    // 顶部按钮行整体落在胶囊底边 + 间隙之下。
    const rowTop = hudActionRowTop(layout);
    assert.ok(
      rowTop >= capsule.y + capsule.height + CAPSULE_CLEARANCE,
      `按钮行 top=${rowTop} 未避开胶囊底 ${capsule.y + capsule.height}`,
    );

    // 所有 HUD 热区都不得压到胶囊上。
    const regions = buildHudRegions(layout);
    assert.ok(regions.length > 0);
    for (const region of regions) {
      assert.equal(
        rectsOverlap(region, capsule),
        false,
        `命中区 ${region.id} 与胶囊重叠`,
      );
    }
    app.stop();
  });

  it('宿主不提供胶囊 API 时回退到保守估计（不传 NaN 布局）', () => {
    const { app } = createApp({ capsule: null });
    const layout = app.currentLayout;
    assert.equal(layout.capsuleRect, null);
    assert.ok(Number.isFinite(layout.safeAreaTop));
    assert.ok(Number.isFinite(layout.safeAreaBottom));
    // 回退估计同样不与任何 HUD 热区重叠。
    const tester = app.currentLayout;
    const fallback = {
      x: tester.width - 96 - 8,
      y: 4,
      width: 96,
      height: 40,
    };
    for (const region of buildHudRegions(layout)) {
      assert.equal(rectsOverlap(region, fallback), false, `命中区 ${region.id} 与回退胶囊重叠`);
    }
    app.stop();
  });

  /* ---------------------------------------------------------------- */
  /* Milestone 8 / Step 4：好友挑战闭环（微信端仿真）                     */
  /* ---------------------------------------------------------------- */

  it('冷启动 query 带挑战码：直接进入挑战局并弹出挑战提示', () => {
    const code = encodeBuiltinChallengeCode(0, 42.5);
    assert.ok(code);
    const { app } = createApp({ launchQuery: `challenge=${code}` });
    const info = app.currentChallengeInfo;
    assert.equal(info.active, true);
    assert.equal(info.referenceTimeSec, 42.5);
    assert.match(info.levelId ?? '', /^challenge-/);
    assert.equal(app.currentModalTitle, '好友挑战');
    app.stop();
  });

  it('onShow 从后台带回 query 也能进入挑战局', () => {
    const code = encodeBuiltinChallengeCode(1, 30);
    assert.ok(code);
    const { app, wx } = createApp();
    assert.equal(app.currentChallengeInfo.active, false);
    wx.emitShow(`challenge=${code}`);
    assert.equal(app.currentChallengeInfo.active, true);
    assert.equal(app.currentChallengeInfo.referenceTimeSec, 30);
    app.stop();
  });

  it('挑战局结算可「分享战绩」，分享卡片带挑战码 query', async () => {
    const code = encodeBuiltinChallengeCode(0, 42.5);
    assert.ok(code);
    const { app, wx } = createApp({ launchQuery: `challenge=${code}` });
    enterGame(app);

    // 关掉「好友挑战」提示弹窗（第 1 个动作 = 开始挑战）。
    let action = modalActionCenter(app, 0);
    let client = toClient(action.x, action.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });

    // 发球进入 PLAYING
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(app.currentEngine.currentPhase, 'PLAYING');

    // 清空全部可破坏砖 → 触发通关。
    clearAllBricks(app);
    app.stepFrame(1 / 60);
    assert.equal(app.currentEngine.currentPhase, 'WON');
    stepUntilModal(app);
    assert.equal(app.currentModalTitle, '挑战成功！');

    // 结算弹窗第 1 个动作 = 分享战绩。
    action = modalActionCenter(app, 0, 3, true);
    assert.equal(app.hitTest(action.x, action.y), 'modal.action.0');
    client = toClient(action.x, action.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    await flushAsync();

    assert.equal(wx.shared.length, 1);
    assert.ok((wx.shared[0]?.title ?? '').includes('碎砖大裂变'));
    assert.ok((wx.shared[0]?.query ?? '').startsWith('challenge='));
    assert.equal(app.currentModalTitle, '战绩已生成');
    app.stop();
  });

  /* ---------------------------------------------------------------- */
  /* 真机启动参数：query 为对象形态                                   */
  /* ---------------------------------------------------------------- */

  it('冷启动 query 为对象形态时同样进入挑战局', () => {
    const code = encodeBuiltinChallengeCode(0, 30);
    assert.ok(code);
    // 真机 `wx.getLaunchOptionsSync().query` 通常是对象而不是字符串。
    const { app } = createApp({ launchQuery: { challenge: code } });
    assert.equal(app.currentChallengeInfo.active, true);
    assert.equal(app.currentChallengeInfo.referenceTimeSec, 30);
    app.stop();
  });

  it('onShow 带回对象形态 query 时同样进入挑战局', () => {
    const code = encodeBuiltinChallengeCode(2, 12.5);
    assert.ok(code);
    const { app, wx } = createApp();
    assert.equal(app.currentChallengeInfo.active, false);
    wx.emitShow({ challenge: code });
    assert.equal(app.currentChallengeInfo.active, true);
    assert.equal(app.currentChallengeInfo.referenceTimeSec, 12.5);
    app.stop();
  });

  it('对象形态 query 用短参数名 c 也能识别', () => {
    const code = encodeBuiltinChallengeCode(1, 8);
    assert.ok(code);
    const { app } = createApp({ launchQuery: { c: code } });
    assert.equal(app.currentChallengeInfo.active, true);
    app.stop();
  });

  /* ---------------------------------------------------------------- */
  /* 普通关主动发起挑战                                                */
  /* ---------------------------------------------------------------- */

  it('普通关通关后可「生成挑战码」，分享卡片带 challenge query', async () => {
    const { app, wx } = createApp();
    enterGame(app);

    // 发球进入 PLAYING。
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(app.currentEngine.currentPhase, 'PLAYING');

    clearAllBricks(app);
    app.stepFrame(1 / 60);
    assert.equal(app.currentEngine.currentPhase, 'WON');
    stepUntilModal(app);
    assert.equal(app.currentModalTitle, '通关！');

    // 普通局有下一关时的动作顺序：下一关 / 金币翻倍 / 生成挑战码 → 取第 3 个。
    const action = modalActionCenter(app, 2, 3, true);
    assert.equal(app.hitTest(action.x, action.y), 'modal.action.2');
    const client = toClient(action.x, action.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    await flushAsync();

    assert.equal(wx.shared.length, 1);
    assert.ok((wx.shared[0]?.title ?? '').includes('碎砖大裂变'));
    assert.ok((wx.shared[0]?.query ?? '').startsWith('challenge='));
    assert.equal(app.currentModalTitle, '战绩已生成');
    app.stop();
  });

  /* ---------------------------------------------------------------- */
  /* Step 3 选关 + 旋转靶心整层重建                                    */
  /* ---------------------------------------------------------------- */

  it('暂停面板与选关面板都支持 Step 3 挑战关', () => {
    const { app } = createApp();
    enterGame(app);
    app.loadStep3Level(1);
    assert.equal(app.currentEngine.levelId.includes('step3'), true);

    // 点 HUD 暂停按钮打开暂停面板：标题里的关卡名应是 Step 3 关名，而不是「第 1 关」。
    const pause = hudCenter(app, 'hud.pause');
    let client = toClient(pause.x, pause.y);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    assert.equal(app.currentModalTitle, '已暂停');

    // 暂停面板第 2 个动作 = 选关。
    const layout = app.currentLayout;
    const actionX = Math.round((layout.width - 428) / 2) + 214;
    const levelsY = 340 + 160 + 1 * (76 + 24) + 38;
    client = toClient(actionX, levelsY);
    app.onTouchStart({ touches: [{ clientX: client.x, clientY: client.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: client.x, clientY: client.y }] });
    assert.equal(app.currentLevelSelectVisible, true);
    app.stop();
  });

  it('旋转靶心关卡会触发砖层整层重建', () => {
    const { app } = createApp();
    // 2 号 Step 3 关 = 旋转靶心（rotationSpeedDegPerSec = 18）。
    app.loadStep3Level(2);

    const before = app.debugCounters.brickLayerRebuilds;
    // 发球后推进 5 秒：18°/秒 → 累计 90° → 砖阵重排 → 必须整层重建。
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    for (let i = 0; i < 300; i += 1) {
      app.stepFrame(1 / 60);
      if (app.currentEngine.currentPhase === 'LOST') app.currentEngine.revive(3);
    }
    assert.ok(
      app.debugCounters.brickLayerRebuilds > before,
      '旋转靶心关卡应触发砖层整层重建',
    );
    app.stop();
  });

  /* ---------------------------------------------------------------- */
  /* 真机平台加固：DPR 封顶 / 触摸取消 / 内存告警 / 音频打断恢复      */
  /* ---------------------------------------------------------------- */

  it('3× 屏把 DPR 封顶到 2，避免填充率暴涨导致发热', () => {
    const { app, wx } = createApp({ pixelRatio: 3 });
    // 主画布像素尺寸 = 屏幕尺寸 × 封顶后的 DPR（3 → 2）。
    const main = wx.canvases[0];
    assert.ok(main);
    assert.equal(main.width, Math.round(WINDOW_WIDTH * 2));
    assert.equal(main.height, Math.round(WINDOW_HEIGHT * 2));
    app.stop();
  });

  it('触摸被系统取消时复位拖动状态，不发球也不卡死', () => {
    const { app, wx } = createApp();
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });

    // 来电 / 系统手势条打断手势：宿主派发 touchCancel。
    wx.emitTouchCancel();

    // 取消不是「松手」：不应该发球。
    assert.equal(app.currentEngine.currentPhase, 'READY_AIM');

    // 拖动状态已复位：随后的 touchMove 不应再改变挡板目标。
    const targetBefore = app.currentEngine.paddle.targetX;
    const moved = toClient(360, 500);
    app.onTouchMove({ touches: [{ clientX: moved.x, clientY: moved.y }] });
    assert.equal(app.currentEngine.paddle.targetX, targetBefore);

    // 复位后可以正常重新拖动并发球。
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    app.onTouchEnd({ changedTouches: [{ clientX: start.x, clientY: start.y }] });
    assert.equal(app.currentEngine.currentPhase, 'PLAYING');
    app.stop();
  });

  it('系统内存告警时主动触发一次 GC 并强制重画一帧', () => {
    const { app, wx } = createApp();
    const before = app.debugCounters.frameCount;
    app.stepFrame(1 / 60);
    const afterFrame = app.debugCounters.frameCount;
    assert.equal(afterFrame > before, true);

    wx.emitMemoryWarning();
    assert.ok(wx.gcCount >= 1, '内存告警应触发宿主 GC');
    app.stepFrame(1 / 60);
    assert.ok(
      app.debugCounters.frameCount > afterFrame,
      '内存告警后必须补画一帧',
    );
    app.stop();
  });

  it('切关时也会主动触发一次 GC', () => {
    const { app, wx } = createApp();
    const before = wx.gcCount;
    app.loadStep3Level(0);
    assert.ok(wx.gcCount > before, '切关应触发宿主 GC');
    app.stop();
  });

  it('iOS 音频打断结束后能把 interrupted 状态恢复到 running', async () => {
    const { app, wx } = createApp();
    // 首次触摸会触发音频解锁（创建上下文）。
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    await flushAsync();
    assert.equal(wx.audio.state, 'running');

    // 来电打断：iOS 上上下文状态是 'interrupted'（非标准态）。
    wx.emitAudioInterruption();
    wx.audio.state = 'interrupted';
    assert.equal(app.currentEngine.currentPhase, 'READY_AIM');

    // 打断结束：适配器广播 'show'，外壳重新 unlock → 上下文恢复 running。
    wx.emitAudioInterruptionEnd();
    await flushAsync();
    assert.equal(wx.audio.state, 'running');
    app.stop();
  });

  it('宿主缺失全部新增可选 API 时仍能正常启动与运行', () => {
    const { app } = createApp({ omitModernApis: true, omitWindowInfo: true });
    // 老基础库回退：只有 getSystemInfoSync，指标仍应可用。
    assert.equal(app.currentLayout.width, 720);
    for (let i = 0; i < 120; i += 1) {
      app.stepFrame(1 / 60);
    }
    assert.equal(app.currentEngine.currentPhase, 'READY_AIM');
    app.stop();
  });

  it('静止帧跳过重绘与全屏 blit，画面变化后立即恢复绘制', () => {
    const { app } = createApp();
    enterGame(app);
    // 开场揭示动画（0.8s ≈ 48 帧）期间每帧都在画：先把它跑完再测静止跳帧。
    for (let i = 0; i < 90; i += 1) {
      app.stepFrame(1 / 60);
    }
    const afterFirst = app.debugCounters.frameCount;

    // 静止态（READY_AIM 且无输入）连续 30 帧不应再绘制。
    for (let i = 0; i < 30; i += 1) {
      app.stepFrame(1 / 60);
    }
    assert.equal(
      app.debugCounters.frameCount,
      afterFirst,
      '静止帧应跳过渲染（省下每帧全屏 blit）',
    );

    // 拖动瞄准 → 画面变化 → 立即恢复绘制。
    const start = toClient(360, 600);
    app.onTouchStart({ touches: [{ clientX: start.x, clientY: start.y }] });
    const moved = toClient(180, 520);
    app.onTouchMove({ touches: [{ clientX: moved.x, clientY: moved.y }] });
    app.stepFrame(1 / 60);
    assert.ok(
      app.debugCounters.frameCount > afterFirst,
      '画面变化后必须恢复绘制',
    );
    app.stop();
  });
});

/* ------------------------------------------------------------------ */
/* 新手引导（4 步，非阻塞提示式）                                        */
/* ------------------------------------------------------------------ */

describe('微信端 · 新手引导', () => {
  it('进入第 1 关自动开始：第 1 步复用 READY_AIM 的既有瞄准提示，发球后完成', () => {
    const { app } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    // 第 1 步：直接复用既有瞄准提示（绘制层不叠第二层气泡）。
    assert.equal(app.currentTutorialHint, '拖动瞄准，松手发球');

    // 发球 → 离开瞄准阶段 → 第 1 步完成，提示条不再显示。
    launchBall(app);
    app.stepFrame(1 / 60);
    assert.equal(app.currentTutorialHint, '');
    app.stop();
  });

  it('首次出现奖励胶囊时提示「接住青色或金色胶囊获得强化」', () => {
    const { app } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    launchBall(app);
    app.stepFrame(1 / 60);

    app.currentEngine.onBrickDestroyed(20, 2);
    app.stepFrame(1 / 60);
    assert.equal(app.currentTutorialHint, '接住青色或金色胶囊获得强化');
    app.stop();
  });

  it('首次出现惩罚胶囊时提示「绯红或紫色胶囊要躲开」', () => {
    const { app } = createApp();
    app.loadRuntimeLevel(dropLevelConfig(1));
    launchBall(app);
    app.stepFrame(1 / 60);

    app.currentEngine.onBrickDestroyed(20, 2);
    app.stepFrame(1 / 60);
    assert.equal(app.currentTutorialHint, '绯红或紫色胶囊要躲开');
    app.stop();
  });

  it('提示到期后自动消失（玩家可无视提示继续游戏）', () => {
    const { app } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    launchBall(app);
    app.stepFrame(1 / 60);
    app.currentEngine.onBrickDestroyed(20, 2);
    // 把胶囊挪到挡板够不着的地方：这里只验证「提示到期消失」，不触发接住。
    const capsule = app.currentEngine.dropSnapshot.capsules[0]!;
    capsule.x = 30;
    app.stepFrame(1 / 60);
    assert.equal(app.currentTutorialHint, '接住青色或金色胶囊获得强化');

    // 暂停战斗：球不再击碎砖块，也就不会掉出新的胶囊来顶替这条提示。
    const pause = hudCenter(app, 'hud.pause');
    tapLogical(app, pause.x, pause.y);
    assert.equal(app.currentEngine.currentPhase, 'PAUSED');

    advanceSeconds(app, TUTORIAL_HINT_DURATION_SEC + 0.2);
    assert.equal(app.currentTutorialHint, '', '提示到期后应自动消失');
    app.stop();
  });

  it('同一时间最多一条提示（新里程碑不插队）', () => {
    const { app } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    launchBall(app);
    app.stepFrame(1 / 60);
    app.currentEngine.onBrickDestroyed(20, 2);
    app.stepFrame(1 / 60);
    assert.equal(app.currentTutorialHint, '接住青色或金色胶囊获得强化');

    // 换一个「只掉惩罚胶囊」的关卡，再掉一个惩罚胶囊。
    app.loadRuntimeLevel(dropLevelConfig(1));
    launchBall(app);
    app.currentEngine.onBrickDestroyed(20, 2);
    app.stepFrame(1 / 60);
    // 奖励提示还没到期 → 仍然只有这一条提示。
    assert.equal(app.currentTutorialHint, '接住青色或金色胶囊获得强化');
    app.stop();
  });

  it('首次接住任意胶囊 → 引导结束，tutorialDone 写回存档', () => {
    const { app, wx } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    launchBall(app);
    app.stepFrame(1 / 60);

    // 掉一个奖励胶囊并立刻接住（位置直接挪到挡板正上方）。
    app.currentEngine.onBrickDestroyed(20, 2);
    const capsule = app.currentEngine.dropSnapshot.capsules[0]!;
    capsule.drop = 'PADDLE_WIDE';
    capsule.y = 1060;
    app.stepFrame(1 / 60);
    assert.equal(app.currentEngine.dropSnapshot.activeEffectCount, 1, '胶囊应被接住');

    // 引导结束 → 写回存档（下次进入第 1 关不再自动播放）。
    const raw = wx.storage.get('brick_fission_save_v1');
    assert.ok(typeof raw === 'string', '存档应已写入');
    const saved = JSON.parse(raw) as { tutorialDone?: boolean };
    assert.equal(saved.tutorialDone, true);

    // 最后一步的提示在前面的提示播完后出现。
    advanceUntil(app, () => app.currentTutorialHint === '效果有时限，同类可叠加');
    assert.equal(app.currentTutorialHint, '效果有时限，同类可叠加');
    app.stop();
  });

  it('存档已标记完成时不再自动播放引导', () => {
    // 预置一份「已完成引导」的存档。
    const { app } = createApp({
      save: { tutorialDone: true, coins: 0, unlockedLevel: 1, bestTimesSec: {} },
    });
    app.loadRuntimeLevel(dropLevelConfig());
    assert.equal(app.currentTutorialHint, '');
    app.stop();
  });

  it('设置里的「重看引导」可重播（存档复位为未完成）', () => {
    const { app, wx } = createApp();
    app.loadRuntimeLevel(dropLevelConfig());
    launchBall(app);
    app.stepFrame(1 / 60);
    // 先把引导标记成已完成。
    app.currentEngine.onBrickDestroyed(20, 2);
    const capsule = app.currentEngine.dropSnapshot.capsules[0]!;
    capsule.drop = 'PADDLE_WIDE';
    capsule.y = 1060;
    app.stepFrame(1 / 60);
    const done = JSON.parse(String(wx.storage.get('brick_fission_save_v1'))) as { tutorialDone?: boolean };
    assert.equal(done.tutorialDone, true);

    // 打开设置 → 点「重看引导」。
    enterGame(app);
    tapLogical(app, hudCenter(app, 'hud.settings').x, hudCenter(app, 'hud.settings').y);
    assert.equal(app.currentSettingsVisible, true);
    const row = settingsRowCenter('settings.tutorial');
    tapLogical(app, row.x, row.y);
    // 引导重新开始（提示条回到第 1 步），设置面板关闭。
    assert.equal(app.currentSettingsVisible, false);
    assert.equal(app.currentTutorialHint, '拖动瞄准，松手发球');
    const reset = JSON.parse(String(wx.storage.get('brick_fission_save_v1'))) as { tutorialDone?: boolean };
    assert.equal(reset.tutorialDone, false, '重看引导应把 tutorialDone 复位');
    app.stop();
  });
});

/* ------------------------------------------------------------------ */
/* 隐私政策 / 联系客服（宿主能力可缺失，必须有内置回退）                  */
/* ------------------------------------------------------------------ */

describe('微信端 · 隐私政策与联系客服', () => {
  it('宿主不支持隐私协议 API 时回退内置隐私文本弹窗', () => {
    const { app } = createApp();
    enterGame(app);
    const settings = hudCenter(app, 'hud.settings');
    tapLogical(app, settings.x, settings.y);
    assert.equal(app.currentSettingsVisible, true);

    const row = settingsRowCenter('settings.privacy');
    tapLogical(app, row.x, row.y);
    assert.equal(app.currentInfoTitle, '隐私政策');
    // 弹窗只有一个「关闭」动作（docs/04 §11.2：动作按钮 ≤ 3）。
    const action = infoActionCenter();
    assert.equal(app.hitTest(action.x, action.y), 'info.action.0');
    app.stop();
  });

  it('关闭内置隐私弹窗后回到设置面板', () => {
    const { app } = createApp();
    enterGame(app);
    const settings = hudCenter(app, 'hud.settings');
    tapLogical(app, settings.x, settings.y);
    const row = settingsRowCenter('settings.privacy');
    tapLogical(app, row.x, row.y);
    assert.equal(app.currentInfoTitle, '隐私政策');

    const action = infoActionCenter();
    tapLogical(app, action.x, action.y);
    assert.equal(app.currentInfoTitle, '');
    assert.equal(app.currentSettingsVisible, true);
    app.stop();
  });

  it('宿主支持隐私协议 API 时由宿主接管，不弹内置弹窗', () => {
    const { app } = createApp({ privacyContract: true });
    enterGame(app);
    const settings = hudCenter(app, 'hud.settings');
    tapLogical(app, settings.x, settings.y);
    const row = settingsRowCenter('settings.privacy');
    tapLogical(app, row.x, row.y);
    assert.equal(app.currentInfoTitle, '', '宿主接管时不应再弹内置隐私弹窗');
    app.stop();
  });

  it('宿主不支持客服 API 时回退内置「帮助与反馈」弹窗', () => {
    const { app } = createApp();
    enterGame(app);
    const settings = hudCenter(app, 'hud.settings');
    tapLogical(app, settings.x, settings.y);
    const row = settingsRowCenter('settings.support');
    tapLogical(app, row.x, row.y);
    assert.equal(app.currentInfoTitle, '帮助与反馈');
    app.stop();
  });

  it('宿主支持客服 API 时由宿主接管，不弹内置弹窗', () => {
    const { app } = createApp({ customerService: true });
    enterGame(app);
    const settings = hudCenter(app, 'hud.settings');
    tapLogical(app, settings.x, settings.y);
    const row = settingsRowCenter('settings.support');
    tapLogical(app, row.x, row.y);
    assert.equal(app.currentInfoTitle, '');
    app.stop();
  });

  it('隐私政策文本如实描述数据处理，且不编造公司名 / 邮箱 / 电话等联系方式', () => {
    const text = PRIVACY_POLICY_PARAGRAPHS.join('\n');
    // 3~4 段。
    assert.ok(PRIVACY_POLICY_PARAGRAPHS.length >= 3);
    assert.ok(PRIVACY_POLICY_PARAGRAPHS.length <= 4);
    // 如实描述：不请求网络域名 / 没有后端 / 只写本地存档 / 不收集身份信息 / 唯一第三方是激励视频广告。
    assert.ok(text.includes('不请求任何网络域名'));
    assert.ok(text.includes('没有后端服务器'));
    assert.ok(text.includes('wx.setStorageSync'));
    assert.ok(text.includes('不收集姓名、电话号码'));
    assert.ok(text.includes('激励视频广告'));
    // 绝不编造联系方式。
    assert.equal(/@/.test(text), false, '隐私政策里不应出现邮箱');
    assert.equal(/\d{7,}/.test(text), false, '隐私政策里不应出现电话号码');
    assert.equal(/客服电话|联系电话|客服热线/.test(text), false, '隐私政策里不应编造电话');
    assert.equal(/有限公司|科技有限公司|工作室/.test(text), false, '隐私政策里不应编造公司名');
  });

  it('帮助与反馈文本包含常见问题，并说明客服功能需在微信后台开通', () => {
    const text = SUPPORT_ARTICLE_PARAGRAPHS.join('\n');
    assert.ok(SUPPORT_ARTICLE_PARAGRAPHS.length >= 3);
    assert.ok(SUPPORT_ARTICLE_PARAGRAPHS.length <= 4);
    assert.ok(text.includes('常见问题'));
    assert.ok(text.includes('后台开通'));
    // 绝不编造联系方式。
    assert.equal(/@/.test(text), false, '帮助文本里不应出现邮箱');
    assert.equal(/\d{7,}/.test(text), false, '帮助文本里不应出现电话号码');
    assert.equal(/有限公司|科技有限公司|工作室/.test(text), false, '帮助文本里不应编造公司名');
  });
});

/* ------------------------------------------------------------------ */
/* 分享图（宿主不支持时静默回退为不带图分享）                            */
/* ------------------------------------------------------------------ */

describe('微信端 · 分享图', () => {
  it('宿主不支持画布导出时，分享不带图且不报错', async () => {
    const { app, wx } = createApp();
    enterGame(app);
    launchBall(app);
    clearAllBricks(app);
    app.stepFrame(1 / 60);
    stepUntilModal(app);
    assert.equal(app.currentModalTitle, '通关！');

    const action = modalActionCenter(app, 2, 3, true);
    tapLogical(app, action.x, action.y);
    await flushAsync();

    assert.equal(wx.shared.length, 1, '分享必须照常发生');
    assert.equal(wx.shared[0]?.imageUrl, undefined, '没有分享图时不应带 imageUrl');
    assert.equal(app.currentModalTitle, '战绩已生成');
    app.stop();
  });

  it('宿主支持画布导出时，分享带上预生成的临时文件路径', async () => {
    const { app, wx } = createApp({ canvasExport: true });
    enterGame(app);
    launchBall(app);
    clearAllBricks(app);
    app.stepFrame(1 / 60);
    stepUntilModal(app);
    assert.equal(app.currentModalTitle, '通关！');

    // 分享图在结算窗弹出时预生成（分享是同步接口），导出本身是异步的。
    await flushAsync();
    assert.equal(app.currentShareImagePath, 'wxfile://tmp/share.jpg');

    const action = modalActionCenter(app, 2, 3, true);
    tapLogical(app, action.x, action.y);
    await flushAsync();

    assert.equal(wx.shared.length, 1);
    assert.equal(wx.shared[0]?.imageUrl, 'wxfile://tmp/share.jpg');
    app.stop();
  });
});

/* ------------------------------------------------------------------ */
/* 激励视频广告位注入（打包期注入 / 显式传入 / 占位默认值）              */
/* ------------------------------------------------------------------ */

describe('微信端 · 激励视频广告位注入', () => {
  /** 把球送出底线 → 复活弹窗 → 点复活 → 触发创建激励视频广告。 */
  async function triggerRewardedAd(app: WechatGameApp): Promise<void> {
    enterGame(app);
    launchBall(app);
    const ball = app.currentEngine.physics.balls.find((b) => b.active);
    assert.ok(ball, '场上应有球');
    ball.y = 1250;
    ball.vy = 900;
    ball.vx = 0;
    app.stepFrame(1 / 60);
    assert.equal(app.currentModalTitle, '球全部出界');
    const action = modalActionCenter(app, 0);
    tapLogical(app, action.x, action.y);
    await flushAsync();
  }

  it('显式传入的广告位优先', async () => {
    const { app, wx } = createApp({}, 'adunit-explicit-0001');
    await triggerRewardedAd(app);
    assert.deepEqual(wx.adUnitIds, ['adunit-explicit-0001']);
    app.stop();
  });

  it('未注入时退回适配器自身的占位默认值（单测环境没有打包期 define）', async () => {
    const { app, wx } = createApp();
    await triggerRewardedAd(app);
    assert.deepEqual(wx.adUnitIds, ['adunit-brick-fission-rewarded']);
    app.stop();
  });
});
