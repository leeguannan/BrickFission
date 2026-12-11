/**
 * 《碎砖大裂变》(Brick Fission) — 浏览器端到端测试（Playwright）
 *
 * 覆盖的端到端链路：
 *   1. 启动健康度：零 console.error / pageerror、Canvas 非空白、离屏砖层仅首帧重建；
 *   2. 输入链路：拖动瞄准松手发球（READY_AIM → PLAYING）、拖动控板、顶栏不误触挡板；
 *   3. 玩法链路：1x/2x/3x 快进、暂停冻结、重开复位；
 *   4. 商业化链路（`?e2e=1` 造局）：失败复活保留残局 + 3 球、过关翻倍后重显结算窗、皮肤商店解锁并刷新持久化；
 *   5. Level Studio：输入汉字生成关卡 → 自动评分出结果 → 一键试玩进入游戏；
 *   6. 局内掉落道具：接住奖励 / 惩罚后出现效果徽章（层数 + 剩余时间进度条），
 *      且 HUD 上不再有「连发 / 分裂」技能按钮；
 *   7. 新手引导：第 1 关的瞄准 / 奖励胶囊 / 惩罚胶囊 / 接住胶囊四步提示依次推进，
 *      引导结束后写回存档；
 *   8. 隐私政策 / 帮助与反馈：设置面板入口 → 模态弹窗（只有一个「关闭」按钮）；
 *   9. 「重看引导」：复位存档标记 → 回到第 1 关 → 重新武装引导。
 *
 * 说明：测试用状态快照来自 `window.__BF_TEST__`（仅 `?e2e=1` 时挂载，
 * 正常访问不挂载，不存在作弊后门）。
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { E2ETestState } from '../../src/app/e2eProbe.js';
import { decodeChallengeCode, encodeBuiltinChallengeCode } from '../../src/game/levels/challengeCode.js';

const LOGICAL_WIDTH = 720;
const LOGICAL_HEIGHT = 1280;

/** 读取只读状态快照。 */
async function readState(page: Page): Promise<E2ETestState> {
  return page.evaluate(() => {
    const api = window.__BF_TEST__;
    if (!api) throw new Error('__BF_TEST__ 未挂载（缺少 ?e2e=1）');
    return api.state();
  });
}

/** 逻辑坐标（720×1280）→ 页面客户端坐标。 */
async function toClient(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('#game-canvas').boundingBox();
  if (!box) throw new Error('找不到 #game-canvas');
  return {
    x: box.x + (x / LOGICAL_WIDTH) * box.width,
    y: box.y + (y / LOGICAL_HEIGHT) * box.height,
  };
}

/** 在画布上按下并移动到指定逻辑坐标（不松手）。 */
async function pressAt(page: Page, x: number, y: number): Promise<void> {
  const point = await toClient(page, x, y);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
}

/** 移动指针到指定逻辑坐标（保持按下）。 */
async function dragTo(page: Page, x: number, y: number): Promise<void> {
  const point = await toClient(page, x, y);
  await page.mouse.move(point.x, point.y, { steps: 8 });
}

/** 松开指针（触发发球）。 */
async function release(page: Page): Promise<void> {
  await page.mouse.up();
}

/** 打开页面并等待首帧渲染完成。 */
async function boot(
  page: Page,
  options: { seedSave?: unknown; query?: string } = {},
): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));

  if (options.seedSave) {
    const payload = JSON.stringify(options.seedSave);
    // 仅在存档不存在时播种：addInitScript 会在每次导航（含 reload）执行，
    // 若无条件覆盖就会抹掉游戏运行期写入的存档，使「刷新后持久化」断言失真。
    await page.addInitScript((data: string) => {
      if (!window.localStorage.getItem('brick_fission_save_v1')) {
        window.localStorage.setItem('brick_fission_save_v1', data);
      }
    }, payload);
  }

  await page.goto(options.query ?? '/?e2e=1');
  await page.waitForFunction(() => Boolean(window.__BF_TEST__));
  // 等首帧砖层绘制完成
  await page.waitForFunction(() => (window.__BF_TEST__?.state().debugCounters.frameCount ?? 0) > 2);
  return errors;
}

/**
 * 从标题页进入局内（点「开始游戏」）。
 *
 * 标题页是启动后的第一屏：DOM 层覆盖画布，期间不响应游戏内指针输入，
 * 因此所有走画布交互的用例都必须先经过这一步。
 */
async function enterGame(page: Page): Promise<void> {
  await expect(page.locator('#title-screen')).toBeVisible();
  await page.locator('#btn-start').click();
  await expect(page.locator('#title-screen')).toBeHidden();
}

