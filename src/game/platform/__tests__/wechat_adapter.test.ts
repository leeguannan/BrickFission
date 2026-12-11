/**
 * 《碎砖大裂变》(Brick Fission) — 微信平台适配器（stub）单测（Milestone 4）
 *
 * 覆盖 `src/game/platform/WechatAdapter.stub.ts`：
 *   窗口指标（getWindowInfo）、存档（get/setStorageSync）、激励视频单例 + 完整观看判定 +
 *   防重入、前后台与音频打断回调、分享文案带品牌词、缺少宿主对象时报错。
 *
 * 用替身 API 对象测试，不依赖真实微信环境。
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import {
  WECHAT_DEFAULT_SHARE_TITLE,
  WechatAdapter,
} from '../WechatAdapter.stub.js';
import type {
  WechatApi,
  WechatLaunchQuery,
  WechatRewardedVideoAd,
  WechatWindowInfo,
} from '../WechatAdapter.stub.js';

interface FakeAdState {
  ad: WechatRewardedVideoAd;
  created: number;
  showCount: number;
  loadCount: number;
  closeCallback: ((res: { isEnded: boolean }) => void) | null;
}

/** 构造微信宿主替身。 */
function createFakeApi(
  options: {
    isEnded?: boolean;
    launchQuery?: string | Record<string, string>;
    /** 宿主不提供 `getWindowInfo`（老基础库，只有已废弃的 `getSystemInfoSync`）。 */
    omitWindowInfo?: boolean;
    /** 宿主提供内存告警与 triggerGC。 */
    memoryWarning?: boolean;
    /** 宿主提供更新管理器。 */
    updateManager?: boolean;
    /** 宿主提供 `openPrivacyContract`（基础库 2.32.3+）。 */
    privacyContract?: boolean;
    /** 宿主提供 `openPrivacyContract` 但调用失败（回调 fail）。 */
    privacyContractFail?: boolean;
    /** 宿主提供 `openCustomerServiceConversation`。 */
    customerService?: boolean;
    /** 宿主提供 `openCustomerServiceConversation` 但调用失败。 */
    customerServiceFail?: boolean;
    /** 宿主提供 `canvasToTempFilePath`（分享图导出）。 */
    canvasExport?: boolean;
    /** 宿主提供 `canvasToTempFilePath` 但导出失败。 */
    canvasExportFail?: boolean;
  } = {},
): {
  api: WechatApi;
  storage: Map<string, unknown>;
  adState: FakeAdState;
  shared: Array<{ title: string; query?: string; imageUrl?: string }>;
  lifecycle: Array<() => void>;
  showCallbacks: Array<(res: { scene?: number; query?: WechatLaunchQuery }) => void>;
  memoryWarningCallbacks: Array<(res?: { level?: number }) => void>;
  updateReadyCallbacks: Array<() => void>;
  /** 分享图导出的最后一次调用参数（宿主提供该 API 时才有值）。 */
  canvasExportCalls: Array<{ destWidth?: number; destHeight?: number }>;
  gcCount: () => number;
  applyUpdateCount: () => number;
} {
  const storage = new Map<string, unknown>();
  const shared: Array<{ title: string; query?: string; imageUrl?: string }> = [];
  const lifecycle: Array<() => void> = [];
  const showCallbacks: Array<(res: { scene?: number; query?: WechatLaunchQuery }) => void> = [];
  const memoryWarningCallbacks: Array<(res?: { level?: number }) => void> = [];
  const updateReadyCallbacks: Array<() => void> = [];
  const canvasExportCalls: Array<{ destWidth?: number; destHeight?: number }> = [];
  let gcCount = 0;
  let applyUpdateCount = 0;
  const adState: FakeAdState = {
    ad: null as unknown as WechatRewardedVideoAd,
    created: 0,
    showCount: 0,
    loadCount: 0,
    closeCallback: null,
  };

  adState.ad = {
    async load() {
      adState.loadCount += 1;
    },
    async show() {
      adState.showCount += 1;
      // 模拟广告播放后自动关闭。
      setTimeout(() => adState.closeCallback?.({ isEnded: options.isEnded ?? true }), 0);
    },
    onClose(cb) {
      adState.closeCallback = cb;
    },
    offClose(cb) {
      if (adState.closeCallback === cb) adState.closeCallback = null;
    },
  };

  const windowInfo: WechatWindowInfo = {
    windowWidth: 720,
    windowHeight: 1280,
    screenWidth: 720,
    screenHeight: 1280,
    pixelRatio: 3,
    safeArea: { top: 96, bottom: 1240, left: 0, right: 720 },
  };

  const api: WechatApi = {
    getWindowInfo: options.omitWindowInfo
      ? undefined
      : () => windowInfo,
    // 老基础库回退路径：没有 getWindowInfo 时只有这个（已废弃）API。
    getSystemInfoSync: () => windowInfo,
    createCanvas: () => ({
      width: 0,
      height: 0,
      getContext: () => ({}),
    }),
    createWebAudioContext: () => ({}),
    createRewardedVideoAd: () => {
      adState.created += 1;
      return adState.ad;
    },
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => {
      storage.set(key, value);
    },
    removeStorageSync: (key) => {
      storage.delete(key);
    },
    vibrateShort: () => undefined,
    shareAppMessage: (opts) => {
      shared.push({ title: opts.title, query: opts.query, imageUrl: opts.imageUrl });
    },
    onShow: (cb) => {
      showCallbacks.push(cb);
      lifecycle.push(() => cb({}));
    },
    offShow: () => undefined,
    onHide: (cb) => {
      lifecycle.push(cb as unknown as () => void);
    },
    offHide: () => undefined,
    onAudioInterruptionBegin: (cb) => {
      lifecycle.push(cb as unknown as () => void);
    },
    offAudioInterruptionBegin: () => undefined,
    onAudioInterruptionEnd: (cb) => {
      lifecycle.push(cb as unknown as () => void);
    },
    offAudioInterruptionEnd: () => undefined,
    onMemoryWarning: (cb) => {
      memoryWarningCallbacks.push(cb);
    },
    offMemoryWarning: () => undefined,
    // triggerGC 只有部分机型提供（测试里可单独缺失）。
    triggerGC: options.memoryWarning
      ? () => {
          gcCount += 1;
        }
      : undefined,
    getUpdateManager: options.updateManager
      ? () => ({
          onUpdateReady: (cb) => {
            updateReadyCallbacks.push(cb);
          },
          onUpdateFailed: () => undefined,
          applyUpdate: () => {
            applyUpdateCount += 1;
          },
        })
      : undefined,
    // —— 以下均为**可选**宿主 API（老基础库 / 模拟器缺失时为 undefined）——
    openPrivacyContract:
      options.privacyContract || options.privacyContractFail
        ? (opts) => {
            if (options.privacyContractFail) opts.fail?.({ errMsg: 'openPrivacyContract:fail' });
            else opts.success?.();
          }
        : undefined,
    openCustomerServiceConversation:
      options.customerService || options.customerServiceFail
        ? (opts) => {
            if (options.customerServiceFail) opts.fail?.({ errMsg: 'openCustomerServiceConversation:fail' });
            else opts.success?.();
          }
        : undefined,
    canvasToTempFilePath:
      options.canvasExport || options.canvasExportFail
        ? (opts) => {
            canvasExportCalls.push({ destWidth: opts.destWidth, destHeight: opts.destHeight });
            if (options.canvasExportFail) opts.fail?.({ errMsg: 'canvasToTempFilePath:fail' });
            else opts.success?.({ tempFilePath: 'wxfile://tmp/share.jpg' });
          }
        : undefined,
  };

  if (options.launchQuery !== undefined) {
    api.getLaunchOptionsSync = () => ({ scene: 1007, query: options.launchQuery });
  }

  return {
    api,
    storage,
    adState,
    shared,
    lifecycle,
    showCallbacks,
    memoryWarningCallbacks,
    updateReadyCallbacks,
    canvasExportCalls,
    gcCount: () => gcCount,
    applyUpdateCount: () => applyUpdateCount,
  };
}

