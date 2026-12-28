/**
 * The mute / block list for the signed-in person, over `BlocksApi`. Nothing here is persisted: the list is read when the app starts
 * (and forgotten on sign-out or account switch), so a different account on this device can never see the previous one's list.
 *
 *   • changes are OPTIMISTIC: the list changes at once, the request follows, and a failure puts back exactly what the server last
 *     confirmed (and tells the caller). Changes to one person run one after another, so quick taps can't arrive out of order;
 *   • a late answer that belongs to an account that has since signed out is thrown away (`epoch`);
 *   • `hidden` is the set of everyone on the list, whichever kind — the one thing the rest of the app asks ("do I show this person?").
 *     It changes identity only when the list does, so it is safe to select from React;
 *   • `settled` counts the moments the list and the server are known to agree again (a change was confirmed, or put back). Hiding
 *     someone shows at once, but what they bring back when taken off can only be read once the server has really let go of them —
 *     so whoever re-reads waits for `settled`, not for `hidden`.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { isUserId } from '@/features/nowplaying/api';
import { cleanText } from '@/features/nowplaying/track';
import type { BlocksApi } from './api';
import { BlocksError, LABEL_MAX, type RelationshipEntry, type RelationshipKind } from './types';

export type BlocksStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unavailable';

/** After a failed read, wait this long before a mounted menu asks again. */
const RETRY_MS = 30_000;

const NONE: ReadonlySet<string> = new Set();

export type BlocksState = {
  /** By account id. */
  entries: Record<string, RelationshipEntry>;
  /** Everyone on the list (muted or blocked). */
  hidden: ReadonlySet<string>;
  status: BlocksStatus;
  /** Bumped every time a change has been confirmed by the server (or refused and put back). See above. */
  settled: number;

  /** Read my list (once at a time). Never throws: the outcome is `status`. */
  load(): Promise<void>;
  /** `load()` unless it is loaded, loading, unavailable, or failed lately. For things that mount often. */
  ensure(): Promise<void>;
  /** Mute / block (or switch). Rejects, after putting the list back, when the server says no. */
  set(userId: string, kind: RelationshipKind, label?: string): Promise<void>;
  /** Unmute / unblock. Rejects, after putting the list back, when the server says no. */
  clear(userId: string): Promise<void>;
  /** Sign-in, sign-out or account switch: forget everything. */
  reset(): void;
};

export type BlocksStore = UseBoundStore<StoreApi<BlocksState>>;

const setOf = (entries: Record<string, RelationshipEntry>): ReadonlySet<string> => {
  const ids = Object.keys(entries);
  return ids.length === 0 ? NONE : new Set(ids);
};

export function createBlocksStore(getApi: () => BlocksApi | null, deps: { now?: () => number } = {}): BlocksStore {
  const now = deps.now ?? (() => Date.now());

  return create<BlocksState>((set, get) => {
    let epoch = 0;
    let loading: Promise<void> | null = null;
    let lastTry = 0;
    /** What the server last confirmed, by person (absent = not on the list). Rolling back means going back to this. */
    let confirmed = new Map<string, RelationshipEntry>();
    /** Changes to one person run one after another. */
    const chains = new Map<string, Promise<unknown>>();
    /** Bumped by every change to a person: a failure only rolls back if nobody changed them again since. */
    const versions = new Map<string, number>();
    /** People whose change was confirmed since the list was last asked for: that answer may predate it. */
    const settledSince = new Set<string>();

    const putEntries = (entries: Record<string, RelationshipEntry>, extra: Partial<BlocksState> = {}) => set({ entries, hidden: setOf(entries), ...extra });

    const show = (userId: string, entry: RelationshipEntry | undefined) => {
      const next = { ...get().entries };
      if (entry) next[userId] = entry;
      else delete next[userId];
      putEntries(next);
    };

    /** Run `task` after whatever is already running for this person. A failure of the previous one doesn't stop it. */
    const queue = (userId: string, task: () => Promise<void>): Promise<void> => {
      const run = (chains.get(userId) ?? Promise.resolve()).catch(() => {}).then(task);
      chains.set(userId, run);
      void run.then(
        () => chains.get(userId) === run && chains.delete(userId),
        () => chains.get(userId) === run && chains.delete(userId),
      );
      return run;
    };

    const change = async (userId: string, next: RelationshipEntry | undefined, send: (api: BlocksApi) => Promise<void>) => {
      const api = getApi();
      if (!api) throw new BlocksError('not_signed_in');
      if (!isUserId(userId) || userId === api.me) throw new BlocksError('invalid', 'That person can’t be muted or blocked.');
      const era = epoch;
      const version = (versions.get(userId) ?? 0) + 1;
      versions.set(userId, version);
      show(userId, next); // optimistic
      try {
        // (still waiting its turn when the account changed: it would land on the next account's list)
        await queue(userId, async () => (era === epoch ? send(api) : undefined));
        if (era !== epoch) return;
        if (next) confirmed.set(userId, next);
        else confirmed.delete(userId);
        settledSince.add(userId);
        set((s) => ({ settled: s.settled + 1 }));
      } catch (err) {
        // what the server last confirmed — unless the person was changed again meanwhile: that newer change decides the final state
        if (era === epoch && versions.get(userId) === version) {
          show(userId, confirmed.get(userId));
          set((s) => ({ settled: s.settled + 1 }));
        }
        throw err;
      } finally {
        if (era === epoch && versions.get(userId) === version) versions.delete(userId);
      }
    };

    return {
      entries: {},
      hidden: NONE,
      status: 'idle',
      settled: 0,

      load() {
        const api = getApi();
        if (!api) return Promise.resolve();
        if (loading) return loading;
        const era = epoch;
        lastTry = now();
        settledSince.clear();
        if (get().status !== 'ready') set({ status: 'loading' });
        const run = (async () => {
          try {
            const list = await api.list();
            if (era !== epoch) return;
            const fresh = new Map(list.map((e) => [e.userId, e]));
            for (const id of settledSince) {
              const known = confirmed.get(id);
              if (known) fresh.set(id, known);
              else fresh.delete(id);
            }
            confirmed = fresh;
            // a person being changed right now keeps what the person just did: the answer may predate it
            const next: Record<string, RelationshipEntry> = {};
            for (const [id, e] of fresh) next[id] = e;
            for (const id of versions.keys()) {
              const mine = get().entries[id];
              if (mine) next[id] = mine;
              else delete next[id];
            }
            putEntries(next, { status: 'ready' });
          } catch (err) {
            if (era !== epoch) return;
            set({ status: (err as { code?: string } | null)?.code === 'unavailable' ? 'unavailable' : 'error' });
          } finally {
            if (era === epoch) loading = null;
          }
        })();
        loading = run;
        return run;
      },

      ensure() {
        const { status } = get();
        if (!getApi() || loading || status === 'ready' || status === 'unavailable') return Promise.resolve();
        if (status === 'error' && now() - lastTry < RETRY_MS) return Promise.resolve();
        return get().load();
      },

      set(userId, kind, label) {
        const prev = get().entries[userId];
        const name = cleanText(label, LABEL_MAX) || prev?.label || '';
        return change(userId, { userId, kind, label: name, since: prev?.since ?? new Date(now()).toISOString() }, (api) => api.set(userId, kind, name));
      },

      clear(userId) {
        return change(userId, undefined, (api) => api.clear(userId));
      },

      reset() {
        epoch++;
        loading = null;
        lastTry = 0;
        confirmed = new Map();
        chains.clear();
        versions.clear();
        settledSince.clear();
        set({ entries: {}, hidden: NONE, status: 'idle', settled: 0 });
      },
    };
  });
}
