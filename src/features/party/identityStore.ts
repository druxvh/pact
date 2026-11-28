/**
 * Publishing "who is signed in" for VibeParty (see identitySync.ts for why it exists) — the light half, with no supabase-js in it:
 * the toolbar popup uses it too, and deliberately never loads the Supabase client (it "never starts a session of its own").
 */
import { browser } from 'wxt/browser';
import { useUserStore } from '@/store/useUserStore';
import { identityFromProfile, parseStoredIdentityJson, type StoredIdentity } from './vibeparty/identity';
import { VIBEPARTY_IDENTITY_KEY, VIBEPARTY_IDENTITY_MIRROR_KEY, VIBEPARTY_LEGACY_NAME_KEY } from './vibeparty/protocol';

/** `lib/supabase/client.ts` AUTH_STORAGE_KEY — read here without importing it (a test keeps the two equal). */
export const AUTH_KEY = 'pact-auth';
/** `lib/supabase/owner.ts` OWNER_KEY: which account the profile on this device belongs to (a test keeps the two equal). */
export const LOCAL_OWNER_KEY = 'pact-local-owner';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The account whose session is stored on this device (`pact-auth`), or null. The same read as `lib/supabase/stored.ts`, minus the client import. */
export function storedUserId(): string | null {
  const raw = read(AUTH_KEY);
  if (!raw || raw.length > 200_000) return null;
  try {
    const id = (JSON.parse(raw) as { user?: { id?: unknown } } | null)?.user?.id;
    return typeof id === 'string' && /^[\w-]{8,64}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** The identity published for the account that is signed in on this device right now (the host's view), or null. */
export function publishedIdentity(): StoredIdentity | null {
  const id = parseStoredIdentityJson(read(VIBEPARTY_IDENTITY_MIRROR_KEY));
  return id && id.userId === storedUserId() ? id : null;
}

/**
 * Publish `next` (`null` = nobody is signed in: remove it). Writes only what changed, unless `force` (once per page load, to repair
 * a copy that fell out of step). Never throws — VibeParty simply offers sign-in if it can't be read.
 */
export async function publishIdentity(next: StoredIdentity | null, { force = false }: { force?: boolean } = {}): Promise<void> {
  const text = next ? JSON.stringify(next) : null;
  if (!force && read(VIBEPARTY_IDENTITY_MIRROR_KEY) === text) return;
  try {
    if (text === null) localStorage.removeItem(VIBEPARTY_IDENTITY_MIRROR_KEY);
    else localStorage.setItem(VIBEPARTY_IDENTITY_MIRROR_KEY, text);
  } catch {
    /* localStorage unavailable: the party host can't read it, so it refuses joins until it can */
  }
  // Plain web pages (the dev server) have no extension runtime at all: `browser` itself is undefined there.
  const area = (browser as typeof browser | undefined)?.storage?.local;
  if (!area) return;
  try {
    if (next) await area.set({ [VIBEPARTY_IDENTITY_KEY]: next });
    else await area.remove(VIBEPARTY_IDENTITY_KEY);
    await area.remove(VIBEPARTY_LEGACY_NAME_KEY); // the name field VibeParty used to have: names come from the account now
  } catch {
    /* storage unavailable */
  }
}

/**
 * For a page with no live profile sync (the toolbar popup): the published identity if it is the signed-in account's; if it is missing or
 * stale but the profile on this device is that account's, publish it from there; else `null`. Reads only — no network, and nothing is ever
 * published for an account that isn't the signed-in one. The answer comes from what is already on this device (it never waits on a write to
 * `chrome.storage`); the repair itself is written in the background.
 */
export async function repairIdentity(): Promise<StoredIdentity | null> {
  const userId = storedUserId();
  if (!userId) {
    if (read(VIBEPARTY_IDENTITY_MIRROR_KEY) !== null) void publishIdentity(null);
    return null;
  }
  const published = publishedIdentity();
  if (published) return published;
  if (read(LOCAL_OWNER_KEY) !== userId) return null; // the profile here is someone else's (or nobody's yet)
  const me = useUserStore.getState().currentUser;
  const rebuilt = identityFromProfile({ userId, displayName: me.displayName, username: me.username, avatarPath: me.avatarPath });
  if (rebuilt) void publishIdentity(rebuilt, { force: true });
  return rebuilt;
}
