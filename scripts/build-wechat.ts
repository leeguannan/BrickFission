/**
 * 《碎砖大裂变》(Brick Fission) — 微信小游戏打包脚本
 *
 * 目标：把微信端入口 `src/wechat/main.ts` 打成**单文件** `dist-wechat/game.js`
 * （IIFE，可直接被微信小游戏 JS 运行时执行），并输出微信开发者工具需要的
 * `game.json` / `project.config.json` / `README_WECHAT.md`。
 *
 * 脚本内置**守门检查**（任一不通过即以非 0 退出码失败）：
 *   1. `game.js` 体积必须 < 500KB（目标区间 150KB ~ 300KB）；
 *   2. 产物内不得出现 `document.` / `HTMLCanvasElement` / `localStorage` /
 *      `eval(` / `new Function(`（微信端无 DOM，且禁止 eval 类动态执行）；
 *   3. 产物内不得出现 `window.`（避免误用浏览器全局）；
 *   4. 产物 `game.json` 不得含空字符串路径字段（开发者工具会判配置错误，
 *      形如 `["openDataContext"] 不能为 ''`，真机预检直接拦截）。
 *
 * 用法：
 *   - `npm run build:wechat`：开发构建（AppID / 广告位用占位符，守门不检查发布配置）；
 *   - `npm run build:wechat:release`（或 `BF_RELEASE=1`）：**发布构建**，
 *     额外守门「AppID 与激励视频广告位必须已换成真实值」，否则直接失败。
 *
 * 环境变量：
 *   - `WECHAT_APPID`：写进 `project.config.json` 的小游戏 AppID；
 *   - `WECHAT_REWARDED_AD_UNIT_ID`：注入产物的激励视频广告位 ID。
 */
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import {
  collectGameJsonViolations,
  collectReleaseViolations,
  WECHAT_GAME_JSON,
  WECHAT_PLACEHOLDER_AD_UNIT_ID,
  WECHAT_PLACEHOLDER_APPID,
} from '../src/wechat/wechatPackConfig.js';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDir, '..');
const outDir = resolve(projectRoot, 'dist-wechat');
const entryFile = resolve(projectRoot, 'src/wechat/main.ts');

/** 体积硬上限（字节）。微信小游戏主包建议 < 4MB，本项目目标更严：< 500KB。 */
const MAX_BUNDLE_BYTES = 500 * 1024;
/** 目标区间（仅用于提示，不作为失败条件）。 */
const TARGET_MIN_BYTES = 150 * 1024;
const TARGET_MAX_BYTES = 300 * 1024;

/** 产物内绝对禁止出现的字符串。 */
const FORBIDDEN_PATTERNS: ReadonlyArray<{ pattern: string; reason: string }> = [
  { pattern: 'document.', reason: '微信小游戏无 DOM，产物不得访问 document' },
  { pattern: 'HTMLCanvasElement', reason: '微信小游戏无 DOM 类型，产物不得引用 HTMLCanvasElement' },
  { pattern: 'localStorage', reason: '微信端存档走 wx.setStorageSync，产物不得使用 localStorage' },
  { pattern: 'eval(', reason: '微信审核禁止 eval 动态执行' },
  { pattern: 'new Function(', reason: '微信审核禁止 new Function 动态执行' },
  { pattern: 'window.', reason: '微信小游戏无 window 全局' },
];

/**
 * `game.json` 内容：**只保留本项目真正用到的字段**。
 *
 * 不声明 `workers` / `openDataContext`（空字符串会被微信开发者工具判为配置错误，
 * 真机预检报 `["openDataContext"] 不能为 ''`），也不声明空的 `subpackages`。
 * 定义与校验规则见 `src/wechat/wechatPackConfig.ts`（有单测覆盖）。
 */
const GAME_JSON = WECHAT_GAME_JSON;

const PROJECT_CONFIG_JSON = {
  appid: WECHAT_PLACEHOLDER_APPID,
  projectname: '碎砖大裂变',
  description: '《碎砖大裂变》微信小游戏（Milestone 6 无 DOM 运行时）',
  setting: {
    urlCheck: false,
    es6: true,
    minified: false,
    postcss: false,
    minifyWXSS: false,
  },
  compileType: 'game',
  libVersion: '3.5.0',
  packOptions: {
    ignore: [],
  },
  condition: {},
};

