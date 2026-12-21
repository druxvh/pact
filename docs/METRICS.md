# Usage metrics — the owner's guide

pact counts how it is used, so you can see what is used, by how many people, and what breaks. It is **first-party and anonymous**:
event names and a few short values go to *your own* Supabase project, nothing goes to a third-party service, and you read the
result on a page inside the extension (`#/admin`) that only your account can open.

This file is for you (the owner). The user-facing promise is in `PRIVACY.md` (§3a); the code is in `src/lib/analytics/`,
`src/features/admin/` and `supabase/migrations/20261122000000_metrics.sql`.

- [How it works](#how-it-works)
- [Set it up (once)](#set-it-up-once)
- [What is recorded](#what-is-recorded)
- [Reading the dashboard](#reading-the-dashboard)
- [Adding an event](#adding-an-event)
- [Limits, retention and size](#limits-retention-and-size)
- [Abuse, IP addresses and Supabase's own logs](#abuse-ip-addresses-and-supabases-own-logs)
- [Privacy law, the store listing and the opt-out](#privacy-law-the-store-listing-and-the-opt-out)
- [Useful SQL](#useful-sql)
- [Troubleshooting](#troubleshooting)

## How it works

```
 a feature happens ──► track('tool_used', { tool: 'qr' })          (src/lib/analytics/index.ts — never throws, never waits)
   (a store changes,        │  validated against the catalog (events.ts); anything else is dropped
    the route changes,      ▼
    a button is pressed)  in-memory queue (≤ 200)  ──► every 60 s while the tab is visible, and when it hides or closes:
                                                       identical events folded into one with a count, ≤ 25 per request,
                                                       POST  <project>/rest/v1/rpc/track_events   (keepalive)
                                                        │      headers: the public key (+ the person's access token when signed in)
                                                        ▼
                      public.track_events(jsonb)  — the ONLY way into the database (SECURITY DEFINER, validates everything again,
                                                    stamps the server's time and the caller's account id, rate-limits, never raises)
                                                        ▼
                      public.app_events            (raw rows, 90 days)        ◄── no one can read, change or delete these from the app
                                                        ▼  private.rollup_metrics(day)   (every 15 min with pg_cron, or when you open the dashboard)
                      private.metrics_daily / metrics_activity_daily / metrics_active   (daily numbers, kept)
                                                        ▼
                      public.admin_metrics_overview(days) / admin_metrics_events(from, to, name)   — only for accounts in public.app_admins
                                                        ▼
                      #/admin  (src/features/admin) — tiles, charts, retention, feature table, errors, CSV export
```

Two things are decided by the **server**, never by the app: *when* an event happened (its own clock) and *who* sent it (the account id
comes from the sign-in token, never from the request body). Everything the app sends is checked again in the database against the
same list, so a bug — or someone holding the public key who sends junk — can only ever add rows that look like real events, within
the limits below.

The code that feeds the counter lives in one place, `src/lib/analytics/instrument.ts`: it *listens* to the router, the stores and the
window, so almost no feature file knows about analytics. The few exceptions call `track()` themselves because nothing observable
exists: the search box (`omnibox_open`, `omnibox_action`), quick capture, Now playing's opt-in, VibeParty rooms (via the recent-rooms
list), the error boundary, and the two real backends (`apiTracking.ts` wraps the Activity and Communities APIs).

## Set it up (once)

1. **Apply the SQL.** Paste `supabase/pending-setup.sql` into the Supabase SQL editor and run it. It is safe to run twice, and part 5
   is this feature. (If you already pasted the earlier parts, running the whole file again is fine.)
2. **Become the admin.** Sign in to the app once with the account you want to use, then run, in the SQL editor, with *that
   account's* email:

   ```sql
   insert into public.app_admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```

   Check it took: `select * from public.app_admins;` should show one row. To remove an admin: `delete from public.app_admins where user_id = '<id>';`.
3. **(Optional but recommended) turn on pg_cron** — Dashboard → Database → Extensions → `pg_cron` — and run `pending-setup.sql` again.
   It then refreshes the numbers every 15 minutes and sweeps old rows every night (03:23 UTC). Without it everything still works:
   opening the dashboard refreshes the numbers itself, and old rows are removed by the writes that arrive (at most every six hours).
4. **Open the dashboard.** Use a *built* copy of the extension (`bun run build`, then load `.output/chrome-mv3` unpacked). Profile menu →
   *Admin metrics*, or press ⌘K and type "admin". You can also open `newtab.html#/admin` — that always asks the server, so it works at
   once even if the app had already decided, before step 2, that your account is not an admin. Anyone else who opens that address is
   sent Home, as for any unknown page.
5. **Development builds count nothing.** `wxt` (dev) builds send no events, so your own tinkering never lands in the numbers. To test the
   whole path from a dev build, start it with `WXT_ANALYTICS_DEV=true`.

Until step 1 is done the app behaves as before: events are dropped after the first attempt (and sending pauses for six hours), and
the dashboard route explains that the SQL is not applied.

## What is recorded

Each **row** (`public.app_events`) is exactly: `at` (server time) · `day` (UTC) · `install_id` · `user_id` (the account, when signed in) ·
`session_id` · `n` (how many identical events were folded together) · `name` · `props` (≤ 4 short values) · `app_version` · `platform`
(`chrome` = any Chromium browser, `firefox`, `other`) · `lang` (just `en`) · `tz` (`Asia/Kolkata`).

**Never** stored by pact: an IP address, a user-agent string, a URL, a page or note title, anything typed or written, a search, a
name, a file, which community / room / song, the screen size, fonts or any other fingerprinting signal.

- **install id** — a random UUID v4 made the first time pact runs, kept in `localStorage` and mirrored in `chrome.storage.local`. It
  identifies an install (a browser profile with pact in it), not a person. "Erase everything" makes a new one.
- **session id** — a random UUID per tab (`sessionStorage`), renewed after 30 idle minutes. "Sessions" are therefore roughly "tabs opened".

The 40 events (`src/lib/analytics/events.ts` is the source of truth; a test fails if the SQL list and this one differ):

| Event | Fires when | Value |
| --- | --- | --- |
| `app_open` | a new-tab page becomes visible (once per page load) | – |
| `section_view` | a page is shown (not the admin dashboard itself) | `section` |
| `sign_in` | this tab's person finished signing in | `provider` (`github`, `google`, `email`, `other`) |
| `sign_out` | they signed out here | – |
| `onboarding_done` | the welcome form was finished | – |
| `tour_done` / `tour_skipped` | the first-run tour was finished / closed early | – |
| `omnibox_open` | ⌘K or the top-bar search was used | – |
| `omnibox_action` | a result was chosen (or a plain web search run) | `kind` = the result's group (`pages`, `tools`, `web`…) — never the text |
| `note_created` / `task_created` / `task_done` | a note/task was created now (not synced, imported or restored) / a task moved to Done | – |
| `focus_started` / `focus_completed` | a focus session was started from idle / finished | `minutes_bucket` (`under_15`, `15_24`, `25_34`, `35_59`, `60_plus`) |
| `tool_used` | a tool page was opened | `tool` |
| `quick_capture_saved` | a capture was saved (sheet or toolbar popup) | `kind` (`note`, `task`, `draft`) |
| `shortcut_added` | one Home shortcut was added (not the starter set) | – |
| `style_changed` / `effect_changed` / `roundness_changed` | the style / search-bar effect / roundness was chosen | `style` / `effect` / `radius` |
| `theme_changed` | light, dark or system was chosen | `mode` |
| `wallpaper_changed` | a wallpaper choice settled | `kind` (`none`, `solid`, `gradient`, `mesh`, `image`, `video`) |
| `home_layout_changed` | the Home layout changed preset (or became `custom`) | `preset` |
| `nowplaying_enabled` / `nowplaying_shared` | the person turned music detection on / chose who may see their track | `audience` (`communities`, `everyone`) |
| `note_posted` / `heart_sent` / `comment_sent` / `reply_sent` | an Activity note, heart, comment, reply succeeded | `kind` for hearts (`note`, `listening`) |
| `community_created` / `community_joined` | a community was created / a code opened one | – |
| `message_sent` | a message was sent | `surface` (`community`, `chat`) — `chat` is the local demo |
| `vibeparty_created` / `vibeparty_joined` | a room new to the recent list opened (a code made here = created) | – |
| `discover_opened` / `article_opened` / `camera_opened` | Discover / an article / the camera studio was opened | – |
| `client_error` | an uncaught error, an unhandled rejection, or a render error | `kind` (class, e.g. `TypeError`), `where` (script file name) — never the message or stack |
| `ext_install` / `ext_update` | the extension was installed / updated (the service worker leaves a note; the next new-tab page counts it) | – |

Counting rules that keep the numbers honest: a change made in *another* pact tab is not counted again here (`storage` events are
ignored); "created" means created within the last 15 seconds and at most three at once (a sample workspace or a backup is not "created");
looking is counted only while the page is visible; a control that fires while you drag it (the wallpaper colour) is counted once when
it settles; errors the app already treats as normal (offline, cancelled, an expired session) are not counted, and at most 10 errors —
3 of one kind from one file — per page.

## Reading the dashboard

**A person.** One signed-in *account*, or one *guest install*. An install that has ever been seen signed in is counted as that
account — including its guest days — so someone who tried pact as a guest and then signed in is one person, not two, and a person
on three computers is one. (The naive `coalesce(user_id, install_id)` per day would count them twice.) Signed-in accounts and guest
installs are shown separately in *People active per day*.

| Number | Meaning |
| --- | --- |
| **Active today / this week / this month** | distinct people with at least one event today, in the last 7 days, in the last 30 days (including today). *Today is still in progress.* |
| **Daily is x% of monthly** | DAU ÷ MAU — how many of this month's people show up on a given day ("stickiness") |
| **Accounts** | everyone who has signed up (rows in `profiles`), **not** an event count; *active this month* is how many of them were seen |
| **New installs today** | installs whose first event arrived today (a new browser profile with pact in it) |
| **Sessions** | distinct tab sessions (see above) |
| **Retention** | per **install**, not per person: of the installs first seen on a day, the share active again exactly 1, 7 and 30 days later. A day only counts once it is over, so yesterday's cohort has no "next day" yet (shown as "—"). The table groups days into weeks, because a day's cohort of three installs says nothing. |
| **What people use** | per event: *People* = distinct people who did it in the range; *Events* = how many times; the trend is events per day |
| **Values** (Tools opened, Styles chosen…) | the values behind an event, ranked, with their share |
| **Errors** | `client_error` by class and file, with versions affected and when last seen |
| **Versions, Browsers, Languages, Time zones** | installs active in the range, by the latest value each reported |

Days are **UTC**. Every table has a CSV export (*Export CSV*), and every chart has a *Table* switch with the same numbers.

**How accurate is it?** It is a good estimate, not an audit. Anyone who holds the app's public key (it is public by design) can send
events too; the limits below bound what a flood can do, and a rate-limited or offline client simply loses events. Counts of people
can be slightly low (a guest who never signs in and uses two browsers is two guests) or high (an install reset by "Erase everything" is
a new install). Treat trends as trustworthy and exact figures as ±5%.

## Adding an event

1. **`src/lib/analytics/events.ts`** — add one line to `EVENT_CATALOG` (name, and its props: a fixed list with `oneOf(...)` or a
   registry value with `slug`). Keep keys short and never able to hold text.
2. **`supabase/migrations/…_metrics.sql`** — add the same line to `private.metrics_catalog()` (create a new migration that does
   `create or replace function private.metrics_catalog()` with the whole list, and append it to `supabase/pending-setup.sql`). The
   test `events.test.ts` and `supabase/tests/metrics.mjs` fail until the two lists match.
3. **`src/features/admin/labels.ts`** — a label and a group for the dashboard (the type forces it).
4. **Fire it** — in `instrument.ts` if a store or the router already shows it, otherwise call `track('your_event', { … })` where it
   happens. Never put text, ids of things, urls or titles in a value.
5. **Docs** — add a row above; `PRIVACY.md` §3a already describes the categories (add one if yours is a new kind of thing).

A **new style, tool, effect, section or home layout needs nothing**: those values come from the registries and are accepted as long as
they are lowercase `[a-z0-9_-]` (a test iterates the registries and fails on one that is not).

## Limits, retention and size

All numbers live in one function, `private.metrics_limit(name)`; change one, run `create or replace`, done.

| What | Limit |
| --- | --- |
| events per call | 25 |
| per install | 600 / hour, 5 000 / day |
| per signed-in account (all its installs) | 1 500 / hour, 12 000 / day |
| whole project | 100 000 events / day |
| brand-new installs | 5 000 / day |
| raw events kept | 90 days **and** at most 600 000 rows (the oldest go first) |
| "this anonymous id was active that day" | 120 days, at most 400 000 rows |
| installs idle for | 120 days are forgotten, at most 300 000 rows |
| rollup tail | per event and day, 80 distinct values; the rest becomes `(other)` |
| daily totals (`metrics_daily`) | 800 days; `metrics_activity_daily` for ever (one small row a day) |

Over a limit, events are **dropped quietly** — the app never sees an error. The row budgets are the safety valve for the free tier's
500 MB: at about 170 bytes a row, 600 000 rows is roughly 100 MB. If you outgrow that, lower `raw_days` (the totals are unaffected) —
the dashboard tells you how many raw events it holds and back to which day.

Sweeps run from pg_cron nightly, and (without it) from the writes themselves at most every six hours, each statement bounded to 20 000
rows so no request waits on a clean-up. Deleting an account deletes its events (trigger on `auth.users`) and unlinks its installs.

## Abuse, IP addresses and Supabase's own logs

pact **does not store IP addresses** and does not build any kind of IP or fingerprint store. If you need to investigate abuse of the
counter (a flood of fake events), use what Supabase already records for every API request: the **API gateway logs**
(*Dashboard → Logs → API Gateway*, i.e. `edge_logs`) carry the caller's IP address, country and city. A typical query in the Logs
Explorer (check the field names against what your project shows):

```sql
select cast(timestamp as datetime) as ts, request.method, request.path,
       headers.cf_connecting_ip as ip, headers.cf_ipcountry as country, headers.cf_ipcity as city
from edge_logs
cross join unnest(metadata) as m
cross join unnest(m.request) as request
cross join unnest(request.headers) as headers
where request.path like '%/rpc/track_events%'
order by timestamp desc
limit 200
```

How long those logs are kept depends on your Supabase plan; they are Supabase's infrastructure logs, and `PRIVACY.md` says so. To
blunt a flood you can lower the limits above, or add a Supabase network restriction / Cloudflare rule in front of the project.

## Privacy law, the store listing and the opt-out

- **Legal basis.** Legitimate interest (GDPR Art. 6(1)(f)) in keeping the product working and improving it, done minimally: counts,
  not content; a random id; 90-day retention; objection = the switch. The in-app notice ("pact counts anonymous usage (no content; no IP address
  is stored). Turn off in Settings → Your data.") is in the welcome form and on the sign-in card, and the policy (§3a) says everything else.
- **The first-run notice (guests included).** On by default is only fair if everyone is told before anything is counted, and a guest never opens
  Settings or the sign-in card. So the first time a page runs in a browser (`src/lib/analytics/notice.ts`) a non-blocking toast says what is
  counted, with a one-click **Turn off**; **nothing is queued or sent before it has been shown** (`enabled()` in `src/lib/analytics/index.ts`
  also needs `usageNoticeSeen()`), and it only counts as shown while the page is visible. The flag is `pact-analytics-notice` in localStorage:
  per browser, not part of a backup, reset by "Erase everything" (the notice returns) — unless counting was left off. A page restored in the
  background, a dev build and a build with no backend never show it, because they never count.
- **Consent regimes.** Some EU regulators treat *any* identifier stored on a device as needing consent unless it falls in a narrow
  "audience measurement" exemption (first-party, aggregate, no cross-site use, ids not kept beyond ~13 months). pact is built to fit that
  exemption, but this is not legal advice. If you want the strictest posture, make it **opt-in**: in `src/store/useSettingsStore.ts`
  change `analytics: true` (default) and the `merge` fallback to `false`, and show the choice in the welcome form. Nothing else changes.
- **Opt-out.** Settings → Your data → *Anonymous usage statistics*. A guest cannot open Settings, so the same switch is on the sign-in
  card and in the search box (⌘K → "statistics"). Off means: nothing queued is kept, nothing is sent, and it survives "Erase everything".
- **Erasure.** Events are tied to an account (`user_id`) or an anonymous install only. Deleting an account deletes its events. For an
  install with no account there is nothing to look up by name; if someone gives you their install id you can delete it by hand
  (below).
- **Chrome Web Store → Privacy practices.** Declare **"User activity"** as collected (it is: how features are used). You do not
  collect personally identifiable information *through the counter* (no name, email or address — but accounts exist for sign-in, so
  tick "Authentication information" and "Personally identifiable information" for that, as your listing already needs to). Tick all
  three certifications (no selling, no use unrelated to the single purpose, no creditworthiness use). Point "Privacy policy" at the
  hosted `PRIVACY.md`. In the single-purpose description mention that the extension "counts anonymous feature usage".
- **Firefox (AMO).** The built manifest declares `data_collection_permissions` with **`technicalAndInteraction` as optional** — Mozilla only
  allows that category as optional (`scripts/release/manifest.ts`), so on Firefox the counts wait for the person's consent (the install prompt /
  about:addons) and stop the moment it is withdrawn: `src/lib/analytics/queue.ts` asks the browser again right before every send (`allowed`),
  and a page that cannot ask (one that is closing) goes by a listener that `src/lib/dataConsent.ts` keeps current. Chrome and Edge have no such
  system; there the notice above and the switch are the disclosure.
- **Sub-processor.** Supabase hosts the data: include them in any Data Processing Agreement and name the region in `PRIVACY.md`
  (`TODO(owner)` already marks the spot).

## Useful SQL

Run these in the SQL editor (they read the tables directly, which only you can do).

```sql
-- how much is there?
select count(*) as raw_events, min(day) as oldest, max(day) as newest from public.app_events;
select pg_size_pretty(pg_total_relation_size('public.app_events')) as events_size;

-- yesterday's numbers (what the dashboard shows)
select * from private.metrics_activity_daily order by day desc limit 7;

-- the busiest events this week
select name, props_key, sum(n) as events, count(distinct install_id) as installs
from public.app_events where day >= current_date - 6 group by 1, 2 order by 3 desc limit 30;

-- errors this week, with versions
select props ->> 'kind' as error, props ->> 'where' as file, app_version, sum(n) as times
from public.app_events where name = 'client_error' and day >= current_date - 6 group by 1, 2, 3 order by 4 desc;

-- recompute a day by hand (idempotent), or everything still in the raw table
select private.rollup_metrics(current_date);
select private.rollup_catch_up(1000);

-- delete one install's events (someone asks, and gives you their install id)
delete from public.app_events where install_id = '<uuid>';

-- wipe all usage data and start again (keeps the tables and functions)
truncate public.app_events;
truncate private.metrics_installs, private.metrics_active, private.metrics_daily, private.metrics_activity_daily, private.metrics_rate, private.metrics_state;
```

## Troubleshooting

- **The dashboard says it isn't set up.** Part 5 of `pending-setup.sql` has not been run, or it failed part-way: run the whole file
  again and read the SQL editor's output.
- **"Nothing has been counted yet".** Is it a *built* extension (dev builds count nothing)? Is *Settings → Anonymous usage
  statistics* on? Is the build configured with the project URL and key (`.env.local`)? Open a few pages, wait a minute (or switch tabs
  — hiding a tab sends at once), and press *Refresh*. In the SQL editor: `select count(*) from public.app_events;`.
- **I am not offered *Admin metrics*.** `select * from public.app_admins;` — is your account there? A "yes" is remembered for a day per
  device and a "no" for an hour, so a new admin may wait up to an hour. To skip the wait, open `newtab.html#/admin` once (it asks the
  server again and, on a yes, shows the menu item from then on), or sign out and in again.
- **Numbers look low right after a release.** Events from hidden tabs, offline sessions and rate-limited installs are lost, and today is
  incomplete. Compare full days.
- **The dashboard is slow.** It reads up to 90 days of raw events for the "people per feature" column; lower the range, or lower
  `raw_days`/`raw_rows` in `private.metrics_limit`.
- **Supabase advisors warn about `track_events` being callable by `anon`.** That is by design: it is the one door, it validates and
  rate-limits everything, and no table is reachable. The `admin_*` functions are callable only by signed-in accounts and answer
  `not_admin` (SQLSTATE 42501) to everyone not in `app_admins`. "RLS enabled, no policy" on `app_events` / `app_admins` is also intended.
