/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏打包配置（`game.json`）与守门校验
 *
 * 背景（微信开发者工具 2.02 / 基础库 3.18.2 真机预检实测）：
 *   `[ game.json 文件内容错误 ] game.json: ["openDataContext"] 不能为 ''`
 * 即 `game.json` 里**路径类字段写成空字符串**会被开发者工具直接拒绝，
 * 即使该字段根本没用（未使用的空占位字段也算违规）。
 *
 * 本模块做两件事：
 *   1. 只声明本项目**真正使用**的 `game.json` 字段（不做空占位）；
 *   2. 提供纯函数 `findEmptyStringFields()`，供打包脚本在守门检查里
 *      校验产物 `game.json` 不含任何空字符串字段（顶层与嵌套都查）。
 *
 * 纯逻辑、无宿主 API，可被单测直接覆盖。
 */

/**
 * 微信小游戏 `game.json`：**只保留实际用到的字段**。
 *
 * 刻意不声明 `workers` / `openDataContext` / `subpackages`：
 * 前两个若写成空字符串会被开发者工具判为配置错误（真机预检拦截），
 * 第三个空数组同样属于无意义的占位字段。
 */
export const WECHAT_GAME_JSON = {
  /** 竖屏。 */
  deviceOrientation: 'portrait',
  /** 自绘状态栏（游戏全屏接管顶部区域）。 */
  showStatusBar: false,
  /** 网络请求超时（本项目不请求网络，保留默认值以兼容宿主默认行为）。 */
  networkTimeout: {
    request: 10000,
  },
} as const;

/** `game.json` 中不允许出现的「空占位」字段名（历史踩坑点）。 */
export const FORBIDDEN_EMPTY_PLACEHOLDER_KEYS: readonly string[] = [
  'workers',
  'openDataContext',
  'subpackages',
];

/**
 * 递归找出配置对象里**所有值为空字符串**的字段路径。
 *
 * @param value 待检查的配置值（通常是 `JSON.parse` 后的 `game.json` 对象）
 * @param path  当前路径前缀（递归内部使用）
 * @returns 命中路径列表；路径形如 `workers`、`openDataContext`、`networkTimeout.request`
 */
export function findEmptyStringFields(value: unknown, path = ''): string[] {
  if (typeof value === 'string') {
    return value === '' ? [path] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findEmptyStringFields(item, path === '' ? `[${index}]` : `${path}[${index}]`),
    );
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) =>
      findEmptyStringFields(item, path === '' ? key : `${path}.${key}`),
    );
  }
  return [];
}

/**
 * 校验 `game.json` 是否含**空字符串路径字段**。
 *
 * 命中即视为开发者工具会拒绝的配置错误（形如 `["openDataContext"] 不能为 ''`）。
 *
 * @param config `game.json` 解析后的对象
 * @returns 人类可读的失败原因列表；为空数组表示通过
 */
export function collectGameJsonViolations(config: unknown): string[] {
  const violations: string[] = [];

  for (const fieldPath of findEmptyStringFields(config)) {
    violations.push(
      `game.json 含空字符串字段 \`${fieldPath}\`：微信开发者工具会拒绝该配置（形如 ["openDataContext"] 不能为 ''）`,
    );
  }

  for (const key of FORBIDDEN_EMPTY_PLACEHOLDER_KEYS) {
    if (config === null || typeof config !== 'object') {
      break;
    }
    const record = config as Record<string, unknown>;
    if (!(key in record)) {
      continue;
    }
    const value = record[key];
    if (key === 'subpackages' && Array.isArray(value) && value.length === 0) {
      violations.push(`game.json 含空占位字段 \`${key}\`（空数组）：请直接删除该字段`);
    }
  }

  return violations;
}

/* ------------------------------------------------------------------ */
/* 发布配置（AppID / 激励视频广告位）与发布守门                          */
/* ------------------------------------------------------------------ */

/** 开发者工具的游客占位 AppID（**不能用于提审发布**）。 */
export const WECHAT_PLACEHOLDER_APPID = 'touristappid';

/** 适配器里的占位激励视频广告位 ID（**不能用于提审发布**）。 */
export const WECHAT_PLACEHOLDER_AD_UNIT_ID = 'adunit-brick-fission-rewarded';

/**
 * 打包期注入的激励视频广告位 ID。
 *
 * 由 `scripts/build-wechat.ts` 通过打包器的 `define` 注入；
 * 未注入时（单测 / tsx 直接运行）`typeof` 判定为 `undefined`，函数返回 undefined，
 * 适配器会退回自己的占位默认值 —— 行为与改动前一致。
 */
declare const __BF_WECHAT_AD_UNIT_ID__: string | undefined;

/** 读取打包期注入的广告位 ID（未注入 / 空串时返回 undefined）。 */
export function resolveRewardedAdUnitId(): string | undefined {
  const id = typeof __BF_WECHAT_AD_UNIT_ID__ === 'string' ? __BF_WECHAT_AD_UNIT_ID__ : undefined;
  return id !== undefined && id.length > 0 ? id : undefined;
}

/** 发布配置（供打包守门校验）。 */
export interface WechatReleaseConfig {
  /** 写进 `project.config.json` 的 AppID。 */
  appid: string;
  /** 注入产物的激励视频广告位 ID（未配置时为 undefined）。 */
  rewardedAdUnitId: string | undefined;
}

/**
 * 发布守门：提审前必须把占位符换成真实值。
 *
 * @returns 人类可读的失败原因列表；为空数组表示可以发布。
 */
export function collectReleaseViolations(config: WechatReleaseConfig): string[] {
  const violations: string[] = [];

  const appid = config.appid.trim();
  if (appid.length === 0) {
    violations.push('AppID 为空：请设置环境变量 `WECHAT_APPID`');
  } else if (appid === WECHAT_PLACEHOLDER_APPID) {
    violations.push(
      `AppID 仍是游客占位 \`${WECHAT_PLACEHOLDER_APPID}\`：请设置环境变量 \`WECHAT_APPID\` 为真实小游戏 AppID`,
    );
  }

  const adUnitId = config.rewardedAdUnitId?.trim() ?? '';
  if (adUnitId.length === 0) {
    violations.push('激励视频广告位 ID 为空：请设置环境变量 `WECHAT_REWARDED_AD_UNIT_ID`');
  } else if (adUnitId === WECHAT_PLACEHOLDER_AD_UNIT_ID) {
    violations.push(
      `激励视频广告位 ID 仍是占位 \`${WECHAT_PLACEHOLDER_AD_UNIT_ID}\`：请在微信后台开通流量主后设置 \`WECHAT_REWARDED_AD_UNIT_ID\``,
    );
  }

  return violations;
}
