/**
 * Level Studio 关卡库存储层（唯一接触 localStorage 的地方）。
 *
 * 设计要点：
 *   1. **优雅降级**：隐私模式 / 禁用 Cookie / Node 测试环境里 localStorage 可能
 *      不存在或一写就抛异常，此时降级为"内存后端"——关卡仅本次会话有效，
 *      但**绝不抛异常打断编辑器**。
 *   2. **可注入**：后端通过构造函数传入，单测可以用假实现验证读写与降级路径，
 *      不用在 node 里造 DOM。
 *   3. **写失败不丢数据**：浏览器配额写满时保留内存副本并回报错误，
 *      用户至少还能在当前会话里继续用这条关卡。
 */
import {
  parseLevelLibrary,
  removeLevelRecord,
  renameLevelRecord,
  serializeLevelLibrary,
  upsertLevelRecord,
  type StudioLevelRecord,
} from './levelLibrary.js';

/** localStorage 中的关卡库键（带版本号，便于将来做数据迁移）。 */
export const LEVEL_LIBRARY_STORAGE_KEY = 'brick-fission.studio.level-library.v1';

/** 存储后端所需的最小接口（localStorage 与内存实现都满足）。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 存储后端。 */
export interface StorageBackend {
  /** 是否跨会话持久化（false 表示仅本次会话有效）。 */
  readonly persistent: boolean;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 内存后端：进程内 Map，刷新页面即丢失（localStorage 不可用时的降级路径）。 */
export function createMemoryBackend(): StorageBackend {
  const map = new Map<string, string>();
  return {
    persistent: false,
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

/**
 * 由外部存储实现构造后端。
 *
 * 会先做一次写删探测：某些浏览器在同源策略下访问 localStorage 直接抛异常，
 * 探测失败就退化为内存后端，避免每次读写都炸。
 */
export function createBackendFrom(storage: StorageLike | null | undefined): StorageBackend {
  if (!storage) return createMemoryBackend();
  const probeKey = '__bf_studio_probe__';
  try {
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
  } catch {
    return createMemoryBackend();
  }
  return {
    persistent: true,
    getItem(key: string): string | null {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      storage.setItem(key, value);
    },
    removeItem(key: string): void {
      storage.removeItem(key);
    },
  };
}

/**
 * 解析当前运行环境可用的存储后端。
 *
 * 读取全局 localStorage 时用 try/catch 包住：部分浏览器在禁用存储时
 * 连读取属性都会抛 SecurityError。
 */
export function resolveStorageBackend(): StorageBackend {
  try {
    const scope = globalThis as { localStorage?: StorageLike };
    return createBackendFrom(scope.localStorage ?? null);
  } catch {
    return createMemoryBackend();
  }
}

/** 关卡库写入结果。 */
export interface LibraryWriteResult {
  /** 关卡是否已进入关卡库（内存层面）。 */
  ok: boolean;
  /** 是否已落盘到浏览器本地存储（false = 仅本次会话有效）。 */
  persisted: boolean;
  /** 未落盘时的原因（中文，直接可展示）。 */
  error?: string;
}

/** 重命名结果（改名成功但未落盘时仍返回 ok=true，用 message 说明降级）。 */
export type LibraryRenameResult =
  | { ok: true; records: StudioLevelRecord[]; message?: string }
  | { ok: false; error: string };

/**
 * 关卡库：内存镜像 + 后端持久化。
 *
 * 内存镜像是主真源（读写都快），每次变更后同步写回后端；
 * 后端写失败只在内存里保留，并回报错误——用户不会丢设计成果。
 */
export class LevelLibraryStore {  private readonly backend: StorageBackend;
  private records: StudioLevelRecord[] = [];
  /** 读取时发现的历史脏数据说明（用于界面提示）。 */
  loadWarnings: string[] = [];

  constructor(backend: StorageBackend) {
    this.backend = backend;
    this.reload();
  }

  /** 是否跨会话持久化（界面据此提示"仅本次会话有效"）。 */
  get persistent(): boolean {
    return this.backend.persistent;
  }

  /** 从后端重新载入（会覆盖内存镜像）。 */
  reload(): void {
    let text: string | null = null;
    try {
      text = this.backend.getItem(LEVEL_LIBRARY_STORAGE_KEY);
    } catch {
      text = null;
    }
    const parsed = parseLevelLibrary(text ?? '');
    this.records = parsed.records;
    this.loadWarnings = parsed.errors;
  }

  /** 列出全部关卡（最近保存的在前）。 */
  list(): StudioLevelRecord[] {
    return this.records.map((record) => ({ ...record, cells: record.cells.map((cell) => ({ ...cell })) }));
  }

  /** 按 ID 取一条关卡。 */
  load(id: string): StudioLevelRecord | null {
    const found = this.records.find((record) => record.id === id);
    return found ? { ...found, cells: found.cells.map((cell) => ({ ...cell })) } : null;
  }

  /** 保存（新增或覆盖同 ID 的记录）。 */
  save(record: StudioLevelRecord): LibraryWriteResult {
    this.records = upsertLevelRecord(this.records, record);
    return this.persist();
  }

  /** 删除一条关卡。 */
  remove(id: string): LibraryWriteResult {
    this.records = removeLevelRecord(this.records, id);
    return this.persist();
  }

  /** 重命名一条关卡（改名成功但未落盘时仍返回 ok=true，并用 message 说明降级）。 */
  rename(id: string, name: string): LibraryRenameResult {
    const result = renameLevelRecord(this.records, id, name);
    if (!result.ok) return result;
    this.records = result.records;
    const written = this.persist();
    if (!written.ok) {
      return { ok: true, records: this.records, message: written.error };
    }
    return { ok: true, records: this.records };
  }

  /** 把内存镜像写回后端。 */
  private persist(): LibraryWriteResult {
    try {
      this.backend.setItem(LEVEL_LIBRARY_STORAGE_KEY, serializeLevelLibrary(this.records));
      // 内存后端写得进去也不算数：只有真正持久的后端才算落盘。
      return { ok: true, persisted: this.backend.persistent };
    } catch (cause) {
      return {
        ok: true,
        persisted: false,
        error: `写入浏览器本地存储失败：${(cause as Error).message}（关卡仅在本次会话内有效）`,
      };
    }
  }
}
