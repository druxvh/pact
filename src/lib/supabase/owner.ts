/**
 * Whose data is on this device?
 *
 * Until now everything lived locally, so the first account to sign in simply *claims* it (and it syncs up). If a
 * *different* account signs in later, the leftovers belong to someone else — they must never be uploaded into, or
 * shown to, the new account. So we remember the owner and wipe the previous person's local data when it changes.
 *
 * The subtle part is several tabs. Each tab's stores hold whatever was on disk when *that tab* loaded. If tab B signs
 * in as a different account, it wipes the disk and claims it — but tab A is still holding the previous account's data
 * in memory, and its sign-in event arrives *after* the claim, so "the owner is already the new account" looks fine.
 * Tab A would then happily upload (or write back) the old account's notes under the new one. So every tab remembers
 * which account its own memory belongs to (`tabOwner`), compares against *that* — not just against the disk — and,
 * when the account changes underneath it, freezes persistence and reloads instead of carrying on.
 */
import { clearCaptures } from '@/features/camera/gallery';
import { clearBlobs } from '@/features/chat/idb';
import { clearWidgetAssets } from '@/lib/assets';
import { clearSnapshots, idbSnapshotDb } from '@/lib/backup/db';
import { freezePersistence, listenForDeviceWipe } from '@/lib/persist';
import { AUTH_STORAGE_KEY } from '@/lib/supabase/client';
import { parseStoredSession, storedSessionUserId } from '@/lib/supabase/stored';

export const OWNER_KEY = 'pact-local-owner';

/**
 * Per-person data kept on this device. (Shortcuts, appearance and the theme are preferences of the *browser*, not the account.)
 * Deliberately NOT here: 'pact-flags' (the owner's remote feature switches — server configuration, the same for everyone) and 'pact-api-missing'.
 */
const PERSONAL_KEYS = [
  'pact-user',
  'pact-notes',
  'pact-kanban',
  'pact-timer',
  'pact-chat',
  'pact-home-layout',
  'pact-home-canvas',
  'pact-widget-data', // habits, moods, lists, sticky notes
  'pact-widget-keys', // API keys the previous account attached
  'pact-widget-cache', // answers fetched for their places, coins, repositories
  'pact-main-focus',
  'pact-discover',
  'pact-discover-cache',
  'pact-capture',
  'pact-commands',
  'pact-camera',
  'pact-nowplaying', // who may see my track is the previous account's setting; detecting needs a fresh opt-in
  'pact-activity-seen', // what the previous account had looked at in Activity: the next one starts with everything new
  'pact-notifications', // bell entries quote the previous account's private replies, comments and community mentions
  'pact-sync-notes',
  'pact-party', // recent VibeParty rooms: room codes are bearer passwords the next account must not be offered
  'pact-community-last', // the previous account's last-opened community
  'pact-community-prefs', // the previous account's muted communities
] as const;

export function localOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

function setOwner(userId: string) {
  try {
    localStorage.setItem(OWNER_KEY, userId);
  } catch {
    /* ignore */
  }
}

// ── which account does *this tab's memory* belong to ─────────────────────────

/** `undefined` until `bindTab()`: then the owner on disk when this tab started (null = nobody had claimed it yet). */
let loadedFor: string | null | undefined;

/** Call once at startup, before any sign-in is processed: the stores have just hydrated from disk. */
export function bindTab(): string | null {
  loadedFor = localOwner();
  return loadedFor;
}

export const tabOwner = (): string | null => (loadedFor === undefined ? localOwner() : loadedFor);

/** Test helper. */
export function resetTabBinding(): void {
  loadedFor = undefined;
}

/**
 * Is `userId` the signed-in account (per the session on disk) *and* the owner of this device's data, right now?
 * Cheap and synchronous — the sync engine calls it before every request and merge.
 */
export function isAccountCurrent(userId: string): boolean {
  return localOwner() === userId && storedSessionUserId() === userId;
}

// ── wiping ───────────────────────────────────────────────────────────────────

