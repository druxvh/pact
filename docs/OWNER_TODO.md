# Owner to-do — everything only you can do or decide

One list, ordered by **what blocks submission**. Work top to bottom; tick as you go. Each item says where to read more. Nothing here can be done
by the code, the helpers or an AI: it needs your identity, your money, your accounts or your judgement.

Placeholders in the repo are written as the marker `TODO(owner)`; **every one of them is listed with its file and line in the last section**.
Before submitting, run `PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints` and `bun run release:check` — both fail while a placeholder is left.

- [A. Do first — nothing can start without these](#a-do-first--nothing-can-start-without-these)
- [B. Blocks submission — documents and decisions](#b-blocks-submission--documents-and-decisions)
- [C. Blocks submission — assets, accounts for reviewers, tests](#c-blocks-submission--assets-accounts-for-reviewers-tests)
- [D. At submission and launch](#d-at-submission-and-launch)
- [E. After launch — keeps it listed, keeps it sellable](#e-after-launch--keeps-it-listed-keeps-it-sellable)
- [Every placeholder in the repo (file and line)](#every-placeholder-in-the-repo-file-and-line)

## A. Do first — nothing can start without these

- [ ] **Rotate every secret that was on the compromised laptop** (info-stealer installed 2026-11-05, found 2026-11-18; see the memory note). Treat all of these as exposed until rotated:
  Supabase database password and **secret / service-role key**; the `KLIPY_API_KEY`; GitHub OAuth app secret; Google OAuth client secret; npm / GitHub / registrar / store developer account passwords and sessions; any `.env.local` value.
  Record the date you did each (a buyer will ask — `docs/ACQUISITION.md`). The publishable key is public by design.
- [ ] **Decide who "we" are:** your legal name, or a company. If a company: incorporate **before** opening the store accounts, so the accounts, the domain, the Supabase organisation and the OAuth apps can be created in its name (selling an extension is far easier when it was never personal — `docs/ACQUISITION.md`). Needed for the legal documents, the store "developer name", and the trader declaration.
- [ ] **A domain and mailboxes:** a domain you own, a support address (e.g. `support@…`), a privacy address if you want one, and a separate address for **copyright notices**. Use a mailbox the company owns and can hand over. Replace the `*.example` placeholders.
- [ ] **Open the store accounts**, each with **2-Step Verification** and the shared publisher email:
  - **Chrome Web Store** developer account — one-time registration fee of **$5**. 2-Step Verification is *required* before publishing or updating.
  - **Firefox** (addons.mozilla.org) developer account.
  - **Microsoft Partner Center**, Edge programme.
- [ ] **Chrome trader / non-trader declaration.** Decide truthfully whether you act as a trader; a trader's verified legal name, address and SMS-verified phone number are shown on the listing. This is a legal question — ask the lawyer. (`docs/COMPLIANCE.md`)
- [ ] **Supabase:**
  - paste `supabase/pending-setup.sql` into the SQL editor and run it **again** (it is safe to run twice; it now includes trust and safety: account deletion, reports, feature flags);
  - **add yourself to `app_admins`** (once, with the email you sign in with):
    `insert into public.app_admins (user_id) select id from auth.users where email = 'you@example.com';` — and a backup person later;
  - deploy the three Edge Functions and set the `KLIPY_API_KEY` secret (new key after rotation); Realtime → *Allow public access* **off**;
  - **decide the plan: Pro ($25 per month) is recommended before the public launch** (free pauses after a week of inactivity and has no backups; 200 Realtime connections) — `docs/LAUNCH.md` → Cost;
  - note the **region** (it goes into `PRIVACY.md`) and accept Supabase's **data-processing terms** (verify where).
- [ ] **Google OAuth consent screen → publishing status "In production"** (otherwise only listed test users can sign in), the app's name/logo branding verified, and the **GitHub OAuth app owned by an organisation**. Both callback URLs point to Supabase's `/auth/v1/callback`.
- [ ] **Supabase redirect URLs:** keep `https://kkjbfallganmejcadkcdhppaokcnkefp.chromiumapp.org/*` and, after the first store upload, add `https://<store extension id>.chromiumapp.org/*`.

## B. Blocks submission — documents and decisions

- [ ] **Fill the placeholders in `PRIVACY.md`, `TERMS.md`, `COMMUNITY_GUIDELINES.md`:** effective and last-updated dates, who you are, the contact address, the hosting region and country, the backup period, the email provider (only if you turn email sign-in on), the VibeParty transport confirmation, the reply time for emailed privacy requests, the copyright contact, governing law, the liability cap, the report and appeal reply times. Delete each file's OWNER CHECKLIST comment.
- [ ] **Have a lawyer review** `TERMS.md` (licence in §5, no-warranty and liability limit in §9, governing law in §12), `PRIVACY.md` (§8a legal bases, rights and international transfers; the account-deletion and report-retention wording) and the copyright process (whether to register a copyright agent). Give them `docs/COMPLIANCE.md`, `docs/ACQUISITION.md` and the SQL header of `supabase/migrations/20261124000000_trust_safety.sql`.
- [ ] **Host the three documents at public https URLs** on your domain and put the URLs in `WXT_HOMEPAGE_URL` (the homepage) and in every store's privacy field. Put the Limited Use sentence (in `PRIVACY.md` §4) where the policy is hosted.
- [ ] **Decide the open product questions** (each is explained in `docs/COMPLIANCE.md`):
  - keep the toolbar **Quick capture popup**, or remove it from the store build (Chrome says a new-tab extension's action button must not add functionality);
  - **label the demo Direct messages "Demo"** or switch them off for the store build — never claim real 1:1 messaging;
  - the **Location** and **Web history** answers on Chrome's privacy tab (or stop sending the time-zone name);
  - the **Mature content** answers (Chrome, Edge) and whether you want the "no sexually explicit content" rule as written;
  - the **single-purpose** wording, and your plan if a reviewer says "too broad" (a second extension for the social features);
  - **KLIPY**: read their API terms for attribution or branding rules.
- [ ] **Firefox:** choose the **add-on ID** (set `WXT_GECKO_ID`; permanent after the first signed version), choose the **licence** for the listing, and confirm AMO accepts it.
- [ ] **A trademark and name check for "pact"**, and a check for other extensions with that name.
- [ ] **A `LICENSE` file** (proprietary / all rights reserved is normal for a sale) and a **third-party licence inventory** (`docs/ACQUISITION.md`).

## C. Blocks submission — assets, accounts for reviewers, tests

- [ ] **Store images** (shot list and captions: `docs/STORE_LISTING.md`): up to five–six screenshots at **1280×800**, the 128×128 icon, a **440×280** small tile, optionally a **1400×560** marquee, Edge's **300×300** logo, and an optional 30–45 second video. Demo data only, nothing implying endorsement.
- [ ] **Reviewer test accounts:** a dedicated GitHub account and a dedicated Google account **without 2-step verification or sign-in challenges that would lock a reviewer out**, plus a third throwaway for the "Delete my account" step. Put the credentials in the store notes (`docs/STORE_LISTING.md` → Notes for the reviewers). Log in with each from a clean profile on the day you submit.
- [ ] **Run the live two-account test** (`docs/LAUNCH.md` → Phase 1): real YouTube watch-together, Now playing on the six players, Activity, Communities, reports, deleting an account, a feature flag, Realtime delivery.
- [ ] **Closed beta** of about 50 people with the **manual build** (`bun run zip:manual`, **not** `bun run zip` — the latter omits the pinned key, so the extension ID changes and sign-in breaks).
- [ ] **Firefox dry run:** unpack the sources zip in a clean directory, follow the steps in `docs/STORE_LISTING.md`, and diff your build against the zip you will upload.
- [ ] **Read the store policies again on the day** (`docs/COMPLIANCE.md` → Sources) — in particular Mozilla's update dated 2026-12-01 — and re-date `docs/COMPLIANCE.md`.

## D. At submission and launch

- [ ] Run the checks: `bun run check`, `bun run test:db`, `bun run release:check`, `PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints`.
- [ ] Submit **unlisted** first (Chrome: Unlisted; Edge: Hidden), note the **store extension ID**, add its redirect URL to Supabase, install from the store, repeat the smoke test, then go **public**.
- [ ] **Set the effective date** in the three documents to the go-live date.
- [ ] **Name the people:** who reads reports and support mail every day in launch week, and who is the backup (give them admin rights).
- [ ] Take a **database backup** (Pro) and note where the usage dashboards are.
- [ ] Choose the launch day (Tuesday to Thursday) and prepare the announcement posts (`docs/LAUNCH.md` → Phase 5).

## E. After launch — keeps it listed, keeps it sellable

- [ ] Read reports within the times promised in `COMMUNITY_GUIDELINES.md`; keep a log of decisions.
- [ ] **Export the owner dashboard monthly** (raw events are deleted after 90 days) and write down your definition of "active".
- [ ] Keep every store email; log any warning or rejection (`docs/ACQUISITION.md`).
- [ ] Watch Supabase usage weekly in the first month (connections, egress, database size, function calls).
- [ ] Re-read `PRIVACY.md` whenever a feature changes what is collected — and tell people **before** the change applies. Update the listing's privacy tab to match.
- [ ] Keep the source of truth honest: if the Direct-messages demo is replaced by a real backend, update `PRIVACY.md`, `TERMS.md`, the listing and this list.

## Every placeholder in the repo (file and line)

Generated 2026-11-25. Line numbers in files outside the legal documents and `docs/STORE_LISTING.md` can drift as others edit them: search for the marker.
A test (`src/entrypoints/privacy/docs.test.ts`) keeps the rows for the legal documents and `docs/STORE_LISTING.md` exact and prints the new table when they move.

<!-- todo-lines:start -->
| Where | What it needs |
| --- | --- |
| `PRIVACY.md:19` | effective date, e.g. 2026-12-01 · Last updated: a placeholder: date |
| `PRIVACY.md:21` | your name or company ("we", "us") makes pact, a browser extension that replaces your… |
| `PRIVACY.md:22` | replace with a real address — privacy@pact.example is a placeholder |
| `PRIVACY.md:66` | hosting region. pact is not end-to-end encrypted: the people who administer the Supabase… |
| `PRIVACY.md:99` | confirm this is the transport the published build uses; if a separate relay server is… |
| `PRIVACY.md:158` | name the provider, if email sign-in is enabled \| |
| `PRIVACY.md:198` | state the backup period, which depends on the Supabase plan in use (some plans keep none) —… |
| `PRIVACY.md:217` | the reply time you can promise for requests sent by email (the legal limit is one month in… |
| `PRIVACY.md:234` | country. Its Supabase project is hosted in a placeholder: region (§3). Supabase, GitHub,… |
| `PRIVACY.md:250` | replace with a real address — privacy@pact.example is a placeholder. |
| `TERMS.md:15` | effective date, e.g. 2026-12-01 · Last updated: a placeholder: date |
| `TERMS.md:17` | your name or company ("we", "us") makes pact, a browser extension that replaces your… |
| `TERMS.md:18` | replace with a real address — support@pact.example is a placeholder |
| `TERMS.md:21` | have a lawyer review these terms before you publish — they are a plain-language draft, not… |
| `TERMS.md:94` | copyright contact address (and, if you register one, the agent's name and postal address) with |
| `TERMS.md:108` | have a lawyer review this section. |
| `TERMS.md:112` | amount — pact is free, so a lawyer will advise what to put here. Please keep your own copy… |
| `TERMS.md:129` | country or state, and disputes go to its courts, except that you keep any right you have to… |
| `TERMS.md:133` | replace with a real address — support@pact.example is a placeholder. |
| `COMMUNITY_GUIDELINES.md:13` | effective date, e.g. 2026-12-01 · Last updated: a placeholder: date |
| `COMMUNITY_GUIDELINES.md:15` | replace with a real address — support@pact.example is a placeholder |
| `COMMUNITY_GUIDELINES.md:70` | a reply time you can really keep, for example 3 days. Reports about children's safety and… |
| `COMMUNITY_GUIDELINES.md:85` | a reply time you can really keep. If we got it wrong, we restore the content or account. |
| `docs/STORE_LISTING.md:5` | ; the full list is in docs/OWNER_TODO.md. |
| `docs/STORE_LISTING.md:33` | support page or the repository URL (https). Support email: a placeholder. |
| `docs/STORE_LISTING.md:34` | https URL where PRIVACY.md is published (the same text is bundled as privacy.html inside… |
| `docs/STORE_LISTING.md:35` | for TERMS.md |
| `docs/STORE_LISTING.md:81` | links. |
| `docs/STORE_LISTING.md:113` | \| |
| `docs/STORE_LISTING.md:114` | \| |
| `docs/STORE_LISTING.md:115` | decide. The guidelines ban sexually explicit content and there is a Report button, but this… |
| `docs/STORE_LISTING.md:151` | decide \| pact never asks for location and does not store IP addresses. The anonymous usage… |
| `docs/STORE_LISTING.md:152` | decide \| The "most visited" list stays on the device. A watch-together room shares the… |
| `docs/STORE_LISTING.md:165` | . |
| `docs/STORE_LISTING.md:183` | username / password |
| `docs/STORE_LISTING.md:184` | email / password |
| `docs/STORE_LISTING.md:192` | replace |
| `docs/STORE_LISTING.md:207` | third test account for that, not the two above. |
| `docs/STORE_LISTING.md:222` | choose — pact is closed source; confirm AMO accepts "All Rights Reserved". Privacy policy:… |
| `docs/STORE_LISTING.md:226` | choose the ID, e.g. pact@<your domain> |
| `docs/STORE_LISTING.md:257` | the project URL |
| `docs/STORE_LISTING.md:258` | the publishable (anon) key — public by design, protected by row-level security |
| `docs/STORE_LISTING.md:260` | the add-on id bun run zip:firefox |
| `docs/STORE_LISTING.md:283` | (must be your own page, not the store listing) \| |
| `docs/STORE_LISTING.md:284` | \| |
| `docs/STORE_LISTING.md:285` | same decision as Chrome (user-generated content counts) \| |
| `docs/STORE_LISTING.md:340` | read them), or |
| `docs/METRICS.md:239` | already marks the spot). |
| `wxt.config.ts:43` | set WXT_HOMEPAGE_URL (https) to the extension's public page; omitted until then, never… |
| `scripts/release/manifest.ts:100` | set WXT_HOMEPAGE_URL to the public page for the extension (its site or the repository).… |
| `scripts/release/checks.ts:20` | '; |
| `scripts/release/checks.ts:164` | set WXT_HOMEPAGE_URL to the extension's public page (optional for both stores).)); |
<!-- todo-lines:end -->
