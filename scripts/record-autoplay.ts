/**
 * 《碎砖大裂变》(Brick Fission) — AI 自动游玩逐帧录制（Web 端出片）
 *
 * 思路：**不录屏，而是逐帧渲染**。
 *   1. 用 Vite 起一个本地开发服务器，Playwright 打开真实 Web 外壳
 *      （`?autoplay=1&capture=1`）：AI 驾驶走真实输入路径，DOM HUD 全部入镜；
 *   2. 每帧用 CDP「虚拟时间」推进 1/60 秒 —— CSS 动画 / 过渡也按帧走，
 *      不受机器快慢影响，录出来的视频帧帧精确；
 *   3. 每帧整页截图（1080×1920）直接管道给 ffmpeg 编码 H.264 MP4。
 *
 * 用法：
 *   npx tsx scripts/record-autoplay.ts --level 0 --seed 7 --human 0.6 --out recordings/level-01.mp4
 *
 * 参数：
 *   --level    关卡序号（0 基；0~19 经典关，20~26 试炼关）
 *   --seed     随机种子（同 seed 手部轨迹完全一致，可复现）
 *   --human    人手化强度 0~1（默认 0.6）
 *   --seconds  最长录制时长（秒，默认 150）
 *   --tail     通关后多录几秒展示结算弹窗（默认 4）
 *   --fps      帧率（默认 60）
 *   --badge    是否显示「AI 演示」角标（默认 1）
 *   --balls    球群规模（场上球数低于它就补球；默认按关卡推荐打法）
 *   --assist   演示加成：额外发放的技能库存「连发,分裂」（默认不加成）
 *   --out      输出文件路径（默认 recordings/level-XX.mp4）
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

/** 逻辑画布 720×1280 → 视口 540×960 @2x = 1080×1920 成片。 */
const VIEWPORT = { width: 540, height: 960 };
const DEVICE_SCALE = 2;

interface Args {
  level: number;
  seed: number;
  human: number;
  seconds: number;
  tail: number;
  fps: number;
  badge: boolean;
  balls: string;
  assist: string;
  out: string;
}

function parseArgs(argv: readonly string[]): Args {
  const get = (name: string, fallback: string): string => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1]! : fallback;
  };
  const level = Number(get('level', '0'));
  const args: Args = {
    level: Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0,
    seed: Number(get('seed', '7')),
    human: Number(get('human', '0.6')),
    seconds: Number(get('seconds', '150')),
    tail: Number(get('tail', '4')),
    fps: Number(get('fps', '60')),
    badge: get('badge', '1') !== '0',
    balls: get('balls', ''),
    assist: get('assist', ''),
    out: get('out', ''),
  };
  if (!args.out) {
    const no = String(args.level + 1).padStart(2, '0');
    args.out = path.join('recordings', `level-${no}.mp4`);
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const outPath = path.resolve(args.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  // —— 1) 本地开发服务器 ——
  const server = await createServer({
    logLevel: 'error',
    server: { port: 45931, strictPort: false, host: '127.0.0.1' },
  });
  await server.listen();
  const base = server.resolvedUrls?.local[0];
  if (!base) throw new Error('Vite 没有给出本地地址');

  const url =
    `${base}?autoplay=1&capture=1` +
    `&level=${args.level}&seed=${args.seed}&human=${args.human}` +
    `&badge=${args.badge ? 1 : 0}` +
    (args.balls ? `&balls=${args.balls}` : '') +
    (args.assist ? `&assist=${args.assist}` : '');

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
  });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(
    () => Boolean((window as unknown as Record<string, unknown>)['__BF_CAPTURE__']),
    null,
    { timeout: 30000 },
  );

  // —— 2) 冻结虚拟时间：之后每一帧都由脚本显式推进 ——
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
  const advance = async (ms: number): Promise<void> => {
    const expired = new Promise<void>((resolve) =>
      cdp.once('Emulation.virtualTimeBudgetExpired', () => resolve()),
    );
    await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: ms });
    await expired;
  };

  // —— 3) ffmpeg：图片管道 → H.264 ——
  const ffmpeg = spawn(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(args.fps),
      '-c:v',
      'mjpeg',
      '-i',
      '-',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '17',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const ffmpegDone = new Promise<void>((resolve, reject) => {
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg 退出码 ${code}`)),
    );
  });

  const frameMs = 1000 / args.fps;
  const dt = 1 / args.fps;
  const maxFrames = Math.round(args.seconds * args.fps);
  const tailFrames = Math.round(args.tail * args.fps);
  let tailLeft = -1;
  let frames = 0;
  let lastState = { phase: '', remaining: 0, total: 0, balls: 0, elapsedSec: 0, resultShown: false };
  const startedAt = Date.now();

  // 预热几帧：让布局与首帧揭示动效进入正常节奏。
  for (let i = 0; i < 20; i += 1) {
    await advance(frameMs);
    await page.evaluate((step) => {
      (window as unknown as { __BF_CAPTURE__: { step(dt: number): unknown } }).__BF_CAPTURE__.step(step);
    }, dt);
  }

  while (frames < maxFrames) {
    await advance(frameMs);
    lastState = (await page.evaluate((step) => {
      return (window as unknown as { __BF_CAPTURE__: { step(dt: number): unknown } }).__BF_CAPTURE__.step(step);
    }, dt)) as typeof lastState;
    const shot = await page.screenshot({ type: 'jpeg', quality: 95 });
    if (!ffmpeg.stdin.write(shot)) {
      await new Promise<void>((resolve) => ffmpeg.stdin.once('drain', () => resolve()));
    }
    frames += 1;

    // 只有**真通关**才进入片尾：掉球复活时 resultShown 也会短暂为 true。
    if (lastState.phase === 'WON' && lastState.resultShown && tailLeft < 0) tailLeft = tailFrames;
    if (tailLeft > 0) {
      tailLeft -= 1;
      if (tailLeft === 0) break;
    }
    if (frames % 300 === 0) {
      const sec = (frames / args.fps).toFixed(1);
      const wall = ((Date.now() - startedAt) / 1000).toFixed(0);
      process.stdout.write(
        `[${sec}s 视频 / ${wall}s 现实] 阶段 ${lastState.phase} 剩余 ${lastState.remaining}/${lastState.total} 球 ${lastState.balls}\n`,
      );
    }
  }

  ffmpeg.stdin.end();
  await ffmpegDone;
  await browser.close();
  await server.close();

  const videoSec = (frames / args.fps).toFixed(1);
  process.stdout.write(
    `完成：${outPath}\n  视频 ${videoSec}s（${frames} 帧 @${args.fps}fps）  阶段 ${lastState.phase}  剩余 ${lastState.remaining}/${lastState.total}\n`,
  );
  if (pageErrors.length > 0) process.stdout.write(`页面报错：\n${pageErrors.join('\n')}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