describe('platform / WechatAdapter 窗口与存档', () => {
  it('系统指标来自 getWindowInfo，并换算安全区', () => {
    const { api } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const metrics = adapter.getSystemMetrics();
    assert.equal(metrics.width, 720);
    assert.equal(metrics.height, 1280);
    assert.equal(metrics.dpr, 3);
    assert.equal(metrics.safeAreaTop, 96);
    assert.equal(metrics.safeAreaBottom, 40);
  });

  it('存档读写走微信同步存储，Key 与 Web 端一致', () => {
    const { api, storage } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const save = adapter.loadSaveData();
    assert.equal(save.coins, 0);
    save.coins = 88;
    adapter.writeSaveData(save);
    assert.ok(storage.has('brick_fission_save_v1'));
    assert.equal(adapter.loadSaveData().coins, 88);
  });

  it('平台名固定为 wechat', () => {
    const { api } = createFakeApi();
    assert.equal(new WechatAdapter({ api }).platformName, 'wechat');
  });
});

describe('platform / WechatAdapter 激励视频', () => {
  it('完整观看才发放奖励', async () => {
    const { api } = createFakeApi({ isEnded: true });
    const adapter = new WechatAdapter({ api });
    const result = await adapter.showRewardedVideo('REVIVE_KEEP_PROGRESS');
    assert.equal(result.rewarded, true);
  });

  it('中途退出不发放奖励', async () => {
    const { api } = createFakeApi({ isEnded: false });
    const adapter = new WechatAdapter({ api });
    const result = await adapter.showRewardedVideo('DOUBLE_CLEAR_REWARD');
    assert.equal(result.rewarded, false);
  });

  it('广告位单例复用', async () => {
    const { api, adState } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    await adapter.showRewardedVideo('REVIVE_KEEP_PROGRESS');
    await adapter.showRewardedVideo('REFILL_SKILL_BLUE');
    assert.equal(adState.created, 1);
    assert.equal(adState.showCount, 2);
  });

  it('并发调用被防重入拦截', async () => {
    const { api } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const [first, second] = await Promise.all([
      adapter.showRewardedVideo('REVIVE_KEEP_PROGRESS'),
      adapter.showRewardedVideo('REVIVE_KEEP_PROGRESS'),
    ]);
    assert.equal(first.rewarded, true);
    assert.equal(second.rewarded, false);
  });
});

