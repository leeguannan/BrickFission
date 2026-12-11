/**
 * Level Studio 校验反馈单测（纯逻辑，无 DOM）。
 *
 * 覆盖：
 *   - 合法关卡通过校验，并给出难度评分；
 *   - 死区 / 默认发球线被封死 → **只提示不阻止**（ok 仍为 true）；
 *   - 关卡本身非法（名称为空等）→ **列错误并阻止**（ok 为 false）。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { validateStudioDocument } from '../studioValidation.js';
import { documentFromState } from '../studioTransfer.js';
import { createStudioState, paintAt } from '../studioModel.js';
import { DEFAULT_MECHANICS } from '../../game/levels/LevelGenerators.js';

const COLS = 28;
const ROWS = 24;

describe('studio 校验反馈', () => {
  test('合法关卡通过校验并给出难度评分', () => {
    const state = createStudioState(COLS, ROWS);
    for (let col = 0; col < 6; col += 1) paintAt(state, col, 2, 'NORMAL');
    const doc = documentFromState(state, 'ok-level', '正常关卡', DEFAULT_MECHANICS);
    const result = validateStudioDocument(doc);

    assert.equal(result.ok, true, `不应有错误：${result.errors.join('；')}`);
    assert.deepEqual(result.errors, []);
    assert.ok(result.difficulty, '应给出难度评分');
    assert.ok(result.difficulty!.totalScore >= 0);
  });

  test('发球线被钢墙封死：只给警告，不阻止保存', () => {
    const state = createStudioState(COLS, ROWS);
    for (let col = 0; col < 6; col += 1) paintAt(state, col, 2, 'NORMAL');
    // 中央两列底部封死（axisLeft = floor(cols/2)-1 = 13）。
    paintAt(state, 13, ROWS - 1, 'STEEL');
    paintAt(state, 14, ROWS - 1, 'STEEL');
    const doc = documentFromState(state, 'blocked-level', '封死关卡', DEFAULT_MECHANICS);
    const result = validateStudioDocument(doc);

    assert.equal(result.ok, true, '警告不应阻止保存');
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.length > 0, '应给出警告');
    assert.match(result.warnings.join('；'), /废关风险/);
  });

  test('关卡本身非法（名称为空）：列错误并阻止', () => {
    const state = createStudioState(COLS, ROWS);
    paintAt(state, 0, 0, 'NORMAL');
    const doc = documentFromState(state, 'bad-name', '', DEFAULT_MECHANICS);
    const result = validateStudioDocument(doc);

    assert.equal(result.ok, false, '非法关卡必须被拦下');
    assert.ok(result.errors.length > 0);
    assert.match(result.errors.join('；'), /name/);
  });

  test('非法网格（格子数与尺寸不符）：列错误并阻止', () => {
    const state = createStudioState(COLS, ROWS);
    const doc = documentFromState(state, 'mismatch', '尺寸不符', DEFAULT_MECHANICS);
    // 故意把尺寸改大，让格子数对不上。
    const broken = { ...doc, cols: doc.cols + 1 };
    const result = validateStudioDocument(broken);
    assert.equal(result.ok, false);
    assert.ok(result.errors.length > 0);
  });
});
