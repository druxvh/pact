# Working offline

The new tab is a local page, so it opens with no internet. This file says what keeps working, what waits for a connection, how that is
built (so the next feature does the same) and how to test it.

## What works with no connection

| | Offline |
| --- | --- |
| Home: clock, greeting, search box, ⌘K / `/`, shortcuts, most-visited, widgets, quick note, main focus, today | works; everything is on the device |
| Notes, Kanban, Focus timer, Tools, Settings | work on the local copy; changes are queued and upload by themselves when the connection is back |
| Signed-in state | kept: a failed token refresh never signs anyone out. The saved sign-in opens the app; it re-checks itself when the connection returns |
| Custom Home | everything works; an online widget (weather, prices, Hacker News…) keeps its last answer and says how old it is |
| Discover | shows the stories saved on the device (and the reading list) with an "Offline" note; reads again by itself when back |
| Profile, avatars | the cached profile is used, no error toast; a picture that can't be loaded falls back to initials |
| Analytics | keeps queueing and sends later (see `docs/METRICS.md`) |

Needs a connection: signing in, Communities (Chat → Communities), the Activity feed, sharing Now playing, fresh Discover stories, link previews
and GIF search, VibeParty, the owner dashboard, uploading a profile picture. Each of them says so (or shows what it has) instead of
spinning; none shows an error toast for "no connection".

While offline a small **Offline** tag floats at the top of the page (`src/app/OfflineChip.tsx`). It does not depend on the top bar, takes no
clicks, and goes away by itself.

## How it is built

- **`src/lib/offline.ts` — one answer to "is there a network?"** Two signals: the browser (`navigator.onLine` + `online`/`offline` events) and
  the backend not answering (3 network-level failures in a row, with the browser still saying "online": a Wi-Fi network with no internet).
  `useOffline()` / `useOnlineEpoch()` (`offlineHooks.ts`) are the React side.
- **The Supabase client fails fast while offline.** `withConnectivity` wraps the client's `fetch` (`lib/supabase/client.ts`): offline, a request
  is rejected at once with the browser's own `TypeError: Failed to fetch` and never leaves the machine, so every caller's existing offline
  handling runs immediately and nothing retries a dead connection. One probe request is let through now and then (3 s after the failure,
  doubling to a minute; after 5 s, doubling to 5 min, when it is the browser that says offline — a safety net for a browser that is wrong); any answer at all, even a 401, ends the offline state, and so does the `online` event. Realtime is parked and the
  polling loops stop (`visiblePoll`, `realtimeGate`) and catch up once, a moment after the connection is back.
- **An expired sign-in no longer stalls the app** (`lib/supabase/offlineSession.ts`). supabase-js refreshes an expired access token before it
  hands the session out; offline that retried for ~25 s while holding a lock every request waited on. The client's storage now reports a later
  expiry while the server can't be reached (the stored value is untouched), so nothing is attempted, and the real expiry is seen the moment
  the connection is back. The first time a token needs a refresh in a page, one tiny `no-cors` request to the project tells whether it can be reached.
- **`db: { retry: false }`** on the client: postgrest-js re-sent every failed read three times (1 s, 2 s, 4 s), so offline each list took 7 s
  to say no. The app has its own back-off where a retry is wanted.
- **Profile**: a failed read is quiet when there is a cached profile (`lib/supabase/profileFailure.ts`); edits made offline are kept and sent when
  the connection returns, with no toast and no revert.
- **Remote pictures** use `useImageFallback` (`lib/offlineImage.ts`): a failed `<img>` becomes initials / a placeholder, and is tried again
  when the connection comes back. Use it for any `<img>` whose address is on the network.

For a new feature that talks to Supabase: use the shared client, treat a network error as "try later" rather than as a failure to show, don't
poll outside `visiblePoll`, and render from what is on the device first. Don't put a toast on "no connection": the chip already says it.

## Testing it

Unit tests cover the logic: `offline.test.ts`, `offlineImage.test.ts`, `supabase/offlineSession.test.ts`, `supabase/profileFailure.test.ts`,
and the offline cases in `visiblePoll`, `realtimeGate`, `profileSync` and `discover/feedStore`.

The real thing, in a real headless Chrome with the built extension:

```bash
bun run build
node scripts/offline-check.mjs                 # --ext <dir> for another build, --shots <dir> to save screenshots
```

It needs Chrome (set `CHROME=` to pick one) and `openssl`; nothing leaves the machine. Per scenario (guest and signed in with an *expired*
token — a laptop opened the next morning — each in airplane mode and on "Wi-Fi without internet", plus "starts offline, then the connection
returns") it checks that Home renders, no toast or broken image or endless skeleton appears, every page shows something, the user stays
signed in, the chip appears and goes away, back online the account reconnects in one tidy wave, and the console has no uncaught error.

By hand: DevTools → Network → **Offline** (or airplane mode) and open a new tab; for "Wi-Fi without internet" block the project's host.
Reload with it on, and again with a signed-in account whose token is old.

## Known gaps

- Chat → Communities has no dedicated offline state yet: offline it shows "Find your people" with the raw error text.
- The notes sync engine still decides "offline" from `navigator.onLine` alone (so on "Wi-Fi without internet" its badge says "couldn't reach your
  account — retrying", not "offline") and logs a console warning per failed attempt.
- Images that were never loaded while online (a friend's picture, a track cover) can't appear offline; they fall back to initials / the
  generated cover. The browser logs one `Failed to load resource` line per such picture — a log line, not an error the app can hide.
- Wi-Fi without internet is only noticed after the first few requests fail (about a second after the page opens), not before.
