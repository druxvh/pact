/**
 * A tiny in-memory IndexedDB for tests (happy-dom has none): just what `lib/assets.ts` uses: databases with one out-of-line-key object
 * store, `put` / `get` / `getKey` / `delete` / `clear`, transactions that settle after their requests, and a way to make a commit fail
 * the way a full disk does (the request "succeeds", the transaction then aborts with QuotaExceededError).
 *
 * Only the database names in `allowed` open; any other `indexedDB.open` throws, which is what those modules already meet in a test with no
 * IndexedDB at all (and every caller of theirs catches it).
 */
type Store = Map<IDBValidKey, unknown>;

export type MemoryIdb = {
  /** database name → store name → key → value */
  dbs: Map<string, Map<string, Store>>;
  /** When set, the next committing (readwrite) transaction aborts with this error instead of storing anything. */
  failNextCommit: (error: DOMException) => void;
  /** Take it out again (call in afterEach). */
  uninstall: () => void;
};

type Cb = ((ev?: unknown) => void) | null;
type Req = { result: unknown; error: unknown; onsuccess: Cb; onerror: Cb };

export function installMemoryIdb(allowed: readonly string[] = ['pact-assets']): MemoryIdb {
  const dbs: MemoryIdb['dbs'] = new Map();
  let failure: DOMException | null = null;

  const fake = {
    open(name: string) {
      if (!allowed.includes(name)) throw new Error('IndexedDB unavailable');
      const req: Req & { onupgradeneeded: Cb } = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(() => {
        let stores = dbs.get(name);
        const fresh = !stores;
        if (!stores) {
          stores = new Map();
          dbs.set(name, stores);
        }
        const db = {
          createObjectStore(store: string) {
            stores.set(store, new Map());
          },
          transaction(store: string, mode: IDBTransactionMode) {
            const data = stores.get(store) as Store;
            const ops: Array<() => void> = [];
            const staged: Array<() => void> = [];
            const tx = { error: null as unknown, oncomplete: null as Cb, onerror: null as Cb, onabort: null as Cb, objectStore: () => api };
            const request = (run: (r: Req) => void): Req => {
              const r: Req = { result: undefined, error: null, onsuccess: null, onerror: null };
              ops.push(() => {
                run(r);
                r.onsuccess?.();
              });
              return r;
            };
            const api = {
              put: (value: unknown, key: IDBValidKey) =>
                request((r) => {
                  r.result = key;
                  staged.push(() => data.set(key, value));
                }),
              delete: (key: IDBValidKey) =>
                request(() => {
                  staged.push(() => data.delete(key));
                }),
              clear: () =>
                request(() => {
                  staged.push(() => data.clear());
                }),
              get: (key: IDBValidKey) =>
                request((r) => {
                  r.result = data.get(key);
                }),
              getKey: (key: IDBValidKey) =>
                request((r) => {
                  r.result = data.has(key) ? key : undefined;
                }),
            };
            setTimeout(() => {
              for (const op of ops) op();
              if (mode === 'readwrite' && failure) {
                tx.error = failure;
                failure = null;
                tx.onabort?.();
                return;
              }
              for (const w of staged) w();
              tx.oncomplete?.();
            }, 0);
            return tx;
          },
          close() {},
        };
        req.result = db;
        if (fresh) req.onupgradeneeded?.();
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };

  const g = globalThis as { indexedDB?: unknown };
  const previous = g.indexedDB;
  g.indexedDB = fake;
  return {
    dbs,
    failNextCommit: (error) => {
      failure = error;
    },
    uninstall: () => {
      if (previous === undefined) delete g.indexedDB;
      else g.indexedDB = previous;
    },
  };
}

/** The contents of the `pact-assets` blob store, by id. */
export const assetIds = (idb: MemoryIdb): string[] => [...(idb.dbs.get('pact-assets')?.get('blobs')?.keys() ?? [])].map(String).sort();
