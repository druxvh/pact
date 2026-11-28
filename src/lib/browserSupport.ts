/**
 * What this build of pact can rely on — decided once, from how it was BUILT (WXT sets `import.meta.env.FIREFOX` /
 * `MANIFEST_VERSION`), not from sniffing the user agent at runtime.
 *
 *   Chromium (Chrome, Edge, Brave …)  MV3 service worker, `offscreen` documents, the `_favicon` endpoint (`favicon` permission),
 *                                     `scripting.registerContentScripts`.
 *   Firefox                           MV2 persistent background page: no `offscreen`, no `favicon` permission, no `_favicon`,
 *                                     content scripts registered with `contentScripts.register`, and Firefox's own
 *                                     data-collection consent (`permissions.request({ data_collection })`, Firefox 140+).
 *
 * Dependency-free (explicit `.ts` import specifiers elsewhere rely on this): it is imported by the service worker, the new-tab
 * page and the tests. The functions take the build flags as an argument so the tests can ask "what would Firefox do?".
 */

export type BuildFlags = {
  /** `import.meta.env.FIREFOX` */
  FIREFOX?: boolean;
  /** `import.meta.env.MANIFEST_VERSION` */
  MANIFEST_VERSION?: number;
};

export type Capabilities = {
  isFirefox: boolean;
  /** `chrome.offscreen` — a hidden extension page that outlives the service worker. Chromium MV3 only. */
  hasOffscreen: boolean;
  /** The `_favicon` endpoint (needs the `favicon` permission). Chromium only. */
  hasFaviconApi: boolean;
  /** `chrome.scripting.registerContentScripts`. Chromium MV3 only (Firefox MV2 has `contentScripts.register`). */
  hasScriptingApi: boolean;
  /** The long-lived host (VibeParty's connection, "Now playing" publishing) runs in the background page instead of an offscreen document. */
  hostsInBackgroundPage: boolean;
  /** Firefox's built-in data-collection consent (`data_collection_permissions`) applies: optional categories must be requested. */
  needsDataConsent: boolean;
};

export function capabilitiesFor(flags: BuildFlags): Capabilities {
  const isFirefox = flags.FIREFOX === true;
  const mv2 = flags.MANIFEST_VERSION === 2;
  const chromiumMv3 = !isFirefox && !mv2;
  return {
    isFirefox,
    hasOffscreen: chromiumMv3,
    hasFaviconApi: !isFirefox,
    hasScriptingApi: chromiumMv3,
    hostsInBackgroundPage: isFirefox || mv2,
    needsDataConsent: isFirefox,
  };
}

/**
 * The capabilities of THIS build. Each constant is written straight from `import.meta.env` (not derived from an object) on purpose:
 * the bundler replaces the flags with literals and drops the branch that can't run — which is what keeps the Supabase client and the
 * party host out of Chromium's service worker (and the offscreen bridge out of Firefox's page). `capabilitiesFor` is the same table, for tests.
 */
export const isFirefox: boolean = import.meta.env.FIREFOX === true;
export const hostsInBackgroundPage: boolean = import.meta.env.FIREFOX === true || import.meta.env.MANIFEST_VERSION === 2;
export const hasOffscreen: boolean = import.meta.env.FIREFOX !== true && import.meta.env.MANIFEST_VERSION !== 2;
export const hasFaviconApi: boolean = import.meta.env.FIREFOX !== true;
export const hasScriptingApi: boolean = import.meta.env.FIREFOX !== true && import.meta.env.MANIFEST_VERSION !== 2;
export const needsDataConsent: boolean = import.meta.env.FIREFOX === true;
