# Store listing — ready to paste

Text for the Chrome Web Store, Firefox AMO and Microsoft Edge Add-ons. Everything here is written to be **true of the code today**
(see `docs/COMPLIANCE.md` for the evidence). If a feature changes, change this file in the same commit. Placeholders are marked
`TODO(owner)`; `bun run release:check` lists every one that is left, with line numbers.

Limits and field names were read from the stores' own pages on **2026-11-25** (links in `docs/COMPLIANCE.md`). Dashboards change; if a
field is missing or renamed, trust the dashboard and tell the next person.

- [Common text](#common-text)
- [Chrome Web Store](#chrome-web-store)
- [Firefox (addons.mozilla.org)](#firefox-addonsmozillaorg)
- [Microsoft Edge Add-ons](#microsoft-edge-add-ons)
- [Screenshots, video and promo tiles](#screenshots-video-and-promo-tiles)
- [Do say / do not say / do not do](#do-say--do-not-say--do-not-do)

## Common text

**Name:** `pact` (the manifest `name`; Chrome allows at most 45 characters). Do not add keywords to it.

**Summary / short description** (the manifest `description`; Chrome allows at most 132 characters — this one is 127):

```
A new tab with search, notes, tasks, a focus timer and tiny tools. Optional: private communities and watching YouTube together.
```

The manifest's `description` is this exact line (`DESCRIPTION` in `scripts/release/manifest.ts`, used by `wxt.config.ts`; a test keeps the two
equal), so the store, the manifest and this file say the same thing — and the word "chat" is not mistaken for 1:1 messaging with strangers. The
"Direct messages" tab is a local simulation and is not in the summary on purpose.

**Category** (confirm in each dashboard's drop-down — names change): Chrome *Productivity*; Edge *Productivity*; Firefox *Tabs*
(and, as the second of at most two, *Productivity* or *Social & Communication* — whichever the AMO list offers).

**Support URL / website:** `TODO(owner): support page or the repository URL (https)`. **Support email:** `TODO(owner)`.
**Privacy policy URL:** `TODO(owner): https URL where PRIVACY.md is published` (the same text is bundled as `privacy.html` inside the extension,
but the stores need a public https link). **Terms URL / Guidelines URL** (optional but recommended, UGC product): `TODO(owner)` for `TERMS.md`
and `COMMUNITY_GUIDELINES.md`.

**Price:** free. Nothing is paid, there are no in-app purchases, no ads and no affiliate links. If that ever changes, the listing, the
policy and the store's payment fields must change first (`docs/COMPLIANCE.md` → Monetisation).

**Age:** 13+ (the Terms say 13 or the age of digital consent where higher).

### Detailed description (paste into Chrome "Description", Edge "Description" and AMO "Description")

> **pact replaces your new-tab page with a fast, calm start page that is yours.**
>
> Search with your browser's default search engine, jump to your most-visited sites, jot a note, keep a task board, start a focus
> timer and use small tools that run entirely on your device — all on the page you already open a hundred times a day.
>
> **Search and tools work without an account.** As a guest you get search, your shortcuts, the built-in tools and the camera, and
> nothing you make leaves your device. Sign in with GitHub or Google for notes, tasks, the focus timer, styles and settings, and
> the social parts.
>
> **On your new tab**
> - A search box that is also a calculator and unit converter, with shortcuts for sites you use (`!yt lofi`).
> - Notes (Markdown, notebooks, pins) and a Kanban board. Notes sync to your account if you sign in.
> - A focus timer that keeps running when the tab is closed, with your own timers and a session history.
> - Tools: password generator, QR codes, colour and contrast, text and encoders, image compressor, and PDF tools (merge, split,
>   crop, sign, compress) — they run on your device.
> - Make it yours: light and dark, several styles with optional animated wallpapers (or your own picture or video, kept on your
>   device), fonts, accent colours, corner roundness, and layouts from minimal to dashboard.
> - A Home you arrange yourself (needs an account): drag, resize and place the clock, search and more than 30 widgets, from habits,
>   calendar and sticky notes to weather, currency and Hacker News. Widgets that go online ask their service directly, and only once
>   you add them.
> - A camera studio for photos and short videos that stay on your device.
> - Discover: news and articles from sources you choose, read inside pact (needs an account).
>
> **Optional, with an account**
> - **Communities:** private, invite-only groups for a class, team or friends, with channels, replies, reactions, images, GIFs and
>   short videos. Moderators can hide messages and remove people; every message and person has a Report button.
> - **Activity:** a short note that lasts 24 hours, hearts and comments from the people you chose. You decide who can see it, and you can
>   mute or block anyone.
> - **VibeParty:** watch a YouTube video in sync with friends who have pact — play, pause and seek stay together, with chat and a queue.
> - **Now playing (off until you turn it on):** show the song playing in a music tab on Home, and share it only if you choose to. It asks
>   your browser for access to the music site first.
>
> **What pact is not.** The "friends" in *Direct messages* are a local demo that runs on your device — real conversations happen in
> Communities and in private replies about someone's note or song. pact is not end-to-end encrypted. It has no ads, no third-party
> trackers and no paid features. It counts which features are used, anonymously and never what you write, and you can switch that off
> in Settings.
>
> **You are in control.** Export a backup, erase everything on your device, and delete your account from inside pact. For 13 and over.
> Not affiliated with or endorsed by YouTube, Spotify, GitHub, Google or KLIPY. Their names belong to their owners.
>
> Privacy policy, terms and community guidelines: `TODO(owner): links`.

(Edge needs at least 250 and at most 10,000 characters; this is well inside that.)

**Single-purpose statement** (Chrome *Privacy practices → Single purpose*; Edge *Privacy → Single Purpose Description*):

> pact replaces the browser's new-tab page with a personal start page: a search box that uses the browser's default search engine,
> shortcuts and most-visited sites, notes, tasks and a focus timer. Its optional features all live on or hang off that page — a
> toolbar popup and shortcut for quick capture, invite-only communities and 24-hour notes with the people you choose, watching a YouTube
> video in sync with friends, and showing the song playing in a music tab — and the extension counts anonymous feature usage to find
> what breaks.

> **Honest risk:** this is a broad purpose for a store that asks for "narrow and easy to understand". The new-tab override itself is
> expressly fine; the social features, the YouTube content script and the music sites are what a reviewer may question. See
> `docs/COMPLIANCE.md` → *Single purpose*. If a reviewer says no, the likeliest remedy is to ship those features in a second
> extension — plan for it, do not argue about it.

## Chrome Web Store

### Store listing tab

| Field | Value |
| --- | --- |
| Name | `pact` |
| Summary | the 127-character line above |
| Description | the detailed description above |
| Category | Productivity |
| Language | English |
| Store icon | 128×128 PNG (`public/icon/128.png`) — the page asks for the artwork to be 96×96 with 16 px of transparent padding |
| Screenshots | 1280×800 (up to five; the store scales them to 640×400) — see the shot list |
| Small promo tile | 440×280 (optional, but listings without one rank after those with one) |
| Marquee | 1400×560 (optional; only needed to be featured) |
| Official URL / Homepage | `TODO(owner)` |
| Support URL | `TODO(owner)` |
| Mature content | `TODO(owner)`: decide. The guidelines ban sexually explicit content and there is a Report button, but this is user-generated content; answer conservatively and re-read the store's definition on the day |
| Visibility | start **Unlisted**, then switch to **Public** once the reviewer test accounts and every screen have been checked |

### Privacy practices tab

**Single purpose description:** the statement above.

**Permission justifications** — one plain sentence each (paste into the field with the permission's name):

| Permission | Justification |
| --- | --- |
| `storage` | Saves your settings and, for the YouTube watch-together panel and toolbar popup, a copy of who you are signed in as (display name, @username, picture file name) and a random anonymous install ID for the usage counts; it is removed when you sign out. |
| `topSites` | Shows your most-visited sites as tiles on the new tab page; read on your device and never uploaded. |
| `favicon` | Draws site icons from the browser's local cache instead of asking a third-party icon service. |
| `search` | Runs the search box with your browser's default search engine; pact never changes it. |
| `alarms` | Lets the focus timer finish and notify you even when no pact tab is open. |
| `notifications` | Tells you when a focus session or break ends while pact is not in front. |
| `identity` | Opens the GitHub or Google sign-in window (`identity.launchWebAuthFlow`); it gives pact no access to your browser profile or email. |
| `offscreen` | Keeps the live watch-together connection (and, if you share it, Now playing) running in a hidden extension page, because the browser stops the idle background worker; the page shows nothing and reads nothing from other sites. |
| `scripting` | Registers pact's small music-tab script at runtime, only after you turn on "Detect music in this browser", and removes it when you turn it off. |
| Host access `https://www.youtube.com/*` | Shows the watch-together panel and button on YouTube video pages, finds an open YouTube tab to start a party in, and lets the toolbar popup read the title and address of the YouTube video you are on. It reads nothing on other sites. |
| Optional host access `open.spotify.com`, `music.youtube.com`, `soundcloud.com`, `music.apple.com`, `www.deezer.com`, `tidal.com` | Only if you turn on Now playing: reads the track title, artist, album and cover of the song playing in a tab on those sites. They are optional — not requested at install; the browser asks when you flip the switch, and you can take access back at `chrome://extensions`. |

**Are you using remote code?** → **No, I am not using remote code.** All logic ships in the package; no remote scripts, no `eval`, no
remotely loaded libraries or fonts. The network is used for data only (the account's rows, the public list of feature switches that
turns features on or off — asked for at start-up and at most every 10 minutes while a pact page is visible, an anonymous request whose answer holds no personal data and is cached on the device, and which only switches interface features on or off, never code — news feeds fetched by our server, GIF search results). Evidence: `docs/COMPLIANCE.md` → *Remote code*.

**Data usage — what do you collect?** Tick these (the data is collected only if the person signs in or uses the feature, except the usage counts):

| Category | Tick | What it is, in the store's terms |
| --- | --- | --- |
| Personally identifiable information | **Yes** | Name (display name), email address (from the sign-in), @username, profile picture, bio and social links — only if you sign in. |
| Health information | No | — |
| Financial and payment information | No | — |
| Authentication information | **Yes** | The sign-in session (access token) of the account, kept by the extension and the account service. No passwords exist. An API key a person attaches to a widget is kept in their browser and sent only to its own service. |
| Personal communications | **Yes** | Community messages, replies, comments and private replies about notes — needed to deliver them. (The lead brief did not list this, but messages are stored, so it must be ticked.) |
| Location | `TODO(owner)` — decide | pact never asks for location and does not store IP addresses. A weather widget sends the place the person typed in to the weather service (`PRIVACY.md` §3d), which is a reason to tick it. The anonymous usage counts include the time-zone **name** (for example `Asia/Kolkata`), which is a coarse region. Either tick this box, or remove the time zone from the counts (`src/lib/analytics`) and leave it unticked. Do not leave it as an unexamined "No". |
| Web history | `TODO(owner)` — decide | The "most visited" list stays on the device. A watch-together room shares the title and address of the YouTube video you are watching with the people in that room only while a party runs, and nothing is saved. Recommended: tick it (over-disclosing is not penalised; under-disclosing is). Keep the answer consistent with Firefox (`browsingActivity` is declared there). |
| User activity | **Yes** | Anonymous counts of which features are used (event names with a few short values from a fixed list; never what you write or search, no IP address). |
| Website content | **Yes** | The YouTube video's title and playback state in a watch party, and the title/artist/album/cover of the track in a music tab — only when you use those features (the track is sent to the account only if you choose who may see it). |

**Certifications** (tick all three; wording as the dashboard shows it — read it before ticking, because it is the legal statement):

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

These are true today. They stay true only while pact has no ads, no data broker and no analytics company: any such change must come
with a policy change *before* it ships (`docs/COMPLIANCE.md` → User data).

**Privacy policy URL:** `TODO(owner)`.

**Limited Use disclosure** (the store requires an affirmative statement on a site you control; put this on the page that hosts the
policy, or in the policy — it is already in `PRIVACY.md` §4):

> pact's use of information received from your browser and your account adheres to the Chrome Web Store User Data Policy, including the
> Limited Use requirements. We use it only to provide and improve the features described in the privacy policy, never for ads, never
> sold, and people at pact read it only for the reasons the policy lists.

### Notes for the reviewers (Chrome "Test instructions" in the Distribution tab; Edge "Notes for certification"; AMO "Notes to Reviewer")

pact works as a **guest** with no account, and everything below the line "Sign in" needs an account. Sign-in is **GitHub or Google only**
(no passwords; the email-code option is off), so the reviewers need real accounts for those two providers. Create **dedicated** test
accounts for this — a fresh GitHub account and a fresh Google account — **without 2-step verification or sign-in challenges that would
lock a reviewer out**, and keep them alive for as long as the review can take. Paste:

```
Test accounts (dedicated to review; please do not delete the accounts or change their profiles):
  GitHub:  TODO(owner): username / password
  Google:  TODO(owner): email / password
  Second account for the invite test: the other provider above.

Guest (no account) — Home, search, Tools and Camera, which all work offline:
  1. Open a new tab. Press ⌘K / Ctrl+K and type "15% of 240" — a calculator answer appears.
  2. Type "qr" to open the QR code tool, and "cam" to open the camera.
  Notes, Kanban, Focus and Settings ask you to sign in.

Sign in (the sign-in screen offers GitHub and Google):
  3. Approve the provider page. The extension's redirect is https://kkjbfallganmejcadkcdhppaokcnkefp.chromiumapp.org/  (TODO(owner): replace
     with the store-assigned ID if it differs — `bun run redirect-urls` prints every address, and each one must be in Supabase's redirect allow-list). On first sign-in pact shows a welcome form: choose a name and @username.
  4. Notes: add a note. Focus: start a 1-minute timer. Settings → Appearance → Style: pick another style.
  5. Chat → Communities → the + button ("Join or create a community") → Create a community; copy the invite; sign in with the second account in another browser profile and join.
     Post a message, a reaction and a GIF (the GIF picker needs the server function; it shows "GIF search isn't set up yet" if the key is missing).
     Use the Report button on a message; the reported person is never told who reported.
  6. Home → the handle at the bottom ("Activity"): post a 24-hour note; heart and comment from the second account.

Optional features:
  7. VibeParty: open any normal YouTube watch page; click the pact toolbar button → "Watch together". In the second profile paste the invite.
  8. Now playing: Settings → Profile → "Detect music in this browser" → allow. Play a track on soundcloud.com or music.youtube.com (works
     without logging in). The song appears on Home. "Share with" defaults to Nobody.

Notes:
  - "Direct messages" with the named friends are a local simulation — by design, labelled in the privacy policy.
  - Feature switches: the extension asks our server at start-up (and at most every 10 minutes while a page is visible) for a public on/off list that can switch features off remotely — data only, cached on the device, never code. Nothing is hidden behind a login we did not give you.
  - Settings → Delete my account removes an account. Please use the throwaway account TODO(owner): third test account for that, not the two above.
  - Source and build instructions (Firefox): see the "Firefox" section of the notes.
```

Before pasting: run every step yourself on a build made the way the store build is made, in a clean browser profile. A step that fails
for the reviewer is the most common cause of avoidable rejection.

## Firefox (addons.mozilla.org)

**Summary** (AMO allows 250 characters): reuse the 127-character summary.

**Description:** reuse the detailed description. AMO supports a small Markdown subset (bold, italics, links, lists) and has no practical
length limit.

**Categories:** at most two for Firefox, at most two for Android (confirm names in the form). **Support email:** required at minimum.
**License:** `TODO(owner): choose a licence — the owner's decision. pact's source code is public on GitHub but no licence has been granted yet; AMO asks for one, so confirm in the form what it accepts. Do not claim an open-source licence the repository does not carry`. **Privacy policy:** paste the full
text of `PRIVACY.md` into the policy field (AMO asks for the text in the listing even if it is hosted elsewhere).

**Add-on ID:** the manifest needs `browser_specific_settings.gecko.id`. The build uses a placeholder until `WXT_GECKO_ID` is set, and
`bun run release:check` fails while it is there (`scripts/release/manifest.ts`). `TODO(owner): choose the ID, e.g. pact@<your domain>`
(an email-like string; it cannot change after the first signed version).

**Data collection** (`data_collection_permissions`, built into Firefox 140 desktop / 142 Android; required for all new add-ons since
2025-11-03 per Mozilla's page). the guest features (search, shortcuts, tools, camera) send nothing, so nothing is *required*:

| Setting | Value | Why |
| --- | --- | --- |
| `required` | `["none"]` | The guest features run on the device; nothing leaves the browser without a choice. |
| `optional` | `personallyIdentifyingInfo`, `authenticationInfo`, `personalCommunications` | Signing in; notes and messages the account stores. |
| `optional` | `locationInfo` | The weather widget: the place typed in by hand, sent to the weather service. |
| `optional` | `browsingActivity`, `websiteContent`, `websiteActivity` | Watch parties (the YouTube video's id, title and playback state) and Now playing (the track the music tab reports). |
| `optional` | `technicalAndInteraction` | The anonymous usage counter and error classes. Mozilla only allows this category as optional. |

Mozilla only allows technical and interaction data as an **optional** category, so on Firefox pact must send the counts only when that
permission is granted (`src/lib/dataConsent.ts`): the counter asks the browser again right before every send, so withdrawing it in
about:addons stops the counts at once. This differs from Chrome and Edge, where the counts are on by default after a first-run notice (a
non-blocking message with a one-click **Turn off**, shown before anything is counted) and a switch in Settings — say so in the notes for the
reviewer if asked.

### Source code submission (AMO requires it for bundled code)

Upload the sources archive produced by `bun run zip:firefox` (it is `.output/pact-<version>-sources.zip`: an allow-list of what is needed to
rebuild — `package.json`, `bun.lock`, `wxt.config.ts`, `src/**`, `public/**`, `scripts/**`, the three policy `.md` files; no `.env`, no secrets;
200 MB limit). Paste into *Notes to Reviewer*:

```
Build environment: macOS or Linux (tested on macOS), Bun 1.4.0 (open source: https://bun.sh; `npm install -g bun@1.4.0`) and
  Node.js (tested with 26.7.0; WXT's CLI needs 20 or later). The bundler is WXT 0.21.x (Vite). No minifier other than Vite's own; no
  obfuscation. BUILD.md in the archive has the same steps and the table of environment variables.

Steps (from the root of the unpacked sources archive):
  1. bun install --frozen-lockfile
  2. cp .env.example .env.local   # then set the two PUBLIC values below; they are baked into the bundle
       WXT_SUPABASE_URL=TODO(owner): the project URL
       WXT_SUPABASE_PUBLISHABLE_KEY=TODO(owner): the publishable (anon) key — public by design, protected by row-level security
       WXT_EMAIL_SIGN_IN=false
  3. WXT_GECKO_ID=TODO(owner): the add-on id  bun run zip:firefox
  4. The package is .output/pact-<version>-firefox.zip; compare .output/firefox-mv2/ with the uploaded add-on.

Notes: the manifest, permissions and per-permission justification are in BUILD.md. The three .md policy files are bundled into the
privacy / terms / guidelines pages. No remote code is loaded. Test accounts and a walk-through are in the Test instructions text above.
```

Before each upload: do these steps yourself in a clean checkout, in a clean directory, and diff your `.output/firefox-mv2/` against the
one inside the zip you are uploading. **Reviewers rebuild and compare — any difference can cause a rejection.**

Mozilla policy updates on **2026-12-01** (the page says only "Add-on Policies Preview (Dec 1, 2026)", without the contents): read it the
day it lands, before the first submission if possible.

## Microsoft Edge Add-ons

Partner Center, Edge programme (registration is free). The package is the **Chrome build** (`bun run zip`, or `zip:edge` if it exists in
`package.json` by then): no pinned `key` — the store assigns the ID.

| Field | Value |
| --- | --- |
| Visibility | **Hidden** first (reachable only by the listing URL), then **Public** |
| Markets | all (or pick) |
| Category | Productivity |
| Website | `TODO(owner)` (must be your own page, not the store listing) |
| Support contact | `TODO(owner)` |
| Mature content | `TODO(owner)` — same decision as Chrome (user-generated content counts) |
| Description | the detailed description (250–10,000 characters) |
| Logo | 300×300 (minimum 128×128), 1:1 |
| Screenshots | up to 6; 1280×800 or 640×480 |
| Small / large tile | 440×280 / 1400×560 (optional) |
| Search terms | up to 7 terms, 30 characters each, not shown to people — e.g. `new tab`, `notes`, `focus timer`, `tasks`, `start page` |
| Privacy | the same single purpose, permission sentences, "no remote code", data categories and certifications as Chrome |
| Notes for certification | the reviewer notes above (certification can take up to seven business days) |

Edge policy points to watch (1.1.2 / 1.5.x / 2.12): do not reference other browsers in the listing; keep the privacy policy about Edge as
well; transferring the extension to another owner needs the users' prior consent; the "Mature" answer must account for user-generated
content.

## Screenshots, video and promo tiles

Size **1280×800** for all (Chrome: up to five, square corners, no padding; Edge up to six; AMO no practical limit). Use a **clean browser
window**, real pact UI, no device frames, no text baked into the picture beyond a caption you add in the listing. Show **demo data labelled
as demo** (never fake "real users"; invented names are fine, but they must not look like endorsements or real people).

| # | Show | Caption (the listing caption; one line) |
| --- | --- | --- |
| 1 | Home with a style and its animated wallpaper (Ultramarine or Dusk), search box with an effect, clock, widgets | Your new tab, your style. |
| 2 | Home with the Activity sheet pulled up (a note with hearts and comments, "who is listening") | Short notes that last 24 hours, for the people you choose. |
| 3 | Chat → Communities: a channel with replies, a reaction and a GIF; moderator tools visible | Private communities for classes, teams and friends. |
| 4 | VibeParty panel over a YouTube video with the member list and queue (use a video you may show; do not crop out YouTube's name to imply it is pact's) | Watch a YouTube video in sync with friends. |
| 5 | Discover reader with a story open | Read the news and blogs you choose, without leaving the tab. |
| 6 | Settings → Appearance → Style cards and wallpaper (or Notes + Kanban) | Make it yours: styles, fonts, wallpapers, roundness. |

(Chrome takes five: drop #6 or merge it into #1. Keep "Direct messages" with the demo friends **out** of every screenshot, so nothing
suggests real 1:1 messaging.)

**Promo video (optional; Edge accepts a YouTube link, Chrome a YouTube link too):** 30–45 seconds, no music you do not own, screen
recording of: new tab → switch style → note → Activity note → party starting. Voice-over or captions must not say "best", "#1" or
anything about "friends online right now".

**Small promo tile 440×280** — text on the tile: `pact` / "A new tab that's yours." / the logo. **Marquee 1400×560** — the same, with the Ultramarine wallpaper. No
screenshots of other companies' sites or logos on a tile.

## Do say / do not say / do not do

**Do say**

- Free, no ads, no third-party trackers; counts its own usage anonymously and lets you switch it off.
- Search, shortcuts, tools and the camera work as a guest; everything else needs a free account.
- 13 and over. Delete your account from inside pact. Export a backup.
- "Watch YouTube together" and "show the song playing" are optional and the music one is off until you turn it on.
- What you can verify in the code and the policy; nothing else.

**Do not say**

- "End-to-end encrypted", "private messages" (for anything but what exists: community messages are stored on our server and readable by us if
  we must), "secure messaging", "anonymous" (accounts have names), "military-grade".
- "Chat with friends" / "friends online" in a way that suggests the Direct-messages demo is real. Direct messages with the named friends
  are a local simulation; the listing must not claim otherwise.
- "Best", "#1", "fastest", "most popular", "top-rated", "award-winning", "as seen on" — or any ranking or store-status claim.
- "Official", "for YouTube", "Spotify integration", "powered by KLIPY" (unless KLIPY's terms ask for that wording — `TODO(owner)`: read them), or
  any wording that implies YouTube, Spotify, Apple, Deezer, Tidal, SoundCloud, GitHub, Google or KLIPY endorse or made pact. Name them only as plain
  facts ("watch a YouTube video", "the song playing in a music tab"), never in the extension's name, icon or tile.
- "Free forever", "no data collected" (the counts and the account are data — the listing must match the privacy tab), "no permissions needed".
- Anything about money, crypto, gambling or "earn". Anything about "bypass", "unblock", "download videos".

**Do not do**

- No keyword stuffing: do not list brands, sites or regions in the description to catch searches; the Edge search terms are the only place for
  keywords and they must be relevant.
- No misleading screenshots: no mock users presented as real, no fake counts ("10,000 friends"), no unreleased features, no other brands'
  UI as if it were pact.
- No fake or incentivised reviews, no asking friends to rate five stars in bulk, no review gates. Do not pre-fill review text or require a review
  to unlock anything (Firefox says so explicitly).
- No contacting reviewers through the dashboard to push for speed. Do not resubmit the same package repeatedly.
- No `homepage_url`, support or privacy link that returns an error on the day of submission (broken links are a rejection reason).
- Do not change the permissions, the data you collect or what the listing claims without changing the privacy tab and the policy first.