describe('platform / WechatAdapter 生命周期与分享', () => {
  it('切后台/音频打断派发 hide，切回派发 show', () => {
    const { api, lifecycle } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const states: string[] = [];
    adapter.onLifecycleChange((state) => states.push(state));

    // 注册顺序：onShow → onHide → onAudioInterruptionBegin
    lifecycle[0]?.();
    lifecycle[1]?.();
    lifecycle[2]?.();
    assert.deepEqual(states, ['show', 'hide', 'hide']);
  });

  it('默认分享文案带《碎砖大裂变》品牌词', () => {
    const { api, shared } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    adapter.shareAppMessage({ title: '' });
    assert.equal(shared.length, 1);
    assert.ok((shared[0]?.title ?? '').includes('碎砖大裂变'));
    assert.equal(shared[0]?.title, WECHAT_DEFAULT_SHARE_TITLE);
  });

  it('缺少宿主对象时构造报错（提示注入 globalThis.wx）', () => {
    assert.throws(
      () => new WechatAdapter(),
      /globalThis\.wx|微信宿主对象/,
    );
  });
});

describe('platform / WechatAdapter 挑战码 query 透传（Milestone 8 / Step 4）', () => {
  it('冷启动 query 可从 getLaunchOptionsSync 读到', () => {
    const { api } = createFakeApi({ launchQuery: 'challenge=ABC' });
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.getLaunchQuery(), 'challenge=ABC');
  });

  it('宿主不提供 getLaunchOptionsSync 时返回 null（不抛异常）', () => {
    const { api } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.getLaunchQuery(), null);
  });

  it('宿主 API 抛异常时按「无挑战码」处理', () => {
    const { api } = createFakeApi();
    api.getLaunchOptionsSync = () => {
      throw new Error('boom');
    };
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.getLaunchQuery(), null);
  });

  it('onShow 带回 query 时订阅者收到该 query', () => {
    const { api, showCallbacks } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const queries: string[] = [];
    adapter.onShowQuery((query) => queries.push(query));
    showCallbacks[0]?.({ scene: 1007, query: 'challenge=XYZ' });
    assert.deepEqual(queries, ['challenge=XYZ']);
  });

  it('onShow 不带 query 时不触发订阅者', () => {
    const { api, showCallbacks } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const queries: string[] = [];
    adapter.onShowQuery((query) => queries.push(query));
    showCallbacks[0]?.({ scene: 1001 });
    assert.deepEqual(queries, []);
  });

  /* ---------------------------------------------------------------- */
  /* 真机 query 通常是对象形态                                        */
  /* ---------------------------------------------------------------- */

  it('冷启动 query 为对象时规整为查询串', () => {
    const { api } = createFakeApi({ launchQuery: { challenge: 'ABC' } });
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.getLaunchQuery(), 'challenge=ABC');
  });

  it('冷启动 query 为多字段对象时全部保留', () => {
    const { api } = createFakeApi({
      launchQuery: { challenge: 'ABC', from: 'friend' },
    });
    const adapter = new WechatAdapter({ api });
    const query = adapter.getLaunchQuery();
    assert.ok(query);
    assert.ok(query.includes('challenge=ABC'));
    assert.ok(query.includes('from=friend'));
  });

  it('onShow 带回对象 query 时订阅者收到规整后的查询串', () => {
    const { api, showCallbacks } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const queries: string[] = [];
    adapter.onShowQuery((query) => queries.push(query));
    showCallbacks[0]?.({ scene: 1007, query: { challenge: 'XYZ' } });
    assert.deepEqual(queries, ['challenge=XYZ']);
  });

  it('对象 query 里没有挑战码字段时仍然透传（由上层判定是否挑战局）', () => {
    const { api, showCallbacks } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const queries: string[] = [];
    adapter.onShowQuery((query) => queries.push(query));
    showCallbacks[0]?.({ scene: 1007, query: { from: 'friend' } });
    // 适配器只负责透传；「是否含挑战码」由 challengeCode.extractChallengeCode 判定。
    assert.deepEqual(queries, ['from=friend']);
  });

  it('对象 query 字段值非字符串时被忽略', () => {
    const { api, showCallbacks } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const queries: string[] = [];
    adapter.onShowQuery((query) => queries.push(query));
    showCallbacks[0]?.({
      scene: 1007,
      query: { challenge: 42 } as unknown as WechatLaunchQuery,
    });
    assert.deepEqual(queries, []);
  });
});

