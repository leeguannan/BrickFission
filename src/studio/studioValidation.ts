/**
 * Level Studio 校验反馈（纯逻辑，无 DOM，可在 node:test 中单测）。
 *
 * 保存 / 导出 / 生成挑战码之前都要先过这一关：
 *   - **错误**（schema 不合法）→ 明确列出并**阻止**保存；
 *   - **警告**（死区、默认发球线被封死、没有任何可破坏砖等）→ 提示但不阻止。
 *
 * 判定规则来自游戏侧同一套实现，不另起炉灶：
 *   - `LevelSchema.validateDefinition`：字段 / 调色板 / RLE 的合法性；
 *   - `DifficultyScorer.scoreLevel`：静态拓扑 + 无头物理盲测，死区与封门都从这里出。
 */
import { validateDefinition } from '../game/levels/LevelSchema.js';
import { scoreLevel, type ScoreResult } from '../game/levels/DifficultyScorer.js';
import { definitionFromDocument, type StudioDocument } from './studioTransfer.js';

/** 校验结果。 */
export interface StudioValidationResult {
  /** 是否通过校验（errors 为空即通过）。 */
  ok: boolean;
  /** 阻断性错误（保存 / 导出 / 生成挑战码都要拦下）。 */
  errors: string[];
  /** 非阻断提示（死区、封门等）。 */
  warnings: string[];
  /** 难度评分结果（评分失败时为 null）。 */
  difficulty: ScoreResult | null;
}

/**
 * 校验一份关卡文档。
 *
 * 先做 schema 校验（便宜、覆盖硬错误），通过后再跑难度评分（较贵，
 * 但能给出死区 / 封门这类"能存但不好玩"的结构性判断）。
 */
export function validateStudioDocument(doc: StudioDocument): StudioValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const def = definitionFromDocument(doc);
  if (!def.ok) {
    return { ok: false, errors: [def.error], warnings, difficulty: null };
  }

  const validation = validateDefinition(def.value);
  errors.push(...validation.errors);
  warnings.push(...validation.warnings);
  // 有硬错误就不必再跑盲测（盲测很贵，且对废件没有参考价值）。
  if (errors.length > 0) {
    return { ok: false, errors, warnings, difficulty: null };
  }

  let difficulty: ScoreResult | null = null;
  try {
    difficulty = scoreLevel(def.value);
  } catch (cause) {
    // 评分失败不算废件（可能是极端布局），但必须让用户知道没拿到难度分。
    warnings.push(`自动评分未完成：${(cause as Error).message}`);
  }

  if (difficulty && difficulty.hasDeadZoneWarning) {
    const breakdown = difficulty.breakdown;
    const reasons: string[] = [];
    if (breakdown.deadZoneBrickCount > 0) {
      reasons.push(`有 ${breakdown.deadZoneBrickCount} 块砖被钢墙完全围死，小球打不到`);
    }
    if (breakdown.launchLineBlocked) {
      reasons.push('默认发球线被钢墙封死，球可能弹不出去');
    }
    warnings.push(`废关风险：${reasons.join('；')}（可以保存，但建议调整布局）`);
  }

  return { ok: errors.length === 0, errors, warnings, difficulty };
}
