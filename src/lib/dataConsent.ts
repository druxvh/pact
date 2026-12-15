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
 *   • `watchDataConsent`    — follow changes made in about:addons.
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
