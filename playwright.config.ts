/**
 * 《碎砖大裂变》(Brick Fission) — Playwright 端到端测试配置
 *
 * 自动拉起 Vite dev server（127.0.0.1:45173），用 Chromium headless 跑
 * `tests/e2e/game.spec.ts` 的 5 条端到端链路。
 *
 * 本地运行需要指定浏览器目录（沙箱环境不能写用户缓存）：
 *   PLAYWRIGHT_BROWSERS_PATH=/tmp/dsh-pw-browsers npx playwright test
 */
import { defineConfig, devices } from '@playwright/test';

const HOST = '127.0.0.1';
/**
 * 端口刻意避开 Vite 默认的 5173：本机若有其它 Vite 实例占用 5173，
 * `reuseExistingServer` 会让 Playwright 直接复用「别人的服务」，
 * 跑出来的 E2E 结果与当前代码无关（误报）。用不易冲突的端口 + 不复用。
 */
const PORT = 45173;
const BASE_URL = `http://${HOST}:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  // 单条用例包含激励视频倒计时（2s）与关卡切换，给足超时。
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // 串行执行：dev server 单实例 + 存档共享（localStorage 按 origin 隔离，但串行更稳）。
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'playwright-report/results.json' }],
  ],
  outputDir: 'test-results',
  use: {
    baseURL: BASE_URL,
    // 与真机试玩一致的竖屏比例（720×1280 逻辑坐标等比缩放）。
    viewport: { width: 480, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 480, height: 900 },
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: {
    command: `npx vite --host ${HOST} --port ${PORT} --strictPort`,
    url: BASE_URL,
    // 永远自己拉服务：复用本机已有实例会让 E2E 跑在别的代码上。
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
