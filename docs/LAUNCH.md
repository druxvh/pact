# Shipping plan

From "the code works on my machine" to a public listing that stays listed. Phases are ordered; each has an **exit test** — do not start
the next phase before it passes. Everything only the owner can do is also in `docs/OWNER_TODO.md`, ordered by what blocks submission.
Store rules and the date they were checked: `docs/COMPLIANCE.md`. Listing text: `docs/STORE_LISTING.md`.

- [Phase 0 — blockers](#phase-0--blockers)
- [Phase 1 — live two-account test](#phase-1--live-two-account-test)
- [Phase 2 — closed beta (~50 manual installs)](#phase-2--closed-beta-50-manual-installs)
- [Phase 3 — unlisted store submission](#phase-3--unlisted-store-submission)
- [Phase 4 — public submission](#phase-4--public-submission)
- [Phase 5 — launch week](#phase-5--launch-week)
- [Phase 6 — growth](#phase-6--growth)
- [Pre-submission checklist](#pre-submission-checklist)
- [Review times, and what to do on a rejection](#review-times-and-what-to-do-on-a-rejection)
- [Rollout practice](#rollout-practice)
- [Support and moderation operations](#support-and-moderation-operations)
- [Cost and scaling thresholds](#cost-and-scaling-thresholds)
- [Metrics to watch, and targets](#metrics-to-watch-and-targets)
- [Growth channels, and a realistic view of 50–100k installs](#growth-channels-and-a-realistic-view-of-50100k-installs)

## Phase 0 — blockers

Nothing else can start until these are true.

1. **Secrets rotated.** The laptop was compromised (info-stealer, installed 2026-11-05, contained 2026-11-18). Treat every secret that was
   on it as exposed: Supabase database password and service-role/secret key, the `KLIPY_API_KEY`, GitHub and Google OAuth client secrets
   (and the accounts' own passwords and sessions), the Chrome/Edge/Firefox developer accounts, the domain registrar, npm/GitHub tokens.
   The publishable key is public by design and does not need rotating, but anything signed with the old secret does.
2. **The database is current.** Paste `supabase/pending-setup.sql` into the Supabase SQL editor and run it **again** — it is safe to run
   twice, and it now includes the trust-and-safety migration (delete account, reports, feature flags). Then make yourself the admin:
   ```sql
   insert into public.app_admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```
   Realtime → Settings → **Allow public access: OFF**. Deploy the three Edge Functions (`link-preview`, `gif-search`, `feeds`) and set the
   `KLIPY_API_KEY` secret. `bun run test:db` must pass.
3. **Accounts open** (owner): Chrome Web Store developer account (one-time $5 fee, 2-Step Verification on), Firefox add-ons account,
   Microsoft Partner Center (Edge) account. Register them to **the entity that will own the product** (`docs/ACQUISITION.md`), with a shared,
   transferable mailbox as the publisher email.
4. **Identity and contact:** a domain, a support mailbox, a public page that hosts `PRIVACY.md`, `TERMS.md` and `COMMUNITY_GUIDELINES.md`
   over https. Fill every `TODO(owner)` in those three files and delete their OWNER CHECKLIST comments. A lawyer reads `TERMS.md` and `PRIVACY.md`.
5. **Supabase plan decided.** Free pauses a project after a week of inactivity and has no backups; see [cost](#cost-and-scaling-thresholds).
   Recommendation: Pro before the public submission.
6. **Google OAuth consent screen in production**, GitHub OAuth app owned by the organisation, both callback URLs pointing at Supabase.
7. **Redirect URLs.** Supabase → Authentication → URL Configuration → Redirect URLs must list the pinned ID
   (`https://kkjbfallganmejcadkcdhppaokcnkefp.chromiumapp.org/*`) now, and the store-assigned ID after the first upload (Phase 3).
8. **Decisions from `docs/COMPLIANCE.md`**: the Quick capture popup, the demo Direct messages (label or flag off), *Location* / *Web history* ticks.

**Exit test:** `bun run check` is green; `bun run release:check` has no errors except the ones that need a store account.

## Phase 1 — live two-account test

The code is covered by thousands of unit tests and a local PostgreSQL rule suite, but several things have only been tested against fakes
(README → "Before you publish"). Do them once, by hand, with two real accounts on two browser profiles, on a **real build**:

```bash
bun install --frozen-lockfile
bun run build            # .output/chrome-mv3 — load it unpacked (the build keeps the pinned key, so sign-in works)
```

- [ ] Sign in with GitHub and with Google (one account each). Welcome form, @username, picture.
- [ ] Notes sync both ways; edit the same note in both (a conflict copy appears); sign out removes notes from the device.
- [ ] Community: create, invite, join, post, reply, react, GIF, image, short video, hide a message as moderator, timeout, ban, admin transfer.
- [ ] **Report** a message, a person, a note, a comment and a community from account B; read them on account A's **Admin** page; resolve one.
- [ ] Activity: post a note, heart and comment from the other account, check the inbox, change *who can see my notes*, block and mute.
- [ ] **VibeParty on real youtube.com** (README says this was never verified): start, join from the second profile, play/pause/seek, queue, ad handling.
- [ ] Now playing on each of the six music players: title, artist, cover, the badge on the other account, deletion on pause.
- [ ] **Delete my account** with a third throwaway account that has a note, hearts, a community message and a picture; check the rows and files are gone and the other account's replies show "a deleted message".
- [ ] Switch a feature off in the Admin flags panel and see the other account lose it without an update; switch it back on.
- [ ] Realtime delivery really works (message appears live, note appears live, count updates).
- [ ] Offline: `node scripts/offline-check.mjs` (see `docs/OFFLINE.md`).

**Exit test:** every box ticked, bugs fixed or consciously accepted in writing.

## Phase 2 — closed beta (~50 manual installs)

Goal: find what breaks on other people's machines and learn whether anyone uses it twice, before a reviewer or the public does.

**Which zip.** Send the **manual-install build**: `bun run build` (or `bun run zip:manual`, which does the same and checks it), **not**
`bun run zip`.

```bash
bun run check
bun run zip:manual            # → .output/pact-manual-<version>.zip, WITH the pinned manifest key
bun run release:check:manual  # confirms the key is there and nothing private ships
```

**Why not `bun run zip`?** That script sets `WXT_OMIT_KEY=1`: it leaves the pinned `key` out of the manifest, because a *store* upload
must not carry one (the store assigns the ID). An unpacked copy of that zip gets an extension ID derived from the folder it was loaded
from — a different ID on every tester's machine. Sign-in then returns to `https://<that-id>.chromiumapp.org/…`, which is not in
Supabase's allow-list, so **every sign-in fails with "redirect URL not allowed"**, and the extension's local data lives under another
ID. The pinned key makes the ID `kkjbfallganmejcadkcdhppaokcnkefp` everywhere. (Never upload `pact-manual-*.zip` to a store.)

How testers install it (put these in the invite):

1. Unzip it to a folder they will keep. 2. `chrome://extensions` (or `edge://extensions`) → **Developer mode** on → **Load unpacked** → pick the folder.
3. Pin the icon, open a new tab. Updates are manual: they replace the folder and press reload. (Chrome may show a "disable developer mode
extensions" prompt at start-up; that is expected and is why beta is capped at tens of people.)

Who: ~50 people in at least two groups that really use it together (a class, a team, a friend group) — Communities and VibeParty need
other people to be worth anything. Mix Chrome and Edge, macOS/Windows/Linux, a Firefox build for a few (`bun run zip:firefox` with a real `WXT_GECKO_ID`, installed temporarily via `about:debugging`).

Ask for: first-run confusion, sign-in problems, anything slow, anything that made them uninstall. Watch the **owner dashboard** (profile menu →
Admin metrics): installs, active days, errors by file and version, feature use, reports filed.

**Exit test (suggested; adjust to your risk appetite):** two weeks with no data-loss or sign-in bug; error rate flat; at least a third
of testers active in the second week; every report filed was read and answered inside the target times below.

## Phase 3 — unlisted store submission

Build the **store** zips (no key):

```bash
bun run check
bun run zip           # Chrome  → .output/pact-<version>-chrome.zip
bun run zip:edge      # Edge    → .output/pact-<version>-edge.zip
WXT_GECKO_ID=<id> bun run zip:firefox   # Firefox → pact-<version>-firefox.zip AND pact-<version>-sources.zip
bun run release:check # fails on a leftover key, a placeholder add-on ID, a TODO(owner) in the three documents, a permission change, a dev leak
```

(`release:check` and the audited permission list are H4's; `BUILD.md` explains each check. If a command above is not in `package.json`
yet, the script was not merged — ask.)

1. **Chrome:** upload, fill the listing from `docs/STORE_LISTING.md`, set **Visibility: Unlisted**, test instructions with the real test accounts, submit.
   Edge: **Hidden**. Firefox: submit the listed version too (AMO has no "unlisted but visible by link"; "On your own" means self-distribution of a signed file).
2. **Write down the store extension ID** (the item's address in the dashboard; *Package → View public key* shows the key). Add
   `https://<store-id>.chromiumapp.org/*` to Supabase's redirect URLs **before anyone installs from the store**. Decide whether to set
   `WXT_EXTENSION_KEY` to the store's public key for your own dev builds so dev and prod share an ID.
3. After approval, install **from the store link in a clean profile** and repeat the Phase 1 smoke test (sign-in especially).
4. Invite the beta group to move over (export a backup from the manual install first: Settings → Your data → Export).

**Exit test:** the stores' own builds sign in, sync, report and delete on three machines.

## Phase 4 — public submission

- Flip visibility to **Public** (Chrome: *Public*; Edge: *Public*). Check the dashboard for a "defer publishing" or staged-percentage option and use it (not
  confirmed in the docs I read; it exists in the Chrome dashboard as far as I know) so you choose the moment it goes live.
- Re-read the policies and `docs/COMPLIANCE.md` — especially Mozilla's 2026-12-01 update — the day you press the button.
- Make sure the support mailbox, the policy URL and the terms URL all work from a logged-out browser.
- Have the Supabase plan you decided on in place. Take a database backup (Pro: Dashboard → Database → Backups) before launch day.

## Phase 5 — launch week

| Day | Do |
| --- | --- |
| Before | Pick a Tuesday–Thursday. Freeze the code; no feature merges for a week. Write the one-paragraph description, three screenshots, a 30-second clip and the first comment you will post under every announcement. |
| Day 0 | Approved → live. Install from the public listing yourself. Post to your own network and to the beta group (not asking for stars; asking for honest reviews *after* they have used it). |
| Day 1–2 | Show HN / Product Hunt / Reddit posts, one per day, not all at once, following each community's self-promotion rules. Answer every comment. |
| Every day | Read reports and support mail (twice a day this week). Watch errors by version; Supabase usage (connections, egress, database size). Be ready to flip a feature off in the flags panel. |
| Day 3–7 | Fix what is found; ship one patch release (new version → review again, so batch fixes). Thank people publicly. |
| Day 7 | Write down: installs, D1, rating, uninstalls, reports, cost. Decide what the next month is. |

## Phase 6 — growth

One thing per month, measured, instead of everything at once: store-listing improvements (screenshots, captions) → short demo clips
of styles and wallpapers → invite loops inside Communities and VibeParty → posts in the communities listed below → a small landing page with
the same screenshots and the store badges. Do not pay for installs until retention numbers are good (see below).

## Pre-submission checklist

Copy into the submission ticket and tick:

- [ ] `bun run check` green (typecheck, Biome, all tests) and `bun run test:db` green.
- [ ] `bun run release:check` has no errors (key absent, gecko ID real, permissions equal the audit, no placeholders in the three documents).
- [ ] `PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints` green (the "release readiness" tests: no `TODO(owner)` left in the policy, terms or guidelines).
- [ ] Version number bumped in `package.json`; the zip you upload is the one you tested.
- [ ] Listing: name, 127-character summary, description, six captioned screenshots at 1280×800, tiles, category, support URL, privacy URL — all links open.
- [ ] Privacy tab: single purpose, every permission justified, "no remote code", data categories and certifications — identical in meaning to `PRIVACY.md`.
- [ ] Reviewer test instructions with working accounts (log in with them once, from a clean profile, today).
- [ ] Trader / non-trader declared (Chrome); 2-Step Verification on every store account; publisher email reachable.
- [ ] Supabase: pending SQL applied, functions deployed, `KLIPY_API_KEY` set, Realtime public access off, redirect URLs include the store ID, plan decided.
- [ ] Firefox: real gecko ID, sources zip rebuilt in a clean directory and diffed, notes for reviewers filled.
- [ ] A person other than the author has read the listing for claims that are not true.

## Review times, and what to do on a rejection

**Expect** (from the stores' own pages, 2026-11-25): Chrome — most items within a few days, up to a few weeks; contact developer support if an item is still pending after three
weeks; new developers, new extensions, content scripts on a large site, `identity`/`offscreen`/`scripting` and anything hard to read make it longer. Edge — certification up to seven
business days. Firefox — the submission page gives no number; plan for days to weeks and for a possible manual review of source code.

**If rejected**

1. Read the email twice. It names the policy. Do not reply in anger and do not resubmit the same zip.
2. Fix the cause, not the symptom. Typical causes for this product: the single-purpose statement (broad), a permission justification that is vague, a privacy tab that
   does not match the policy, test instructions that did not work, the demo Direct messages looking non-functional, an unreachable policy URL.
3. Change the version number, rebuild, run `bun run release:check`, resubmit with a short note saying what changed.
4. Appeal **once** if you truly believe the decision is wrong (Chrome: *Appeal* on the item page; Edge: the support form; a malware suspension on Edge must be appealed within 7 days).
5. Keep every email and decision in `docs/` notes. A strike history is something an acquirer will ask about.
6. Never create a second developer account to get around a rejection — Chrome terminates related accounts for circumvention.

## Rollout practice

- **Small, boring releases.** One patch per week at most after launch; every release is reviewed again, so batch fixes.
- **The database must be older-client safe.** Users run the previous extension version for hours or days after you publish (store rollout and browser
  update timing are not under your control, and manual beta installs never update). Change the schema *additively* (add, then switch the client, then remove later).
- **You cannot roll an extension back** on the stores; you can only ship a newer version. The real rollback is a **feature flag** (Admin → flags: Communities, Activity, GIFs, Discover, watch parties, Now playing, sign-ups).
  Practise flipping one before launch day.
- **Staged or deferred release:** use a percentage or "defer publishing" option if the dashboard offers it (confirm in the dashboard; not confirmed on the pages read).
- **Order for a change that needs SQL:** apply the SQL → wait → publish the extension → keep the old SQL for at least two versions.
- Never ship on a Friday or before you are away. Never change permissions in a patch release (it disables the extension for existing users until they re-accept).

## Support and moderation operations

The product has a Report button; it is only a safety feature if someone reads what comes in. **Decide, before launch, who does what.**

| What | Who | Target |
| --- | --- | --- |
| Reports (Admin → Reports) | The owner; name a **backup** who has admin rights for holidays (`insert into public.app_admins …` for them) | Child-safety and threats: **the same day, within 24 hours**. Everything else: **within 3 days** (the number in `COMMUNITY_GUIDELINES.md` — change both together). |
| Appeals (support mailbox) | A person other than the one who decided, if there is one | Reply within **7 days** |
| Privacy requests (access, deletion by email) | Owner | Within **30 days** (the legal limit in the EU and UK is one month); deleting an account in-app is instant |
| Copyright notices (the address in `TERMS.md`) | Owner (and lawyer if disputed) | Acknowledge within 2 days; act within 7 |
| Store reviews | Owner | Reply to every one-star review once, politely, with how to get help; never to argue |
| Security reports | Owner | Same day acknowledge; publish a contact (`security.txt` or the support address) |

Operating rules: write down what you decided on every report (the resolve action stores it); remove first, discuss later, when something is
clearly illegal or unsafe; **sexual content involving children is removed at once, preserved only as the law requires, and reported to the authorities** (in the US, providers
must report to NCMEC's CyberTipline; elsewhere a national hotline or the police — ask the lawyer which applies to you) — do not forward the material yourself;
a report about something that was already deleted still shows its stored copy (up to 1,000 characters); resolved reports are removed after 180 days, so export anything you need to
keep for a legal reason first (the owner dashboard has a CSV export).

## Cost and scaling thresholds

Supabase limits from the pricing page (read 2026-11-25 through a summary — **verify on the live page before you decide**):

| | Free | Pro (from $25 per month) |
| --- | --- | --- |
| Monthly active users (people who sign in) | 50,000 | 100,000 included, then $0.00325 each |
| Database | 500 MB | 8 GB disk, then $0.125 per GB |
| File storage | 1 GB | 100 GB |
| Egress | 5 GB | 250 GB, then $0.09 per GB |
| Realtime concurrent connections | **200** | 500 included, then $10 per 1,000 |
| Realtime messages per month | 2 million | 5 million, then $2.50 per million |
| Edge Function invocations | 500,000 | 2 million, then $2 per million |
| **Pausing** | **Paused after one week of inactivity** | never |
| **Backups** | **none** | daily, kept 7 days |

What that means for pact:

- **Move to Pro before the public launch, not at 50,000 users.** The limits that bite first are not users: **pausing** (a quiet week takes the
  product offline), **no backups** (a bad migration or a deleted table is permanent), **200 Realtime connections** and **1 GB of file storage**.
- **Realtime connections** are the first number to watch. pact holds one connection per **open, signed-in tab** (the Activity inbox listener is never parked;
  hidden tabs drop optional channels after a minute — `src/lib/supabase/realtimeGate.ts`). So 200 connections ≈ 200 signed-in tabs open at the
  same moment — a few hundred active signed-in people at peak. Rule of thumb, uncertain: peak connections ≈ installs × share signed in × share with a tab open at once
  × tabs each. Example, illustrative only: 20,000 installs × 25% signed in × 10% open at peak × 1.5 tabs ≈ 750 — over Pro's 500 included.
  Watch the Reports page of the Supabase dashboard (it charts Realtime connections); the cost beyond 500 is $10 per 1,000, small compared with the engineering risk of hitting a hard limit.
- **Storage:** community uploads are up to 25 MB each (300 per person per community); 1 GB is a few hundred videos. Link-preview thumbnails and avatars are small.
- **Edge Functions:** Discover calls `feeds` for every open (one request per group of six feeds); 500,000 invocations is reachable by a few thousand regular readers.
  Pro's 2 million is comfortable until tens of thousands of readers; the in-memory cache already absorbs repeats.
- **MAU** counts people who sign in; guests don't count. 100k installs with a minority signed in may stay far below the MAU cap — the MAU cap is the *last* one to hit.
- **Costs to expect** at launch: Pro $25 per month; domain; the Chrome $5 one-off; a lawyer for a few hours; optional paid email for sign-in codes (off today).
- **When to look again:** any of — peak connections above 70% of the plan, egress above 70%, database above 70% of disk, function invocations above 70%. Supabase sends
  usage emails; also read the dashboard weekly in launch month.
- **Abuse costs money:** the rate limits in SQL (notes, hearts, comments, reports, uploads) and the sign-ups flag are your brake. Know where the flag is.

## Metrics to watch, and targets

The owner dashboard (profile menu → *Admin metrics*, `docs/METRICS.md`) holds anonymous counts: installs, active days, retention, feature use, errors, reports. It cannot tell
you who a person is, by design. **The numbers below are starting hypotheses, not industry facts** — retention for new-tab products varies widely and published benchmarks are
unreliable. Replace them with your own beta data in Phase 2 and keep the *direction* (up and to the right, and flat errors).

| Metric | What it tells you | Starting target (hypothesis) | Alarm |
| --- | --- | --- | --- |
| Install → first active use (opened a new tab with pact) | Is the install flow OK? | ≥ 90% | < 70% — something in install or the listing misleads |
| Install → signed in (of those active) | Do people want the social parts? | track only | — |
| D1 retention | First impression | ≥ 40% | < 25% |
| D7 retention | Habit forming | ≥ 25% | < 15% |
| D30 retention | A product, not a trial | ≥ 15% | < 8% |
| Uninstall rate in first week (from the store dashboard) | Disappointment | < 30% | > 45% |
| Store rating (once ≥ 20 ratings) | Public perception | ≥ 4.3 | < 4.0 |
| Errors per 1,000 sessions, by version | Quality | flat or falling; zero new classes after a release | a new error class after a release — consider a flag or a patch |
| Reports per 1,000 active people; time to first read | Is moderation keeping up? | read inside the target | any open child-safety report older than a day |
| Supabase usage vs plan | Will something stop? | < 70% of every limit | > 70% |
| Cost per active person per month | Is it sustainable? | track | rising faster than people |

A new tab is the most-seen page in the browser, so retention for the *new-tab* part tends to be better than for most extensions — and the social parts only matter if a group adopts them
together. Measure the two separately: "active" (opened a new tab) and "social" (sent a message, note or party).

## Growth channels, and a realistic view of 50–100k installs

**Channels that fit this product** (in the order I would try them):

1. **The store listing itself.** Search inside the store is the largest steady source for new-tab and productivity extensions. Screenshots with captions, an honest summary, and ratings do the work. Nothing else compounds as well.
2. **Visual demos.** Styles and animated wallpapers are the most shareable part. Short clips (15–30 s) on Reddit start-page/desktop-setup communities, X, YouTube Shorts, TikTok. Show the wallpaper, not a feature list.
3. **Groups.** Communities and VibeParty are invite loops: a class or a team that adopts it brings the next ten people. Make the invite page point at the store listing (a person without pact cannot join a party). Study groups, university clubs, small teams, Discord servers, friend groups.
4. **Launch posts** — Show HN, Product Hunt, Reddit (r/chrome_extensions and productivity/start-page communities; read each community's rules about self-promotion first). One good launch gives a spike that decays within days, with lower retention than organic installs.
5. **A landing page and a short blog** (what it does, how privacy works, how it was built) — helps trust, store reviewers and search engines.
6. **Partnerships and lists** — "best new tab extensions" roundups: ask politely, never pay for reviews (that is manipulation under the store policies).
7. **Paid ads** — only after D7 retention is proven; uncertain return; never incentivise installs or reviews.

**A realistic view.** 50–100k installs is achievable for a well-made new-tab extension, but it is not typical, and it is rarely fast. Most extensions never pass a few thousand
users. Established new-tab products took years of steady work. A plausible path for pact — *not a forecast* — is: hundreds from a beta and a launch week; low thousands from a good
launch plus listing optimisation in the first few months; tens of thousands only after one or more loops (groups, shareable styles, a viral clip) actually work; and a plateau if
retention is weak. Installs are also vanity: the numbers that matter for the long-term goal (and for a sale — `docs/ACQUISITION.md`) are **weekly active people and their retention**.
The honest plan is: make the first 1,000 people love it, measure why, and spend effort on what the data says.
