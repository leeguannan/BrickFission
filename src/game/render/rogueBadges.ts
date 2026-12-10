/**
 * 《碎砖大裂变》(Brick Fission) — 三选一词条的展示徽章（Web DOM HUD 与微信 Canvas HUD 共用）
 *
 * 纯数据模块：只负责「词条 id → 关键词标签 / 主题色 / 图标序号」的映射，
 * 保证两端弹窗的视觉语义完全一致（同一枚词条在 Web 与微信端是同一个颜色与标签）。
 */

/** 徽章定义。 */
export interface RogueBadge {
  /** 关键词高亮标签。 */
  tag: string;
  /** 主题色（徽章色块 / 标签下划线）。 */
  color: string;
  /** 图标序号（0~5，绘制层据此选择矢量图标）。 */
  glyph: number;
}

const ROGUE_BADGES: Readonly<Record<string, RogueBadge>> = {
  PIERCE_PLUS: { tag: '穿透', color: '#38bdf8', glyph: 0 },
  BALL_SPEED_UP: { tag: '弹速', color: '#fbbf24', glyph: 1 },
  PADDLE_WIDE: { tag: '挡板', color: '#4ade80', glyph: 2 },
  PRECISE_CHARGE_FAST: { tag: '充能', color: '#f472b6', glyph: 3 },
  BLAST_RADIUS_UP: { tag: '爆破', color: '#fb7185', glyph: 4 },
  EXTRA_START_BALLS: { tag: '连发', color: '#a78bfa', glyph: 5 },
};

const FALLBACK_BADGE: RogueBadge = { tag: '词条', color: '#7dd3fc', glyph: 0 };

/** 取词条徽章（未知 id 回退默认徽章）。 */
export function rogueBadgeFor(id: string): RogueBadge {
  return ROGUE_BADGES[id] ?? FALLBACK_BADGE;
}
