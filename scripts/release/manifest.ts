/**
 * What goes into each browser's manifest — kept out of wxt.config.ts so the rules are plain functions with tests, and so
 * scripts/check-release.ts can hold the BUILT manifests against the same numbers.
 *
 * Every permission below is justified (file:line of its use) in BUILD.md → "Permissions", and the exact list per target is pinned in
 * scripts/permissions.audit.json: adding a permission means changing that file in the same commit, on purpose.
 */

/** Permissions requested at install, Chromium (Chrome, Edge, Brave …). */
export const CHROMIUM_PERMISSIONS = ['storage', 'topSites', 'favicon', 'search', 'alarms', 'notifications', 'identity', 'offscreen', 'scripting'] as const;

/** Chromium-only: no Firefox equivalent. `favicon`/`offscreen` are unknown permissions there; `scripting` is MV3's (Firefox MV2 has `contentScripts`). */
export const CHROMIUM_ONLY_PERMISSIONS: readonly string[] = ['favicon', 'offscreen', 'scripting'];

export const FIREFOX_PERMISSIONS: readonly string[] = CHROMIUM_PERMISSIONS.filter((p) => !CHROMIUM_ONLY_PERMISSIONS.includes(p));

/** The only site with a REQUIRED host permission (and the only static content script): see wxt.config.ts. */
export const YOUTUBE_MATCH = 'https://www.youtube.com/*';

export const MIN_CHROME_VERSION = '116';

// ── Firefox ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Obviously not real, but valid for `web-ext lint` (an email-like id). scripts/check-release.ts fails while it is in a build, and
 * `bun run build:firefox` / `zip:firefox` print a loud warning. Set WXT_GECKO_ID to the id registered on addons.mozilla.org.
 */
export const GECKO_ID_PLACEHOLDER = 'pact-unfinished-set-WXT_GECKO_ID@example.invalid';

/** Mozilla's data-collection consent is built into Firefox 140 (desktop). Declaring it for older versions needs a custom consent UI. */
export const GECKO_STRICT_MIN_VERSION = '140.0';
/** …and Firefox for Android 142. Without this key `web-ext lint` warns that `data_collection_permissions` is unsupported on Android's older versions. */
export const GECKO_ANDROID_STRICT_MIN_VERSION = '142.0';

/**
 * `browser_specific_settings.gecko.data_collection_permissions`, as documented at
 * https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/ (page "Last update Oct 18, 2026", read 2026-11-25) and
 * https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings (modified Oct 30, 2026).
 *
 * `required: ['none']` — pact is fully usable as a guest, with no account and nothing leaving the browser, so nothing is REQUIRED.
 * Everything that CAN leave the browser is optional, and src/lib/dataConsent.ts refuses to send it until it is granted:
 *   personallyIdentifyingInfo, authenticationInfo, personalCommunications   Sign in (name, email, @username, picture, social links, the sign-in
 *                                                                           itself) and what the account stores: notes, chat / community messages.
 *   browsingActivity, websiteContent, websiteActivity                       Watch parties (the YouTube video id and title being watched, play / pause /
 *                                                                           seek, shared with the room) and "Now playing" (the track a music tab reports).
 *   technicalAndInteraction                                                 The anonymous usage counter and error reports (event names, version, browser
 *                                                                           family, language, time zone). Mozilla only allows this one as optional.
 */
export const DATA_COLLECTION = {
  required: ['none'],
  optional: [
    'personallyIdentifyingInfo',
    'authenticationInfo',
    'personalCommunications',
    'browsingActivity',
    'websiteContent',
    'websiteActivity',
    'technicalAndInteraction',
  ],
} as const;

export type GeckoSettings = {
  id: string;
  strict_min_version: string;
  data_collection_permissions: { required: string[]; optional: string[] };
};

export type BrowserSpecificSettings = { gecko: GeckoSettings; gecko_android: { strict_min_version: string } };

export function geckoSettings(envId: string | undefined): BrowserSpecificSettings {
  return {
    gecko: {
      id: envId?.trim() || GECKO_ID_PLACEHOLDER,
      strict_min_version: GECKO_STRICT_MIN_VERSION,
      data_collection_permissions: { required: [...DATA_COLLECTION.required], optional: [...DATA_COLLECTION.optional] },
    },
    gecko_android: { strict_min_version: GECKO_ANDROID_STRICT_MIN_VERSION },
  };
}

export const isPlaceholderGeckoId = (id: unknown): boolean => typeof id !== 'string' || id === '' || id === GECKO_ID_PLACEHOLDER || /\.invalid$/.test(id) || /@example\.(com|org|net)$/i.test(id);

/** The text printed by `build:firefox` / `zip:firefox` while the placeholder id is in use. */
export function placeholderWarning(): string {
  const bar = '!'.repeat(94);
  return [
    '',
    bar,
    '!! FIREFOX BUILD USES THE PLACEHOLDER ADD-ON ID — NOT SUBMITTABLE TO addons.mozilla.org.',
    `!! Set WXT_GECKO_ID to the id you registered (e.g. WXT_GECKO_ID=pact@yourdomain.com bun run zip:firefox).`,
    '!! `bun run release:check` fails until you do.',
    bar,
    '',
  ].join('\n');
}

// ── homepage ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * TODO(owner): set WXT_HOMEPAGE_URL to the public page for the extension (its site or the repository). Nothing is invented: without
 * it the manifest simply has no `homepage_url`, which both stores accept; `bun run release:check` prints a warning.
 */
export function homepageUrl(env: string | undefined): string | undefined {
  const v = env?.trim();
  if (!v) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Permissions for a target browser. */
export function permissionsFor(browser: string): string[] {
  return browser === 'firefox' ? [...FIREFOX_PERMISSIONS] : [...CHROMIUM_PERMISSIONS];
}
