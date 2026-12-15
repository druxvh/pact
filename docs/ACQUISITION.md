# Make it buyable

The long-term goal includes an eventual sale. This file is what a careful buyer will look at, how to have it ready *before* anyone asks, and
the honest limits. It makes **no promise about price**: value depends on what pact earns and how well it keeps people, not on installs alone.
Anything marked "rules of thumb" below is uncertain and varies widely; talk to a broker and a lawyer when it is real.

- [What acquirers check](#what-acquirers-check)
- [Things that are specific to pact](#things-that-are-specific-to-pact)
- [Due-diligence folder checklist](#due-diligence-folder-checklist)
- [Habits to start now](#habits-to-start-now)
- [The honest limits](#the-honest-limits)

## What acquirers check

| Area | The question they ask | What "clean" looks like | Where pact stands |
| --- | --- | --- | --- |
| **Clean IP** | Does the seller own everything, and can it be transferred? | Every line written by the owner or under a written assignment (contractors, helpers, AI-generated parts included); no copied code with an incompatible licence; original name, icon, copy | Needs: an authorship statement, a `LICENSE` (proprietary, all rights reserved, is normal for a sale), and a check that nothing was pasted from a copyleft source |
| **Third-party licences** | What open-source and assets are inside, under which terms? | A written inventory with licence per item | Fonts are SIL OFL 1.1 (Fontsource); icons come from `lucide-react` and brand icons from `simple-icons` (the package is permissive; **the brand marks are their owners' trademarks**); the engraved plates are public-domain artwork, credited in Settings → About (`src/features/ultramarine/credits.ts`, `src/features/stylewall/credits.ts`). Still to produce: a generated inventory of every dependency's licence (run a licence-report tool on `bun.lock` — not done here because it downloads a package) |
| **Trademark and name** | Can the name `pact` be used and registered? | Search done, no conflict, domain and handles owned | Not done (owner action). A short, common word: expect conflicts, in extension stores too |
| **Ownership of accounts** | Who owns the store accounts, domain, backend, OAuth apps, email? | All of them registered to **the company that is being sold**, with company email, and transferable | Open — today these are personal accounts (owner action). Set them up under the entity from day one (`docs/OWNER_TODO.md`) |
| **Architecture documented** | Can someone else run and change this? | README, build instructions, runbooks, schema history, tests | Strong: `README.md`, `docs/*`, `supabase/migrations/*` in order, `supabase/pending-setup.sql`, `BUILD.md` (reproducible build for Firefox review), 4,000+ unit tests and 250+ database rule checks |
| **Metrics and cohorts** | How many people, how often, for how long? | Exportable, consistent numbers over months, with a definition of each | The owner dashboard (`docs/METRICS.md`) counts **anonymous installs**, not people, and keeps raw events only **90 days** — see the habits below |
| **Revenue** | What does it earn, and how reliably? | Statements, a payment provider account in the company's name, contracts | None today. The listing says "free". A buyer pays for revenue or for a clear path to it |
| **Policy-strike history** | Has it ever been rejected, warned or removed? | None, or each one explained and fixed | Keep every store email (`docs/LAUNCH.md` → rejection). One removal can make a store account a liability |
| **Security posture** | Has it been attacked, and are the basics right? | Row-level security on every table with tests; no secrets in the repo; secrets rotated; incident log | RLS everywhere with regression tests (`supabase/tests/`); only the public key ships. **Incident to disclose truthfully:** a developer laptop was compromised by an info-stealer (installed 2026-11-05, found and contained 2026-11-18); secrets must be rotated and the date recorded |
| **Data protection** | Can the user data lawfully move to a buyer? | A privacy policy that allows it with notice and consent; a processor agreement with the host; deletion that works; no data from children | Policy §4 says users are told first and asked where the stores' rules or the law require it; account deletion is in-app (`supabase/migrations/20261124000000_trust_safety.sql`); 13+; sign the host's data-processing terms (`TODO(owner)`) |
| **Platform risk** | What can switch it off? | Few single points of failure, or a plan for each | pact depends on Supabase, the GitHub and Google sign-in, KLIPY (GIFs), the way youtube.com and six music sites lay out their pages, and the three stores. The feature flags are the mitigation for each feature |
| **Transferability of third-party accounts** | Can each be handed over without breaking users? | A written list and how each transfers | See the table below |

## Things that are specific to pact

- **The extension ID is the identity.** On Chrome the store-assigned ID is permanent. A sale of the *listing* keeps the ID; a rebuilt extension under
  a new listing does not, and loses every install, rating and the stored data on every machine (the local data lives under the ID). Firefox's add-on ID
  (`browser_specific_settings.gecko.id`, once set) is permanent for the same reason. The pinned `key` in the repo only exists for hand-installed betas.
- **Redirect URLs are tied to the ID.** Sign-in works because `https://<extension id>.chromiumapp.org/*` is in Supabase's allow-list. A buyer who moves to a new
  Supabase project must register it there and re-create OAuth apps.
- **The backend is a Supabase project.** Moving it means moving the database, storage objects, auth users, Edge Functions and secrets (and re-pointing
  `WXT_SUPABASE_URL` in a new build, which needs a new store release). Check Supabase's current rules for transferring a project between organisations
  (not confirmed here). Keep the project in an organisation that belongs to the company.
- **Users must be told, and sometimes asked.** Chrome's and Edge's rules allow transferring user data in a merger or sale only under their conditions
  (Edge: explicit prior consent from the user; Chrome: allowed in a merger/acquisition but data practices may not change without prominent disclosure).
  `PRIVACY.md` §4 already commits to telling people first and offering deletion. A buyer that changes how data is used must disclose it *before* it applies
  (the Chrome policy update enforced from 2026-08-01). Write the notice template in advance.
- **Moderation is a duty that comes with the product.** A buyer inherits the reports queue, the legal duty to act on illegal content, and the Community
  guidelines. Show that reports are read and answered (keep the log).
- **The demo friends are a known gap.** The Direct-messages simulation (`src/store/demoServer.ts`) is documented as such. Say so in the data room; it
  is cheaper than a buyer finding it.

Transfer of the accounts a buyer will ask for:

| Account | How it moves | Note |
| --- | --- | --- |
| Chrome Web Store item | Check the dashboard's current transfer options (to a group publisher or another account) — not confirmed here | The publisher email and 2-Step Verification must move too |
| Firefox add-on | Owners can be added or changed in the Developer Hub (not confirmed in detail) | Keep the ID |
| Edge Add-ons | Partner Center account; confirm the transfer rules | — |
| Domain, DNS, email | Registrar transfer | Use a registrar account in the company's name |
| Supabase org / project | Organisation ownership change or project transfer — verify | Includes billing |
| GitHub and Google OAuth apps | Created under an **organisation** account, owners added | A personal OAuth app cannot be handed over cleanly |
| KLIPY key, any other API key | A new key in the buyer's name | Keys are secrets: never in the data room as text; hand over by rotating |
| Source repository | Transfer to an organisation | Strip secrets; the history must contain none (laptop incident: rotate everything first) |

## Due-diligence folder checklist

One shared folder (read-only to the buyer) with these, kept up to date quarterly:

1. **Corporate:** certificate of incorporation or the sole-trader record; who owns the product; any investors or co-founders and their agreements.
2. **IP:** authorship and assignment statements (every contributor); `LICENSE`; third-party licence inventory with licence texts; trademark search and filings; list of fonts, images and icon sets with sources (`credits.ts` files); any contractor agreements.
3. **Accounts and domains:** a register of every account (store, domain, DNS, email, Supabase, GitHub, Google Cloud, KLIPY, analytics, social) with the owner entity, who has access, 2-Step Verification status, and the transfer method. No passwords in the folder.
4. **Code and architecture:** the repository (or a read-only mirror), `README.md`, `BUILD.md`, architecture notes, `supabase/migrations/`, the Edge Functions, the test suites and their last result, dependency list and update policy.
5. **Operations:** runbooks (release, rollback by feature flag, restoring a backup, rotating secrets, moderating reports), the monitoring dashboards, the incident log (including the 2026-11 laptop incident and what was rotated), the cost history of the Supabase plan.
6. **Metrics:** monthly export of installs, weekly active installs, D1/D7/D30 retention by cohort, uninstalls, store ratings, errors by version, reports filed and time to first read; the definitions (from `docs/METRICS.md`) and the fact that counts are anonymous installs. Screenshots of the store dashboards with dates.
7. **Financial:** revenue (none today), costs, any invoices, tax status.
8. **Legal and policy:** the privacy policy, terms and community guidelines with their effective dates and change history; the store submissions, approvals, warnings and rejections (every email); the Supabase data-processing terms; the lawyer's review notes; the list of legal requests received (and answers).
9. **Moderation:** the reports log (counts, outcomes, time to action), the list of accounts banned, any report sent to authorities (kept as the law requires).
10. **Roadmap and risks:** what is unfinished (the README's roadmap), the known limits, platform dependencies and the plan for each.

## Habits to start now

- **Export the numbers monthly.** Raw events are deleted after 90 days (`PRIVACY.md` §3a); daily totals stay. Save the dashboard's tiles and CSV every month with the date, so a buyer sees a year of history and not three months.
- **Define "active".** One sentence, written down, never changed (for example "opened a new tab on at least one day in the last 7"). A buyer will ask for it first.
- **One entity, from the first account.** Registering the stores personally and "moving them later" is the single most common deal problem for small extensions.
- **A written log of every store email and every moderation decision.**
- **Write the runbooks while it is calm.** A buyer pays more for something someone else can operate.
- **Keep the product honest.** A listing that claims more than the product does is the cheapest way to get a policy strike; the strike history is part of the data room.
- **Do not change data practices to raise the price.** More tracking or ads would need policy changes, store re-disclosure and user notice — and it lowers trust and ratings.

## The honest limits

- **Installs are not value.** A sale price follows revenue and growth, then retention and cost to run, and only after those, audience. An extension with no revenue is usually valued as a small asset (code, name, users) and the range is wide and unpredictable; a few years of steady revenue are what moves it.
  As a rule of thumb — uncertain, and it varies by market, category and year — small software with real profit is sometimes discussed in terms of a multiple of a year's profit rather than of installs. Do not plan around any such number; get a broker's view when there is revenue.
- **Free + a new tab + a social layer is hard to monetise.** If a sale is the goal, decide early what could earn (an optional paid plan, a premium style pack, a team plan for Communities) and measure willingness to pay *before* spending effort. Anything paid must be added to the listing, the policy and the store's payment fields first (`docs/COMPLIANCE.md`).
- **Buyers worry about extensions specifically.** The store ecosystem has a history of extensions sold and then turned into trackers or adware; buyers (and the stores) look hard at who is buying, and a new owner often triggers a fresh review. Expect questions, not just a price.
- **A sale can be blocked by users' rights.** If the policy or the stores' rules require consent for the transfer of data, a buyer who cannot get it may take the code and the name but not the users.
- **Concentrated risk lowers value:** one store, one backend, one sign-in provider, one person who knows everything.
- **This file is not legal, tax or financial advice.** Ask a lawyer and an accountant before any conversation with a buyer.
