/**
 * Level Studio 关卡库纯逻辑单测（无 DOM、无宿主 API）。
 *
 * 覆盖：
 *   - 记录创建 / 解析 / 序列化的往返一致性；
 *   - 坏数据（脏记录）只跳过单条并给出中文原因，不整库报废；
 *   - 增删改查（保存覆盖、删除、重命名）与自动取名。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createLevelId,
  createLevelRecord,
  findLevelRecord,
  parseLevelLibrary,
  parseLevelRecord,
  removeLevelRecord,
  renameLevelRecord,
  serializeLevelLibrary,
  suggestLevelName,
  upsertLevelRecord,
  type StudioLevelRecord,
} from '../levelLibrary.js';
import { makeNormalCell, makeSteelCell } from '../../game/core/BrickGrid.js';

const COLS = 4;
const ROWS = 3;

/** 造一条包含普通砖与钢墙的记录。 */
function makeRecord(id: string, name: string, savedAt = 1000): StudioLevelRecord {
  const cells = [
    makeNormalCell(1, 0),
    makeNormalCell(2, 3),
    makeSteelCell(),
    makeNormalCell(3, 5),
    makeNormalCell(1, 6),
    makeSteelCell(),
    makeNormalCell(4, 7),
    makeNormalCell(1, 0),
    makeNormalCell(2, 1),
    makeNormalCell(1, 2),
    makeNormalCell(3, 3),
    makeSteelCell(),
  ];
  return createLevelRecord({ id, name, cols: COLS, rows: ROWS, cells, savedAt });
}