test.describe('碎砖大裂变 · 端到端', () => {
  test('1. 启动健康度：零报错、Canvas 非空白、砖层仅首帧重建、标题页优先呈现', async ({ page }) => {
    const errors = await boot(page);

    // 标题页是启动后的第一屏（画布仍在渲染，引擎停在 READY_AIM）
    await expect(page.locator('#title-screen')).toBeVisible();
    await expect(page.locator('#title-main')).toHaveText('碎砖大裂变');
    await expect(page.locator('#title-stars')).toContainText('/ 141');

    const state = await readState(page);
    expect(state.phase).toBe('READY_AIM');
    expect(state.totalBreakable).toBeGreaterThan(0);
    // 离屏砖层：首帧整层重建一次，之后只做 dirty 单格重绘
    expect(state.debugCounters.brickLayerRebuilds).toBe(1);
    expect(state.debugCounters.brickLayerBlits).toBeGreaterThan(0);
    // 主循环禁止 arc（球与粒子必须是预烘焙精灵）
    expect(state.debugCounters.mainThreadArcCalls).toBe(0);

    // Canvas 非空白：采样若干像素，至少存在两种不同颜色
    const distinctColors = await page.evaluate(() => {
      const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d');
      if (!ctx) return 0;
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const seen = new Set<string>();
      for (let i = 0; i < data.length; i += 4 * 977) {
        seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
      }
      return seen.size;
    });
    expect(distinctColors).toBeGreaterThan(1);

    expect(errors).toEqual([]);
  });

  test('2. 输入链路：拖动瞄准松手发球、拖板控板、顶栏不误触', async ({ page }) => {
    await boot(page);
    await enterGame(page);

    // 2.1 拖动瞄准并松手发球
    const before = await readState(page);
    expect(before.phase).toBe('READY_AIM');
    await pressAt(page, 520, 300);
    await dragTo(page, 520, 300);
    await release(page);
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'PLAYING');
    const afterShot = await readState(page);
    expect(afterShot.activeBallCount).toBeGreaterThan(0);

    // 2.2 拖动控板：挡板目标 X 与实际 X 都必须变化
    const paddleBefore = afterShot.paddleX;
    const targetBefore = afterShot.paddleTargetX;
    await pressAt(page, 200, 700);
    await dragTo(page, 460, 700);
    await release(page);
    await page.waitForFunction(
      (previous) => Math.abs((window.__BF_TEST__?.state().paddleTargetX ?? previous) - previous) > 4,
      targetBefore,
    );
    const afterDrag = await readState(page);
    expect(Math.abs(afterDrag.paddleTargetX - targetBefore)).toBeGreaterThan(4);
    // 等挡板跟到目标位（否则后续对比会被「挡板仍在移动」污染）
    await page.waitForFunction(
      () => {
        const state = window.__BF_TEST__?.state();
        return state ? Math.abs(state.paddleX - state.paddleTargetX) < 1 : false;
      },
      undefined,
      { timeout: 15_000 },
    );

    // 2.3 点击顶栏不得引发挡板跳变（目标位与实际位都不许动）
    const stable = await readState(page);
    await page.locator('#btn-speed').click();
    await page.locator('#btn-pause').click();
    await page.locator('#btn-pause').click();
    await page.waitForTimeout(400);
    const afterClicks = await readState(page);
    expect(Math.abs(afterClicks.paddleTargetX - stable.paddleTargetX)).toBeLessThan(2);
    expect(Math.abs(afterClicks.paddleX - stable.paddleX)).toBeLessThan(2);

    // 2.4 技能键已从 HUD 移除（连发 / 分裂只能局内从天上获得）
    await expect(page.locator('#skill-column')).toHaveCount(0);
    await expect(page.locator('#btn-skill-blue')).toHaveCount(0);
    await expect(page.locator('#btn-skill-orange')).toHaveCount(0);
  });

  test('3. 玩法链路：快进 / 暂停冻结 / 重开复位', async ({ page }) => {
    await boot(page);
    await enterGame(page);

    // 3.1 发球进入 PLAYING（暂停只在战斗阶段可用）
    await pressAt(page, 360, 600);
    await release(page);
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'PLAYING');

    // 3.2 快进循环 1x → 2x → 3x
    expect((await readState(page)).speedMultiplier).toBe(1);
    await page.locator('#btn-speed').click();
    expect((await readState(page)).speedMultiplier).toBe(2);
    await page.locator('#btn-speed').click();
    expect((await readState(page)).speedMultiplier).toBe(3);
    await page.locator('#btn-speed').click();
    expect((await readState(page)).speedMultiplier).toBe(1);

    // 3.3 暂停冻结：模拟时间不再推进
    await page.locator('#btn-pause').click();
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'PAUSED');
    const pausedAt = (await readState(page)).elapsedSec;
    await page.waitForTimeout(600);
    expect((await readState(page)).elapsedSec).toBeCloseTo(pausedAt, 3);
    await page.locator('#btn-pause').click();
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'PLAYING');
    await page.waitForTimeout(400);
    expect((await readState(page)).elapsedSec).toBeGreaterThan(pausedAt);

    // 3.4 重开：本关重新开始（回到 READY_AIM，用时归零）
    await page.locator('#btn-restart').click();
    await page.waitForTimeout(300);
    const afterRestart = await readState(page);
    expect(afterRestart.phase).toBe('READY_AIM');
    expect(afterRestart.elapsedSec).toBeLessThan(pausedAt);
  });

  test('4. 商业化链路：失败复活保留残局、过关翻倍重显结算窗、皮肤解锁持久化', async ({ page }) => {
    // 预置存档：500 金币 + 只解锁默认皮肤
    const errors = await boot(page, {
      seedSave: {
        saveVersion: 1,
        unlockedLevel: 1,
        selectedPaddleSkin: 'capsule_blue',
        unlockedSkins: ['capsule_blue'],
        multiLaunchStock: 0,
        tripleSplitStock: 0,
        coins: 500,
        muted: false,
        bestTimesSec: {},
      },
    });

    await enterGame(page);

    // 4.1 过关翻倍：只留一块砖 → 瞄准它 → 打通 → 看激励视频翻倍 → 结算窗重显「下一关」
    await page.evaluate(() => window.__BF_TEST__?.leaveOneBrick());
    const leftover = await readState(page);
    expect(leftover.remainingBreakable).toBe(1);
    expect(leftover.aimTarget).not.toBeNull();
    const target = leftover.aimTarget!;
    await pressAt(page, target.x, target.y);
    await dragTo(page, target.x, target.y);
    await release(page);
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'WON', undefined, {
      timeout: 60_000,
    });
    await expect(page.locator('#modal-title')).toHaveText(/通关/);
    // 结算窗：3 颗星逐颗弹入（内置第 1 关三星门槛 60s，E2E 秒通 → 满星）
    await expect(page.locator('#modal-stars')).toBeVisible();
    await expect(page.locator('#modal-stars .clear-star.on')).toHaveCount(3);
    await expect(page.locator('#modal-detail')).toContainText('用时');
    await expect(page.locator('#modal-detail')).toContainText('金币');
    const coinsBeforeDouble = (await readState(page)).coins;
    await page.getByRole('button', { name: /金币翻倍/ }).click();
    // 激励视频结束后结算窗重显（只剩「重开本关」「下一关」）
    await expect(page.getByRole('button', { name: '下一关' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /金币翻倍/ })).toHaveCount(0);
    expect((await readState(page)).coins).toBeGreaterThan(coinsBeforeDouble);

    // 4.2 失败复活：重开本关 → 移除全部球 → LOST → 复活保留残局 + 3 球
    await page.getByRole('button', { name: '重开本关' }).click();
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'READY_AIM');
    await page.evaluate(() => window.__BF_TEST__?.forceLost());
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'LOST');
    await expect(page.locator('#modal-mask')).toBeVisible();
    await page.getByRole('button', { name: /复活续关/ }).click();
    // 激励视频 2 秒倒计时
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'PLAYING', undefined, {
      timeout: 30_000,
    });
    const revived = await readState(page);
    expect(revived.activeBallCount).toBe(3);
    expect(revived.remainingBreakable).toBeGreaterThan(0);

    // 4.3 皮肤商店：解锁后刷新页面仍持久化
    await page.locator('#btn-shop').click();
    await expect(page.locator('#shop-panel')).toBeVisible();
    const coinsBeforeShop = (await readState(page)).coins;
    expect(coinsBeforeShop).toBeGreaterThan(500); // 通关结算 + 翻倍奖励已入账
    await page.getByRole('button', { name: '解锁 120' }).click();
    await page.waitForTimeout(300);
    const saved = await page.evaluate(() => {
      const raw = window.localStorage.getItem('brick_fission_save_v1');
      return raw ? (JSON.parse(raw) as { unlockedSkins: string[]; coins: number }) : null;
    });
    expect(saved?.unlockedSkins).toContain('bamboo_green');
    expect(saved?.coins).toBe(coinsBeforeShop - 120); // 仅扣皮肤定价

    await page.reload();
    await page.waitForFunction(() => Boolean(window.__BF_TEST__));
    const afterReload = await page.evaluate(() => {
      const raw = window.localStorage.getItem('brick_fission_save_v1');
      return raw ? (JSON.parse(raw) as { unlockedSkins: string[] }) : null;
    });
    expect(afterReload?.unlockedSkins).toContain('bamboo_green');

    expect(errors).toEqual([]);
  });

  test('5. Level Studio：汉字生成关卡 → 自动评分 → 一键试玩', async ({ page }) => {
    await boot(page);
    await enterGame(page);

    await page.locator('#btn-studio').click();
    await expect(page.locator('.studio-overlay')).toBeVisible();

    // 汉字输入框（Studio 面板内有多个 .studio-input，按占位符精确定位）
    await page.locator('.studio-input[placeholder="输入汉字，如：碎砖"]').fill('破');
    await page.getByRole('button', { name: '生成汉字关卡' }).click();
    await page.waitForTimeout(300);
    // 计数条应显示有可破坏砖
    await expect(page.locator('.studio-counter').filter({ hasText: '可破坏砖' })).toContainText('可破坏砖');

    await page.getByRole('button', { name: '自动评分' }).click();
    await expect(page.locator('.studio-score').filter({ hasText: '综合难度' })).toContainText('综合难度');

    await page.getByRole('button', { name: '一键试玩' }).click();
    // Studio 关闭，游戏进入自定义关卡
    await expect(page.locator('.studio-overlay')).toHaveCount(0);
    const state = await readState(page);
    expect(['READY_AIM', 'PLAYING']).toContain(state.phase);
    expect(state.totalBreakable).toBeGreaterThan(0);
  });

  test('7. Step3 链路：选到轻肉鸽关卡 → 三选一面板出现 → 选词条生效；Boss 关血条可见', async ({ page }) => {
    const errors = await boot(page);
    await enterGame(page);

    // 切到 Step3 轻肉鸽演示关（内置 40 关之后的第一个可选挑战关）
    await page.selectOption('#level-select', '40');
    await page.waitForTimeout(200);
    let state = await readState(page);
    expect(state.levelIndex).toBe(40);
    expect(state.rogue.enabled).toBe(true);
    expect(state.boss).toBeNull();

    // 先发球进入 PLAYING（三选一只在战斗阶段弹出）
    await pressAt(page, 360, 600);
    await release(page);
    await expect.poll(async () => (await readState(page)).phase).toBe('PLAYING');

    // 确定性触发三选一（探针钩子只改运行时内存态）
    await page.evaluate(() => {
      window.__BF_TEST__?.triggerRogueChoice();
    });
    await expect.poll(async () => (await readState(page)).phase).toBe('ROGUE_CHOICE');
    state = await readState(page);
    expect(state.rogue.pending).toBe(true);
    expect(state.rogue.options).toHaveLength(3);

    // 三选一面板可见，且给出 3 张卡片
    await expect(page.locator('#rogue-panel')).toBeVisible();
    await expect(page.locator('#rogue-panel .rogue-card')).toHaveCount(3);

    // 选中第一张卡片 → 词条生效并恢复战斗
    await page.locator('#rogue-panel .rogue-card').first().click();
    await expect.poll(async () => (await readState(page)).phase).toBe('PLAYING');
    state = await readState(page);
    expect(state.rogue.pending).toBe(false);
    expect(state.rogue.buffs).toHaveLength(1);
    expect(state.rogue.buffs[0]!.stacks).toBe(1);

    // 切到 Step3 Boss 演示关 → Boss 血条可见
    await page.selectOption('#level-select', '41');
    await page.waitForTimeout(200);
    state = await readState(page);
    expect(state.levelIndex).toBe(41);
    expect(state.boss).not.toBeNull();
    expect(state.boss!.active).toBe(true);
    expect(state.boss!.maxHp).toBeGreaterThan(5);
    expect(state.boss!.shieldMaxHp).toBeGreaterThan(0);
    await expect(page.locator('#boss-bar')).toHaveClass(/visible/);
    await expect(page.locator('#boss-label')).toContainText('像素核心');

    expect(errors).toEqual([]);
  });

  test('6. Step2 状态探针：Fever 只读状态可读、能量条常驻 DOM、特殊砖笔刷存在', async ({ page }) => {
    const errors = await boot(page);
    await enterGame(page);

    // Fever 只读状态（探针暴露，供验证用）
    const state = await readState(page);
    expect(state.fever.energy).toBe(0);
    expect(state.fever.maxEnergy).toBe(100);
    expect(state.fever.active).toBe(false);
    expect(state.fever.remainingSec).toBe(0);

    // Fever 能量条常驻 DOM（未激活时隐藏，激活时显示）
    await expect(page.locator('#fever-bar')).toHaveCount(1);
    await expect(page.locator('#fever-fill')).toHaveCount(1);
    await expect(page.locator('#fever-bar')).not.toHaveClass(/visible/);

    // Level Studio 新增三种特殊砖笔刷
    await page.locator('#btn-studio').click();
    await expect(page.locator('.studio-overlay')).toBeVisible();
    await expect(page.locator('.studio-tool[data-tool="BOMB"]')).toHaveCount(1);
    await expect(page.locator('.studio-tool[data-tool="PRISM"]')).toHaveCount(1);
    await expect(page.locator('.studio-tool[data-tool="CORE"]')).toHaveCount(1);
    // 演示关一键载入
    await page.getByRole('button', { name: '载入 Step2 演示关' }).click();
    await page.waitForTimeout(200);
    await expect(page.locator('.studio-counter').filter({ hasText: '可破坏砖' })).toContainText('可破坏砖');

    expect(errors).toEqual([]);
  });

  test('8. 挑战链路：?challenge= 直接进入好友挑战局 → 结算可分享战绩', async ({ page }) => {
    const code = encodeBuiltinChallengeCode(0, 42.5);
    expect(code).toBeTruthy();

    const errors = await boot(page, { query: `/?e2e=1&challenge=${code}` });

    // 8.1 挑战局状态可读：参考用时、生效关卡 ID、可转发分享码
    let state = await readState(page);
    expect(state.challenge.active).toBe(true);
    expect(state.challenge.referenceTimeSec).toBe(42.5);
    expect(state.challenge.levelId).toMatch(/^challenge-/);
    expect(state.challenge.shareCode).toBeTruthy();

    // 8.2 弹出「好友挑战」提示；关闭后从标题页进入挑战局
    await expect(page.locator('#modal-mask')).toBeVisible();
    await expect(page.locator('#modal-title')).toHaveText(/好友挑战/);
    await page.getByRole('button', { name: '开始挑战' }).click();
    await expect(page.locator('#modal-mask')).toBeHidden();
    await enterGame(page);

    // 8.3 只留一块砖 → 瞄准打通 → 结算窗标题为「挑战成功！」
    await page.evaluate(() => window.__BF_TEST__?.leaveOneBrick());
    const leftover = await readState(page);
    expect(leftover.remainingBreakable).toBe(1);
    const target = leftover.aimTarget!;
    await pressAt(page, target.x, target.y);
    await dragTo(page, target.x, target.y);
    await release(page);
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'WON', undefined, {
      timeout: 60_000,
    });
    await expect(page.locator('#modal-title')).toHaveText(/挑战成功/);

    // 8.4 「分享战绩」→ 展示可复制的挑战码与挑战链接
    await page.getByRole('button', { name: '分享战绩' }).click();
    await expect(page.locator('#modal-title')).toHaveText(/战绩已生成/);
    await expect(page.locator('#modal-body')).toContainText('challenge=');

    // 8.5 分享码可以被再次解析（生成的新码与原码指向同一关）
    state = await readState(page);
    expect(state.challenge.shareCode).toBeTruthy();
    const reopened = decodeChallengeCode(state.challenge.shareCode!);
    expect(reopened?.kind).toBe('BUILTIN');
    expect(reopened?.levelIndex).toBe(0);

    expect(errors).toEqual([]);
  });

  test('9. 主动发起挑战：普通关通关后可直接生成挑战码并转发', async ({ page }) => {
    const errors = await boot(page);
    await enterGame(page);

    // 9.1 只留一块砖 → 打通普通第 1 关（不是好友挑战局）
    await page.evaluate(() => window.__BF_TEST__?.leaveOneBrick());
    const leftover = await readState(page);
    expect(leftover.remainingBreakable).toBe(1);
    expect(leftover.challenge.active).toBe(false);
    const target = leftover.aimTarget!;
    await pressAt(page, target.x, target.y);
    await dragTo(page, target.x, target.y);
    await release(page);
    await page.waitForFunction(() => window.__BF_TEST__?.state().phase === 'WON', undefined, {
      timeout: 60_000,
    });

    // 9.2 结算窗提供「生成挑战码」入口（无需先收到别人链接）
    await expect(page.locator('#modal-title')).toHaveText(/通关/);
    await page.getByRole('button', { name: '生成挑战码' }).click();

    // 9.3 展示可复制的挑战码，且指向内置第 1 关
    await expect(page.locator('#modal-title')).toHaveText(/战绩已生成/);
    await expect(page.locator('#modal-body')).toContainText('challenge=');
    const state = await readState(page);
    expect(state.challenge.shareCode).toBeTruthy();
    const reopened = decodeChallengeCode(state.challenge.shareCode!);
    expect(reopened?.kind).toBe('BUILTIN');
    expect(reopened?.levelIndex).toBe(0);

    expect(errors).toEqual([]);
  });

  test('10. 标题页 → 选关 → 试炼关 → 激光回廊：局内出现激光机制徽章', async ({ page }) => {
    const errors = await boot(page);

    // 10.1 标题页 → 选择关卡
    await expect(page.locator('#title-screen')).toBeVisible();
    await page.locator('#btn-title-levels').click();
    await expect(page.locator('#level-panel')).toHaveClass(/show/);
    await expect(page.locator('#level-star-summary')).toContainText('/ 141');

    // 10.2 切到「试炼关」页签：7 关（3 个 Step 3 + 4 个裂变试炼）
    await page.locator('#tab-trial').click();
    await expect(page.locator('#level-grid .level-card')).toHaveCount(7);

    // 10.3 启动「激光回廊」（全局序号 43 = 40 内置 + 3 Step 3）
    const laserCard = page.locator('#level-grid .level-card', { hasText: '激光回廊' });
    await expect(laserCard).toHaveCount(1);
    await expect(laserCard.locator('.chip')).toContainText('激光');
    await laserCard.click();

    // 10.4 进入局内：激光徽章出现，且未开启的护网 / 再生不占位
    await expect(page.locator('#title-screen')).toBeHidden();
    const state = await readState(page);
    expect(state.levelIndex).toBe(43);
    await expect(page.locator('#mechanic-badges .mech-badge.laser')).toBeVisible();
    await expect(page.locator('#mechanic-badges .mech-badge.laser .mech-label')).toHaveText('激光');
    // 充能格 = every（激光回廊 laserEvery = 3）
    await expect(page.locator('#mechanic-badges .mech-badge.laser .mech-pips i')).toHaveCount(3);
    await expect(page.locator('#mechanic-badges .mech-badge.net')).toBeHidden();
    await expect(page.locator('#mechanic-badges .mech-badge.regen')).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('11. 选关面板：4 章节 + 试炼共 5 页签，章节卡片显示全局序号与关卡名', async ({ page }) => {
    const errors = await boot(page);

    // 11.1 打开面板：5 个页签，默认停在当前关卡（第 1 关）所在章节
    await page.locator('#btn-title-levels').click();
    await expect(page.locator('#level-panel')).toHaveClass(/show/);
    await expect(page.locator('.level-tab')).toHaveCount(5);
    await expect(page.locator('#tab-chapter-1')).toHaveClass(/active/);
    await expect(page.locator('#tab-chapter-1')).toHaveText('一 · 星尘');
    await expect(page.locator('#tab-chapter-4')).toHaveText('四 · 深渊');
    await expect(page.locator('#tab-trial')).toHaveText('试炼');

    // 11.2 第 1 章：10 张卡片，全局序号 01~10，卡片带关卡名
    await expect(page.locator('#level-grid .level-card')).toHaveCount(10);
    await expect(page.locator('#level-grid .level-card').first().locator('.level-card-no')).toHaveText(/^01/);
    await expect(page.locator('#level-grid .level-card').first().locator('.level-card-name')).toHaveText('初啼');
    await expect(page.locator('#level-chapter-name')).toHaveText('星尘初裂');
    await expect(page.locator('#level-chapter-stars')).toHaveText(/★\s*\d+\s*\/\s*30/);

    // 11.3 切到第 4 章：全局序号 31~40
    await page.locator('#tab-chapter-4').click();
    await expect(page.locator('#tab-chapter-4')).toHaveClass(/active/);
    await expect(page.locator('#level-grid .level-card')).toHaveCount(10);
    await expect(page.locator('#level-grid .level-card').first().locator('.level-card-no')).toHaveText(/^31/);
    await expect(page.locator('#level-grid .level-card').last().locator('.level-card-no')).toHaveText(/^40/);
    await expect(page.locator('#level-chapter-name')).toHaveText('裂变深渊');

    // 11.4 新存档只解锁第 1 关 → 其余卡片锁定且不可点
    const locked = page.locator('#level-grid .level-card.locked');
    await expect(locked).toHaveCount(10);
    await expect(locked.first()).toHaveAttribute('aria-disabled', 'true');

    // 11.5 试炼页签仍是 7 关（3 个 Step 3 + 4 个裂变试炼）
    await page.locator('#tab-trial').click();
    await expect(page.locator('#level-grid .level-card')).toHaveCount(7);
    await expect(page.locator('#tab-trial')).toHaveClass(/active/);

    expect(errors).toEqual([]);
  });

  test('12. 局内掉落道具：接住后出现效果徽章（层数 + 进度条），技能按钮已移除', async ({ page }) => {
    // `?drops=1` 强制开启掉落系统；`dropchance` 取极小值 → 本关只会掉探针指定的道具。
    const errors = await boot(page, { query: '/?e2e=1&drops=1&dropchance=0.0001&droppenalty=0' });
    await enterGame(page);

    // 12.1 徽章容器常驻 DOM，但没有生效效果时不显示任何徽章
    await expect(page.locator('#drop-badges')).toHaveCount(1);
    await expect(page.locator('#drop-badges .drop-badge')).toHaveCount(0);

    // 12.2 发球进入 PLAYING（掉落只在战斗阶段推进）
    await pressAt(page, 360, 600);
    await release(page);
    await expect.poll(async () => (await readState(page)).phase).toBe('PLAYING');

    // 12.3 接住一个奖励道具 → 出现奖励徽章（名称 / 层数 / 进度条）
    expect(await page.evaluate(() => window.__BF_TEST__?.catchDrop('PADDLE_WIDE'))).toBe(true);
    const rewardBadge = page.locator('#drop-badges .drop-badge.reward', { hasText: '护板加宽' });
    await expect(rewardBadge).toHaveCount(1);
    await expect(rewardBadge.locator('.drop-stacks')).toHaveText('×1');
    await expect(rewardBadge.locator('.drop-bar-fill')).toHaveCount(1);

    // 12.4 接住一个惩罚道具 → 惩罚配色徽章（与奖励徽章并存）
    expect(await page.evaluate(() => window.__BF_TEST__?.catchDrop('BALL_FAST'))).toBe(true);
    const penaltyBadge = page.locator('#drop-badges .drop-badge.penalty', { hasText: '加速' });
    await expect(penaltyBadge).toHaveCount(1);

    // 12.5 徽章是纯展示层：不可点击（没有按钮，也吃不到指针事件）
    await expect(page.locator('#drop-badges button')).toHaveCount(0);
    const tagName = await rewardBadge.first().evaluate((el) => el.tagName);
    expect(tagName).not.toBe('BUTTON');

    // 12.6 剩余时间进度条随倒计时缩短
    const fill = rewardBadge.locator('.drop-bar-fill');
    const widthBefore = await fill.first().evaluate((el) => (el as HTMLElement).style.width);
    await page.waitForTimeout(1200);
    const widthAfter = await fill.first().evaluate((el) => (el as HTMLElement).style.width);
    expect(parseFloat(widthAfter)).toBeLessThan(parseFloat(widthBefore));

    // 12.7 探针可读到生效中的效果（层数 / 剩余时间）
    const state = await readState(page);
    expect(state.drops.enabled).toBe(true);
    const wide = state.drops.effects.find((e) => e.id === 'PADDLE_WIDE');
    expect(wide?.stacks).toBe(1);
    expect(wide?.remainingSec).toBeGreaterThan(0);
    const fast = state.drops.effects.find((e) => e.id === 'BALL_FAST');
    expect(fast?.kind).toBe('PENALTY');

    // 12.8 同类道具再次接住 → 层数 +1（上限 3）
    expect(await page.evaluate(() => window.__BF_TEST__?.catchDrop('PADDLE_WIDE'))).toBe(true);
    await expect(rewardBadge.locator('.drop-stacks')).toHaveText('×2');

    expect(errors).toEqual([]);
  });

  test('13. 新手引导：瞄准提示 → 奖励胶囊提示 → 接住提示，引导结束并写回存档', async ({ page }) => {
    // `?drops=1` 打开掉落系统；`dropchance` 取极小值 → 本关只掉探针指定的道具。
    const errors = await boot(page, { query: '/?e2e=1&drops=1&dropchance=0.0001&droppenalty=0' });
    await enterGame(page);

    // 13.1 里程碑①：READY_AIM 阶段出现瞄准提示（提示式、非阻塞）
    const tip = page.locator('#tutorial-tip');
    await expect(page.locator('#tutorial-tip-text')).toHaveText('拖动瞄准，松手发球');
    await expect(tip).toHaveClass(/show/);
    // 提示永不拦截指针：玩家可以完全无视它继续玩
    expect(await tip.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');

    // 13.2 发球后瞄准提示立即撤下（提示已过期，留着会误导玩家）
    await pressAt(page, 360, 600);
    await release(page);
    await expect.poll(async () => (await readState(page)).phase).toBe('PLAYING');
    await expect(page.locator('#tutorial-tip-text')).toHaveText('');

    // 13.3 里程碑②：首次出现奖励胶囊 → 「接住青色或金色胶囊获得强化」
    expect(await page.evaluate(() => window.__BF_TEST__?.catchDrop('PADDLE_WIDE'))).toBe(true);
    await expect(page.locator('#tutorial-tip-text')).toHaveText('接住青色或金色胶囊获得强化');

    // 13.4 里程碑④：首次接住任意胶囊 → 收尾提示 + 引导结束（写回存档 tutorialDone）
    await expect(page.locator('#tutorial-tip-text')).toHaveText('效果有时限，同类可叠加', {
      timeout: 15_000,
    });
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('brick_fission_save_v1');
          return raw ? (JSON.parse(raw) as { tutorialDone: boolean }).tutorialDone : false;
        }),
      )
      .toBe(true);

    // 13.5 收尾提示停留一会儿后自动撤下（同一时间只有一条提示）
    await expect(tip).not.toHaveClass(/show/, { timeout: 15_000 });

    expect(errors).toEqual([]);
  });

  test('14. 新手引导：首次出现惩罚胶囊 → 「绯红或紫色胶囊要躲开」', async ({ page }) => {
    const errors = await boot(page, { query: '/?e2e=1&drops=1&dropchance=0.0001&droppenalty=0' });
    await enterGame(page);

    await pressAt(page, 360, 600);
    await release(page);
    await expect.poll(async () => (await readState(page)).phase).toBe('PLAYING');
    await expect(page.locator('#tutorial-tip-text')).toHaveText('');

    // 里程碑③：首次出现惩罚胶囊 → 「绯红或紫色胶囊要躲开」
    expect(await page.evaluate(() => window.__BF_TEST__?.catchDrop('BALL_FAST'))).toBe(true);
    await expect(page.locator('#tutorial-tip-text')).toHaveText('绯红或紫色胶囊要躲开');

    // 接住惩罚胶囊同样收尾并结束引导
    await expect(page.locator('#tutorial-tip-text')).toHaveText('效果有时限，同类可叠加', {
      timeout: 15_000,
    });

    expect(errors).toEqual([]);
  });

  test('15. 隐私政策 / 帮助与反馈：设置面板入口 → 模态弹窗（只有一个「关闭」按钮）', async ({ page }) => {
    const errors = await boot(page);
    await enterGame(page);

    // 15.1 设置面板新增三个入口
    await page.locator('#btn-settings').click();
    await expect(page.locator('#settings-panel')).toHaveClass(/show/);
    await expect(page.locator('#btn-settings-privacy')).toBeVisible();
    await expect(page.locator('#btn-settings-help')).toBeVisible();
    await expect(page.locator('#btn-settings-tutorial')).toBeVisible();

    // 15.2 隐私政策：如实描述（不请求网络域名 / 无后端 / 只写 localStorage / 无第三方 SDK）
    await page.locator('#btn-settings-privacy').click();
    await expect(page.locator('#legal-mask')).toBeVisible();
    await expect(page.locator('#legal-title')).toHaveText('隐私政策');
    const privacy = await page.locator('#legal-body').innerText();
    expect(privacy).toContain('不请求任何网络域名');
    expect(privacy).toContain('没有后端');
    expect(privacy).toContain('localStorage');
    expect(privacy).toContain('不收集任何个人身份信息');
    expect(privacy).toContain('没有接入第三方统计');
    // 分 4 段
    expect(await page.locator('#legal-body p.legal-paragraph').count()).toBe(4);
    // 弹窗只有一个「关闭」按钮
    await expect(page.locator('#legal-mask button')).toHaveCount(1);
    await expect(page.locator('#btn-legal-close')).toHaveText('关闭');
    // 模态语义：遮罩压在设置面板之上，底层按钮点不到
    await expect(page.locator('#legal-mask')).toHaveAttribute('role', 'dialog');
    await expect(page.locator('#legal-mask')).toHaveAttribute('aria-modal', 'true');
    const topHit = await page.evaluate(() => {
      const btn = document.getElementById('btn-settings-privacy');
      if (!btn) return 'missing';
      const rect = btn.getBoundingClientRect();
      const el = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return el?.closest('#legal-mask') ? 'legal' : el?.id || el?.tagName || 'none';
    });
    expect(topHit).toBe('legal');

    // 15.3 关闭 → 回到设置面板（设置面板本身保持打开）
    await page.locator('#btn-legal-close').click();
    await expect(page.locator('#legal-mask')).toBeHidden();
    await expect(page.locator('#settings-panel')).toHaveClass(/show/);

    // 15.4 帮助与反馈：玩法速览 + 常见问题，且不编造任何联系方式
    await page.locator('#btn-settings-help').click();
    await expect(page.locator('#legal-title')).toHaveText('帮助与反馈');
    const help = await page.locator('#legal-body').innerText();
    expect(help).toContain('玩法速览');
    expect(help).toContain('常见问题');
    expect(help).toContain('瞄准发球');
    expect(help).toContain('接住胶囊');
    expect(help).toContain('章节与星级');
    // 没有任何编造的联系方式：不含邮箱地址，也不含电话号码
    expect(help).not.toContain('@');
    expect(help).not.toMatch(/\d{5,}/);
    await expect(page.locator('#legal-mask button')).toHaveCount(1);
    await page.locator('#btn-legal-close').click();
    await expect(page.locator('#legal-mask')).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('16. 设置面板「重看引导」：复位存档标记 → 回到第 1 关 → 重新出现瞄准提示', async ({ page }) => {
    // 预置存档：引导已完成
    const errors = await boot(page, {
      seedSave: {
        saveVersion: 1,
        unlockedLevel: 1,
        selectedPaddleSkin: 'capsule_blue',
        unlockedSkins: ['capsule_blue'],
        multiLaunchStock: 0,
        tripleSplitStock: 0,
        coins: 0,
        muted: false,
        bestTimesSec: {},
        tutorialDone: true,
      },
    });
    await enterGame(page);

    // 16.1 引导已完成 → 第 1 关也不出现提示条
    await expect(page.locator('#tutorial-tip')).not.toHaveClass(/show/);
    expect(await page.locator('#tutorial-tip-text').innerText()).toBe('');

    // 16.2 「重看引导」→ 复位存档标记 + 回到第 1 关 + 重新武装引导
    await page.locator('#btn-settings').click();
    await expect(page.locator('#settings-panel')).toHaveClass(/show/);
    await page.locator('#btn-settings-tutorial').click();
    await expect(page.locator('#settings-panel')).not.toHaveClass(/show/);
    await expect(page.locator('#tutorial-tip-text')).toHaveText('拖动瞄准，松手发球');
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('brick_fission_save_v1');
          return raw ? (JSON.parse(raw) as { tutorialDone: boolean }).tutorialDone : null;
        }),
      )
      .toBe(false);
    expect((await readState(page)).levelIndex).toBe(0);

    expect(errors).toEqual([]);
  });
});