describe('platform / WechatAdapter 真机平台能力（内存 / 更新 / 窗口回退）', () => {
  it('宿主没有 getWindowInfo 时回退到 getSystemInfoSync', () => {
    const { api } = createFakeApi({ omitWindowInfo: true });
    const adapter = new WechatAdapter({ api });
    const metrics = adapter.getSystemMetrics();
    assert.equal(metrics.width, 720);
    assert.equal(metrics.height, 1280);
    assert.equal(metrics.dpr, 3);
    assert.equal(metrics.safeAreaTop, 96);
    assert.equal(metrics.safeAreaBottom, 40);
  });

  it('两个窗口 API 都缺失时返回保守默认值（不抛异常）', () => {
    const { api } = createFakeApi();
    api.getWindowInfo = undefined;
    api.getSystemInfoSync = undefined;
    const adapter = new WechatAdapter({ api });
    const metrics = adapter.getSystemMetrics();
    assert.equal(metrics.width, 375);
    assert.equal(metrics.height, 667);
    assert.equal(metrics.dpr, 1);
    assert.equal(metrics.safeAreaTop, 0);
    assert.equal(metrics.safeAreaBottom, 0);
  });

  it('宿主内存告警时主动触发一次 GC 并通知订阅者', () => {
    const { api, memoryWarningCallbacks, gcCount } = createFakeApi({ memoryWarning: true });
    const adapter = new WechatAdapter({ api });
    let notified = 0;
    adapter.onMemoryWarning(() => {
      notified += 1;
    });

    memoryWarningCallbacks[0]?.({ level: 10 });
    assert.equal(gcCount(), 1, '内存告警应触发宿主 GC');
    assert.equal(notified, 1, '订阅者应收到内存告警');
  });

  it('宿主不支持 triggerGC 时告警不抛异常', () => {
    const { api, memoryWarningCallbacks } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    adapter.onMemoryWarning(() => undefined);
    assert.doesNotThrow(() => memoryWarningCallbacks[0]?.({ level: 10 }));
  });

  it('手动触发 GC 在宿主不支持时静默跳过', () => {
    const { api } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    assert.doesNotThrow(() => adapter.triggerGarbageCollect());
  });

  it('更新就绪时自动应用更新', () => {
    const { api, updateReadyCallbacks, applyUpdateCount } = createFakeApi({ updateManager: true });
    // 构造函数即注册 onUpdateReady。
    new WechatAdapter({ api });
    updateReadyCallbacks[0]?.();
    assert.equal(applyUpdateCount(), 1, '更新就绪后应调用 applyUpdate');
  });

  it('宿主不支持更新管理器时构造不抛异常', () => {
    const { api } = createFakeApi();
    assert.doesNotThrow(() => new WechatAdapter({ api }));
  });

  it('音频打断结束派发 show（物理保持暂停由外壳决定）', () => {
    const { api, lifecycle } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const states: string[] = [];
    adapter.onLifecycleChange((state) => states.push(state));

    // 注册顺序：onShow → onHide → onAudioInterruptionBegin → onAudioInterruptionEnd
    lifecycle[3]?.();
    assert.deepEqual(states, ['show']);
  });
});

