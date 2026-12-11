// Where orders, messages and uploaded files are kept: Workers KV on the live
// site (the STORE binding in wrangler.jsonc, free), and an in-memory store during
// local dev and tests. src/worker.ts hands the binding over on every request and
// on the morning run.

export type StoredFile = { data: ArrayBuffer; type: string; filename: string };
/** What listFiles knows about a file without reading it. */
export type FileInfo = { key: string; size: number; at: number };

export interface Store {
  getJSON<T>(key: string): Promise<T | null>;
  setJSON(key: string, value: unknown): Promise<void>;
  listKeys(prefix: string): Promise<string[]>;
  getFile(key: string): Promise<StoredFile | null>;
  /** `ttl` (seconds) makes the file delete itself after that long. */
  setFile(key: string, file: StoredFile, opts?: { ttl?: number }): Promise<void>;
  /** Files under a prefix with their size and when they were saved, oldest first. */
  listFiles(prefix: string): Promise<FileInfo[]>;
  deleteFile(key: string): Promise<void>;
}

const byAge = (a: FileInfo, b: FileInfo) => a.at - b.at || (a.key < b.key ? -1 : 1);

export function memoryStore(): Store {
  const json = new Map<string, string>();
  const files = new Map<string, StoredFile & { at: number; expires?: number }>();
  const live = (key: string) => {
    const f = files.get(key);
    if (f?.expires !== undefined && f.expires <= Date.now()) {
      files.delete(key);
      return undefined;
    }
    return f;
  };
  return {
    async getJSON<T>(key: string) {
      const v = json.get(key);
      return v === undefined ? null : (JSON.parse(v) as T);
    },
    async setJSON(key, value) {
      json.set(key, JSON.stringify(value));
    },
    async listKeys(prefix) {
      return [...json.keys(), ...[...files.keys()].filter((k) => live(k))].filter((k) => k.startsWith(prefix));
    },
    async getFile(key) {
      const f = live(key);
      return f ? { data: f.data, type: f.type, filename: f.filename } : null;
    },
    async setFile(key, file, opts) {
      files.set(key, { ...file, at: Date.now(), expires: opts?.ttl ? Date.now() + opts.ttl * 1000 : undefined });
    },
    async listFiles(prefix) {
      return [...files.keys()]
        .filter((k) => k.startsWith(prefix) && live(k))
        .map((k) => ({ key: k, size: files.get(k)!.data.byteLength, at: files.get(k)!.at }))
        .sort(byAge);
    },
    async deleteFile(key) {
      files.delete(key);
    },
  };
}

/** The bits of a Workers KV namespace this store uses. */
export interface KVNamespace {
  get(key: string, type: "text"): Promise<string | null>;
  getWithMetadata<M>(key: string, type: "arrayBuffer"): Promise<{ value: ArrayBuffer | null; metadata: M | null }>;
  put(key: string, value: string | ArrayBuffer, options?: { metadata?: unknown; expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string; cursor?: string }): Promise<{ keys: { name: string; metadata?: unknown }[]; list_complete: boolean; cursor?: string }>;
}

export function kvStore(kv: KVNamespace): Store {
  return {
    async getJSON<T>(key: string) {
      const v = await kv.get(key, "text");
      return v === null ? null : (JSON.parse(v) as T);
    },
    async setJSON(key, value) {
      await kv.put(key, JSON.stringify(value));
    },
    async listKeys(prefix) {
      const keys: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await kv.list({ prefix, cursor });
        keys.push(...page.keys.map((k) => k.name));
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      return keys;
    },
    async getFile(key) {
      const r = await kv.getWithMetadata<{ type?: string; filename?: string }>(key, "arrayBuffer");
      if (!r.value) return null;
      const m = r.metadata ?? {};
      return { data: r.value, type: m.type || "application/octet-stream", filename: m.filename || "file" };
    },
    async setFile(key, file, opts) {
      // KV metadata is capped at 1 KB, so long names are cut. KV needs a TTL of at least 60 seconds.
      await kv.put(key, file.data, {
        metadata: { type: file.type.slice(0, 100), filename: file.filename.slice(0, 120), size: file.data.byteLength, at: Date.now() },
        ...(opts?.ttl ? { expirationTtl: Math.max(60, Math.round(opts.ttl)) } : {}),
      });
    },
    async listFiles(prefix) {
      const out: FileInfo[] = [];
      let cursor: string | undefined;
      do {
        const page = await kv.list({ prefix, cursor });
        for (const k of page.keys) {
          const m = (k.metadata ?? {}) as { size?: number; at?: number };
          out.push({ key: k.name, size: m.size ?? 0, at: m.at ?? 0 });
        }
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      return out.sort(byAge);
    },
    async deleteFile(key) {
      await kv.delete(key);
    },
  };
}

let binding: KVNamespace | undefined;

/** Called by src/worker.ts with the Worker's STORE binding. */
export function useBinding(kv: KVNamespace | undefined) {
  if (kv && kv !== binding) {
    binding = kv;
    current = kvStore(kv);
  }
}

let current: Store | null = null;

/** The store for this environment. Falls back to memory when there is no KV binding (local dev). */
export function store(): Store {
  if (current) return current;
  console.warn("Store: no KV binding, keeping data in memory (local dev only)");
  current = memoryStore();
  return current;
}

/** For tests. */
export function useStore(s: Store) {
  current = s;
}
