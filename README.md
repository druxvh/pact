# pact

A new-tab extension for **teams, classes and friends**: notes, a kanban board, a focus timer, tiny private tools, optional private communities — and a *watch YouTube together* mode — on the page you already open a hundred times a day.

Local-first, no ads and no third-party tracking (pact counts its own usage anonymously — and you can switch that off; see [docs/METRICS.md](docs/METRICS.md)). Built with WXT, React 19, Tailwind v4, Base UI and Motion.

**Shipping it?** The store text is [docs/STORE_LISTING.md](docs/STORE_LISTING.md), the policy checklist is [docs/COMPLIANCE.md](docs/COMPLIANCE.md), and `bun run release:check` says what still blocks a store submission (placeholders, stale builds, wrong permissions). The legal pages are [PRIVACY.md](PRIVACY.md), [TERMS.md](TERMS.md) and [COMMUNITY_GUIDELINES.md](COMMUNITY_GUIDELINES.md) — also bundled as offline pages in the extension (`privacy.html`, `terms.html`, `guidelines.html`).

## What's real and what's a demo

| Area | State |
| --- | --- |
| Home, Notes, Kanban, Focus, Tools, Settings | **Real.** Stored on your device (local storage / IndexedDB). Notes also sync to your account when you sign in (below); the rest stays on the device. Back up, preview and restore from Settings → Your data. |
| Communities | **Real**, Supabase-backed: invite-only groups with channels, moderation and safety tools (below). |
| VibeParty (watch together) | **Real.** Signed-in people start a party from the toolbar button or the page, and join each other's from anywhere through Supabase Realtime — no server to run. Everyone appears as their account (name, @username, picture). |
| Now playing | **Real, optional, off by default.** The song playing in a music tab (Spotify, YouTube Music, SoundCloud, Apple Music, Deezer, Tidal) is read in the browser — no Spotify/OAuth — and shown on Home; shared only if you sign in and choose who sees it. Needs `supabase/pending-setup.sql` for sharing. The demo friends in Direct messages have made-up tracks. |
| Activity | **Real, optional, needs an account.** 24-hour notes (a short line and/or a song), hearts on notes and on the song someone is listening to, public comments under notes, and a small real inbox of likes / comments / replies. Who sees your notes is your setting (default: people in your communities). Needs `supabase/pending-setup.sql`; until it is applied the feature quietly shows nothing. The demo friends in Direct messages are still simulated; activity messages are real. |
| Trust & safety | **Real**, Supabase-backed: **Delete my account** from inside the app, a **Report** button on messages, people, notes, comments and communities (the owner reads them in a private dashboard), mute/block for Activity, and **feature flags** (a public list the owner can use to switch a feature off without an update). See [Trust and safety](#trust-and-safety). Needs `supabase/pending-setup.sql`. |
| Chat & friends | **Two halves.** *Communities* are real (above). *Direct messages with the demo friends* are **a working UI over a simulated backend**: friends are bots that reply, show typing indicators and "accept" requests, and nothing is sent to anyone. All of that lives in one file — `src/store/demoServer.ts` — so swapping in a real realtime backend doesn't touch any view. **A store listing must not claim real 1:1 messaging** ([docs/STORE_LISTING.md](docs/STORE_LISTING.md)); real conversation today is Communities and private replies about notes and songs. |

## Quick start

```bash
bun install
bun run dev        # WXT opens a dev browser with the extension loaded, with hot reload
```

To load a production build by hand: `bun run build`, then open `chrome://extensions`, enable *Developer mode*, *Load unpacked* → `.output/chrome-mv3`.

Requires Bun 1.x and a Chromium browser (Chrome 120+). A Firefox build exists too — see [Browsers](#browsers).

| Script | What it does |
| --- | --- |
| `bun run dev` / `dev:firefox` | Dev browser with hot reload |
| `bun run build` / `build:firefox` / `build:edge` | Production bundle in `.output/` (keeps the pinned manifest `key`) |
| `bun run zip` / `zip:edge` / `zip:firefox` | Store-ready archives (leave the pinned manifest `key` out — see [Stable extension ID](#stable-extension-id)); `zip:firefox` also writes the sources archive AMO asks for |
| `bun run zip:manual` | The hand-install beta build: the Chrome build **with** the pinned `key`, so sign-in works on testers' machines. Never upload it to a store (it pins the extension ID; see [BUILD.md](BUILD.md)) |
| `bun run release:check` | The release gate: no `key` in a store build, a real Firefox add-on ID, permissions equal the audited list, no placeholders in the legal documents, no dev leaks |
| `bun run check` | Typecheck (TypeScript 7) + Biome + tests — run before committing |
| `bun run test` / `test:watch` | Vitest |
| `bun run lint` / `lint:fix` | Biome |
| `bun run test:db` | Row-level-security and trigger tests against the real migrations in a local PostgreSQL (PGlite) |
| `PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints` | The "release readiness" tests: fail while a `TODO(owner)` placeholder is left in the privacy policy, terms or community guidelines. Skipped in normal runs; switch it on before every submission |

## What's inside

| Page | Highlights | Go there |
| --- | --- | --- |
| **Home** | A search box that is also a calculator and converter (`15% of 240`, `10 km in mi`, `time in tokyo`, `days until dec 25`, colours, `uuid`, `roll d20`, `password 20`), searches sites with bangs (`!yt lofi`, or `yt` then <kbd>Tab</kbd> for a site chip) and captures (`timer 25`, `note: …`, `task: …`; sign-in required). Brand-icon shortcuts, most-visited sites, a choice of clocks and optional widgets (see below) | `g h` |
| **Notes** | Notebooks, Markdown editor with live preview, tick checkboxes in the preview, autosave, pins, undo | `g n` |
| **Kanban** | Drag-and-drop with live reordering, priorities, due dates, task details, filters, progress | `g k` |
| **Focus** | Pomodoro that survives navigation and closed tabs (alarms + notification), session history and streaks. **Your own timers**: name, length (1–120 min) and an icon or any emoji, one tap away; the icon follows the session into the ring, the top-bar pill and history | `g t` |
| **Tools** | Calculator, unit converter, colour + contrast, text tools, encoders, password generator, QR codes, image compressor, random picker — and PDF tools: **merge**, **split** (ranges, every N pages, page by page; zip download), **organize pages** (rearrange / rotate / delete / extract), **crop**, **sign** (draw, type or upload), **watermark**, **compress**, **images → PDF** — all on-device, in a Web Worker with progress and a real Cancel | `g o` |
| **Chat** | Two tabs. **Communities**: invite-only Discord-style groups (channels, replies, reactions, memes/GIFs/video, link previews, roles, moderation and safety tools). **Direct messages**: DMs and small groups (still the local demo backend). | `g c` |
| **VibeParty** | Synced YouTube playback, chat, reactions and a shared up-vote queue | `g p` |
| **Discover** | News and articles from 60+ curated sources across 12 topics (BBC, NPR, The Guardian, The Verge, Ars Technica, NASA, Quanta, Polygon…) or any RSS/Atom feed you add. A top story, topic chips, grid/list, search, an in-app reader with distraction-free typography, a reading list, and keyboard control (<kbd>J</kbd>/<kbd>K</kbd>, <kbd>↵</kbd>, <kbd>O</kbd>, <kbd>S</kbd>, <kbd>/</kbd>). Opens instantly from the last visit and refreshes in the background. Needs an account | `g d` |
| **Camera** | A camera studio opened with `!cam` or the palette, from anywhere (guests too): photos with self-timer, grid, aspect crop, 8 filters and brightness/contrast; short videos with optional mic; a filmstrip of your latest 24 captures with download and copy. Everything stays on this device, and the camera is on only while the window is open | `!cam` |
| **Settings** | Profile (photo, unique @username), Appearance (theme, accent, roundness, font, wallpaper), Home (layout, clock, page, widgets), Commands, Your data (backup, snapshots) and About. Everything bigger than a row (colour list, font list, wallpaper gallery, widgets, snapshots) opens in a popover or dialog | `g s` |

Everywhere: `⌘K` / `Ctrl+K` always means *take me to the omnibox*: on Home it focuses the big search box (selecting what's in it), on every other page it opens the same search as an overlay, and pressing it again closes the overlay. `?` lists every shortcut, `C` is quick capture, and `pact <page>` works in the address bar. In the omnibox, `⌘/` or `→` shows actions for the highlighted result, `⌘↵` runs the secondary action, <kbd>Tab</kbd> completes or makes a site chip, and what you pick is remembered and can be pinned (stored on this device; it is fully offline — bangs only navigate when you press Enter). Light and dark themes, reduced-motion support, keyboard-first.

**Quick capture** — the toolbar button (and the shortcut, `Alt+Shift+N` / `⌘⇧Y` by default; rebind at `chrome://extensions/shortcuts`) opens a small sheet: type, <kbd>Tab</kbd> flips Note/Task, `⌘↵` saves. It writes straight to the same stores as the new tab (guests: Home's Quick note); notes upload the next time a pact tab is open. The popup never opens a Supabase session.

## Make it yours

Everything below lives in **Settings → Appearance / Home** and is stored on your device.

**Appearance**
- **Accent colour** — 16 presets or any colour you pick. One choice re-themes every button, highlight, focus ring, brand-coloured text and the **pact logo and tab icon** in both light and dark. The colour is adjusted (not rejected) so text stays at WCAG AA contrast; the stock orange adds no overrides at all.
- **Roundness** — None, Small, Medium (the default) or Large, with an icon for each. One setting re-shapes every button, card, input, popover and avatar; dots, switches and badges stay round and the pact logo keeps its own shape. Applied before first paint, like the accent.
- **Style** — a whole look next to Light / Dark: *Default* (the classic orange pact), *Dot Matrix* (black, white and one red dot), *Ultramarine* (ink navy and engraved line art), *Dusk* (plum and rose with a dithered sky), *Grind* (ink black, bone paper, safety yellow), *Petal* (blush pink, baby blue and plum ink, rounded and light; dusky plum in dark) and *Stark* (pure white or pure black, one quiet typeface, hairlines, no colour, no shadows, no wallpaper art: the type does the work). Picking one applies its accent, fonts and roundness once — you can still change each (Stark draws everything in ink, so it has no accent to change, and it keeps the search box plain whatever search bar effect you chose) — and Ultramarine, Dusk, Grind and Petal come with an **animated wallpaper** drawn in code (Engraved Halo with three plates, Dithered Dusk, Day Grid, Soft Garden: slow pastel fields with small bubbles, hearts and sparkles drifting up) that you can switch off or replace with your own wallpaper. The engraved plates are made from public-domain artwork, credited in Settings → About → Image credits.
- **Tone** — a style can come in more than one colour treatment, picked in a small *Blue | Black* switch under the Style cards (it shows only for a style that has tones). Ultramarine is *Blue* (ink navy, as it always was) or *Black*: the same layout, wallpaper and previews on graphite and bone instead of navy, with the cobalt kept only as the accent. The choice is saved with your appearance (and in a backup), painted before first render, and reset to the style's own when you pick another style. The omnibox knows it too: with Ultramarine on, "black" or "tone" finds it.
- **Search bar effect** — a light show around Home's search box: None, Beam, Fire, Electric, Haze, Neon, Aurora, Stardust, Matrix or Lava (canvas, drawn in code; it stops while it is off screen and draws a single still frame when you ask for reduced motion).
- **Auto-hide** — the sidebar and the top bar can each slide away until the pointer comes within 16 px of the window's edge (wide windows with a pointer only).
- **Fonts** — 36 free families to choose from: 25 sans-serif (Geist, Inter, Roboto, Open Sans, Lato, Montserrat, Poppins, Nunito, DM Sans, Manrope, Plus Jakarta Sans, Outfit, Work Sans, Source Sans 3, Raleway, Space Grotesk, Sora, Figtree, Rubik, IBM Plex Sans, Lexend, Bricolage Grotesque, Instrument Sans, Mona Sans, Archivo), 4 serif (Playfair Display, Merriweather, Lora, Source Serif 4) and 7 monospace for code and numbers (Geist Mono, JetBrains Mono, Fira Code, Source Code Pro, Roboto Mono, IBM Plex Mono, Space Mono), plus your system fonts — and four display faces only the styles use (Doto, Oswald, Fraunces, Big Shoulders Stencil Display). All are open-licensed (SIL OFL 1.1), bundled via Fontsource (Latin subset) and loaded only when you use them — still no network requests.
- **Wallpaper** — solid colours, gradients (presets or your own two colours and angle), mesh gradients, or your own image (downscaled to WebP and kept in IndexedDB) or video (up to 40 MB, kept in IndexedDB, never uploaded and never part of a backup). Cards turn into frosted glass over a wallpaper. A **Dim** layer is set per theme, and pact picks the smallest dim that keeps even muted text readable (4.5:1) and tells you when a wallpaper can't be made legible.

**Home**
- **Layouts** — Classic, Minimal, Dashboard, Zen and Focus. Change anything and it becomes *Custom*.
- **Clock** — digital, compact, analog or none; seconds, date and greeting are independent switches; 12h/24h/auto.
- **Sizes** — the clock (with its greeting and date) and the search box each come in Small, Medium (the default) or Large, picked separately in Settings → Home. A layout never changes them; *Reset* puts both back to Medium. They are saved with your Home layout and travel in a backup (a backup from before sizes opens at Medium).
- **Show or hide** the search box, keyboard hints and shortcuts, and Activity (the handle at the bottom of Home).
- **Widgets** (reorderable): *Main focus* (one intention per day, a streak, "Start a focus session"; also for guests), *Today* (overdue / due-today / in-progress tasks — tick them off or add one), *Focus* (minutes today and streak), *Pinned notes*, *Quick note* (saves as a real note), *Quote of the day* (bundled, no network) and *Countdown* to a date you choose, and *Now playing* (the song in a music tab, with a switch to share it; also for guests, on-device — see [Now playing](#now-playing)). On the simple Home they only read what's already in pact.
- **Custom Home** (sign-in; press <kbd>E</kbd> on Home, or Settings → Home): put the clock, the search box, the shortcuts and any widget wherever you like, at any size. Drag to move, pull an edge to resize (hold <kbd>Alt</kbd> for finer steps), or use the arrow keys; neighbours make room, or let things overlap. Undo, ready-made layouts, and a separate arrangement for narrow windows that follows the wide one until you change it. The gallery has 29 more widgets: world clocks, calendar, year progress, stopwatch, sun & moon, habits, water, breathing, mood, checklist, sticky notes, photos, links, background sounds, a pocket pet, a decision wheel, generative art, an activity map, a calculator, and — asking their service directly, only once added — currency, weather, Wikipedia's *On this day*, rocket launches, Hacker News, crypto, GitHub, and with your own API key stocks, Todoist and trending films. Keys stay in the browser and out of backups. How it is built: [`src/features/home/canvas/README.md`](src/features/home/canvas/README.md).

### Your own commands

Settings → Commands (or "Manage commands" in the omnibox) lets you add your own shortcuts to the search box, Raycast-style. They live on this device (`pact-commands`), work for guests and are included in backups.

- **Quicklinks** — a name, an optional alias, an http(s) address with `{query}` and/or `{clipboard}`, and an icon. Type `alias text`, `!alias text`, or the alias then <kbd>Tab</kbd> for a site chip.
- **Snippets** — text with `{date}`, `{time}`, `{datetime}` and `{clipboard}`; Enter copies it.
- **Aliases** — a short name for any page, tool or action (`t` → Focus).
- Aliases are lowercase letters, digits and dashes and must be unique across your commands and the built-in bang triggers. Limit 100; JSON import and export; nothing is sent anywhere.

## Accounts and cloud sync (Supabase)

pact works as a **guest** with no account: Home with search, shortcuts (your local bookmarks) and recent/most-visited sites. Everything else needs sign-in with **GitHub or Google** (no password). An emailed one-time code exists too, but is off until you set up custom SMTP (see Setup step 3).

- **Notes** sync to your account, local-first: they're instant and work offline, upload in the background, and appear live on your other devices (Realtime). When the same note was edited in two places, **both versions are kept**: the newer stays, the other becomes `Title (conflict copy, <date>)` in the same notebook (and you get one notice). An edit is never lost to a deletion elsewhere. A note over the server's size limit is set aside as local-only (flagged in the sync badge) instead of blocking everything else. A small cloud icon in the top bar shows whether everything is saved.
- Tasks, timer history, chat and settings still live on this device for now (they're hidden from guests, and a *different* account signing in on the same browser never inherits them).
- **Profile**: a display name, an **@username** (unique, checked while you type, chosen once in the welcome form and then fixed — the database refuses to change it), an **email** that is simply the one your sign-in provided (read-only), an optional **profile photo** (cropped on-device to 256×256 WebP; stored in a public `avatars` bucket as a *path*, never a URL), and up to **five social links** (Instagram, Facebook, X, Snapchat, Pinterest, LinkedIn, GitHub, YouTube, TikTok, Threads, Reddit, Twitch, Discord, Telegram or a website; https only, and the address must really be on that platform). Hover a name or avatar in Communities or DMs to see a **profile card** with all of it, like X or Discord.
- Security: Row Level Security on every table (you can only ever read your own rows), only the publishable key ships in the extension, PKCE sign-in through `chrome.identity`. The schema is in `supabase/migrations/`.

**Setup**
1. Apply `supabase/migrations/20261116000000_profiles_and_notes.sql` to your project (SQL editor, or the Supabase CLI / MCP).
2. Authentication → Providers: enable **GitHub** and **Google** (callback URL: `https://<project-ref>.supabase.co/auth/v1/callback`).
3. **Email code sign-in (optional, off by default):** needs custom SMTP (Authentication → Emails → SMTP Settings; Supabase's built-in mailer is rate-limited and templates can't be edited without it). Then edit the *Magic Link* and *Confirm signup* templates so they contain `{{ .Token }}` (e.g. `<p>Your pact code: <strong>{{ .Token }}</strong></p>`) and set `WXT_EMAIL_SIGN_IN=true`.
4. Authentication → URL Configuration → **Redirect URLs**: add `https://kkjbfallganmejcadkcdhppaokcnkefp.chromiumapp.org/*` (the pinned extension ID — see below; also shown under "Trouble signing in?" on the sign-in screen).
5. Put `WXT_SUPABASE_URL` and `WXT_SUPABASE_PUBLISHABLE_KEY` in `.env.local` (see `.env.example`) and rebuild.
6. Apply the later migrations in `supabase/migrations/` too (communities, activity, profile photos, safety, party realtime, now playing, metrics, mute/block, **trust and safety**). If the automated migration tool refuses a file, paste it into the SQL editor (`supabase/pending-setup.sql` is such a paste-ready copy). Realtime → Settings → **Allow public access must be OFF**.

### Stable extension ID

`wxt.config.ts` pins a manifest `key` (a public key; the private half was discarded), so the extension ID is always `kkjbfallganmejcadkcdhppaokcnkefp` — in dev, in a built folder and on every machine — and the sign-in redirect above keeps working. Changing it moves the extension to a new storage area (local data under the old ID isn't carried over). To use the Chrome Web Store's ID instead, set `WXT_EXTENSION_KEY` to the public key shown under *Package → View public key* in the developer dashboard; `bun run zip` leaves the key out (`WXT_OMIT_KEY=1`) so the store can assign its own.

### Data safety

Settings → Your data: **Export/Import** a backup (JSON, includes your wallpaper picture up to 3 MB, but never a wallpaper video; older backups still import) always opens a **preview** first — what's inside, Merge vs Replace, and a concrete diff ("2 notes new · 1 would overwrite newer local edits · 1 identical") — and nothing is applied until you confirm. **Rolling snapshots** are kept on this device: one a day when something changed (last 7), plus manual ones and automatic safety copies before a restore, import, sample load or sign-out. Account switches and *Erase everything* delete them. If the app is opened offline with a stored session, it stays usable and says so in the sync badge.

## Communities

Chat → **Communities** is a private, invite-only space for a group (a class, a team, friends). You get in with an invite code or link; nobody can browse or find a community they weren't invited to.

- **Channels** (`#general` to start; the admin adds more), **replies**, **emoji reactions**, **images, GIFs and short video** (up to 25 MB, six per message), and **link previews**.
- **GIF search:** the **GIF** button in the composer searches (or browses trending) GIFs and posts the pick as a picture. It goes through the `gif-search` Edge Function so the provider key never ships in the extension. A GIF is posted as a link to the provider's own copy (not re-hosted); moderators can hide or strip it like any link.
- **Unread counts:** a badge on each community in the sidebar and on each channel, cleared when you read the channel. Read state is stored per person on the server, so it follows you across devices; scrolling up into history, or being on a phone's channel list, doesn't count as reading. Joining late never makes the old history "unread".
- **Typing indicators:** "Ana is typing…" under the messages. These are ephemeral Realtime broadcasts on a private per-community topic (only members can listen or send) and are never stored.
- **Roles:** the **admin** (the creator) appoints **moderators** (sub-admins). Moderators can *hide* a message (members then see only "a moderator hid this message"; the original is kept for moderators and can be restored), *remove links* from a message, create invites, and remove or ban ordinary members. Only the admin manages channels, roles and the community itself (moderators may also set a channel's slowmode).
- **Safety tools:** per-channel **slowmode** (5 s – 6 h; moderators and the admin are exempt; enforced with the server's clock); **timeouts** (60 s – 28 days — the person can read but not post or react, and can't leave and rejoin to dodge it; the admin can time out moderators, moderators only members); a **ban list** for moderators (who, why, by whom, with Unban); **admin transfer** (the old admin becomes a moderator, in one transaction — a community always has exactly one admin, and it no longer disappears if its original creator deletes their account). An admin can't leave without transferring.
- **Notifications:** the Chat badge in the sidebar and the tab title `(3) …` include communities (muted ones excluded), a new message in a channel you're not viewing becomes one in-app notification, and only replies to you and @mentions of your username toast. Per-community **mute** in the community menu.
- **Invites** can expire, have a use limit, and be revoked; codes are always generated (never chosen), guessing them is rate-limited, and banned people can't rejoin. A ban removes the membership in the same statement; only the admin, or the moderator who issued a ban, can lift it.
- **Hardened against abuse** (each has a regression test in `supabase/tests/rls.mjs`): moderation records can't be forged or planted (originals are written only by a SECURITY DEFINER trigger), every moderation time and `created_at` is stamped by the server, UPDATE grants are per column (no forced joins), a hidden or deleted message's attachment can no longer be opened by ordinary members, and there are caps (50 channels, 50 open invites, 20 reactions per message, 300 uploads per person per community).
- **Privacy:** members can read each other's public profile (name, @username, role, bio) — never an email. Files are in a private bucket behind short-lived links. Link previews are fetched by the server, so your browser never contacts the linked site just to show a card (and a server-side guard refuses internal/private addresses).
- Everything is enforced by the database (Row Level Security), not just the UI: `supabase/migrations/*_communities.sql`. `bun run test:db` runs 100+ checks of those rules (communities, safety, profiles, party) against the real migrations in a local PostgreSQL.

**Deleting** a community (or a channel) also deletes its uploaded files from Storage, so nothing is left behind in the bucket (admin only; files are removed first, because once the community is gone no one is a member any more and Storage's rules would refuse). Files from a message its author deleted themselves, and from people who left, stay until the community is deleted.

To enable: apply the migrations in `supabase/migrations` in order, deploy the Edge Functions `link-preview`, `gif-search` and `feeds` (`supabase/functions/*`), and sign in. GIF search additionally needs a KLIPY API key (klipy.com) set as the function secret `KLIPY_API_KEY` (Dashboard → Edge Functions → Secrets, or `supabase secrets set KLIPY_API_KEY=…`); without it everything else works and the picker says GIF search isn't set up yet. Not yet built: a "new messages" divider and a browser-level (OS) notification when the tab is hidden.

## Trust and safety

Everything here lives in `supabase/migrations/20261124000000_trust_safety.sql` (and its header explains every decision); the rules are tested in `supabase/tests/`.

- **Delete my account** (Settings): the person types their @username; the app first removes their files (profile picture, community attachments) through Storage, then calls `delete_my_account()`, which erases the profile, notes, memberships, Activity, mute/block list, Now playing row, reports they filed and their analytics link. A community **admin with other members must hand over admin first** (`must_transfer`); a community where they are the only member goes with them. Their **community messages are tombstoned** (text and attachments blanked, author removed) so other people's replies keep reading ("a deleted message"). Files that couldn't be removed are queued in `private.storage_orphans` for the owner to clear. The local data on that browser is wiped too.
- **Report** (`content_reports`, `report_content()`): on community messages, people, notes, comments, private replies and communities. The reporter must be able to see the thing; one open report per person per thing, 20 a day; a reason from a list, an optional note (≤ 500 characters) and a **snapshot of the reported text (≤ 1,000 characters)**. Nobody can read the table directly: the owner reads and resolves reports through `admin_reports()` / `admin_resolve_report()` (Admin → Reports). The reported person is never told who reported. **Resolved reports are swept 180 days after they were resolved; open ones are kept until handled**; reports a person filed go with their account; a report about someone who then deletes their account stays as the stored snapshot only.
- **Feature flags** (`feature_flags`, `feature_flags()`, `admin_set_flag()`): a public list the client reads once at start-up — `party`, `nowPlaying`, `activity`, `communities`, `gifs`, `discover`, `signUps` — each on unless a row says off. It switches the **client's** UI (turning one off does not close the database rules) and carries no personal data and no code. The owner flips them in Admin → Flags.
- **Mute and block** for Activity: see [Activity](#activity).
- **Terms and guidelines:** [TERMS.md](TERMS.md) and [COMMUNITY_GUIDELINES.md](COMMUNITY_GUIDELINES.md) say what is allowed and what happens after a report. They are written in plain language and **need a lawyer's review and the owner's placeholders filled** before publishing.
- **Operations:** someone has to read the reports. Who reads them, how fast, and what to do with a serious one is the owner's call and has to be settled before launch.

## Discover

Discover is a calm place to read: news, blogs and science from many sources, inside pact. **For you** is made of the sources and topics you follow (a starter set on day one); each topic has its own tab, and **Reading list** keeps stories you saved. Click a story to read it in pact when the publisher shares the full text; when a feed only shares the start of a story you get that excerpt and a "Continue reading" button, and when it shares only a summary, the summary and a button to the original. Hide a source from a story's ⋯ menu; add any RSS or Atom feed under **Sources** (it's checked before it is added). If some sources don't load the page says "Couldn't load 2 of 14 sources" and which, and retries just those; if the sources you follow are in several languages, a language menu appears.

- Feeds are read by the `feeds` Edge Function, not by your browser (browsers can't read arbitrary feeds cross-origin, and this keeps your IP address from every publisher). It needs a signed-in user, fetches https on the standard port only, refuses private/internal addresses at every redirect (including a name whose DNS answer is private — when the runtime can look names up; if it can't, the function still fetches, and relies on https-only, the checks on every redirect and the runtime's isolated network: see the header of `supabase/functions/feeds/index.ts`), reads at most 1.5 MB per feed with an 8 s limit for the whole fetch, and caches in memory for 10 minutes. Refresh asks it to read again (a feed fetched less than 45 s ago still comes from memory, so refresh can't hammer a publisher; after "too many requests" the page waits a minute). Stories whose text didn't fit in a response are fetched one at a time when opened. Nothing is stored on the server.
- Article text is never inserted as HTML: it is parsed inertly and rebuilt from an allow-list (no scripts, styles, frames, forms, handlers or tracking pixels).
- The last response is cached on this device so the page paints at once; saved stories, followed sources, hidden sources and read marks are included in backups (the cache is not) and are cleared when a different account signs in.
- Developing without a backend: in a development build (`bun run dev`), open the app with `?mock=1` (also `?mock=offline`, `error`, `empty`, `slow`, `partial` = some sources fail) to use built-in sample articles; `https://example.com/hostile.xml` is a sample feed full of hostile markup. A production build never serves the samples — the address can't switch them on, and they aren't in the bundle.
- Checking the sources against the real internet: `bun scripts/check-feeds.ts` fetches every built-in source with the function's own code (same headers, redirects, size cap and parser) and prints one row each: HTTP status, final URL, content type, size, articles, newest article (flagged when older than 30 days), how many have a picture or the full text, time, and a verdict; it exits non-zero when a source fails or has gone quiet. `--only=ID,…`, `--topic=ID`, `--url=ADDRESS` (what "Add a feed" would do), `--images` (also request each feed's first pictures), `--ua-probe` (does the answer change with who is asking?), `--save=DIR` (keep the raw answers). It runs from your machine's connection, so a publisher that turns cloud servers away still looks fine here — run it from a cloud shell or CI job to see what the deployed function sees. Run it before a release.

Deploy: `supabase functions deploy feeds` (no secrets). Then open Discover while signed in: the function's Logs show one request per group of six feeds, and `feeds: DNS lookups are unavailable in this runtime…` once per instance if the runtime doesn't allow name lookups (everything still works).

## Camera

`!cam` (or `cam`, `camera`, `selfie`, or "Open camera" in the palette) opens the camera studio. It asks the browser for camera access the first time — no manifest permission is needed — and the microphone only when you record a video with sound on. Photos and videos are saved in this browser's IndexedDB (the latest 24, up to 1 GB), never uploaded, and removed if a different account signs in or you erase your data. The camera and mic turn off when you close the studio, leave the tab for 30 seconds, or close pact.

## VibeParty

On any YouTube video, click pact's **toolbar button**: the popup leads with the video and **Watch together** (and a box for a friend's code). One press and the panel opens on *that* page, in a fresh room, with the invite already copied. Or open the **VibeParty** page in pact, pick or generate a room code, press **Open YouTube & join**: pact reuses a YouTube tab you already have (or opens one). The panel on the page shows the people in the room, chat, reactions, and a queue.

- **You are your account.** A party needs a signed-in account, so there is no name to type and no guest mode: everyone appears as their pact **display name, @username and profile picture** (in the member list, in chat, in the popup and on pact's VibeParty page). The picture travels as a *path* in this project's public `avatars` bucket, never a URL — each receiver builds the address itself, only for that bucket, and shows coloured initials if it is missing or fails to load (so a member can't make anyone's browser fetch from a server it controls). Signing out ends any party; joining while signed out is refused everywhere (the popup, the panel, invite links, pact's page) with a way to sign in.
- **The toolbar popup** (over a YouTube video): the video's title and thumbnail, **Watch together**, a field for a friend's code or whole invite, and who you'll appear as. Already in a party on that tab: *In party · code · N watching* with **Open panel** and **Leave**. Signed out: **Sign in**. Anywhere else it is just Quick capture plus a one-line hint. It reads the tab's title and address through the existing `www.youtube.com` permission — nothing new is requested.

- **Sync** — play, pause and seek propagate; small drift is corrected by nudging speed ±5 %, larger drift by seeking. Playback speed is held at 1× during a party.
- **Ads** — an ad on your side never reaches the room; your player sits it out and catches up afterwards.
- **Queue** — add links (titles and thumbnails are fetched from YouTube itself), up-vote, and the most-voted video plays next for everyone when the current one ends.
- **Different video?** If someone switches video you get a "Go to it" banner (or turn on *Follow automatically*).
- **Watch together** — on any YouTube watch page there's a "Watch together" button next to Like/Share: one click starts a party for that video, copies an invite (`…/watch?v=…&pact=<CODE>`) and opens the panel. Friends paste the link (or the code) and are *offered* to join — never joined automatically. While you're the only one in the party, the panel keeps an **Invite a friend** card with the code, **Copy invite** and **Send in pact** (opens pact's VibeParty page with the code filled in, where *Send to a friend* posts it in a chat).
- **Codes are passwords.** Room codes (`amber-lofi-k7q2x9dm`) carry ~52 bits from `crypto.getRandomValues`. Anyone with the code can join — signed-in people only.

### Where a party lives

- **Setup:** none — Supabase Realtime, nothing to host.
- **Who can join:** anyone signed in who has the code, anywhere.
- **Where the room lives:** one private Realtime channel per room (`party:<code>`); one member's browser acts as the hub and the role migrates if they leave.

While a room's connection is still coming up (or reconnecting) the tabs of *this* browser stay in sync with each other ("This browser" in the panel); the account decides who you are throughout.

Live parties need the migration `20261118000200_party_realtime.sql` (it only lets signed-in users listen and announce on `party:<code>` topics) and Realtime → Settings → *Allow public access* **OFF**. The connection is owned by a hidden **offscreen document** (`offscreen` permission, no install warning) that shares the signed-in session, so a party keeps running with every pact tab closed.

### How it works (for contributors)

```
YouTube tab ──content script──▶ background (thin router) ──▶ offscreen host (PartyController)
 overlay + sync engine + button   holds no state                    │
                                                                    └── Supabase Realtime ── other members
                                                                        (Presence: roster + hub claim; Broadcast: playback, chat, queue)
```

- **No clock ever crosses a hop.** `mediaTime` always means "as of when this message was created"; a receiver anchors it to *its own* clock minus measured latency. Two machines with different system clocks stay in sync (there's a test with a one-hour skew).
- `room.ts` is a pure state machine; `hub.ts` applies it for the whole room (the relay's old job, now run by one member, elected by smallest client id and replaceable if it stops answering); `realtime-client.ts` is the transport with backoff and a stable per-browser identity (so a reconnect reclaims its own presence entry instead of being refused); `sanitize.ts` validates and size-caps everything crossing a trust boundary. Firefox MV2 runs the same host in the persistent background page.
- The overlay is plain DOM in a shadow root (a framework would cost ~140 kB on every YouTube load) and renders user content with `textContent` only. Keystrokes typed in the panel can't trigger YouTube's hotkeys.
- **Identity.** pact's pages publish the signed-in account (`features/party/identitySync.ts`: display name, @username, avatar *path*, bound to the account id) to `chrome.storage.local` (the YouTube panel and the popup read it to decide what to offer) and to the extension's localStorage (the offscreen host has no `chrome.storage`). **The host is the source of truth**: it joins a tab only with the record that belongs to the session stored right now (`vibeparty/identity.ts`), refuses when there is none, and follows a rename or a sign-out through `storage` events. A content script never says who it is. Members broadcast `{ name, username, avatar }` in Presence and chat; `sanitize.ts` accepts only a username `profiles.username` allows and an avatar path of exactly the shape the database enforces on `profiles.avatar_path` (`<user id>/<random>.webp`) — anything else is dropped — and `identity.ts` `avatarSrc` builds the address from the build's own project URL.
- **The popup** (`features/party/PopupCard.tsx`, mounted by `entrypoints/capture`) gathers the active tab, the account and the tab's party *before* its first paint, so it opens at its final size. It never loads the Supabase client (`identityStore.ts` is the light half of the identity code). "Watch together" generates the code and copies the invite on the press, then asks the service worker (`vibeparty:open` with the tab id) — which asks the host who is signed in before it touches any tab.

### Known limits

- **Not yet verified on live youtube.com or against real Realtime.** It is covered by 200+ unit/integration tests (two simulated browsers against a faithful fake Realtime server) and an in-browser harness — but do a two-browser smoke test before shipping. An abrupt hub crash costs up to ~15 s of room-wide sync; playback error across the room is ~100–300 ms. YouTube's DOM can change; the selectors it relies on (`#movie_player video`, `.ad-showing`, the Like/Share row) live in `sync-engine.ts` and `watch-button.ts` (which falls back to a floating button).
- The panel isn't visible in browser fullscreen (the browser only paints the fullscreen element) — theater mode keeps it.
- Shorts and YouTube Music aren't targeted (the toolbar popup only offers "Watch together" on a regular `/watch` video page).
- Members' pictures on youtube.com are `<img>`s of the project's public bucket. YouTube's `img-src` Content-Security-Policy is **report-only** today, so they load; if YouTube ever enforces it, the coloured initials stay (nothing else breaks).
- Someone can claim another person's name in a room: Presence is self-announced and there is no server to verify it (the room code is the trust anchor, as before).

## Now playing

People see what others are listening to, live — from the browser itself, no Spotify API or OAuth (Spotify caps new apps at 5 users).

- **Turn it on:** Settings → Profile → *Detect music in this browser* (or *Turn on* on the Now playing widget). The browser asks once for access to the six music sites (`open.spotify.com`, `music.youtube.com`, `soundcloud.com`, `music.apple.com`, `www.deezer.com`, `tidal.com`). They are **optional** host permissions, so installing pact asks for none of them; the content script is registered at runtime only after you say yes, and removed when you turn it off.
- **What is read:** the page's own Media Session (`navigator.mediaSession`) — title, artist, album, cover address, playing/paused — plus, where known, the link to the track. Nothing else on the page, never a tab address or title. Chrome lets a content script read it from its isolated world (checked), so no script is injected into the page.
- **Where it shows:** Home's *Now playing* widget (your track, play/pause, a pause-sharing button), a small spinning-record badge on the avatar of anyone who is listening, and a *Listening now* card on profile cards in Communities and Direct messages.
- **Sharing:** *Share with* = Nobody (default) / My communities / Everyone, an account setting (`profiles.now_playing_visibility`). Only with sharing on is anything sent: the track goes to `public.now_playing` (one row per person) when it changes and every ~30 s while it plays; pausing, stopping, closing the tab, turning sharing off or signing out removes it, and *Nobody* deletes it in the database. Others only ever see a row updated in the last 2 minutes, and a viewer also treats an old row as "not listening" itself.
- **Plumbing:** music tab → content script → service worker (`features/nowplaying/hub.ts` picks the most recently playing tab, debounces, heartbeats via `chrome.alarms`) → the same hidden host page VibeParty uses (Chromium: offscreen document; Firefox: the background page), which holds the Supabase session → `public.now_playing`. Viewers look up and subscribe **only to the people on screen** (`now_playing_for()` + Realtime filtered by id).
- **Hostile input:** another person's track is text only (never HTML), control/invisible/bidi characters stripped, lengths capped, and cover/link addresses must be https on the service's own hosts — in the database (check constraints) and again in the client (`sources.ts`) before they reach an `<img>` or a link. Without that, a chosen cover address would let someone log the IP of everyone who looks at their card.
- **Not verified:** the Media Session metadata of the six live players (needs logged-in accounts), and the browser's permission prompt itself. See the checklist below.

## Activity

Short notes that last a day, hearts, comments and replies — between people who can see each other. The UI is `src/features/activity/` (the contract is `types.ts` + `api.ts`; `supabaseApi.ts` is the real backend, `memoryApi.ts` a stand-in for tests and the dev harness); every rule lives in the database: `supabase/migrations/20261120000000_activity.sql`.

- **Notes:** one per person (`public.status_notes`): up to 60 characters of text and/or one song you attach. Posting again replaces it with a new id and a fresh 24 hours; the server stamps `created_at` / `expires_at` (a client can't), and an expired note is invisible at once (policies compare with the server's clock) and deleted by the next note anyone posts — taking its comments and hearts with it. At most 10 postings an hour.
- **Who sees them:** `profiles.notes_visibility` = Nobody / My communities (default) / Everyone, enforced by RLS exactly like Now playing's setting. *Nobody* deletes your note in the database. Hearts on a **song** follow the existing `now_playing_visibility` instead (the song has to be one the person can see, and playing now).
- **Hearts** (`public.activity_likes`): one per person per note or song, never on yourself, only on things you may see, at most 60 an hour. Only the person who hearted and the owner can read a heart row; everyone else gets **counts** from `activity_engagement()` / `activity_feed()` (no names). The snapshot the owner is told about is built by the database — from the note, or from the song the owner is playing right now — so it can't differ from what was hearted, whatever the client sent.
- **Comments** (`public.activity_comments`): public to whoever can see the note, 200 characters, deleted by their author or the note's owner and with the note; at most 30 an hour.
- **Activity messages** (`public.activity_messages`): the real inbox. A `like` or `comment` message exists only because a trigger wrote it for a real like / comment (a client can't forge one, can't name the sender, can't touch the text); a like notifies once, however often it is taken back and given again. A client may write only a `reply` (500 characters, at most 30 an hour) to someone whose note or song it can see, or who wrote first. Only the recipient can mark one read (the server stamps when) or delete it.
- **Mute and block** (`public.activity_blocks`, `supabase/migrations/20261123000000_activity_blocks.sql`, UI in `src/features/blocks/`): a private list per person, written only through `set_relationship()` / `clear_relationship()` (500 people, 120 changes an hour) and readable only by its owner. *Mute* quietly hides a person's notes, songs, hearts, comments and replies from the muter (kept, never returned by any read; they aren't told and can keep writing). *Block* does the same both ways, and the database refuses the blocked person's hearts, comments and replies with the same plain error as any other "not allowed"; it also removes the comments and hearts the two left on each other's notes. One helper, `private.act_hidden`, is behind every read policy and write check, so the feed, counts, inbox, Now playing and Realtime all follow. Not covered: Communities and the simulated Direct messages. `bun supabase/tests/blocks.mjs` (34 checks).
- **Hostile input:** text is plain (control / invisible / bidi characters refused), snapshots and songs must carry https addresses on the music service's own hosts (the same allow-list as Now playing), and everything that comes back is cleaned again in the client (`supabaseRows.ts`) and only ever rendered as text.
- **Live updates:** `status_notes`, `activity_messages` and `activity_likes` are in the Realtime publication (RLS decides who is sent what); engagement counts and comments are simply refetched.
- **On Home:** Activity sits behind a handle on the bottom edge of Home (Settings → Home → *Show activity on Home*; never for guests). The handle says how much is new — notes of other people, and hearts and comments on your own note, since the sheet was last open (remembered on the device in `pact-activity-seen`: a time and two counts) — and shows the faces of up to three people listening right now. Press it, drag it up, swipe up, push the scroll wheel at the end of the page, or press `A` to pull the sheet up; `Esc`, the chevron in its header, or dragging the header down closes it (with reduced motion it crosses over instead of travelling). Inside: your own note first (a row that reads "What’s on your mind?", or the note with its hearts and comments), a strip of who is listening, then the notes; a filter (All · Notes · Listening) appears when there are both. While the sheet is closed it is not in the page at all, and it asks for nothing more than the one feed read the old inline feed made. Offline it shows what was loaded and says so; it never raises an error toast for the missing connection.
- **Tests:** `bun supabase/tests/activity.mjs` (about 100 checks as different users against the real migration: the visibility matrix, expiry by the server's clock, forged messages, allow-lists, rate limits, isolation, cleanup, idempotency) and `src/features/activity/supabaseApi.test.ts` (requests, cleaning of hostile rows, error mapping, the Realtime lifecycle, against a fake client).
- **Not verified:** real Realtime delivery (publication membership and filters are set up but only a live project proves them), and the two-account experience end to end. See the checklist below.

## Architecture

```
src/
  entrypoints/    newtab (the app), capture (toolbar popup), privacy / terms / guidelines (the three legal pages, rendered from the .md files at the repo root by one small safe renderer in components/legal), party-host (offscreen host: VibeParty + Now playing publisher), background (alarms, omnibox, router), vibeparty.content, nowplaying.content (registered at runtime)
  app/            shell: sidebar, top bar, command palette, onboarding, error boundaries, routes
  components/ui/  design system on Base UI: Button, Dialog, Select, Segmented, Tooltip, …
  features/       home · notes · kanban · timer · tools · discover · chat · party · camera · commands · nowplaying · activity · settings   (one folder each)
  store/          cross-cutting Zustand stores + demoServer.ts (the simulated backend)
  lib/            small, tested helpers: hotkeys, fuzzy search, url, motion presets, extension facade, appearance/ (accent, fonts, wallpaper, favicon), omnibox/ (answer engine, bangs, ranking), backup/ (snapshots, import preview), supabase/ (client, auth, profile, avatar)
  styles/         Tailwind v4 theme (OKLCH tokens, light/dark) in globals.css
  dev/            design-system gallery and the harnesses used while developing — never shipped (local development tools; not all of them are committed)
site/             the landing page (Next.js, its own package.json and README); scripts/site/facts.test.ts keeps its claims in step with the extension
supabase/         migrations, Edge Functions (link-preview, gif-search, feeds) and the PGlite rule tests (tests/)
PRIVACY.md        the privacy policy (also bundled as an offline page)
TERMS.md          the terms of service (bundled as terms.html)
COMMUNITY_GUIDELINES.md   the community guidelines (bundled as guidelines.html)
docs/             METRICS (usage counts), OFFLINE, STORE_LISTING (the store text) and COMPLIANCE (the policy checklist)
public/           icons, the first-paint theme script and third-party-notices.txt (generated: `bun run notices`)
.internal/        the owner's private notes — git-ignored, never committed (not present in a clone)
```

Notable decisions: hash routing with lazy-loaded pages (prefetched when idle); every store is versioned with a real `migrate` and synced across open tabs; the timer stores an absolute end time so it survives navigation; the extension API is wrapped by `lib/ext.ts` so pages also run (degraded) as a plain web page during development; permissions are kept to what's used.

## Data, privacy and permissions

pact is local-first: as a guest, pact's only network requests of its own are its **anonymous usage counts** (which features are used — never what you write, search or open; one switch turns them off, see [docs/METRICS.md](docs/METRICS.md)) (fonts and icons are bundled; site icons come from the browser's local favicon cache). Once you sign in, notes, your profile (including a photo you upload), communities, live VibeParty traffic and — if you use Activity — your 24-hour notes, hearts, comments and replies go to your Supabase project; link previews and GIF search go through its Edge Functions. On youtube.com, the video's own watch page (read for its title) and thumbnails for the queue are fetched. At start-up pact also reads the public list of **feature flags** (no personal data, with or without an account). Signed-in people can **delete their account** from inside the app and **report** content; reports are read only by the owner. There is no third-party analytics or advertising. The full policy is [PRIVACY.md](PRIVACY.md) (also in Settings → About), with the [terms](TERMS.md) and the [community guidelines](COMMUNITY_GUIDELINES.md).

| Permission | Why |
| --- | --- |
| `storage` | VibeParty shows who you are (a copy of your account's display name, @username and picture path, removed on sign-out) and remembers panel preferences; party state survives service-worker restarts; Now playing's switch is mirrored to the service worker; the random anonymous install ID for the usage counts |
| `topSites` | "Most visited" tiles on Home |
| `identity` | "Sign in with GitHub / Google" (`launchWebAuthFlow`); no email or profile permission is requested |
| `favicon` | Private, local site icons (Chromium-only; Firefox falls back to letter tiles) |
| `search` | Search with *your* default search engine |
| `alarms`, `notifications` | The focus timer fires even if every pact tab is closed |
| `offscreen` | Keeps a live VibeParty connected while no pact tab is open — and publishes your Now playing track if you share it (a hidden page, only while one of them runs; no install warning) |
| `scripting` | Now playing registers its music-tab script at runtime, only after you turn it on (no install warning; Chromium) |
| host `www.youtube.com` | The VibeParty panel, finding an open YouTube tab to start a party in, and the toolbar popup reading the title and address of the video you're on |
| *optional* hosts `open.spotify.com`, `music.youtube.com`, `soundcloud.com`, `music.apple.com`, `www.deezer.com`, `tidal.com` | Now playing, only after you turn it on in Settings: read the title/artist/cover of the track playing there. Not asked at install |

A wallpaper image is stored in this browser's IndexedDB and **is** part of a Settings backup (capped at 3 MB, shrunk if larger).

## Usage metrics

pact counts which features are used — anonymously, to your own Supabase project, never what anyone writes, searches or opens and never an IP address — and shows the owner a dashboard (profile menu → *Admin metrics*, only for accounts listed in `app_admins`). The first time pact runs in a browser — with or without an account — it shows a non-blocking notice with a one-click **Turn off**, and **nothing is counted or sent before that notice has been shown**. People can also switch it off in Settings → Your data (or on the sign-in screen, or ⌘K → "statistics"). How it works, the SQL to apply, how to become the admin, what every number means and how to add an event: [docs/METRICS.md](docs/METRICS.md). The code is `src/lib/analytics/`, `src/features/admin/` and `supabase/migrations/20261122000000_metrics.sql`.

## Quality

- **TypeScript 7** strict (`noUncheckedIndexedAccess`), **Biome 2** for lint + format, **Vitest 5** (4,400+ tests) plus 250+ database-rule checks (`bun run test:db`): answer parsers and the omnibox engine, stores and their migrations, the notes sync model (two devices against a fake server), backups, PDF engine/worker protocol/zip writer, communities, Now playing, Activity, the legal pages (each page's text is kept in step with its markdown file, the permission list with the manifest, retention numbers with the SQL), and for VibeParty the room rules, hub election, transport against a fake Realtime server, sync engine (against a fake `<video>`) and overlay.
- Accessibility: landmarks and real roles, labelled controls, focus management in dialogs, `prefers-reduced-motion`, contrast verified numerically for the brand colour — including every accent you can pick.
- Offline: the new tab opens and works with no connection — signed in or not — shows a small "Offline" tag, and reconnects by itself. What works, how it is built and how to re-test it in a real browser (`node scripts/offline-check.mjs`): [docs/OFFLINE.md](docs/OFFLINE.md).

## Browsers

- **Chrome / Edge / Brave** (MV3, Chrome 120+): primary target.
- **Firefox** (`bun run build:firefox`, MV2): builds and `web-ext lint` reports no errors. The manifest declares `data_collection_permissions` (nothing required; sign-in, party and Now playing data, and the anonymous usage counts are *optional* — Mozilla only allows `technicalAndInteraction` as optional, so on Firefox the counts wait for the person's consent, and stop when it is withdrawn in about:addons — the browser is asked again before every send; unit-tested against a fake permissions API, not yet run in a real Firefox). **Before publishing to AMO set `WXT_GECKO_ID`** to the add-on ID you registered (`bun run release:check` fails until you do) and see [docs/STORE_LISTING.md](docs/STORE_LISTING.md) for the source-submission steps. Firefox has no `favicon` or `offscreen` permission (its background page hosts VibeParty and Now playing instead).
- **Edge** (`bun run zip:edge`): the Chrome build, uploaded without the pinned `key`.
- Safari isn't tested.

## Before you publish

The store text is [docs/STORE_LISTING.md](docs/STORE_LISTING.md) and the policy checklist is [docs/COMPLIANCE.md](docs/COMPLIANCE.md); the owner's launch plan and to-do list are private notes and are not part of this repository. `bun run release:check` is the gate for a store build. In short:

- [ ] Apply the pending migrations (see `supabase/pending-setup.sql`), make yourself an admin, set the `KLIPY_API_KEY` secret, turn Realtime "Allow public access" **off**, add every sign-in redirect URL to Supabase (`bun run redirect-urls` prints them: the pinned Chrome one, the store-assigned Chrome and Edge ones, and Firefox's), and decide on the Supabase Pro plan.
- [ ] Run a two-browser VibeParty smoke test on real YouTube (live party through Realtime, Watch-together button, invite link).
- [ ] Now playing against the real services: play something on each of the six players and check the title/artist/cover show up on Home (the per-player track-link selectors in `features/nowplaying/reader.ts` are best effort), then share with a second account and check the badge, the profile card row and the deletion on pause.
- [ ] Activity with two real accounts: post a note, heart it and comment from the other account, and check the owner's inbox gets one message each (and that a second heart after taking it back doesn't add another); change *who can see my notes* and check a stranger loses it at once; check live delivery through Realtime (new message, note appearing, heart count) — the publication and filters are untested against a real project.
- [ ] Trust and safety with real accounts: report each kind of thing and read it in Admin → Reports, flip a feature flag, and delete a throwaway account (check files and rows are gone).
- [ ] Decide what "friends" means for real: the Direct messages tab is a simulation (`src/store/demoServer.ts`). Until then label it a demo or switch it off for the store build, and never claim real 1:1 messaging in a listing.
- [ ] Fill every `TODO(owner)` in `PRIVACY.md`, `TERMS.md` and `COMMUNITY_GUIDELINES.md`, have a lawyer read them, publish them at a public https URL, then run `PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints` and `bun run release:check`.
- [ ] Store listing: screenshots, support and privacy URLs, test accounts for the reviewers, permission justifications (all drafted in `docs/STORE_LISTING.md`).
- [ ] Add an end-to-end test that loads the built extension (Playwright + a persistent Chromium context).

## Licence and third-party code

pact's source code is public on GitHub so that anyone can read what the extension does. **It carries no licence yet** — choosing one is the owner's decision (`TODO(owner)`), and until a `LICENSE` file is added the code is not licensed for reuse beyond what GitHub's own terms allow (viewing and forking on GitHub). Nothing in this repository, the listing or the in-app text should be read as an open-source licence.

The libraries, fonts and icons pact is built with keep their own licences. They are listed, with their full texts, in [public/third-party-notices.txt](public/third-party-notices.txt) (shipped in the extension and linked from Settings → About). The file is generated from the installed production dependencies: `bun run notices` rewrites it, `bun run notices:check` fails when it is out of date, and a test does the same.

## Roadmap

Real accounts and presence · persistent chat history · opt-in encrypted cloud sync · shared notebooks and boards that actually sync · push notifications for messages · localisation.