describe('platform / WechatAdapter 隐私政策 / 联系客服（可缺失，必须有回退）', () => {
  it('宿主不提供 openPrivacyContract 时返回 false（调用方必须回退内置文本）', () => {
    const { api } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.openPrivacyContract(), false);
  });

  it('宿主提供 openPrivacyContract 时返回 true 并接管', () => {
    const { api } = createFakeApi({ privacyContract: true });
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.openPrivacyContract(), true);
  });

  it('宿主调用 openPrivacyContract 失败时通知调用方回退', () => {
    const { api } = createFakeApi({ privacyContractFail: true });
    const adapter = new WechatAdapter({ api });
    let failed = 0;
    assert.equal(
      adapter.openPrivacyContract(() => {
        failed += 1;
      }),
      true,
    );
    assert.equal(failed, 1, '宿主 fail 时应通知调用方回退内置文本');
  });

  it('宿主不提供 openCustomerServiceConversation 时返回 false', () => {
    const { api } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.openCustomerServiceConversation(), false);
  });

  it('宿主提供 openCustomerServiceConversation 时返回 true', () => {
    const { api } = createFakeApi({ customerService: true });
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.openCustomerServiceConversation(), true);
  });

  it('宿主调用 openCustomerServiceConversation 失败时通知调用方回退', () => {
    const { api } = createFakeApi({ customerServiceFail: true });
    const adapter = new WechatAdapter({ api });
    let failed = 0;
    assert.equal(
      adapter.openCustomerServiceConversation(() => {
        failed += 1;
      }),
      true,
    );
    assert.equal(failed, 1);
  });

  it('宿主 API 抛异常时返回 false（不把异常抛给游戏逻辑）', () => {
    const { api } = createFakeApi();
    api.openPrivacyContract = () => {
      throw new Error('boom');
    };
    api.openCustomerServiceConversation = () => {
      throw new Error('boom');
    };
    const adapter = new WechatAdapter({ api });
    assert.equal(adapter.openPrivacyContract(), false);
    assert.equal(adapter.openCustomerServiceConversation(), false);
  });
});

describe('platform / WechatAdapter 分享图导出（可缺失，必须静默回退）', () => {
  const canvas = { width: 720, height: 1280, getContext: () => ({}) };

  it('宿主不提供 canvasToTempFilePath 时返回 null（静默回退为不带图分享）', async () => {
    const { api } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    const path = await adapter.exportShareImage({
      canvas,
      x: 0,
      y: 0,
      width: 720,
      height: 576,
      destWidth: 500,
      destHeight: 400,
    });
    assert.equal(path, null);
  });

  it('导出成功时返回临时文件路径，并按 5:4 传输出尺寸', async () => {
    const { api, canvasExportCalls } = createFakeApi({ canvasExport: true });
    const adapter = new WechatAdapter({ api });
    const path = await adapter.exportShareImage({
      canvas,
      x: 0,
      y: 0,
      width: 720,
      height: 576,
      destWidth: 500,
      destHeight: 400,
    });
    assert.equal(path, 'wxfile://tmp/share.jpg');
    assert.deepEqual(canvasExportCalls[0], { destWidth: 500, destHeight: 400 });
  });

  it('导出失败时返回 null（不抛异常、不卡住分享）', async () => {
    const { api } = createFakeApi({ canvasExportFail: true });
    const adapter = new WechatAdapter({ api });
    const path = await adapter.exportShareImage({
      canvas,
      x: 0,
      y: 0,
      width: 720,
      height: 576,
      destWidth: 500,
      destHeight: 400,
    });
    assert.equal(path, null);
  });

  it('宿主 API 抛异常时返回 null', async () => {
    const { api } = createFakeApi();
    api.canvasToTempFilePath = () => {
      throw new Error('boom');
    };
    const adapter = new WechatAdapter({ api });
    const path = await adapter.exportShareImage({
      canvas,
      x: 0,
      y: 0,
      width: 720,
      height: 576,
      destWidth: 500,
      destHeight: 400,
    });
    assert.equal(path, null);
  });

  it('分享带图时透传 imageUrl；不带图时不下发该字段', () => {
    const { api, shared } = createFakeApi();
    const adapter = new WechatAdapter({ api });
    adapter.shareAppMessage({ title: '带图', query: 'challenge=ABC', imageUrl: 'wxfile://tmp/a.jpg' });
    adapter.shareAppMessage({ title: '不带图', query: 'challenge=ABC' });
    assert.equal(shared[0]?.imageUrl, 'wxfile://tmp/a.jpg');
    assert.equal(shared[1]?.imageUrl, undefined);
  });
});
