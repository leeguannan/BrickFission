/**
 * 《碎砖大裂变》(Brick Fission) — Web 壳层格式化工具
 *
 * 双端共用同一份「用时」文案口径（微信端由 Canvas HUD 自行排版，
 * 但秒数含义一致：`mm:ss.d`）。
 */

/** 秒 → `mm:ss.d`（分钟不足两位补零；超过 99 分钟时分钟数自然变宽）。 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  const tenths = Math.floor((seconds - total) * 10);
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}.${tenths}`;
}