/** Remove one person's data from this device — including their automatic backups. */
export async function wipePersonalData(): Promise<void> {
  try {
    for (const k of PERSONAL_KEYS) localStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
  await Promise.all([clearBlobs().catch(() => {}), clearSnapshots().catch(() => {}), clearCaptures(), clearWidgetAssets().catch(() => {})]);
}

/**
 * What this device holds that is NOT in anyone's account: notes sync, so a wipe loses nothing of them, but tasks, focus history, chats, what
 * widgets hold (habits, lists, sticky notes), custom commands, saved articles and the snapshots a person made (or that sign-out left for them) exist only here.
 */
export type DeviceOnlyData = {
  tasks: number;
  sessions: number;
  messages: number;
  snapshots: number;
  widgets: number;
  commands: number;
  articles: number;
};

export const hasDeviceOnlyData = (d: DeviceOnlyData): boolean => Object.values(d).some((n) => n > 0);

/** How many items a persisted store holds in `field` — read from the stored JSON, without loading the store. */
function storedCount(key: string, field: string): number {
  try {
    const raw = localStorage.getItem(key);
    const list = raw ? (JSON.parse(raw) as { state?: Record<string, unknown> } | null)?.state?.[field] : undefined;
    return list && typeof list === 'object' ? Object.keys(list).length : 0;
  } catch {
    return 0;
  }
}

/** Count what would be lost by wiping this device's personal data (automatic snapshots don't count: they are copies of what is here). */
export async function deviceOnlyData(): Promise<DeviceOnlyData> {
  const snapshots = await idbSnapshotDb()
    .list()
    .then((metas) => metas.filter((m) => m.kind !== 'auto').length)
    .catch(() => 0);
  return {
    tasks: storedCount('pact-kanban', 'tasks'),
    sessions: storedCount('pact-timer', 'sessions'),
    messages: storedCount('pact-chat', 'messages'),
    snapshots,
    widgets: storedCount('pact-widget-data', 'data'),
    commands: storedCount('pact-commands', 'items'),
    articles: storedCount('pact-discover', 'saved'),
  };
}

/** Why `claimLocalData` did not switch: the person was asked, and kept their data. */
export const DECLINED = 'declined' as const;

/**
 * Record `userId` as the owner of this device's data. Returns `false` if the data (on disk or in this tab's memory)
 * belonged to someone else — in which case the page must reload so every store starts from a clean slate.
 *
 * `loaded` is whose data this tab's stores hold (defaults to the tab's binding). The first tab to notice a change of
 * account wipes the disk; later tabs see the new owner and only reload, so they can't destroy the new account's data.
 *
 * Switching accounts removes the previous person's data from this device — including what exists nowhere else (tasks, focus history, chats,
 * snapshots), which the sign-out dialog tells them "stays put". So when `confirmWipe` is given and there is such data, the person is asked
 * first; if they say no nothing is touched and `DECLINED` comes back (the caller signs the new account out again, so the data stays safe
 * and they can export it). A wipe another tab has already carried out while the question was open is not repeated.
 */
export async function claimLocalData(
  userId: string,
  loaded: string | null = tabOwner(),
  confirmWipe?: (what: DeviceOnlyData) => Promise<boolean>,
): Promise<boolean | typeof DECLINED> {
  const owner = localOwner();
  const foreignMemory = loaded !== null && loaded !== userId;
  if (foreignMemory || (owner && owner !== userId)) {
    if (confirmWipe && owner !== userId) {
      const what = await deviceOnlyData();
      if (hasDeviceOnlyData(what) && !(await confirmWipe(what))) return DECLINED;
    }
    freezePersistence(); // the old in-memory data must not be written back, over or into the new account's
    if (localOwner() !== userId) {
      // (re-read after the question: another tab may have settled it)
      await wipePersonalData();
      setOwner(userId);
    }
    return false;
  }
  if (!owner) setOwner(userId);
  loadedFor = userId;
  return true;
}

// ── reacting to other tabs ───────────────────────────────────────────────────

/** Swappable so tests don't try to reload happy-dom. */
export const accountGuard = { reload: (): void => window.location.reload() };

function foreignAccount() {
  freezePersistence();
  accountGuard.reload();
}

/**
 * How long a tab whose session was just removed waits for the announcement that the tab that signed out has wiped the notes (see
 * `announceDeviceWipe`) before it reloads anyway. The announcement follows within milliseconds; this is only the safety net.
 */
export const SESSION_GONE_RELOAD_MS = 1500;

/**
 * The session this tab belongs to was ended in another tab (signed out there, or the server revoked it). That tab is about to remove the account's
 * notes from disk; this one still holds them in memory and would write them straight back. So from this moment nothing is written, and the page
 * starts over — at once when the wipe is announced, and in any case a moment later.
 */
function sessionEndedElsewhere() {
  freezePersistence();
  window.setTimeout(() => accountGuard.reload(), SESSION_GONE_RELOAD_MS);
}

let watching = false;

/**
 * Follow the `storage` event: another tab claimed the device for a different account, or changed the stored session.
 * `onSessionRemoved` fires when the session disappeared (signed out in another tab, even a sign-out that had to remove
 * it by hand and therefore sent no broadcast).
 */
export function startAccountWatch(opts: { onSessionRemoved: () => void }): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  listenForDeviceWipe(); // a wipe announced by another tab reloads this one at once (also in a tab that has no persisted store yet)
  window.addEventListener('storage', (e) => {
    if (e.storageArea !== window.localStorage) return;
    if (e.key === OWNER_KEY) {
      if (!e.newValue) return;
      const mine = tabOwner();
      if (mine === null)
        loadedFor = e.newValue; // an unclaimed tab simply joins the account that claimed the data
      else if (e.newValue !== mine) foreignAccount();
    } else if (e.key === AUTH_STORAGE_KEY) {
      const next = parseStoredSession(e.newValue);
      if (!next) {
        if (tabOwner() !== null) sessionEndedElsewhere(); // (a device nobody has claimed has no account data to protect)
        opts.onSessionRemoved();
      } else {
        const mine = tabOwner();
        if (mine !== null && next.userId !== mine) foreignAccount();
      }
    }
  });
}
