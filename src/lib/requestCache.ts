/**
 * A tiny in-memory request cache for calls that cost the server something (Edge Function invocations):
 *   • the same key asked while a request for it is in flight shares that one request;
 *   • a success is remembered for `ttlMs` (a failure never is — the next ask tries again);
 *   • at most `MAX_ENTRIES` answers are kept, oldest first out.
 * Nothing is persisted: it lives and dies with the page.
 */
type Entry = { at: number; value: unknown };

const MAX_ENTRIES = 100;
const done = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const hit = done.get(key);
  if (hit && now() - hit.at < ttlMs) return Promise.resolve(hit.value as T);
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = load()
    .then((value) => {
      done.delete(key);
      done.set(key, { at: now(), value });
      while (done.size > MAX_ENTRIES) {
        const oldest = done.keys().next().value;
        if (oldest === undefined) break;
        done.delete(oldest);
      }
      return value;
    })
    .finally(() => {
      if (inflight.get(key) === p) inflight.delete(key);
    });
  inflight.set(key, p);
  return p;
}

/** Forget everything (sign-out, tests). */
export function clearRequestCache(): void {
  done.clear();
  inflight.clear();
}
