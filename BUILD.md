# Building pact from source

This file is for two readers: a **store reviewer** (addons.mozilla.org asks for the source of any minified code and a way to rebuild it) and the **owner**, who ships three builds (Chrome Web Store, Firefox AMO, Edge Add-ons) plus a hand-installed beta. Reviewers: read "Reproduce the submitted build". Owner: read "Two kinds of build" and "Release checklist".

## Reproduce the submitted build

Tool versions this was built and tested with (newer patch versions of the same major should work; the lockfile pins every dependency):

| Tool | Version |
| --- | --- |
| bun | 1.4.0 (`bun --version`) |
| Node.js | 26.7.0 (`node --version`; WXT's CLI runs on Node, 20+ is enough) |
| WXT | 0.21.5 (from `bun.lock`) |
| Vite | 8.3.0 (from `bun.lock`) |

```sh
# 1. unpack pact-<version>-sources.zip and cd into it
# 2. install exactly what bun.lock says (also runs `wxt prepare` through the postinstall script)
bun install --frozen-lockfile

# 3. configuration — see "Environment variables" below. The two Supabase values are PUBLIC (they ship inside the extension);
#    the submitter pastes them in the "notes to reviewer" box of the submission. Put them in .env.local (copy .env.example):
cp .env.example .env.local        # then fill WXT_SUPABASE_URL and WXT_SUPABASE_PUBLISHABLE_KEY

# 4. build the Firefox package (WXT_GECKO_ID is the add-on id of the listing)
WXT_GECKO_ID=<the add-on id> bun run build:firefox
#    → .output/firefox-mv2/   (this folder is the extension; `bun run zip:firefox` zips it as .output/pact-<version>-firefox.zip)
```

The output folder is byte-for-byte what was submitted when the same environment values are used. This was checked: a build made from the unzipped sources zip in a different directory is identical, file by file, to a build made in the working tree (`diff -r` empty).

What the build does to the source — nothing hidden:

* **Minification** is WXT/Vite's default (the output is minified, not obfuscated: identifiers are shortened, nothing is encoded or encrypted, no string is assembled to hide behaviour). The source is what you unzipped; no source maps ship in the extension (a release check fails if one does).
* **One build-time rewrite of third-party code**, in `scripts/release/pdfjsPatch.ts`: pdf.js (the PDF tools) contains a core-js fallback `Function("return this")()` for finding the global object. It is unreachable (`globalThis` exists in every supported browser) but looks like `eval` to scanners, so the build replaces exactly that expression with `globalThis`, in pdf.js's main bundle and its worker. Nothing else is touched.
* **Tailwind** is told to scan only `src/` (see the top of `src/styles/globals.css`), so the stylesheet does not depend on files that are not in the sources zip.
* Only `WXT_*` environment variables are embedded. No other file outside this zip is read (`PRIVACY.md`, `TERMS.md` and `COMMUNITY_GUIDELINES.md` are bundled into the in-extension pages; they are in the zip).

### Environment variables

| Variable | Needed for | Value |
| --- | --- | --- |
| `WXT_SUPABASE_URL` | all builds | the project's public URL, `https://<ref>.supabase.co`. Public. Never a real value in this repo. |
| `WXT_SUPABASE_PUBLISHABLE_KEY` | all builds | the project's *publishable* key (`sb_publishable_…`), meant to be public (Row Level Security protects the data). **Never** the secret / service_role key — `bun run release:check` fails if one is in a build. |
| `WXT_GECKO_ID` | Firefox | the add-on id registered on addons.mozilla.org (e.g. `pact@yourdomain.com`). Without it a loud warning prints and the manifest carries an obviously-fake placeholder (`…@example.invalid`) which `release:check` rejects. |
| `WXT_HOMEPAGE_URL` | optional | https URL of the extension's public page → manifest `homepage_url`. Omitted when unset (never invented). |
| `WXT_EMAIL_SIGN_IN` | optional | `true` shows the email one-time-code sign-in (needs custom SMTP in Supabase). Default off. |
| `WXT_EXTENSION_KEY` | manual builds | overrides the pinned public key (see below). |
| `WXT_OMIT_KEY` | store builds | `1` leaves `key` out of the manifest; the `zip`, `zip:edge`, `zip:firefox` scripts set it. |

Without the two Supabase values pact builds and runs as a guest-only app (no accounts, no cloud features, no network requests to our backend).

## Two kinds of build

Chromium manifests may carry a `key` — a public key that fixes the extension ID. The IDs differ by purpose:

| | **Store build** | **Manual-install build** |
| --- | --- | --- |
| Command | `bun run zip` (Chrome Web Store), `bun run zip:edge` (Edge Add-ons) | `bun run zip:manual` |
| File | `.output/pact-<version>-chrome.zip`, `…-edge.zip` | `.output/pact-manual-<version>.zip` |
| `key` in manifest | **absent** — the store assigns the ID and refuses or ignores a `key` | **present** — the ID is the same on every machine, so the sign-in redirect `https://<id>.chromiumapp.org/` registered at Supabase keeps matching |
| Use | upload to the store | send to beta testers: `chrome://extensions` → Developer mode → *Load unpacked* (unzip first) |
| Check | `bun run release:check` | `bun run release:check:manual` (Chrome build only; unfinished `TODO(owner)` documents are warnings here, not errors) |

Never upload the manual zip to a store. Firefox has neither: its ID is `browser_specific_settings.gecko.id` (`WXT_GECKO_ID`), and the Firefox manifest never has a `key`. `bun run build` (no zip) makes a *manual-style* build with the key, for local loading. Both zip kinds build into `.output/chrome-mv3`, so run the matching `release:check` right after the zip you are about to ship.

Once the Chrome Web Store listing exists, its ID differs from the pinned one. Either keep using the pinned ID for dev and add the store ID's `chromiumapp.org` redirect at Supabase too, or set `WXT_EXTENSION_KEY` to the key the store shows (Package → View public key) so dev and listing share an ID.

## Commands

| Command | What it does |
| --- | --- |
| `bun run dev` / `dev:firefox` | dev server with hot reload |
| `bun run build` / `build:firefox` / `build:edge` | production build into `.output/chrome-mv3`, `firefox-mv2`, `edge-mv3` |
| `bun run zip` / `zip:edge` | store zips, no `key` |
| `bun run zip:firefox` | `pact-<version>-firefox.zip` **and** `pact-<version>-sources.zip` (the AMO source submission) |
| `bun run zip:manual` | Chrome build with the pinned key → `pact-manual-<version>.zip` |
| `bun run release:check` | the release gate for store builds (below); exit code 1 when anything would get the listing rejected |
| `bun run release:check:manual` | the same for the manual zip (expects the key) |
| `bun run check` | typecheck + Biome + tests |

### What the sources zip contains

An allow-list in `wxt.config.ts` (`zip.includeSources`), so nothing else can ride along: `package.json`, `bun.lock`, `wxt.config.ts`, `tsconfig.json`, `biome.json`, `.env.example`, `BUILD.md`, `PRIVACY.md`, `TERMS.md`, `COMMUNITY_GUIDELINES.md`, `src/`, `public/`, `scripts/`. Left out on purpose: `.env`, `.env.local` and every other env file, `.output`, `node_modules`, `.wxt`, `.git`, `.claude`, `.mcp.json`, `src/dev` (developer harness pages), test files, fixtures, signing keys, source maps. `bun run release:check` inspects the zip (`unzip -Z1`) and fails if a required file is missing or a forbidden one is present.

## Release checklist (owner)

1. Finish the `TODO(owner)` placeholders in `PRIVACY.md`, `TERMS.md`, `COMMUNITY_GUIDELINES.md`.
2. Register the Firefox add-on id; build with `WXT_GECKO_ID=… bun run zip:firefox`.
3. Optionally set `WXT_HOMEPAGE_URL`.
4. `bun run check`, then `bun run zip && bun run zip:edge && WXT_GECKO_ID=… bun run zip:firefox`, then `bun run release:check`.
5. Upload `pact-<version>-chrome.zip` (Chrome Web Store), `…-edge.zip` (Edge Add-ons), `…-firefox.zip` + `…-sources.zip` (AMO; paste the two public environment values and these build steps into the reviewer notes).

`bun run release:check` fails (exit 1) on any of:

* `TODO(owner)` left in `PRIVACY.md` / `TERMS.md` / `COMMUNITY_GUIDELINES.md` (or one of them missing)
* the Firefox add-on id is the placeholder or absent; `data_collection_permissions` missing or malformed; `strict_min_version` below 140; Chromium-only permissions or fields in the Firefox manifest
* a `key` in a store build (or in a store zip), no `key` in a manual build, a `key` in the Firefox manifest
* permissions, hosts, optional hosts or content-script matches that differ from `scripts/permissions.audit.json` (see below)
* name over 45 or description over 132 characters, a missing icon size or icon file, version different from `package.json`
* a CSP with `unsafe-eval` / `unsafe-inline` / a remote origin, `web_accessible_resources`, `externally_connectable`, `chrome_settings_overrides`, `update_url`, an all-sites host pattern
* a dev hook in `.output` (`swDev`, `fxDev`, `fxStep`, `memoryApi`, `__fixtures__`, `app-harness`, `chip-harness`, `wall-harness`), a source map, a Supabase secret key / `service_role` JWT / private key, a `<script src>` or `import()` of a remote URL
* a sources zip that lacks a required file or contains a forbidden one

It only warns about a missing `homepage_url` and a missing sources zip. The pure rules are in `scripts/release/checks.ts` with tests (`bunx vitest run scripts/release`).

## Permissions

The audited list per target is `scripts/permissions.audit.json`. `bun run release:check` and `scripts/release/permissionAudit.test.ts` compare the built manifest with it, so a new permission, host, optional host or content-script match cannot ship unnoticed: audit it here, then change the JSON in the same commit.

Audited 2026-11-25 (line numbers drift; search for the call). "Cannot narrow" means it was tried on paper and rejected for the reason given.

| Permission | Where it is used | Why it is needed / what was considered |
| --- | --- | --- |
| `storage` | `browser.storage.local/session`: `src/features/party/identitySync.ts` (publishes name / @username / picture path for the YouTube panel and toolbar popup), `src/features/party/vibeparty/background.ts` (room hand-off), `src/features/nowplaying/extension.ts`, `src/features/nowplaying/background.ts`, `src/lib/analytics/identity.ts` | Content scripts and the service worker cannot read the new-tab page's `localStorage`. Needed; no warning. |
| `topSites` | `src/lib/ext.ts` `getTopSites()` → Home "most visited" tiles (`src/features/home/ShortcutGrid.tsx`) and the search palette (`src/components/omnibox/useOmnibox.ts`) | Needed for that feature. **Could be made optional** (requested when the Settings switch "Most visited sites" is turned on): that removes a browsing-history line from the install prompt but changes Home for new users (they would start with starter shortcuts), so it is left as a product decision. |
| `favicon` | `src/lib/ext.ts` `faviconUrl()` (the `/_favicon/` endpoint) → site icons (`src/features/home/SiteIcon.tsx`) | Keeps site icons local instead of asking a third-party favicon service about every site you visit. Chromium only (Firefox: letter tile). |
| `search` | `src/lib/ext.ts` `webSearch()` and the omnibox handler in `src/entrypoints/background.ts` call `search.query` / `search.search` | Runs a query with the person's own default engine. It never changes the default search engine, home page or startup pages (`chrome_settings_overrides` is absent and release-checked). |
| `alarms` | `src/features/timer/background.ts`, `src/lib/ext.ts` `scheduleAlarm()`, `src/features/nowplaying/background.ts` | Focus-timer end fires with every pact tab closed; "Now playing" liveness sweep. Needed. |
| `notifications` | `src/features/timer/background.ts` | "Focus session complete" notification; clicking it opens the timer. (A second, unused `systemNotify` helper in `src/lib/ext.ts` was deleted.) |
| `identity` | `src/lib/ext.ts` `launchAuthFlow()` / `getAuthRedirectUrl()`, used by `src/lib/supabase/auth.ts` | "Sign in with GitHub / Google" through `identity.launchWebAuthFlow`. Does not request the `identity.email` permission or any Google profile scope. Needed. |
| `offscreen` | `src/features/party/vibeparty/background.ts` `offscreenBridge` → `/party-host.html` | Holds the watch-party Realtime connection and the optional "now playing" publisher, which need the Supabase session (in the extension's `localStorage`, unavailable to a service worker) and must outlive an idle service worker. Chromium only; Firefox runs the same host in its persistent background page. |
| `scripting` | `src/features/nowplaying/scripts.ts` (`registerContentScripts`, `executeScript`) | Registers the music-tab content script at runtime, only after the person turns "Detect music in this browser" on and grants the optional host permissions. Using a static content script instead would put six music sites in the install prompt. No warning. Chromium only. |
| host `https://www.youtube.com/*` | `tabs.query({ url })` and `tab.url` reads in `src/features/party/vibeparty/background.ts`; the toolbar popup reads the active tab's address and title (`src/features/party/PopupCard.tsx`); the static content script matches the same pattern | A tab's address is readable only for hosts the extension may access. **Cannot narrow**: YouTube is a single-page app, so the content script must already be on `www.youtube.com/*` when someone navigates from the home page to `/watch`. `studio.`, `music.`, `accounts.` and embeds are deliberately not matched. |
| optional hosts (6 music players) | `src/features/nowplaying/extension.ts` `requestMusicAccess()` — asked once, from the Settings switch, with a user gesture | `open.spotify.com`, `music.youtube.com`, `soundcloud.com`, `music.apple.com`, `www.deezer.com`, `tidal.com`: exact hosts, nothing wider. Revocable at `chrome://extensions`. |

Not requested, and release-checked not to appear: `tabs`, `activeTab`, `history`, `bookmarks`, `cookies`, `webRequest`, `declarativeNetRequest`, `downloads`, `clipboardRead`, `<all_urls>`, `web_accessible_resources`, `externally_connectable`, `chrome_settings_overrides`.

### The offscreen document's declared reason

`reasons: ['LOCAL_STORAGE']` (`src/features/party/vibeparty/background.ts`). That is accurate: the page reads and writes `window.localStorage` for the Supabase session, its stable client id, its saved party state and the published identity (`src/features/party/vibeparty/host-page.ts`, `src/lib/supabase/client.ts`). No other reason in Chrome's list describes it (it plays no audio, parses no DOM, holds no media). The justification string also says the page keeps a Realtime connection alive, so a reviewer reading either sees the same story.

### Manifest facts

`minimum_chrome_version` 120 (the bundled pdf.js legacy build calls `Promise.withResolvers`, Chrome 119; `runtime.getContexts`, used to find the offscreen document, is 116). The number lives in `scripts/release/manifest.ts` (`MIN_CHROME_VERSION`) and a test holds this file and the README to it. Content security policy: not declared, so the browser default applies (`script-src 'self'`; Chromium's default also allows WebAssembly) — no remote or inline script, and `release:check` rejects any CSP that adds them. No `web_accessible_resources`, no `externally_connectable`, no `incognito` key (the default: pact is off in private windows until the person allows it). `chrome_url_overrides.newtab` replaces the new tab page — the product itself; `action` opens the quick-capture popup (`capture.html`); `omnibox` keyword `pact`. Icons 16/32/48/96/128 are in `public/icon/`.

## Firefox

* **Build**: WXT builds Firefox as Manifest V2 (`firefox-mv2`) with a persistent background page. addons.mozilla.org accepts MV2 and MV3; MV2 is kept because it builds cleanly and lets the watch-party host live in the background page (an MV3 Firefox event page is suspended when idle).
* **Manifest differences from Chromium**: no `key`, no `minimum_chrome_version`, no `favicon` / `offscreen` / `scripting` permissions (Firefox does not have them), `browser_action` instead of `action`, `_execute_browser_action` instead of `_execute_action`, the music hosts under `optional_permissions`.
* **What degrades**: site icons fall back to the letter tile (no `_favicon` endpoint). Nothing else is switched off: VibeParty and "Now playing" run in the background page.
* **`browser_specific_settings.gecko`**: `id` from `WXT_GECKO_ID`; `strict_min_version` 140.0 and `gecko_android.strict_min_version` 142.0 (the first versions with built-in data-collection consent); `data_collection_permissions`: `required: ["none"]` (the guest features send nothing, so nothing is required) and optional: `locationInfo` (the place typed into a weather widget), `personallyIdentifyingInfo`, `authenticationInfo`, `personalCommunications` (account: name, email, @username, picture, social links, sign-in, notes and messages kept on the account), `browsingActivity`, `websiteContent`, `websiteActivity` (watch parties: the YouTube video id and title and play / pause / seek, shared with the room; "Now playing": the track a music tab reports), `technicalAndInteraction` (the anonymous usage counter). Source: Mozilla's "Firefox built-in consent for data collection and transmission" (extensionworkshop.com, page updated 2026-10-18) and the MDN `browser_specific_settings` page (modified 2026-10-30), read 2026-11-25.
* **The promise behind "optional"**: `src/lib/dataConsent.ts` asks for the category (a single browser prompt, from the click) before sign-in, before a watch party starts or joins, together with the music-site permission for "Now playing", and stops the usage counter when `technicalAndInteraction` is off. Withdrawing a category later in about:addons is honoured too: the usage counter re-checks it every time it is about to send, and `consentGatedFetch` (the Supabase client's `fetch`) re-checks the account categories on every request, answering a refusal instead of sending. Declined → nothing is sent and the person is told where to switch it on.
* **Lint**: `bunx web-ext lint --source-dir .output/firefox-mv2 --self-hosted` → 0 errors; the remaining warnings are in third-party code (react-dom `innerHTML`, micromark's entity decoder, pdf.js's `import(workerSrc)`, all fixed strings or the extension's own bundled worker).
* **Android**: pact replaces the new tab page and uses the omnibox, neither of which exists in Firefox for Android. The manifest declares `gecko_android` only because Mozilla's linter requires it with `data_collection_permissions`; untick "Firefox for Android" on the AMO listing.
