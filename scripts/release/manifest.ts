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

/**
 * 120, not the 116 the first drafts said. Two things decide it:
 *   • the bundled pdf.js *legacy* build calls `Promise.withResolvers` directly (a plain call, not polyfilled) — Chrome 119 added it, so PDF
 *     tools throw on 116-118 — checked in node_modules/pdfjs-dist/legacy/build/pdf.mjs, and scripts/release/manifest.test.ts re-checks it;
 *   • `runtime.getContexts` (the offscreen host lookup) and the WebSocket-aware service-worker lifetime are older (116).
 * 120 is the first stable after 119, so nobody is asked to run a version that only just shipped the missing feature.
 * Everything that quotes the number (README, BUILD.md, the listing) is held to this constant by manifest.test.ts.
 */
export const MIN_CHROME_VERSION = '120';

/**
 * The store summary and the manifest `description`: ONE string, so the listing and the manifest cannot drift (a test holds docs/STORE_LISTING.md
 * to it). Chrome allows at most 132 characters. It says what the product is; the social parts are "optional" because a guest never needs them,
 * and nothing here suggests 1:1 messaging — Direct messages with the demo friends are a local simulation (README, docs/STORE_LISTING.md).
 */
export const DESCRIPTION = 'A new tab with search, notes, tasks, a focus timer and tiny tools. Optional: private communities and watching YouTube together.';

/**
 * The PUBLIC half of the key that pins the Chromium extension id for hand-installed betas (`bun run zip:manual`); store builds omit it.
 * The matching private key was discarded and nothing needs it. The id it yields is checked in redirectUrls.test.ts.
 * (Moved here from wxt.config.ts so the sign-in redirect URL it implies can be computed and listed by `bun run release:check`.)
 */
export const PINNED_EXTENSION_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA4/x6PMiVL9x/qwdvMDnr65dwZ20f0uU4IPKauIex/pHrJ/k0DXTSjVxW1UNCNLNoRCsidF90a/15KhS1k9t7x50JKdN285jBBgFzscdTNG5K+IZABaA5a5Mjj8FOJ7enP5ovxhVLdii7XlTWDpEKZ9nPmyux3F8nsgAK3JZOEDhBYnJHRDQwilCk88svoRNI/5mUC69tq32slLp8820Q30NVgQK0v97mRQ9mct8HQPhuRtl5UgSDhqY9IpF+oVFhzIiRRJiC15m3g2b/w/an4KOLZu7DRc4gnaM2i5x4GS0oqF4kmYEk3/uF4PHghUn4sKYnXjgIC6JdgUsgze8PSQIDAQAB';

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
 *   locationInfo                                                            The weather widget on a custom Home: the place typed in by hand, to the
 *                                                                           weather service. (authenticationInfo also covers a widget's own API key.)
 *   technicalAndInteraction                                                 The anonymous usage counter and error reports (event names, version, browser
 *                                                                           family, language, time zone). Mozilla only allows this one as optional.
 */
export const DATA_COLLECTION = {
  required: ['none'],
  optional: [
    'personallyIdentifyingInfo',
    'authenticationInfo',
    'personalCommunications',
    'locationInfo',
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

export const isPlaceholderGeckoId = (id: unknown): boolean =>
  typeof id !== 'string' || id === '' || id === GECKO_ID_PLACEHOLDER || /\.invalid$/.test(id) || /@example\.(com|org|net)$/i.test(id);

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