describe('studio 关卡库（纯逻辑）', () => {
  test('createLevelRecord 复制格子：外部改动不影响记录', () => {
    const source = [makeNormalCell(1, 0)];
    const record = createLevelRecord({
      id: 'a',
      name: '测试关卡',
      cols: 1,
      rows: 1,
      cells: source,
      savedAt: 5,
    });
    source[0]!.hp = 9;
    assert.equal(record.cells[0]!.hp, 1, '记录应持有自己的格子副本');
    assert.equal(record.name, '测试关卡');
    assert.equal(record.cols, 1);
    assert.equal(record.rows, 1);
  });

  test('parseLevelRecord 接受合法记录', () => {
    const record = makeRecord('a', '测试关卡');
    const parsed = parseLevelRecord(JSON.parse(JSON.stringify(record)));
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.equal(parsed.record.id, 'a');
    assert.equal(parsed.record.name, '测试关卡');
    assert.equal(parsed.record.cells.length, COLS * ROWS);
    assert.equal(parsed.record.cells[2]!.role, 'STEEL');
    assert.equal(parsed.record.cells[1]!.hp, 2);
  });

  test('parseLevelRecord 对脏数据给出中文原因', () => {
    const noId = parseLevelRecord({ name: '无 id', cols: 1, rows: 1, cells: [] });
    assert.equal(noId.ok, false);
    if (!noId.ok) assert.match(noId.error, /id/);

    const noName = parseLevelRecord({ id: 'x', cols: 1, rows: 1, cells: [] });
    assert.equal(noName.ok, false);
    if (!noName.ok) assert.match(noName.error, /名称/);

    const badSize = parseLevelRecord({ id: 'x', name: 'n', cols: 2, rows: 2, cells: [] });
    assert.equal(badSize.ok, false);
    if (!badSize.ok) assert.match(badSize.error, /格子数/);

    const badCell = parseLevelRecord({
      id: 'x',
      name: 'n',
      cols: 1,
      rows: 1,
      cells: [{ role: 'ALIEN', hp: 1, maxHp: 1, colorIndex: 0 }],
    });
    assert.equal(badCell.ok, false);
    if (!badCell.ok) assert.match(badCell.error, /非法/);
  });

  test('关卡库序列化 → 解析往返完全一致', () => {
    const records = [makeRecord('a', '第一关', 1000), makeRecord('b', '第二关', 2000)];
    const text = serializeLevelLibrary(records);
    const parsed = parseLevelLibrary(text);
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.records.length, 2);
    assert.deepEqual(parsed.records, records);
  });

  test('落盘用紧凑元组：体积远小于对象形态，且两种形态都能读回', () => {
    const record = makeRecord('a', '紧凑关卡');
    const compact = serializeLevelLibrary([record]);
    const objectForm = JSON.stringify({ version: 1, levels: [{ ...record }] });
    assert.ok(
      compact.length < objectForm.length / 3,
      `紧凑格式应显著更小：${compact.length} vs ${objectForm.length}`,
    );
    // 紧凑形态读回
    const parsed = parseLevelLibrary(compact);
    assert.deepEqual(parsed.errors, []);
    assert.deepEqual(parsed.records, [record]);
    // 对象形态（历史数据）也要能读
    const legacy = parseLevelLibrary(objectForm);
    assert.deepEqual(legacy.errors, []);
    assert.deepEqual(legacy.records, [record]);
  });

  test('坏记录只跳过单条，其余记录照常恢复', () => {
    const good = makeRecord('a', '好关卡');
    const text = JSON.stringify({
      version: 1,
      levels: [good, { id: 'bad', name: '坏关卡', cols: 2, rows: 2, cells: [] }],
    });
    const parsed = parseLevelLibrary(text);
    assert.equal(parsed.records.length, 1);
    assert.equal(parsed.records[0]!.id, 'a');
    assert.equal(parsed.errors.length, 1);
    assert.match(parsed.errors[0]!, /格子数/);
  });

  test('整段数据不可解析时给出中文原因', () => {
    const parsed = parseLevelLibrary('{ 不是 JSON');
    assert.deepEqual(parsed.records, []);
    assert.equal(parsed.errors.length, 1);
    assert.match(parsed.errors[0]!, /JSON/);

    const notObject = parseLevelLibrary('[1,2,3]');
    assert.equal(notObject.errors.length, 1);
    assert.match(notObject.errors[0]!, /顶层/);
  });

  test('upsert 覆盖同 ID 记录并把新记录排在最前', () => {
    const first = makeRecord('a', '第一关');
    const second = makeRecord('b', '第二关');
    let records = upsertLevelRecord(upsertLevelRecord([], first), second);
    assert.deepEqual(records.map((r) => r.id), ['b', 'a']);

    const renamed = { ...first, name: '改名后' };
    records = upsertLevelRecord(records, renamed);
    assert.equal(records.length, 2, '同 ID 应覆盖而不是新增');
    assert.equal(records[0]!.name, '改名后');
    assert.equal(findLevelRecord(records, 'a')!.name, '改名后');
  });

  test('removeLevelRecord 删除指定记录', () => {
    const records = [makeRecord('a', '第一关'), makeRecord('b', '第二关')];
    const after = removeLevelRecord(records, 'a');
    assert.equal(after.length, 1);
    assert.equal(after[0]!.id, 'b');
    assert.equal(findLevelRecord(after, 'a'), null);
  });

  test('renameLevelRecord 改名成功 / 空名被拒 / 目标不存在', () => {
    const records = [makeRecord('a', '第一关')];
    const ok = renameLevelRecord(records, 'a', '  新名字  ');
    assert.ok(ok.ok);
    if (ok.ok) assert.equal(ok.records[0]!.name, '新名字');

    const empty = renameLevelRecord(records, 'a', '   ');
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.match(empty.error, /不能为空/);

    const missing = renameLevelRecord(records, 'zzz', 'x');
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.match(missing.error, /不存在/);
  });

  test('suggestLevelName 自动取名且不与已有名字冲突', () => {
    assert.equal(suggestLevelName([]), '未命名关卡 1');
    const records = [makeRecord('a', '未命名关卡 1')];
    assert.equal(suggestLevelName(records), '未命名关卡 2');
  });

  test('createLevelId 同一毫秒内连存不撞号', () => {
    const first = createLevelId(1700000000000, 1);
    const second = createLevelId(1700000000000, 2);
    assert.notEqual(first, second);
    assert.equal(createLevelId(1700000000000, 1), first, '同样输入应得到同样 ID');
  });
});
