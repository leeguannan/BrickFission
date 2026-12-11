/**
 * Level Studio 导入 / 导出 / 挑战码单测（纯逻辑，无 DOM）。
 *
 * 覆盖：
 *   - **导出 JSON → 导入 JSON 往返完全等价**（名称 / 尺寸 / 每个格子的角色、
 *     血量、颜色、掉落标签全部一致，且二次导出字节级相同）；
 *   - 非法 JSON / 非法关卡给出清晰中文错误，不静默失败；
 *   - 挑战码可生成、可被游戏侧解码器还原（Web → 微信端的搬运通道）。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  challengeCodeFromDocument,
  documentFromState,
  exportDocumentJson,
  importDocumentJson,
  type StudioDocument,
} from '../studioTransfer.js';
import { createStudioState, paintAt, type StudioTool } from '../studioModel.js';
import { DEFAULT_MECHANICS } from '../../game/levels/LevelGenerators.js';
import { decodeChallengeCode } from '../../game/levels/challengeCode.js';
import type { BrickCell } from '../../game/core/types.js';

/** schema 允许的最小网格尺寸（MIN_COLS=28 / MIN_ROWS=24）。 */
const COLS = 28;
const ROWS = 24;

/** 造一张有普通砖 / 钢墙 / 特殊砖的图。 */
function makeDocument(): StudioDocument {
  const state = createStudioState(COLS, ROWS);
  state.selectedHp = 2;
  state.selectedColorIndex = 3;
  paintAt(state, 0, 0, 'NORMAL');
  paintAt(state, 1, 0, 'STEEL');
  paintAt(state, 2, 0, 'BOMB');
  paintAt(state, 3, 0, 'PRISM');
  paintAt(state, 4, 0, 'CORE');
  state.mirror = 'HORIZONTAL';
  paintAt(state, 5, 1, 'NORMAL');
  state.mirror = 'NONE';
  return documentFromState(state, 'studio-test', '往返测试关卡', DEFAULT_MECHANICS);
}

describe('studio 导入 / 导出 / 挑战码', () => {
  test('导出 JSON → 导入 JSON：关卡完全等价', () => {
    const doc = makeDocument();
    const exported = exportDocumentJson(doc);
    assert.ok(exported.ok, exported.ok ? '' : exported.error);
    if (!exported.ok) return;

    const imported = importDocumentJson(exported.value);
    assert.ok(imported.ok, imported.ok ? '' : imported.error);
    if (!imported.ok) return;

    const back = imported.value;
    assert.equal(back.id, doc.id);
    assert.equal(back.name, doc.name);
    assert.equal(back.cols, doc.cols);
    assert.equal(back.rows, doc.rows);
    assert.deepEqual(back.mechanics, doc.mechanics);
    assert.equal(back.cells.length, doc.cells.length);
    assert.deepEqual(back.cells, doc.cells);
  });

  test('往返后再导出：JSON 字节级完全相同', () => {
    const doc = makeDocument();
    const first = exportDocumentJson(doc);
    assert.ok(first.ok);
    if (!first.ok) return;
    const imported = importDocumentJson(first.value);
    assert.ok(imported.ok);
    if (!imported.ok) return;
    const second = exportDocumentJson(imported.value);
    assert.ok(second.ok);
    if (!second.ok) return;
    assert.equal(second.value, first.value);
  });

  test('往返保真：逐格比对角色 / 血量 / 颜色 / 掉落标签', () => {
    const doc = makeDocument();
    const exported = exportDocumentJson(doc);
    assert.ok(exported.ok);
    if (!exported.ok) return;
    const imported = importDocumentJson(exported.value);
    assert.ok(imported.ok);
    if (!imported.ok) return;

    const original: BrickCell[] = doc.cells;
    const restored: BrickCell[] = imported.value.cells;
    for (let i = 0; i < original.length; i += 1) {
      assert.equal(restored[i]!.role, original[i]!.role, `第 ${i} 格角色不一致`);
      assert.equal(restored[i]!.hp, original[i]!.hp, `第 ${i} 格血量不一致`);
      assert.equal(restored[i]!.maxHp, original[i]!.maxHp, `第 ${i} 格最大血量不一致`);
      assert.equal(restored[i]!.colorIndex, original[i]!.colorIndex, `第 ${i} 格颜色不一致`);
      assert.equal(restored[i]!.dropTag, original[i]!.dropTag, `第 ${i} 格掉落标签不一致`);
    }
  });

  test('特殊砖（BOMB / PRISM / CORE）也能无损往返', () => {
    const state = createStudioState(COLS, ROWS);
    const tools: StudioTool[] = ['BOMB', 'PRISM', 'CORE'];
    tools.forEach((tool, index) => paintAt(state, index, 2, tool));
    const doc = documentFromState(state, 'studio-special', '特殊砖关卡');
    const exported = exportDocumentJson(doc);
    assert.ok(exported.ok);
    if (!exported.ok) return;
    const imported = importDocumentJson(exported.value);
    assert.ok(imported.ok);
    if (!imported.ok) return;
    assert.deepEqual(imported.value.cells, doc.cells);
  });

  test('导入非法 JSON：给出中文原因', () => {
    const result = importDocumentJson('{ 这不是 JSON');
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /解析失败/);
  });

  test('导入非对象 JSON：给出中文原因', () => {
    const result = importDocumentJson('[1,2,3]');
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /顶层必须是一个对象/);
  });

  test('导入字段缺失的关卡：给出中文原因并列出校验错误', () => {
    const result = importDocumentJson(JSON.stringify({ version: 1 }));
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /关卡校验失败/);
      assert.match(result.error, /id/);
    }
  });

  test('导入 RLE 残缺的关卡：拒绝并说明原因', () => {
    const doc = makeDocument();
    const exported = exportDocumentJson(doc);
    assert.ok(exported.ok);
    if (!exported.ok) return;
    const broken = JSON.parse(exported.value) as Record<string, unknown>;
    broken['rleGrid'] = 'R';
    const result = importDocumentJson(JSON.stringify(broken));
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /网格不完整|未知符号/);
  });

  test('生成挑战码并能被游戏侧解码器还原布局', () => {
    const doc = makeDocument();
    const result = challengeCodeFromDocument(doc);
    assert.ok(result.ok, result.ok ? '' : result.error);
    if (!result.ok) return;

    const payload = decodeChallengeCode(result.value);
    assert.ok(payload, '挑战码应能被解码');
    if (!payload) return;
    assert.equal(payload.kind, 'CUSTOM');
    assert.equal(payload.cols, doc.cols);
    assert.equal(payload.rows, doc.rows);
    assert.equal(payload.cells?.length, doc.cells.length);
    // 分享码只带布局：角色与血量必须一致，颜色由接收端按位置重排（格式限制）。
    for (let i = 0; i < doc.cells.length; i += 1) {
      assert.equal(payload.cells![i]!.role, doc.cells[i]!.role, `第 ${i} 格角色不一致`);
      assert.equal(payload.cells![i]!.hp, doc.cells[i]!.hp, `第 ${i} 格血量不一致`);
    }
  });

  test('网格超出分享码上限时给出中文原因', () => {
    const state = createStudioState(60, 50);
    const doc = documentFromState(state, 'too-big', '超大网格');
    const result = challengeCodeFromDocument(doc);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /挑战码生成失败/);
  });
});
