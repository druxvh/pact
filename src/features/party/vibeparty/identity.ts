/**
 * Who you are in a party: your pact account. Nothing here is typed per party any more — a party needs a signed-in account,
 * so the name, @username and picture people see are the account's own.
 *
 * Three places need to know, and none of them can read another's storage:
 *   • pact's pages (the new tab, the toolbar popup) hold the profile — they publish it (features/party/identitySync.ts);
 *   • the party host (an offscreen page with `localStorage` but no `chrome.storage`) reads the copy in the extension origin's
 *     localStorage, and only trusts it for the account whose session is stored right now — it is the source of truth for joining;
 *   • the YouTube panel and the popup read the `chrome.storage.local` copy, to show who you are and whether to offer sign-in.
 *
 * Pure, with explicit `.ts` import specifiers, like the rest of the protocol layer.
 */
import { type Identity, LIMITS } from './protocol.ts';
import { cleanAvatar, cleanText, cleanUsername, makeIdentity } from './sanitize.ts';

/** The record that is published: the identity plus whose account it is (the host checks it against the stored session). */
export type StoredIdentity = Identity & { v: 1; userId: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read a published identity back. Storage is untrusted (older build, hand edit): every field is validated, anything else is dropped. */
export function parseStoredIdentity(raw: unknown): StoredIdentity | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const userId = typeof raw.userId === 'string' && /^[\w-]{8,64}$/.test(raw.userId) ? raw.userId : null;
  const username = cleanUsername(raw.username);
  const name = cleanText(raw.name, LIMITS.name) || username;
  if (!userId || !name) return null;
  return { v: 1, userId, ...makeIdentity(name, username, cleanAvatar(raw.avatar)) };
}

/** The same, from the JSON text a storage area holds. */
export function parseStoredIdentityJson(text: string | null | undefined): StoredIdentity | null {
  if (!text || text.length > 2_000) return null;
  try {
    return parseStoredIdentity(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * What the account's profile says, as an identity — or null while there is nothing worth showing yet. The app marks a profile nobody has
 * filled in with the placeholder display name "You" and @you: that is "not set up", never somebody's name, so it isn't published. A
 * person with no display name but a real @username is shown by the username.
 */
export function identityFromProfile(p: {
  userId: string | null | undefined;
  displayName: string;
  username: string;
  avatarPath?: string | null;
}): StoredIdentity | null {
  if (!p.userId) return null;
  const typed = p.displayName.trim();
  const unset = typed === '' || typed === 'You';
  if (unset && (p.username === 'you' || cleanUsername(p.username) === null)) return null;
  return parseStoredIdentity({
    v: 1,
    userId: p.userId,
    name: unset ? '' : typed,
    username: p.username,
    avatar: p.avatarPath,
  });
}

/** What the party host joins as: the published identity, but only for the account whose session is stored right now. */
export function hostIdentity(stored: string | null | undefined, sessionUserId: string | null): Identity | null {
  if (!sessionUserId) return null;
  const id = parseStoredIdentityJson(stored);
  return id && id.userId === sessionUserId ? makeIdentity(id.name, id.username, id.avatar) : null;
}

export const sameStoredIdentity = (a: StoredIdentity | null, b: StoredIdentity | null): boolean =>
  a === b || (a !== null && b !== null && a.userId === b.userId && a.name === b.name && a.username === b.username && a.avatar === b.avatar);

// ── how a person is shown ────────────────────────────────────────────────────

/** `@username`, or '' when they have none. */
export const handleOf = (p: { username?: string }): string => (p.username ? `@${p.username}` : '');

// ── profile pictures ─────────────────────────────────────────────────────────

/** The project's address, read the way `lib/supabase/client.ts` does — without importing supabase-js (this runs inside YouTube pages too). */
function projectOrigin(): string {
  try {
    const raw = import.meta.env.WXT_SUPABASE_URL as string | undefined;
    const url = new URL((raw ?? '').trim());
    return url.protocol === 'https:' ? url.origin : '';
  } catch {
    return '';
  }
}

/**
 * The address of a member's profile picture — built HERE, from our own project and the `avatars` bucket, and only for a path that
 * passes `cleanAvatar`. Never a URL taken from another person: that would let them see the IP address of everyone in the room.
 * (It is exactly what `supabase.storage.from('avatars').getPublicUrl(path)` returns.) `undefined` when there is no picture, the path
 * isn't valid, or this build has no project — callers then show the coloured initials.
 */
export function avatarSrc(path: string | null | undefined, origin: string = projectOrigin()): string | undefined {
  const valid = cleanAvatar(path);
  if (!valid || !origin) return undefined;
  return `${origin}/storage/v1/object/public/avatars/${valid}`;
}
