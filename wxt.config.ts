import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';
import {
  GECKO_ID_PLACEHOLDER,
  geckoSettings,
  homepageUrl,
  MIN_CHROME_VERSION,
  permissionsFor,
  placeholderWarning,
  YOUTUBE_MATCH,
} from './scripts/release/manifest';
import { pdfjsNoFunctionConstructor } from './scripts/release/pdfjsPatch';
import { CAPTURE_COMMAND_KEYS } from './src/features/capture/defaults';
import { MUSIC_MATCH_PATTERNS } from './src/features/nowplaying/sources';

// A stable extension ID. Without a `key` Chrome derives the ID from the folder an unpacked extension is loaded from, so it
// changes between dev / build / another machine — and the sign-in redirect (`https://<id>.chromiumapp.org/`, allow-listed in
// Supabase) breaks every time. This is a PUBLIC key (the matching private key was discarded; nothing needs it), and it gives:
//   kkjbfallganmejcadkcdhppaokcnkefp
// Overrides:  WXT_EXTENSION_KEY=<public key>  to use another (e.g. the one Chrome Web Store shows under Package → View public
// key, so dev and the published listing share an ID);  WXT_OMIT_KEY=1  to leave it out (the `zip` scripts do, for store upload).
// Two kinds of build, see BUILD.md:  STORE  (`bun run zip`, `zip:firefox`, `zip:edge`: no `key` — the store assigns the ID and
// rejects/ignores a `key`)  and  MANUAL  (`bun run zip:manual`: WITH this key, so a hand-installed beta keeps the ID the sign-in
// redirect expects). Firefox never gets a `key` (its add-on ID is `browser_specific_settings.gecko.id`).
const EXTENSION_KEY = process.env.WXT_OMIT_KEY
  ? undefined
  : process.env.WXT_EXTENSION_KEY?.trim() ||
    'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA4/x6PMiVL9x/qwdvMDnr65dwZ20f0uU4IPKauIex/pHrJ/k0DXTSjVxW1UNCNLNoRCsidF90a/15KhS1k9t7x50JKdN285jBBgFzscdTNG5K+IZABaA5a5Mjj8FOJ7enP5ovxhVLdii7XlTWDpEKZ9nPmyux3F8nsgAK3JZOEDhBYnJHRDQwilCk88svoRNI/5mUC69tq32slLp8820Q30NVgQK0v97mRQ9mct8HQPhuRtl5UgSDhqY9IpF+oVFhzIiRRJiC15m3g2b/w/an4KOLZu7DRc4gnaM2i5x4GS0oqF4kmYEk3/uF4PHghUn4sKYnXjgIC6JdgUsgze8PSQIDAQAB';

