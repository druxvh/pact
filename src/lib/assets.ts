/** A tiny IndexedDB blob store for user-chosen assets that are too big for localStorage (the wallpaper picture, the wallpaper video and its poster). */
const DB = 'pact-assets';
const STORE = 'blobs';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Runs one request inside its own transaction and settles when the transaction has COMMITTED, not when the request succeeded. That
 * matters for a write: a full disk (QuotaExceededError) is reported when the commit fails, after `put` has already "succeeded", so
 * resolving on the request would tell a person a 40 MB video was saved when it was not.
 */
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result: T;
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => {
        result = req.result;
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? req.error);
      tx.onabort = () => reject(tx.error ?? new DOMException('The transaction was aborted.', 'AbortError'));
    });
  } finally {
    db.close();
  }
}

/** Several writes and deletes in ONE transaction: either all of them are stored or none is (a video and its poster must never part). */
async function writeAll(puts: ReadonlyArray<readonly [string, Blob]>, deletes: readonly string[]): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const [id, blob] of puts) store.put(blob, id);
      for (const id of deletes) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new DOMException('The transaction was aborted.', 'AbortError'));
    });
  } finally {
    db.close();
  }
}

export const putAsset = (id: string, blob: Blob) => run('readwrite', (s) => s.put(blob, id)).then(() => undefined);
/** Store several assets together; if any of them can't be stored (disk full) none is. */
export const putAssets = (entries: ReadonlyArray<readonly [string, Blob]>) => writeAll(entries, []);
export const getAsset = (id: string) => run<Blob | undefined>('readonly', (s) => s.get(id));
/** Is there an asset under this id? Asks for the key only, so a 40 MB video is not read just to find out. */
export const hasAsset = (id: string) => run<IDBValidKey | undefined>('readonly', (s) => s.getKey(id)).then((key) => key !== undefined);
export const deleteAsset = (id: string) => run('readwrite', (s) => s.delete(id)).then(() => undefined);
export const deleteAssets = (ids: readonly string[]) => writeAll([], ids);
/** Pictures that belong to widgets on the custom Home (features/home/canvas/data.ts). They are the person's; the wallpaper, the other thing in here, is the browser's. */
export const WIDGET_ASSETS = 'widget-';
export const clearWidgetAssets = () => run('readwrite', (s) => s.delete(IDBKeyRange.bound(WIDGET_ASSETS, `${WIDGET_ASSETS}\uffff`))).then(() => undefined);
export const clearAssets = () => run('readwrite', (s) => s.clear()).then(() => undefined);

/** Did a write fail because the browser has no room left? (The name differs a little between browsers; Safari and old Chrome use code 22.) */
export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown };
  return e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22;
}
