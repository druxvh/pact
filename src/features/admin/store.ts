/**
 * Does this account have the owner's dashboard? One yes/no from `is_admin()`, remembered per account in this browser — a "yes" for a
 * day, a "no" for an hour (so an ordinary user never costs the server a request on every new tab, and a new admin sees the menu item
 * within the hour — and straight away by opening `#/admin`, which asks again before it turns anyone away). It only decides whether the
 * profile menu and the search box OFFER the dashboard: the database checks again on every call and answers `not_admin` to anyone else,
 * so a stale or edited cache can show a menu item that then shows nothing — never data.
 */
import { create } from 'zustand';
import { useAuthStore } from '@/store/useAuthStore';
import { getAdminApi } from './api';

export const ADMIN_CACHE_KEY = 'pact-admin';
export const ADMIN_CACHE_MS = 24 * 3_600_000;
export const ADMIN_NO_CACHE_MS = 3_600_000;

export type AdminStatus = 'unknown' | 'checking' | 'yes' | 'no';

type AdminState = {
  status: AdminStatus;
  /** The last attempt to ask the server got no answer (no connection): the page says so instead of loading for ever. */
  failed: boolean;
  /** The current answer came from the server during this page load — not from what this browser remembered from before. */
  fresh: boolean;
  /** Ask (unless this account's answer is remembered and recent; `force` always asks). */
  check: (force?: boolean) => Promise<void>;
  /** The server has just refused a data call: whatever was remembered is out of date, and the answer is now "no". */
  deny: () => void;
  /** Forget everything (sign-out, another account). */
  reset: () => void;
};

type Cached = { uid: string; admin: boolean; at: number };

function readCache(uid: string, now: number): boolean | null {
  try {
    const v = JSON.parse(localStorage.getItem(ADMIN_CACHE_KEY) ?? 'null') as Partial<Cached> | null;
    if (
      v &&
      v.uid === uid &&
      typeof v.admin === 'boolean' &&
      typeof v.at === 'number' &&
      now - v.at < (v.admin ? ADMIN_CACHE_MS : ADMIN_NO_CACHE_MS) &&
      v.at <= now + 60_000
    )
      return v.admin;
  } catch {
    /* unreadable: ask */
  }
  return null;
}
function writeCache(uid: string, admin: boolean, now: number) {
  try {
    localStorage.setItem(ADMIN_CACHE_KEY, JSON.stringify({ uid, admin, at: now } satisfies Cached));
  } catch {
    /* storage unavailable: asked again next time */
  }
}

export const useAdminStore = create<AdminState>()((set, get) => ({
  status: 'unknown',
  failed: false,
  fresh: false,

  async check(force = false) {
    const auth = useAuthStore.getState();
    const uid = auth.status === 'signedIn' ? (auth.user?.id ?? null) : null;
    if (!uid) {
      set({ status: 'no', failed: false, fresh: true });
      return;
    }
    if (get().status === 'checking') return;
    if (!force) {
      const cached = readCache(uid, Date.now());
      if (cached !== null) {
        set({ status: cached ? 'yes' : 'no', failed: false, fresh: false });
        return;
      }
    }
    const before = get().status;
    set({ status: 'checking', failed: false });
    try {
      const admin = await (await getAdminApi()).isAdmin();
      // the account may have changed while the answer was on its way
      if (useAuthStore.getState().user?.id !== uid) return;
      writeCache(uid, admin, Date.now());
      set({ status: admin ? 'yes' : 'no', failed: false, fresh: true });
    } catch {
      // no connection: no new answer. Whatever was known stays (the menu stays as it is) and the next page load asks again.
      if (useAuthStore.getState().user?.id === uid) set({ status: before, failed: true });
    }
  },

  deny() {
    const auth = useAuthStore.getState();
    const uid = auth.status === 'signedIn' ? (auth.user?.id ?? null) : null;
    if (uid) writeCache(uid, false, Date.now());
    set({ status: 'no', failed: false, fresh: true });
  },

  reset() {
    try {
      localStorage.removeItem(ADMIN_CACHE_KEY);
    } catch {
      /* nothing to remove */
    }
    set({ status: 'unknown', failed: false, fresh: false });
  },
}));

export const selectIsAdmin = (s: AdminState): boolean => s.status === 'yes';

/** Ask once an account is signed in; forget when it signs out or another one signs in. Starts by itself when this module is loaded. */
let unwatch: (() => void) | null = null;
export function watchAdminStatus(): void {
  if (unwatch || typeof window === 'undefined') return;
  let current: string | null = null;
  const sync = (status: string, uid: string | null) => {
    const id = status === 'signedIn' ? uid : null;
    if (id === current) return;
    // (also when one account follows another directly: its answer, or a check still under way, says nothing about the next one)
    if (current !== null || !id) useAdminStore.getState().reset();
    current = id;
    if (id) void useAdminStore.getState().check();
  };
  const off = useAuthStore.subscribe((s) => sync(s.status, s.user?.id ?? null));
  unwatch = off;
  const s = useAuthStore.getState();
  sync(s.status, s.user?.id ?? null);
}

/** Stop following the sign-in (tests drive `check()` themselves). */
export function stopWatchingAdminStatus(): void {
  unwatch?.();
  unwatch = null;
}

watchAdminStatus();