export default defineConfig({
  // All source lives in src/. WXT provides the `@/` and `~/` aliases → src/ out of the box.
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => {
    const firefox = browser === 'firefox';
    const homepage = homepageUrl(process.env.WXT_HOMEPAGE_URL);
    return {
      // name ≤ 45 and description ≤ 132 characters (Chrome Web Store limits) — scripts/check-release.ts enforces both.
      name: 'pact',
      // The key is Chromium's; Firefox ignores/warns on it, and store uploads must not carry one.
      ...(EXTENSION_KEY && !firefox ? { key: EXTENSION_KEY } : null),
      description: 'A fun, fast new tab: search, notes, kanban, focus timer, tiny tools, chat — and watch YouTube in sync with friends.',
      // TODO(owner): set WXT_HOMEPAGE_URL (https) to the extension's public page; omitted until then, never invented.
      ...(homepage ? { homepage_url: homepage } : null),
      // 116: `runtime.getContexts` (offscreen host lookup) and WebSocket-aware service-worker lifetime. Chromium only.
      ...(firefox ? null : { minimum_chrome_version: MIN_CHROME_VERSION }),
      // Firefox: the add-on id (AMO needs one to sign an MV3-or-MV2 listing), the oldest version with the data-collection consent
      // system, and what leaves the browser — see scripts/release/manifest.ts. WXT_GECKO_ID overrides the placeholder id.
      ...(firefox ? { browser_specific_settings: geckoSettings(process.env.WXT_GECKO_ID) } : null),
      // Each permission is used by a feature and shows in the install prompt, so keep this list tight. The audited list per target is
      // scripts/permissions.audit.json (a test and `bun run release:check` compare the built manifest with it); BUILD.md cites where each is used.
      //  storage       VibeParty shows who is signed in (a copy of the account's name / @username / picture path) and remembers panel prefs; the YouTube tab ↔ background hand-off
      //  topSites      "most visited" tiles on Home (Settings → Home → Most visited sites)
      //  favicon       private, local site icons (instead of a third-party favicon service). Chromium only: Firefox has no such API.
      //  search        search with the user's default engine (`search.query`; it never changes the default engine)
      //  alarms        focus timer fires even if every pact tab is closed
      //  notifications "focus session complete" when pact isn't focused
      //  identity      "Sign in with GitHub / Google" (chrome.identity.launchWebAuthFlow) — no email/profile access is requested
      //  offscreen     VibeParty's live connection lives in a hidden extension page (it reads the signed-in session from localStorage and must
      //                not be killed with the idle service worker); "Now playing" publishes from the same page. Declared reason LOCAL_STORAGE.
      //                Chromium only — Firefox runs the same host in its persistent background page.
      //  scripting     "Now playing": registers the music-tab content script at RUNTIME, only after the person turns "Detect music in
      //                this browser" on (scripting.registerContentScripts). No install warning. Chromium only (Firefox MV2 has contentScripts.register).
      // (`tabs` and `bookmarks` were requested before but never needed — removed.)
      permissions: permissionsFor(browser),
      // youtube.com: find an open YouTube tab to start a party in (tabs.query by URL), and let the toolbar popup read the title / address of the
      // YouTube video it is open over (a tab's address is only readable for hosts we have access to) — nothing else needs it. It cannot be
      // narrower than the content script's match: YouTube is a single-page app, so the script must already be there when someone navigates
      // from the home page to /watch.
      // The music players for "Now playing" (open.spotify.com, music.youtube.com, soundcloud.com, music.apple.com, www.deezer.com,
      // tidal.com) are OPTIONAL host permissions, not listed here: the `build:manifestGenerated` hook below moves them there (WXT puts
      // a runtime-registered content script's matches into the required ones). Nothing is asked at install; the browser asks once,
      // when the person flips the switch in Settings, and they can take it back at chrome://extensions.
      host_permissions: [YOUTUBE_MATCH],
      chrome_url_overrides: {
        newtab: 'newtab.html',
      },
      omnibox: {
        keyword: 'pact',
      },
      // Quick capture: the toolbar button opens a small popup (src/entrypoints/capture) and so does this shortcut. It needs no
      // permission. Chrome applies the suggested key only if it's free; people can rebind it at chrome://extensions/shortcuts.
      action: {
        default_title: 'Quick capture',
        default_popup: 'capture.html',
        default_icon: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 96: 'icon/96.png', 128: 'icon/128.png' },
      },
      commands: {
        _execute_action: {
          suggested_key: CAPTURE_COMMAND_KEYS,
          description: 'Quick capture a note or task',
        },
      },
      // Deliberately ABSENT (and asserted so by scripts/check-release.ts): content_security_policy (the browser default is script-src 'self' — no
      // unsafe-eval, no inline, no remote script), web_accessible_resources (nothing on a web page loads anything from pact), externally_connectable
      // (no web page or other extension can message pact), incognito (the default: off until the person allows it), chrome_settings_overrides
      // (pact never changes the default search engine, home page or startup pages — only the new tab page, which is the product).
    };
  },
  // The sources zip AMO asks for (`bun run zip:firefox` → .output/pact-<version>-sources.zip). An ALLOW-list, so a stray file can never
  // ride along: only what is needed to rebuild (BUILD.md). The three .md files are bundled into the privacy / terms / guidelines pages.
  zip: {
    dotSources: true, // for `.env.example` — everything else hidden is excluded by the allow-list below
    includeSources: [
      'package.json',
      'bun.lock',
      'wxt.config.ts',
      'tsconfig.json',
      'biome.json',
      '.env.example',
      'BUILD.md',
      'PRIVACY.md',
      'TERMS.md',
      'COMMUNITY_GUIDELINES.md',
      'src/**',
      'public/**',
      'scripts/**',
    ],
    // WXT already drops node_modules, .output, *.test.ts and __tests__. Dev-only pages and fixtures are not part of the extension.
    excludeSources: ['src/dev/**', 'src/test/**', '**/__fixtures__/**', '**/.DS_Store', '**/.env', '**/.env.local', '**/.env.*.local', '**/*.pem', '**/*.map'],
  },
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.browser === 'firefox' && manifest.browser_specific_settings?.gecko?.id === GECKO_ID_PLACEHOLDER) console.warn(placeholderWarning());

      // "Now playing": the content script is registered at runtime, so WXT lists its pages as REQUIRED host permissions. Make them
      // optional instead — no install warning; the person grants them from Settings. (MV3: `optional_host_permissions`; Firefox MV2
      // keeps hosts in `permissions`, so there they go to `optional_permissions`, and the Chromium-only `scripting` is dropped.)
      const music = new Set(MUSIC_MATCH_PATTERNS);
      const notMusic = (p: string) => !music.has(p);
      if (manifest.host_permissions) manifest.host_permissions = manifest.host_permissions.filter(notMusic);
      if (wxt.config.manifestVersion === 3) {
        manifest.optional_host_permissions = [...MUSIC_MATCH_PATTERNS];
      } else {
        manifest.permissions = (manifest.permissions ?? []).filter((p) => notMusic(p) && p !== 'scripting');
        manifest.optional_permissions = [...MUSIC_MATCH_PATTERNS];
      }

      // Firefox MV2 has no `_execute_action`; its toolbar button is a `browser_action`.
      if (wxt.config.manifestVersion !== 2 || !manifest.commands?._execute_action) return;
      manifest.commands._execute_browser_action = manifest.commands._execute_action;
      delete manifest.commands._execute_action;
    },
  },
  vite: () => ({
    // pdfjsNoFunctionConstructor: see scripts/release/pdfjsPatch.ts (removes an unreachable `Function("return this")` from pdf.js).
    plugins: [tailwindcss(), pdfjsNoFunctionConstructor()],
    build: {
      rolldownOptions: {
        output: {
          // The default split left 62 single-icon chunks (~20 kB in total) in the first paint's download, each its own request and module
          // record: all the lucide icons the app draws go into one `icons` chunk instead. (Grouping the app's own shared code too was tried:
          // it also dragged supabase / base-ui into the small pages — capture, party-host — so it was dropped.) The background script and the
          // content scripts are single files and ignore this. scripts/bundle-budget.ts keeps the sizes honest.
          codeSplitting: {
            groups: [{ name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ }],
          },
        },
      },
    },
  }),
});
