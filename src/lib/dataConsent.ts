/**
 * Firefox's built-in data-collection consent.
 *
 * The Firefox manifest declares `data_collection_permissions` (scripts/release/manifest.ts): nothing is REQUIRED (pact works as a
 * guest-only app, with no account and no connection to anything), and every kind of data that can leave the browser is OPTIONAL.
 * Firefox 140+ shows those as switches on the install prompt and in about:addons; a person can decline any of them. Declaring a
 * category optional is a promise that we send nothing in it until it is granted — this module keeps that promise:
 *
 *   • `hasDataConsent`      — is it granted right now?
 *   • `requestDataConsent`  — ask (a browser prompt; must be called straight from a click, like any permission request);
 *   • `watchDataConsent`    — follow changes made in about:addons;
 *   • `consentGatedFetch`   — a `fetch` that re-asks at SEND time, for the Supabase client (below).
 *
 * "Optional" is a promise that nothing is sent without consent — at any moment, not only at the click that asked. A person can withdraw a
 * category later in about:addons; `requestDataConsent` is only the first question. So the browser is asked again, at the moment of sending,
 * by whatever sends: the usage counter (src/lib/analytics/queue.ts `allowed`), a watch party starting or joining, and every request the
 * Supabase client makes (`consentGatedFetch`). A long-lived Realtime socket is the one thing a fetch wrapper cannot stop: see the note there.
 *
 * Chromium has no such system (its store listing carries the disclosure), so on every other build everything is "granted" and
 * nothing is ever asked. Outside an extension (the dev server) and on a Firefox that doesn't know the property: also granted —
 * `strict_min_version` is 140, so that cannot happen to a real person.
 */
import { browser } from 'wxt/browser';
import { needsDataConsent } from '@/lib/browserSupport';

export type DataCategory =
  | 'personallyIdentifyingInfo'
  | 'authenticationInfo'
  | 'locationInfo'
  | 'personalCommunications'
  | 'browsingActivity'
  | 'websiteContent'
  | 'websiteActivity'
  | 'technicalAndInteraction';

/** What each feature sends, in the vocabulary of Mozilla's schema (the same words as the manifest and the privacy policy). */
export const CONSENT = {
  /** Signing in: name, email, username and picture; the sign-in itself; notes, messages and chats kept on the account. */
  account: ['personallyIdentifyingInfo', 'authenticationInfo', 'personalCommunications'],
  /** Watch parties: the video being watched, its title, and play / pause / seek, shared with the people in the room. */
  party: ['browsingActivity', 'websiteContent', 'websiteActivity'],
  /** "Now playing": the track a music tab reports (title, artist, artwork, link), shared with the people the person picked. */
  nowPlaying: ['websiteContent'],
  /** The weather widget: the place the person picked (never where they are). */
  widgetPlace: ['locationInfo'],
  /** Widgets that use the person's own API key, which goes to the service it is for. */
  widgetKey: ['authenticationInfo'],
  /** The GitHub widget without a key: the username typed into it. */
  widgetProfile: ['personallyIdentifyingInfo'],
  /** The anonymous usage counter (event names, version, browser family, language, time zone). */
  usage: ['technicalAndInteraction'],
} as const satisfies Record<string, readonly DataCategory[]>;

type PermissionsApi = {
  contains(p: { data_collection: string[] }): Promise<boolean>;
  request(p: { data_collection: string[] }): Promise<boolean>;
  onAdded?: { addListener(cb: () => void): void; removeListener(cb: () => void): void };
  onRemoved?: { addListener(cb: () => void): void; removeListener(cb: () => void): void };
};

export type ConsentDeps = {
  /** Does this build use Firefox's consent system? */
  active?: boolean;
  permissions?: PermissionsApi;
};

const resolve = (deps: ConsentDeps): { active: boolean; api: PermissionsApi | undefined } => ({
  active: deps.active ?? needsDataConsent,
  api: 'permissions' in deps ? deps.permissions : (browser as unknown as { permissions?: PermissionsApi } | undefined)?.permissions,
});

export async function hasDataConsent(categories: readonly DataCategory[], deps: ConsentDeps = {}): Promise<boolean> {
  const { active, api } = resolve(deps);
  if (!active || !api?.contains) return true;
  try {
    return await api.contains({ data_collection: [...categories] });
  } catch {
    return true; // a browser that doesn't know the property: there is no consent system to honour
  }
}

/** Ask for the categories (a prompt unless already granted). Resolves false when declined — send nothing then. */
export async function requestDataConsent(categories: readonly DataCategory[], deps: ConsentDeps = {}): Promise<boolean> {
  const { active, api } = resolve(deps);
  if (!active || !api?.request) return true;
  try {
    return await api.request({ data_collection: [...categories] });
  } catch (err) {
    // `permissions.request` rejects when it isn't called from a user action. Granted already? Then that is the answer.
    if (await hasDataConsent(categories, deps)) return true;
    if (err instanceof Error && /invalid|unknown|not.*(supported|valid)/i.test(err.message)) return true; // no such system here
    return false;
  }
}

