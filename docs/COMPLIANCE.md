# Store policy compliance — a living checklist

Maps each Chrome Web Store, Firefox AMO and Edge Add-ons policy area to what pact does today, what is still open, and where in the repo
the evidence is. **Last checked against the official pages: 2026-11-25.** Policies change without notice (Chrome and Mozilla both say so);
re-read the sources below before every submission and update this file.

Status words: **done** (true today, evidence exists) · **owner action** (only the owner can do it) · **open** (a decision or work is
still needed, or a risk remains).

- [Summary of what is open](#summary-of-what-is-open)
- [The checklist](#the-checklist)
- [Firefox AMO specifics](#firefox-amo-specifics)
- [Edge specifics](#edge-specifics)
- [Sources](#sources)
- [What could not be confirmed](#what-could-not-be-confirmed)

## Summary of what is open

1. **Single purpose is broad** (new tab + communities + watch-together + Now playing + quick-capture popup). Real review risk. Mitigation: a
   tight single-purpose statement (`docs/STORE_LISTING.md`) and a plan to split features into a second extension if a reviewer asks.
2. **The toolbar button opens a Quick capture popup.** Chrome's quality FAQ says a new-tab extension's action button *may open the new tab
   page* but "cannot introduce any additional functionality or content". pact's does. Decide before submission: keep it and accept the
   risk, or drop `action.default_popup` from the store build.
3. **"Direct messages" with demo friends are a simulation.** A reviewer who sees bot friends reply may call it misleading or non-functional.
   Label it **Demo** in the UI, or switch it off with a feature flag for the store build. The listing must not claim real 1:1 messaging.
4. **Firefox consent:** Mozilla allows `technicalAndInteraction` only as *optional*, so on Firefox the anonymous counts (and every account, party and
   Now-playing request) must wait for the person's consent. The manifest declares it, and `src/lib/dataConsent.ts` gates the sends **at the moment of
   sending**, not only when the person first said yes: the usage counter asks the browser again before every request (`src/lib/analytics/queue.ts`), a
   party asks at start and join, and the Supabase client's `fetch` is wrapped by `consentGatedFetch` so that withdrawing the account consent in
   about:addons stops further requests. An already-open Realtime socket is the one thing a fetch wrapper cannot cut. All of it is unit-tested against a
   fake permissions API; none of it has been run in a real Firefox 140+, which is what is left.
5. **Owner-only:** developer accounts + 2-step verification, trader/non-trader declaration, add-on ID, public https URLs for the policy,
   terms and guidelines, support email, the data-category decisions for *Location* and *Web history*, the reviewer test accounts, Google
   OAuth consent screen in production, and every `TODO(owner)` placeholder (`bun run release:check` lists them with line numbers).
6. **Moderation must be real, not only built:** someone has to read the reports. Decide who, and how fast, before the launch; the guidelines must not promise a reply time nobody can keep.

## The checklist

| Policy area | What pact does today | Status | Evidence in the repo | Still open |
| --- | --- | --- | --- | --- |
| **Single purpose** (CWS Quality Guidelines; Edge 1.1.1) | Replaces the new tab page with a personal start page. Optional features hang off it: quick-capture popup, communities, Activity, watch-together, Now playing. The listing states one purpose in one paragraph. | **open** | `docs/STORE_LISTING.md` (statement) | Risk: a reviewer may see four products. Be ready to split. Chrome says multiple features are fine if they "serve one narrow focus area". |
| **Permissions / least privilege** (CWS Use of Permissions; AMO 4; Edge 1.6) | Nine install permissions, each used by a shipping feature; no `tabs`, no `<all_urls>`, one required host (`www.youtube.com`), six optional music hosts requested at runtime. | **done** | `scripts/release/manifest.ts`, `scripts/permissions.audit.json`, `wxt.config.ts`, `PRIVACY.md` §6 (a test keeps the policy, the listing and the manifest in step: `src/entrypoints/privacy/policy.test.ts`, `src/entrypoints/privacy/docs.test.ts`) | `offscreen` and `scripting` need a clear one-sentence reason in the dashboard (written in `docs/STORE_LISTING.md`). Do not add a permission "for later". |
| **User data, privacy policy, Limited Use** (CWS User Data; Edge 1.5) | `PRIVACY.md` (also bundled as `privacy.html`) says what is stored where, who sees it, retention, deletion, third parties, children (13+), rights. Limited Use sentence is in §4. No ads, no sale, no broker. | **done** (text) / **owner action** (publish) | `PRIVACY.md`, `src/entrypoints/privacy/`, `src/lib/analytics/docs.test.ts` | Host the policy at a public https URL; fill the `TODO(owner)`s (name, contact, region, date, transfers, backups). Put the Limited Use statement on the page that hosts it. |
| **Data disclosure** (CWS policy update, enforcement from **2026-08-01**) | The page says all collection must be *prominently disclosed* "even if not closely related to the single purpose" and that users must be told of later changes. pact tells people what is counted at sign-in and in Settings, and promises notice before changes (`PRIVACY.md` §11). | **open** | `src/lib/analytics/AnalyticsNotice.tsx`, `src/app/SignIn.tsx`, `PRIVACY.md` §3a, §11 | Check there is an in-product notice at first run for the usage counts (guests) and that a "what changed" notice exists for the day the policy changes. Keep the privacy tab identical to the policy. |
| **Privacy practices tab (data categories, certifications)** | Ticks are prepared with reasoning in `docs/STORE_LISTING.md`: PII, authentication info, personal communications, user activity, website content; *Location* and *Web history* need an owner decision. | **owner action** | `docs/STORE_LISTING.md` → Privacy practices | The time-zone name in the usage counts is a coarse region: tick *Location* or stop sending it. |
| **Remote hosted code** (CWS MV3 requirements; AMO 4; Edge 1.2.1) | No remote scripts, no `eval`, no remote libraries or fonts; no `content_security_policy` override (the browser default applies). The pdf.js "Function constructor" branch that scanners flag is rewritten at build time. The public list of feature switches is *data* that turns shipped features on or off: asked for at start-up and at most every 10 minutes while a page is visible, an anonymous request (the sign-in token is attached only if one is stored), no personal data in the answer, cached on the device (`pact-flags`; `flags:cache` in extension storage for the YouTube script and the service worker); it never downloads or runs code. | **done** | `wxt.config.ts` (nothing declared on purpose), `scripts/release/pdfjsPatch.ts`, `supabase/migrations/20261124000000_trust_safety.sql` (flags), `src/lib/flags/store.ts`, `src/lib/flags/extension.ts`, `PRIVACY.md` §3c, §5 | Answer "No, I am not using remote code" in the dashboard. Flags may never carry URLs or code. |
| **Minimum functionality** (CWS; Edge 1.1.3) | A real product: notes, tasks, timer, tools, communities, etc. All work offline apart from account features. | **done** (with a caveat) | `docs/OFFLINE.md`, test suite | The simulated Direct messages: see summary item 3. A dead link or a feature that errors on the reviewer's account is a rejection reason: walk through every screen with the reviewer test accounts before submitting. |
| **Spam and repetitive content** (CWS Spam and Abuse; AMO 2) | One extension. No incentivised installs or reviews, no notification abuse (notifications only for the focus timer), no messages sent for people without their confirmation. | **done** | `src/features/timer`, `src/entrypoints/background.ts` | Never ask for or buy reviews; do not publish a second near-identical extension, even for a different browser store account. |
| **Metadata** (CWS Listing Requirements; Edge 1.1.2, 1.1.5, 2.2) | Prepared: name, 127-character summary, description, six captioned shots, tiles, search terms, no keyword lists, no superlatives. | **open** | `docs/STORE_LISTING.md` | Produce the images; make every link in the listing work; Edge: do not reference other browsers; Chrome: privacy tab must match the policy and behaviour. |
| **User-generated content** (CWS: content policies cover UGC, hate-speech guidance expects moderation; Edge 2.1, 2.12) | Report button on messages, people, notes, comments, private replies and communities; owner queue; block/mute; community moderators; Terms and Community guidelines; zero-tolerance rule for sexual content involving children; GIFs rated PG-13 with ads dropped. | **open** (built, not yet operated) | `supabase/migrations/20261124000000_trust_safety.sql`, `src/features/admin/ReportsPanel.tsx`, `TERMS.md`, `COMMUNITY_GUIDELINES.md`, `src/features/blocks/` | Someone must read reports on a schedule. Decide the "Mature content" answer (Chrome, Edge). I could not confirm any *explicit* store rule that requires a report button; it is built because the store expects moderation and the law (DSA) expects a notice-and-action path. |
| **Monetisation, ads, affiliate** (CWS Ads/Affiliate/Payments; AMO 7; Edge 1.8, 1.10) | None. No ads, no affiliate links, no payments, no crypto. KLIPY ads are dropped by the gif function. | **done** | `supabase/functions/gif-search/lib.ts`, `docs/STORE_LISTING.md` ("free") | If you add anything paid: the listing, the policy, the store's payment fields and (for affiliate) the in-product disclosure must change *first*. If the extension is ever transferred, the store policies require the users' prior consent first. |
| **Deceptive behaviour, installation tactics, unexpected behaviour** (CWS; AMO 1) | One clear install flow. No bundling, no settings changes beyond the new tab page. The listing says what is simulated (Direct messages), what is optional (Now playing, off by default) and that the counts exist. | **open** | `docs/STORE_LISTING.md` → Do not say | Summary item 3. Never claim end-to-end encryption, "private messaging", "no data collected". |
| **New-tab override disclosure** (CWS Quality FAQ; Edge 1.1.8; AMO 1) | Uses `chrome_url_overrides.newtab` only. Does **not** change the default search engine, home page or start-up pages (no `chrome_settings_overrides`). Search uses the `search` API with the user's default engine (Chrome requires NTP search to respect the user's settings). The description and the listing say it replaces the new tab. | **done** (with the popup caveat) | `wxt.config.ts` (the comment listing what is deliberately absent), `PRIVACY.md` §6 | Summary item 2 (the action button). Make it easy to reverse: the browser's own extension page does that. |
| **Impersonation, trademarks, IP** (CWS; Edge 1.1.2, 2.2) | The name `pact` and the icon are original. YouTube, Spotify, Apple, Deezer, Tidal, SoundCloud, GitHub, Google and KLIPY are named only as facts; the Terms and the listing say there is no affiliation. Fonts are OFL; the engraved plates are public-domain artwork credited in Settings → About; shortcut tiles use brand icons from `simple-icons`. | **open** | `src/features/ultramarine/credits.ts`, `src/features/stylewall/credits.ts`, `package.json` | No `LICENSE` file or third-party notice list yet. Brand icons are trademarks of their owners (the package is CC0, the marks are not): do not show them in the listing as if endorsed. Check pact's name for trademark conflicts and for existing extensions called `pact`. Read KLIPY's terms for attribution rules (not read). |
| **Security** (CWS User Data; Edge 1.2, 1.5.5; AMO 8) | HTTPS only; row-level security on every table; only the public key ships; no secrets in the repo (`.env*` ignored; sources zip is an allow-list). | **done** (in the code) / **owner action** (secrets) | `supabase/tests/*`, `wxt.config.ts` (`zip.includeSources`), `.gitignore` | Rotate every key or token that has ever been in a local file (`.env.local`, shell history, a dashboard session on a shared machine) before launch. |
| **Account security of the developer** (CWS Enforcement) | — | **owner action** | — | Chrome requires 2-Step Verification before publishing or updating. Keep the publisher email reachable (enforcement notices go there). Use a company/shared mailbox that can be handed over. |
| **EU trader status** (CWS Trader FAQ, DSA; Edge Partner Center) | — | **owner action** | — | Every Chrome developer must declare **trader** or **non-trader** truthfully. A trader's verified name, address and (SMS-verified) phone number are shown on the listing. Whether you are a trader is a legal question about your activity — ask the lawyer; do not guess. Check whether Edge asks too (not confirmed). |
| **Enforcement hygiene** (CWS Enforcement; Edge appeals) | — | **owner action** | — | One appeal per decision on Chrome; Edge appeals must be raised within 7 days of a malware suspension. Keep every store email. |
| **Google sign-in (OAuth consent screen)** | Sign-in with Google goes through Supabase. | **owner action** | `README.md` → Accounts and cloud sync | Set the consent screen to **In production** before the public launch, otherwise only listed test users can sign in. Branding verification decides whether the app name and logo show; basic sign-in scopes are normally unrestricted (not confirmed on the page read). |

## Firefox AMO specifics

| Area | What pact does today | Status | Evidence | Still open |
| --- | --- | --- | --- | --- |
| **Add-on ID** (`browser_specific_settings.gecko.id`) | The build uses a placeholder and warns; `release:check` fails until `WXT_GECKO_ID` is set. | **owner action** | `scripts/release/manifest.ts` | Choose the ID; it cannot change after the first signed version. |
| **`data_collection_permissions`** (required for all *new* extensions from 2025-11-03; Firefox 140+ desktop, 142+ Android) | `required: ["none"]`; everything else optional, incl. `technicalAndInteraction` (Mozilla: must be optional). | **done** (manifest) / **open** (behaviour) | `scripts/release/manifest.ts`, `src/lib/dataConsent.ts` | The usage counter and every account/party/Now-playing network call must refuse to send until the matching optional permission is granted, and ask again through `permissions.request` from a click. Built and unit-tested: the counter re-asks before each send, `consentGatedFetch` re-asks per Supabase request, a party asks at start/join. Not yet run in a real Firefox ≥ 140, and an already-open Realtime socket is not cut by withdrawal. |
| **Source code submission** (reviewable source with build instructions; reviewers rebuild and diff) | `wxt.config.ts` has an allow-list sources zip; build is Bun + WXT; the policy `.md` files are bundled so they are included. | **done** (config) / **owner action** (dry run) | `wxt.config.ts` (`zip.includeSources`), `BUILD.md` | Rebuild from the zip in a clean directory and diff before uploading. Default reviewer environment per Mozilla: Ubuntu 24.04, Node 24.14, npm 11.9 — pact needs Bun; say so. |
| **No surprises / unexpected features** | The new tab override is the primary function; the listing says so. Music and YouTube access are opt-in or described. | **done** | `docs/STORE_LISTING.md` | Re-read Mozilla's "Add-on Policies Preview (Dec 1, 2026)" the day it is published. |
| **No remote code, no remote new tab page** | The new tab is a bundled page. | **done** | `wxt.config.ts` | — |
| **Privacy policy and licence in the listing** | Policy text ready. | **owner action** | `PRIVACY.md` | Paste the full text; choose a licence — an owner decision (the source is public on GitHub but carries no licence yet; AMO asks for one: confirm in the form what it accepts). Third-party licences are listed in `public/third-party-notices.txt`. |
| **Name** | `pact`. | **done** | — | Never put "Firefox" in the name except "<name> for Firefox". |

## Edge specifics

| Area | Status | Notes |
| --- | --- | --- |
| Package | **done** | Same build as Chrome; no `key` in the uploaded package. |
| Policies 1.1.2 (no reference to other browsers, no similar name), 1.1.4 (search terms ≤ 7), 1.3 (testable: give test accounts), 1.5 (privacy policy kept up to date; consent before a sale or merger that transfers user data), 2.7 (no sexually explicit content), 2.12 (mature rating counts UGC) | **open** | Covered in `docs/STORE_LISTING.md`. |
| Certification | **owner action** | Up to seven business days per the publish page. Appeals: an email to the support address within 7 days after a malware suspension; others via the support form. |

## Sources

All read on **2026-11-25**.

- Chrome Web Store program policies: <https://developer.chrome.com/docs/webstore/program-policies/policies>
- Quality guidelines FAQ (single purpose, new tab): <https://developer.chrome.com/docs/webstore/program-policies/quality-guidelines-faq>
- User data FAQ: <https://developer.chrome.com/docs/webstore/program-policies/user-data-faq>
- Limited Use: <https://developer.chrome.com/docs/webstore/program-policies/limited-use>
- Privacy practices tab: <https://developer.chrome.com/docs/webstore/cws-dashboard-privacy>
- Spam and abuse: <https://developer.chrome.com/docs/webstore/program-policies/spam-and-abuse>
- Policy updates (post of 2026-07-01, enforcement from 2026-08-01): <https://developer.chrome.com/blog/cws-policy-updates-2026>
- Trader disclosure and FAQ: <https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure> · <https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq>
- Images and screenshots: <https://developer.chrome.com/docs/webstore/images>
- Review process, rejection and appeals: <https://developer.chrome.com/docs/webstore/review-process>
- Firefox add-on policies (page updated 2026-10-20): <https://extensionworkshop.com/documentation/publish/add-on-policies/>
- Firefox built-in data consent: <https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/>
- Firefox source code submission (page last updated 2019-06-10): <https://extensionworkshop.com/documentation/publish/source-code-submission/>
- Firefox listing guidance and submission: <https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/> · <https://extensionworkshop.com/documentation/publish/submitting-an-add-on/>
- Edge developer policies (updated 2026-07-24): <https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies>
- Edge publish guide: <https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension>
- Google OAuth consent screen (branding verification): <https://support.google.com/cloud/answer/10311615>
- Supabase pricing: <https://supabase.com/pricing>

## What could not be confirmed

Stated plainly so nobody builds on a guess:

- The **exact wording of the three Chrome certifications** and the **names of the data-category checkboxes**: the policy pages describe them
  but do not list them. The wording in `docs/STORE_LISTING.md` is the wording the dashboard has shown; read it on the day.
- Whether Chrome has an **explicit** rule requiring a user-report mechanism for UGC: a search showed moderation guidance in the hate-speech
  section only; the full policy page I read had no dedicated UGC section.
- Whether the Chrome store **accepts or ignores a manifest `key`** in an uploaded package (`BUILD.md` takes the safe route: no key in store builds).
- **Google OAuth** details: the test-user cap, token expiry in Testing mode, and whether basic scopes need verification — the page I read covered
  branding verification only. The advice (set it to In production) is the usual practice, not a quote.
- What changes in Mozilla's **policy update dated 2026-12-01**: only the preview links were visible.
- **AMO licence options**, whether **Edge** asks for trader status, YouTube's and the music sites'
  terms for reading their pages (low risk, unread), and the **live Supabase prices** (taken from a summary of the pricing page).
- **Third-party terms nobody has read yet — each is an open question, not a finding:**
  - **KLIPY** (GIF search): whether the `gif-search` function may drop KLIPY's ads from results, whether attribution or a "powered by" mark is
    required, whether one shared key behind a server-side proxy is allowed, whether GIF links may be stored in messages and cached, rate limits
    and commercial use. What pact does is in `supabase/functions/gif-search/lib.ts`.
  - **Discover feed publishers** (`src/features/discover/catalog.ts`): for every built-in source, whether its terms allow showing full text and
    pictures inside an app, whether attribution is required, and whether automated fetching from a cloud address is allowed.
    `bun scripts/check-feeds.ts` shows a feed loads, not that republishing it is permitted.
- The pages carry no "last updated" date for most Chrome documents; "checked 2026-11-25" is the only date this file can honestly give.
