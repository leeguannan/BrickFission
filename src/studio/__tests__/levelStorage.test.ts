/**
 * Level Studio 关卡库存储层单测（用注入的后端替身，不碰真实 localStorage）。
 *
 * 覆盖：
 *   - localStorage 不可用（隐私模式 / 测试环境）时优雅降级为"仅本次会话"，**不抛异常**；
 *   - 写入失败（配额满 / 权限被拒）时保留内存副本并回报中文原因；
 *   - 存取一致性：保存 → 列表 → 载入 → 内容完全一致。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  LEVEL_LIBRARY_STORAGE_KEY,
  LevelLibraryStore,
  createBackendFrom,
  createMemoryBackend,
  resolveStorageBackend,
  type StorageLike,
} from '../levelStorage.js';
import { createLevelRecord } from '../levelLibrary.js';
import { makeNormalCell, makeSteelCell } from '../../game/core/BrickGrid.js';

/** 假 localStorage（内存 Map）。 */
function createFakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) as string) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

/** 一写就抛的存储（模拟隐私模式 / 配额异常）。 */
function createBrokenStorage(): StorageLike {
  return {
    getItem(): string | null {
      throw new Error('storage disabled');
    },
    setItem(): void {
      throw new Error('quota exceeded');
    },
    removeItem(): void {
      throw new Error('storage disabled');
    },
  };
}

/** 造一条记录。 */
function makeRecord(id: string, name: string) {
  return createLevelRecord({
    id,
    name,
    cols: 2,
    rows: 2,
    cells: [makeNormalCell(1, 0), makeSteelCell(), makeNormalCell(2, 3), makeNormalCell(1, 6)],
    savedAt: 123,
  });
}

describe('studio 关卡库存储层', () => {
  test('无存储可用时降级为内存后端（仅本次会话），且不抛异常', () => {
    const backend = createBackendFrom(null);
    assert.equal(backend.persistent, false);
    backend.setItem('k', 'v');
    assert.equal(backend.getItem('k'), 'v');
  });

  test('存储一写就抛异常时自动降级为内存后端', () => {
    const backend = createBackendFrom(createBrokenStorage());
    assert.equal(backend.persistent, false, '探测失败应降级');
    assert.doesNotThrow(() => backend.setItem('k', 'v'));
    assert.equal(backend.getItem('k'), 'v');
  });

  test('可用存储 → 持久化后端，数据真的落到存储里', () => {
    const fake = createFakeStorage();
    const backend = createBackendFrom(fake);
    assert.equal(backend.persistent, true);
    backend.setItem('k', 'v');
    assert.equal(fake.map.get('k'), 'v');
    backend.removeItem('k');
    assert.equal(fake.map.has('k'), false);
  });

  test('resolveStorageBackend 在任何环境下都返回可用后端', () => {
    const backend = resolveStorageBackend();
    assert.equal(typeof backend.persistent, 'boolean');
    assert.doesNotThrow(() => backend.setItem('__probe__', '1'));
    assert.doesNotThrow(() => backend.removeItem('__probe__'));
  });

  test('保存 → 列表 → 载入：内容完全一致', () => {
    const store = new LevelLibraryStore(createMemoryBackend());
    const record = makeRecord('a', '第一关');
    const saved = store.save(record);
    assert.equal(saved.ok, true);
    assert.equal(saved.persisted, false, '内存后端不算落盘');

    const list = store.list();
    assert.equal(list.length, 1);
    assert.equal(list[0]!.name, '第一关');
    assert.deepEqual(list[0]!.cells, record.cells);

    const loaded = store.load('a');
    assert.ok(loaded);
    assert.deepEqual(loaded!.cells, record.cells);
  });

  test('列表返回的是副本：外部改动不会污染库内数据', () => {
    const store = new LevelLibraryStore(createMemoryBackend());
    store.save(makeRecord('a', '第一关'));
    const list = store.list();
    list[0]!.cells[0]!.hp = 99;
    list[0]!.name = '被改了';
    const again = store.list();
    assert.equal(again[0]!.name, '第一关');
    assert.notEqual(again[0]!.cells[0]!.hp, 99);
  });

  test('删除与重命名', () => {
    const store = new LevelLibraryStore(createMemoryBackend());
    store.save(makeRecord('a', '第一关'));
    store.save(makeRecord('b', '第二关'));

    const renamed = store.rename('a', '改名后');
    assert.equal(renamed.ok, true);
    assert.equal(store.list().find((r) => r.id === 'a')!.name, '改名后');

    const bad = store.rename('missing', 'x');
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.error, /不存在/);

    store.remove('a');
    assert.equal(store.list().length, 1);
    assert.equal(store.list()[0]!.id, 'b');
  });

  test('落盘失败时保留内存副本并回报中文原因，不抛异常', () => {
    // 探测可用、写入失败的存储：模拟"能读但写超配额"。
    const flaky: StorageLike = {
      getItem: (_key: string) => null,
      setItem: (key: string) => {
        if (key === '__bf_studio_probe__') return;
        throw new Error('quota exceeded');
      },
      removeItem: () => undefined,
    };
    const store = new LevelLibraryStore(createBackendFrom(flaky));
    const result = store.save(makeRecord('a', '第一关'));
    assert.equal(result.ok, true, '关卡仍应进入会话内的关卡库');
    assert.equal(result.persisted, false);
    assert.match(result.error ?? '', /本地存储/);
    assert.equal(store.list().length, 1);
  });

  test('同一后端重建 store 仍能读回已保存关卡（模拟刷新页面）', () => {
    const fake = createFakeStorage();
    const store = new LevelLibraryStore(createBackendFrom(fake));
    store.save(makeRecord('a', '第一关'));

    const reopened = new LevelLibraryStore(createBackendFrom(fake));
    assert.equal(reopened.list().length, 1);
    assert.equal(reopened.list()[0]!.name, '第一关');
    assert.ok(fake.map.has(LEVEL_LIBRARY_STORAGE_KEY));
  });

  test('库内存着脏数据时只跳过坏记录并保留提示', () => {
    const fake = createFakeStorage();
    fake.map.set(
      LEVEL_LIBRARY_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        levels: [makeRecord('a', '好关卡'), { id: 'x', name: '', cols: 1, rows: 1, cells: [] }],
      }),
    );
    const store = new LevelLibraryStore(createBackendFrom(fake));
    assert.equal(store.list().length, 1);
    assert.equal(store.list()[0]!.id, 'a');
    assert.equal(store.loadWarnings.length, 1);
  });
});