/** Calls `cb` with the current answer now and whenever the person changes it in about:addons. Returns the unsubscribe function. */
export function watchDataConsent(categories: readonly DataCategory[], cb: (granted: boolean) => void, deps: ConsentDeps = {}): () => void {
  const { active, api } = resolve(deps);
  if (!active || !api) {
    cb(true);
    return () => {};
  }
  let live = true;
  const check = () => void hasDataConsent(categories, deps).then((granted) => live && cb(granted));
  check();
  api.onAdded?.addListener(check);
  api.onRemoved?.addListener(check);
  return () => {
    live = false;
    api.onAdded?.removeListener(check);
    api.onRemoved?.removeListener(check);
  };
}

/**
 * `base` plus, on Firefox, the consent categories — so ONE `permissions.request` / `contains` call covers both (a second prompt would
 * have lost the click it must come from). Anywhere else it is `base` unchanged.
 */
export function withConsent<T extends object>(
  base: T,
  categories: readonly DataCategory[],
  active: boolean = needsDataConsent,
): T & { data_collection?: string[] } {
  return active ? { ...base, data_collection: [...categories] } : base;
}

/** The answer given to the person when a feature needs consent they did not give. */
export const CONSENT_DECLINED_MESSAGE =
  'Firefox is set not to let pact share this. Turn it on in about:addons → pact → Permissions (data collection), then try again.';

// ── send-time gate for the Supabase client ──────────────────────────────────────────────────────────────────────────────

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Public Supabase Auth endpoints: provider list, health, and ending a session send nothing about the person. */
const OPEN_AUTH_PATHS = new Set(['/auth/v1/health', '/auth/v1/settings', '/auth/v1/logout']);

function headerOf(input: RequestInfo | URL, init: RequestInit | undefined, name: string): string | null {
  try {
    if (init?.headers) return new Headers(init.headers).get(name);
    if (typeof Request !== 'undefined' && input instanceof Request) return input.headers.get(name);
  } catch {
    /* unreadable headers: treated as absent */
  }
  return null;
}

/**
 * Does this request carry something about the person? Yes when it is an Auth call (sign-in, token refresh, the user's own record) or is made
 * with a user's access token. A request made with only the publishable key (a guest: the public feature-switch list, §3c of the privacy
 * policy) carries nothing personal, so it is never held back — a guest who declined everything still gets the app.
 */
export function isPersonalRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  let path = '';
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    path = new URL(raw, 'https://placeholder.invalid').pathname;
  } catch {
    /* an odd input: judged by its headers alone */
  }
  if (path.startsWith('/auth/v1/')) return !OPEN_AUTH_PATHS.has(path);
  const bearer = headerOf(input, init, 'authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const apikey = headerOf(input, init, 'apikey') ?? '';
  return bearer !== '' && bearer !== apikey;
}

/** What a refused request gets: a 403 with the reason, shaped like Supabase's own errors (so callers show `message`, and a sign-out still completes locally). */
export const consentRefusal = (): Response =>
  new Response(JSON.stringify({ message: CONSENT_DECLINED_MESSAGE, error: 'data_collection_consent_withdrawn', code: 'consent_withdrawn' }), {
    status: 403,
    headers: { 'content-type': 'application/json' },
  });

/**
 * Wraps a `fetch` so that, on Firefox, every request that carries something about the person re-asks `permissions.contains` and is ANSWERED
 * (403, nothing sent) when the account categories have been withdrawn in about:addons. The answer is shared for `ttlMs` (default 1.5 s) so a
 * burst of requests costs one question. Anywhere else (`active` false) it returns `base` itself — no wrapper, no cost.
 *
 * Not covered, and why: a Realtime WebSocket that is already open keeps delivering until it closes (the browser has no hook to cut it from
 * here). Cutting it when the consent is withdrawn is the owner of the client's job: `watchDataConsent(CONSENT.account, (ok) => ok || supabase.realtime.disconnect())`.
 */
export function consentGatedFetch(
  base: FetchLike,
  categories: readonly DataCategory[] = CONSENT.account,
  deps: ConsentDeps & { ttlMs?: number; now?: () => number } = {},
): FetchLike {
  const { active } = resolve(deps);
  if (!active) return base;
  const ttl = deps.ttlMs ?? 1500;
  const now = deps.now ?? Date.now;
  let answer: { at: number; value: Promise<boolean> } | null = null;
  const granted = (): Promise<boolean> => {
    const t = now();
    if (!answer || t - answer.at > ttl) answer = { at: t, value: hasDataConsent(categories, deps) };
    return answer.value;
  };
  return async (input, init) => {
    if (!isPersonalRequest(input, init)) return base(input, init);
    if (!(await granted())) return consentRefusal();
    return base(input, init);
  };
}