const README = `# 《碎砖大裂变》微信小游戏打包产物

本目录由 \`npm run build:wechat\` 自动生成，**不要手工改写**（重新执行打包命令即可覆盖）。

## 目录内容

| 文件 | 说明 |
| --- | --- |
| \`game.js\` | 微信小游戏入口（单文件 IIFE，由 \`src/wechat/main.ts\` 打包而来） |
| \`game.json\` | 小游戏配置（\`deviceOrientation: "portrait"\` 竖屏）；**只含实际使用的字段**，不含 \`workers\` / \`openDataContext\` / \`subpackages\` 等空占位（开发者工具会判 \`["openDataContext"] 不能为 ''\` 错误） |
| \`project.config.json\` | 微信开发者工具项目配置模板 |
| \`README_WECHAT.md\` | 本文件（导入步骤与合规要点） |

## 导入步骤（微信开发者工具）

1. 打开「微信开发者工具」→ 新建/导入项目；
2. **项目目录**选择本目录（\`dist-wechat/\`），**AppID** 填自己的小游戏 AppID
   （模板里的 \`touristappid\` 是游客占位，导入后请在工具里替换）；
3. 后台「小游戏」→ 「开发设置」→ 把「游戏相关域名」留空即可（本项目不请求任何网络域名）；
4. 点击「编译」，模拟器里应看到竖屏游戏画面：顶部状态栏、砖阵、挡板；
5. 真机预览：点击「预览」扫码，按仓库里的「真机自检清单」逐项确认。

## 发布构建

\`\`\`bash
WECHAT_APPID=wx1234567890abcdef \
WECHAT_REWARDED_AD_UNIT_ID=adunit-xxxxxxxxxxxxxxxx \
npm run build:wechat:release
\`\`\`

发布构建会额外守门：AppID 与激励视频广告位只要还是占位符就直接失败。

## 合规要点（与 \`docs/04_WECHAT_ADAPTATION_AND_ROADMAP.md\` §2 对齐）

- **无 DOM**：本产物不引用 \`document\` / \`window\` / \`HTMLCanvasElement\`，
  HUD 与弹窗全部用 Canvas 绘制（\`src/game/render/CanvasHudRenderer.ts\`）。
- **无 eval**：产物不含 \`eval(\` / \`new Function(\`。
- **安全区**：顶部预留 \`safeAreaTop\`（默认 90~110 逻辑像素）避开右上角胶囊按钮；
  底部 Banner 可见时，技能按钮整体上移并保证操作线在 Banner 上方 ≥80px。
- **切后台**：\`wx.onHide\` / \`wx.onAudioInterruptionBegin\` 自动暂停物理并挂起音频，
  回前台由玩家点击继续。
- **主包体积**：打包脚本内置守门，\`game.js\` 必须 < 500KB（目标 150KB~300KB）。
- **配置卫生**：\`game.json\` 只保留实际使用的字段；打包守门会校验产物 \`game.json\`
  不含空字符串路径字段（如 \`workers: ""\` / \`openDataContext: ""\`），这类字段会被
  微信开发者工具判为配置错误并拦截真机预检。

## 本地自检

\`\`\`bash
npm run build:wechat   # 重新打包 + 守门检查（体积 / 禁用字符串 / game.json 空占位字段）
\`\`\`
`;

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(2)}KB`;
}

/** 是否为发布构建（`--release` 或 `BF_RELEASE=1`）。 */
const RELEASE_MODE = process.argv.includes('--release') || process.env.BF_RELEASE === '1';
/** 小游戏 AppID（环境变量优先，缺省用游客占位）。 */
const WECHAT_APPID = process.env.WECHAT_APPID?.trim() || WECHAT_PLACEHOLDER_APPID;
/** 激励视频广告位 ID（环境变量优先，缺省用占位）。 */
const WECHAT_AD_UNIT_ID =
  process.env.WECHAT_REWARDED_AD_UNIT_ID?.trim() || WECHAT_PLACEHOLDER_AD_UNIT_ID;

async function main(): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  process.stdout.write('[build:wechat] 正在打包 src/wechat/main.ts → dist-wechat/game.js …\n');
  process.stdout.write(
    `[build:wechat] 模式：${RELEASE_MODE ? '发布（校验 AppID / 广告位）' : '开发（占位符）'}\n`,
  );
  await build({
    configFile: false,
    logLevel: 'warn',
    define: {
      'process.env.NODE_ENV': '"production"',
      // 注入激励视频广告位 ID（由 wechatPackConfig.resolveRewardedAdUnitId() 读取）。
      __BF_WECHAT_AD_UNIT_ID__: JSON.stringify(WECHAT_AD_UNIT_ID),
    },
    build: {
      outDir,
      emptyOutDir: false,
      target: 'es2015',
      minify: 'esbuild',
      sourcemap: false,
      lib: {
        entry: entryFile,
        name: 'BrickFissionWechat',
        formats: ['iife'],
        fileName: () => 'game.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  const bundlePath = resolve(outDir, 'game.js');
  const bundle = await readFile(bundlePath, 'utf8');
  const bytes = (await stat(bundlePath)).size;

  const gameJsonPath = resolve(outDir, 'game.json');
  await writeFile(gameJsonPath, `${JSON.stringify(GAME_JSON, null, 2)}\n`, 'utf8');
  await writeFile(
    resolve(outDir, 'project.config.json'),
    `${JSON.stringify({ ...PROJECT_CONFIG_JSON, appid: WECHAT_APPID }, null, 2)}\n`,
    'utf8',
  );
  await writeFile(resolve(outDir, 'README_WECHAT.md'), README, 'utf8');

  /* --------------------------- 守门检查 --------------------------- */
  const failures: string[] = [];

  if (bytes > MAX_BUNDLE_BYTES) {
    failures.push(
      `产物体积 ${formatKb(bytes)} 超过上限 ${formatKb(MAX_BUNDLE_BYTES)}（微信主包建议 < 4MB，本项目目标更严）`,
    );
  }
  for (const { pattern, reason } of FORBIDDEN_PATTERNS) {
    if (bundle.includes(pattern)) {
      failures.push(`产物内出现禁用串 \`${pattern}\`：${reason}`);
    }
  }

  // `game.json` 校验读的是**写盘后的真实产物**（而非内存里的常量），
  // 这样序列化差异也会被守门覆盖。
  const gameJsonText = await readFile(gameJsonPath, 'utf8');
  let parsedGameJson: unknown;
  try {
    parsedGameJson = JSON.parse(gameJsonText) as unknown;
  } catch (error: unknown) {
    parsedGameJson = undefined;
    failures.push(`game.json 不是合法 JSON：${String(error)}`);
  }
  const gameJsonViolations =
    parsedGameJson === undefined ? [] : collectGameJsonViolations(parsedGameJson);
  failures.push(...gameJsonViolations);

  // 发布构建：AppID 与广告位必须是真实值（占位符直接判失败）。
  const releaseViolations = RELEASE_MODE
    ? collectReleaseViolations({ appid: WECHAT_APPID, rewardedAdUnitId: WECHAT_AD_UNIT_ID })
    : [];
  failures.push(...releaseViolations);

  process.stdout.write(`[build:wechat] game.js 体积：${formatKb(bytes)}\n`);
  process.stdout.write(
    `[build:wechat] 目标区间：${formatKb(TARGET_MIN_BYTES)} ~ ${formatKb(TARGET_MAX_BYTES)}\n`,
  );
  for (const { pattern } of FORBIDDEN_PATTERNS) {
    process.stdout.write(
      `[build:wechat] 禁用串 \`${pattern}\`：${bundle.includes(pattern) ? '命中（失败）' : '未命中'}\n`,
    );
  }
  process.stdout.write(
    `[build:wechat] game.json 空字符串字段：${
      gameJsonViolations.length === 0 ? '无（通过）' : `命中（失败）${gameJsonViolations.length} 处`
    }\n`,
  );
  if (RELEASE_MODE) {
    process.stdout.write(
      `[build:wechat] 发布配置（AppID / 广告位）：${
        releaseViolations.length === 0 ? '已就绪（通过）' : `未就绪（失败）${releaseViolations.length} 处`
      }\n`,
    );
  }

  if (failures.length > 0) {
    process.stderr.write('[build:wechat] ✗ 守门检查未通过：\n');
    for (const failure of failures) {
      process.stderr.write(`  - ${failure}\n`);
    }
    process.exitCode = 1;
    return;
  }

  process.stdout.write(
    `[build:wechat] ✓ 守门检查通过（${formatKb(bytes)} < ${formatKb(MAX_BUNDLE_BYTES)}，无禁用串）\n`,
  );
  process.stdout.write('[build:wechat] 产物目录：dist-wechat/（game.js / game.json / project.config.json / README_WECHAT.md）\n');
}

main().catch((error: unknown) => {
  process.stderr.write(`[build:wechat] ✗ 打包失败：${String(error)}\n`);
  process.exitCode = 1;
});
