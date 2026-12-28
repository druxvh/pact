-- Paste this whole file into the Supabase SQL editor and run it once (Dashboard → SQL Editor → New query).
-- It holds every migration the hosted project still lacks, in order, and is safe to run twice:
--   1. supabase/migrations/20261119000000_profile_identity.sql — social links on profiles, a username that is fixed after the
--      welcome form, and an email that comes from the sign-in and is read-only.
--   2. supabase/migrations/20261119100000_now_playing.sql — "Now playing": the `now_playing` table, who may see it
--      (`profiles.now_playing_visibility`, default off), the `now_playing_for()` function and its Realtime publication. Until this
--      is applied the app works as before and the feature quietly shows nothing for other people.
--   3. supabase/migrations/20261120000000_activity.sql — "Activity": 24-hour notes (`status_notes`, who may see them in
--      `profiles.notes_visibility`, default "communities"), hearts on notes and on the song someone is listening to
--      (`activity_likes`), public comments under notes (`activity_comments`), and the small real inbox of likes / comments /
--      replies (`activity_messages`), with the `activity_feed()` and `activity_engagement()` functions and their Realtime
--      publication. It needs (2). Until this is applied the app works as before and Activity quietly shows nothing.
--   4. supabase/migrations/20261121000000_efficiency.sql — free-tier housekeeping: one partial index for the inbox's unread rows and
--      a sweep (`private.sweep_stale()`) of expired notes / stale "now playing" rows / old invite-guess records, scheduled every
--      ten minutes with pg_cron IF that extension is enabled (Dashboard → Database → Extensions → pg_cron); without it nothing
--      is scheduled and nothing fails. It needs (2) and (3).
--   5. supabase/migrations/20261122000000_metrics.sql — pact's own anonymous usage counts and the owner's dashboard data: the
--      `app_events` table (no read access for anyone but the owner's functions), the only way in `track_events()`, daily rollups,
--      `app_admins` + `is_admin()` / `admin_metrics_overview()` / `admin_metrics_events()`, retention (raw events 90 days) and, with
--      pg_cron, a refresh every 15 minutes and a nightly sweep. Until this is applied the app works as before and simply sends nothing
--      anyone stores. AFTER running it, make yourself the admin (once, with the email you sign in with):
--        insert into public.app_admins (user_id) select id from auth.users where email = 'you@example.com';
--   6. supabase/migrations/20261122100000_identity_hardening.sql — closes two holes in (1): the username lock could be undone through
--      the `onboarded` flag, and a "Pinterest" link could point at any `pinterest.<anything>` host. (Part 1 is the identity migration
--      the hosted project already has; running it again changes nothing, and part 6 then tightens it.)
--   7. supabase/migrations/20261123000000_activity_blocks.sql — mute and block for Activity: a private list per person
--      (`activity_blocks`, written only through `set_relationship()` / `clear_relationship()`), and the one rule (`private.act_hidden`)
--      that makes a muted or blocked person's notes, songs, hearts, comments and replies disappear from the one who muted them
--      (a block also hides the blocker from them and refuses what they send). It needs (2) and (3). Until this is applied the app
--      works as before and the mute / block menu quietly stays out of sight.
--   8. supabase/migrations/20261124000000_trust_safety.sql — trust & safety: `my_storage_paths()` and `delete_my_account()` (the app removes the
--      person's files first, then the account and everything of theirs goes; messages become "deleted" tombstones so replies still read,
--      and an admin of a community that still has members must hand it over first), reports (`content_reports`, written only by
--      `report_content()`, read by the owner through `admin_reports()` / `admin_resolve_report()`; resolved ones are swept after 180 days
--      through the sweep of (4)) and feature switches (`feature_flags` table, `feature_flags()` for everyone, `admin_set_flag()` for the
--      owner; nothing is switched off until the owner says so). It needs (2)-(7). Until this is applied the server can neither delete an
--      account nor take a report, and every feature stays on.
--   9. supabase/migrations/20261201000000_audit_hardening.sql — what a security audit found in what is already live: write quotas (notes, notebooks,
--      note bytes, community messages per minute, chat-media bytes — through the existing upload policy, not a new one), a ban now needs the target to be a member (a stranger's profile could be
--      read through a ban), analytics events can no longer claim to count 1,000 and the daily allowances are 10x higher, chat attachments must
--      sit in the sender's own folder and a timed-out member can't edit old messages, reserved usernames, and "Now playing" artwork limited to
--      YouTube Music's own image hosts. It needs (1)-(8)'s earlier migrations; nothing a normal person does changes.
--  10. supabase/migrations/20261221000000_notes_sync_fixes.sql — what a review of notes sync found: every notes / notebooks write is now stamped
--      with the database's own clock (`server_modified_at`), which devices page by instead of their own `modified_at` — so a device that edits
--      offline and uploads later is seen by the others, and a clock that is far ahead can no longer win every conflict (`modified_at` is kept at
--      most five minutes ahead of the server) — and deleted notes / notebooks stop counting toward the quotas of (9): a deleted note keeps no
--      text, bringing one back counts as a new note, and the notebook limit now says `quota_notebooks`. Existing rows start from their own
--      `modified_at`. It needs (9) and the notes tables; until it is applied the app keeps working as before (it asks the server for the new
--      column, hears that it is not there yet, and falls back to the device clock).
--  11. supabase/migrations/20261228000000_moderation_fixes.sql — deleting a moderator's account now also clears their id from the messages they had
--      hidden, "Remove links" no longer fails on a message full of short links, and `username_available()` says no to the reserved names of (9).
--      It needs the Communities migrations, (8) and (9); until it is applied the app keeps working as before.
-- (The earlier contents of this file — the Communities safety migration — have already been applied.)

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 1 / 11 — 20261119000000_profile_identity.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- Identity: a username that is chosen once and then fixed, an email that comes from the sign-in (never typed, never
-- changed here), and up to five social links on the profile.

-- ── social links ─────────────────────────────────────────────────────────────

alter table public.profiles add column if not exists links jsonb not null default '[]'::jsonb;

-- [{ "kind": "instagram", "url": "https://instagram.com/…" }, …] — at most 5, only known platforms, https only, and the
-- address must really be on that platform (so a "github" link can't point somewhere else). "website" is any https address.
create or replace function private.valid_links(l jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  e jsonb;
  k text;
  u text;
  host_re text;
begin
  if l is null or jsonb_typeof(l) <> 'array' or jsonb_array_length(l) > 5 then return false; end if;
  for e in select * from jsonb_array_elements(l) loop
    if jsonb_typeof(e) <> 'object' or (select count(*) from jsonb_object_keys(e)) <> 2 then return false; end if;
    k := e ->> 'kind';
    u := e ->> 'url';
    if k is null or u is null or char_length(u) > 200 or u !~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(:443)?(/[^[:space:]]*)?$' then return false; end if;
    host_re := case k
      when 'instagram' then '(?:[a-z0-9-]+\.)?instagram\.com'
      when 'facebook' then '(?:[a-z0-9-]+\.)?(?:facebook\.com|fb\.com|fb\.me)'
      when 'x' then '(?:[a-z0-9-]+\.)?(?:x\.com|twitter\.com)'
      when 'snapchat' then '(?:[a-z0-9-]+\.)?snapchat\.com'
      when 'pinterest' then '(?:[a-z0-9-]+\.)?(?:pinterest\.[a-z.]{2,}|pin\.it)'
      when 'linkedin' then '(?:[a-z0-9-]+\.)?linkedin\.com'
      when 'github' then '(?:[a-z0-9-]+\.)?github\.com'
      when 'youtube' then '(?:[a-z0-9-]+\.)?(?:youtube\.com|youtu\.be)'
      when 'tiktok' then '(?:[a-z0-9-]+\.)?tiktok\.com'
      when 'threads' then '(?:[a-z0-9-]+\.)?threads\.(?:net|com)'
      when 'reddit' then '(?:[a-z0-9-]+\.)?reddit\.com'
      when 'twitch' then '(?:[a-z0-9-]+\.)?twitch\.tv'
      when 'discord' then '(?:[a-z0-9-]+\.)?(?:discord\.gg|discord\.com)'
      when 'telegram' then '(?:[a-z0-9-]+\.)?(?:t\.me|telegram\.me)'
      when 'website' then '[^/]+'
      else null
    end;
    if host_re is null or u !~* ('^https://' || host_re || '(?::443)?(?:/|$)') then return false; end if;
  end loop;
  return true;
end;
$$;
revoke all on function private.valid_links(jsonb) from public, anon, authenticated;

-- ── the username is fixed once the welcome flow is done ──────────────────────
-- A new account gets a random suggested name; the welcome form is where the person picks theirs (and sets `onboarded`
-- in the same update). After that the name can't be changed — by this app or by anyone calling the API directly.

create or replace function private.profiles_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.onboarded and new.username is distinct from old.username then
    raise exception 'username_locked' using errcode = 'P0001';
  end if;
  if not private.valid_links(new.links) then
    raise exception 'invalid_links' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.profiles_guard() from public, anon, authenticated;
drop trigger if exists profiles_guard_trg on public.profiles;
create trigger profiles_guard_trg before insert or update on public.profiles for each row execute function private.profiles_guard();

-- ── the email is the sign-in's, and read-only ────────────────────────────────

create or replace function private.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  candidate text;
begin
  base := lower(regexp_replace(
    coalesce(
      nullif(new.raw_user_meta_data ->> 'user_name', ''),
      nullif(new.raw_user_meta_data ->> 'preferred_username', ''),
      'user' || substr(md5(random()::text || clock_timestamp()::text), 1, 6)
    ),
    '[^a-zA-Z0-9_]', '', 'g'));
  if char_length(base) < 3 then
    base := 'user' || base;
  end if;
  base := left(base, 15);
  candidate := base;
  while exists (select 1 from public.profiles p where p.username = candidate) loop
    candidate := base || substr(md5(random()::text || clock_timestamp()::text), 1, 4);
  end loop;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    candidate,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', ''), ''), 40)
  )
  on conflict (id) do nothing;
  insert into public.profile_private (id, contact_email) values (new.id, left(new.email, 120)) on conflict (id) do nothing;
  return new;
end;
$$;

-- everyone who already signed in gets the email their sign-in has
insert into public.profile_private (id, contact_email)
select u.id, left(u.email, 120) from auth.users u where u.email is not null
on conflict (id) do update set contact_email = excluded.contact_email;

-- read-only for people: only the sign-up trigger (and the service) write it
drop policy if exists "profile_private: insert own" on public.profile_private;
drop policy if exists "profile_private: update own" on public.profile_private;
revoke insert, update on table public.profile_private from authenticated;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 2 / 11 — 20261119100000_now_playing.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: "Now playing" — what a person is listening to in a web player in their own browser, shown live to the people they chose.
--
-- Model
--   * The extension reads the title / artist / artwork of the track that is playing in an open music tab (only when the person
--     turned that on), and — only if they also chose to share — writes it here. One row per person (`user_id` is the primary
--     key): the track playing right now, nothing else. There is no history. The row is refreshed every ~30 s while music plays
--     and deleted when it stops, when sharing is turned off and when the account goes.
--   * WHO may see it is a per-person setting on their profile, `profiles.now_playing_visibility`: `off` (the default — nothing
--     can be written), `communities` (people who share a community with them) or `everyone` (any signed-in person). Setting it
--     to `off` deletes the row, in the database, whatever client asked.
--   * Others only ever see a FRESH row: updated within the last 2 minutes by the server's clock. If the browser crashes or the
--     laptop closes, the person stops being "listening" by themselves — nobody has to delete anything. Stale rows are also swept
--     by the next write of anyone, so a crashed browser's last track doesn't sit in the table for ever.
--
-- Security notes
--   * Everything in a row came from someone else's browser: treat it as hostile. The database refuses what no music player would
--     send — over-long text, control / invisible / bidi characters, an unknown `source`, and any `artwork_url` / `track_url` that
--     isn't https on the player's OWN hosts (see `private.np_hosts`). The artwork rule matters most: a free-form image address
--     would let one person log the IP address of everyone who opens their profile card. src/features/nowplaying/hosts.ts keeps
--     the same lists (a test compares the two) and checks again before any address reaches an <img> or a link.
--   * `updated_at` is stamped by the server (never the client's clock) and isn't writable: column grants leave it out, and the
--     guard trigger overwrites it anyway. Writes are rate-limited per person (20 upserts a minute; a heartbeat is 2).
--   * RLS on the table; `anon` has no access. The helpers live in the unexposed `private` schema and pin `search_path`.
--   * Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql).

grant usage on schema private to authenticated;

-- ── who may see it ───────────────────────────────────────────────────────────

alter table public.profiles
  add column if not exists now_playing_visibility text not null default 'off'
  constraint profiles_now_playing_visibility check (now_playing_visibility in ('off', 'communities', 'everyone'));

-- ── row validation (pure helpers; EXECUTE granted because the CHECK constraints run as the caller) ──

-- The hosts a player's own pages ('track') and images ('artwork') may be on. A host matches exactly or as a real subdomain
-- (`i.scdn.co` for `scdn.co`) — never by containing the name (`scdn.co.evil.example`, `evil.example/scdn.co`).
create or replace function private.np_hosts(src text, kind text) returns text[]
language sql immutable set search_path = ''
as $$
  select case kind || ':' || src
    when 'track:spotify' then array['open.spotify.com']
    when 'track:youtube-music' then array['music.youtube.com']
    when 'track:soundcloud' then array['soundcloud.com']
    when 'track:apple-music' then array['music.apple.com']
    when 'track:deezer' then array['deezer.com']
    when 'track:tidal' then array['tidal.com']
    when 'artwork:spotify' then array['scdn.co', 'spotifycdn.com']
    when 'artwork:youtube-music' then array['googleusercontent.com', 'ytimg.com', 'ggpht.com']
    when 'artwork:soundcloud' then array['sndcdn.com']
    when 'artwork:apple-music' then array['mzstatic.com']
    when 'artwork:deezer' then array['dzcdn.net']
    when 'artwork:tidal' then array['tidal.com']
    else array[]::text[]
  end
$$;

-- https only, no credentials, no odd port, no spaces or control characters, at most 500 characters, and the host is one of
-- the source's own. (The host is read with a strict pattern: a trailing dot, `user@host`, or a path that looks like a host
-- all fail to match at all.)
create or replace function private.np_url_ok(u text, src text, kind text) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(
    char_length(u) <= 500
    and exists (
      select 1
      from (select substring(lower(u) from '^https://((?:[a-z0-9-]+\.)+[a-z]{2,})(?::443)?(?:[/?#][^[:space:][:cntrl:]]*)?$') as h) x,
           unnest(private.np_hosts(src, kind)) as allowed
      where x.h is not null and (x.h = allowed or x.h like '%.' || allowed)
    ),
    false
  )
$$;

-- No control characters, line / paragraph separators, zero-width characters or bidi overrides (the last kind lets a title
-- render as something it is not). Built from code points so the pattern holds no invisible character.
-- Two zero-width characters are NOT refused, because real text needs them: U+200C (ZWNJ: Persian, Indic, Arabic-script words) and U+200D
-- (ZWJ: emoji sequences such as a family or a profession). They are accepted only BETWEEN two ordinary characters — not at the start or
-- the end, not next to a space, and not twice in a row — so a run of them can't make a text that looks empty (src/features/nowplaying/
-- track.ts `cleanText` applies the same rules, and a test compares the two lists).
create or replace function private.np_text_ok(t text) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(
    t !~ ('[' || chr(1) || '-' || chr(31) || chr(127) || '-' || chr(159) || chr(8203) || chr(8206) || '-' || chr(8207)
          || chr(8232) || '-' || chr(8238) || chr(8288) || '-' || chr(8297) || chr(65279) || ']')
    and t !~ ('(^|[[:space:]])[' || chr(8204) || chr(8205) || ']|[' || chr(8204) || chr(8205) || ']($|[[:space:]])|[' || chr(8204) || chr(8205) || '][' || chr(8204) || chr(8205) || ']'),
    false
  )
$$;

grant execute on function private.np_hosts(text, text), private.np_url_ok(text, text, text), private.np_text_ok(text) to authenticated;

-- ── the table ────────────────────────────────────────────────────────────────

create table if not exists public.now_playing (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  artist text not null default '',
  album text not null default '',
  artwork_url text,
  track_url text,
  source text not null,
  updated_at timestamptz not null default now(),
  constraint now_playing_title_length check (char_length(btrim(title)) between 1 and 150),
  constraint now_playing_artist_length check (char_length(artist) <= 150),
  constraint now_playing_album_length check (char_length(album) <= 150),
  constraint now_playing_text_clean check (private.np_text_ok(title) and private.np_text_ok(artist) and private.np_text_ok(album)),
  constraint now_playing_source check (source in ('spotify', 'youtube-music', 'soundcloud', 'apple-music', 'deezer', 'tidal')),
  constraint now_playing_artwork check (artwork_url is null or private.np_url_ok(artwork_url, source, 'artwork')),
  constraint now_playing_track check (track_url is null or private.np_url_ok(track_url, source, 'track'))
);
create index if not exists now_playing_updated_idx on public.now_playing (updated_at);

alter table public.now_playing enable row level security;

-- ── helpers used by the policies (SECURITY DEFINER: they read profiles / memberships on the caller's behalf) ──

-- Has the signed-in person chosen to share at all?
create or replace function private.np_sharing() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.now_playing_visibility <> 'off') $$;

-- May the signed-in person see what `owner` is listening to? (Freshness is checked by the policy itself.)
create or replace function private.np_can_see(owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = owner
      and (p.now_playing_visibility = 'everyone' or (p.now_playing_visibility = 'communities' and private.shares_community(owner)))
  )
$$;

revoke all on function private.np_sharing(), private.np_can_see(uuid) from public, anon;
grant execute on function private.np_sharing(), private.np_can_see(uuid) to authenticated;

-- ── row guard: server clock, rate limit, tidy-up ─────────────────────────────

create table if not exists private.now_playing_writes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  writes integer not null
);
alter table private.now_playing_writes enable row level security; -- (no policy on purpose: even a stray GRANT later shows nothing)
revoke all on table private.now_playing_writes from public, anon, authenticated;

create or replace function private.now_playing_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'immutable_column' using errcode = 'P0001';
  end if;

  -- the server's clock, always: a client can't claim a track is fresher (or older) than it is
  new.updated_at := now();
  new.title := btrim(new.title);
  new.artist := btrim(new.artist);
  new.album := btrim(new.album);
  new.artwork_url := nullif(btrim(new.artwork_url), '');
  new.track_url := nullif(btrim(new.track_url), '');

  -- At most 20 upserts a minute per person (a heartbeat is 2; skipping through songs is debounced by the extension). An upsert
  -- that finds its row fires this trigger twice — once as the INSERT, once as the UPDATE — so the counter allows 40.
  insert into private.now_playing_writes as w (user_id, window_start, writes)
  values (new.user_id, now(), 1)
  on conflict (user_id) do update set
    window_start = case when w.window_start < now() - interval '1 minute' then now() else w.window_start end,
    writes = case when w.window_start < now() - interval '1 minute' then 1 else w.writes + 1 end
  returning writes into n;
  if n > 40 then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Too many updates — wait a minute.';
  end if;

  -- every insert (so every upsert) sweeps away rows nobody refreshed for ten minutes (a closed laptop, a crash)
  if tg_op = 'INSERT' then
    delete from public.now_playing where updated_at < now() - interval '10 minutes';
  end if;
  return new;
end;
$$;
revoke all on function private.now_playing_guard() from public, anon, authenticated;
drop trigger if exists now_playing_guard_trg on public.now_playing;
create trigger now_playing_guard_trg before insert or update on public.now_playing for each row execute function private.now_playing_guard();

-- Turning sharing off deletes what was shared — here, in the database, not left to the client to remember.
create or replace function private.now_playing_visibility_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.now_playing_visibility = 'off' then
    delete from public.now_playing where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.now_playing_visibility_changed() from public, anon, authenticated;
drop trigger if exists profiles_now_playing_off_trg on public.profiles;
create trigger profiles_now_playing_off_trg
  after update of now_playing_visibility on public.profiles
  for each row when (old.now_playing_visibility is distinct from new.now_playing_visibility)
  execute function private.now_playing_visibility_changed();

-- ── policies ─────────────────────────────────────────────────────────────────

drop policy if exists "now_playing: read own" on public.now_playing;
create policy "now_playing: read own" on public.now_playing for select to authenticated using ((select auth.uid()) = user_id);

-- Everyone else: a fresh row (the server's clock, last 2 minutes) of someone who lets them see it.
drop policy if exists "now_playing: read fresh and shared" on public.now_playing;
create policy "now_playing: read fresh and shared" on public.now_playing for select to authenticated
  using (updated_at > now() - interval '2 minutes' and private.np_can_see(user_id));

-- Writing needs sharing to be on, and only ever your own row.
drop policy if exists "now_playing: write own" on public.now_playing;
create policy "now_playing: write own" on public.now_playing for insert to authenticated
  with check ((select auth.uid()) = user_id and private.np_sharing());
drop policy if exists "now_playing: update own" on public.now_playing;
create policy "now_playing: update own" on public.now_playing for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and private.np_sharing());
drop policy if exists "now_playing: delete own" on public.now_playing;
create policy "now_playing: delete own" on public.now_playing for delete to authenticated using ((select auth.uid()) = user_id);

-- `updated_at` is not in the lists: it is the server's alone.
revoke all on table public.now_playing from anon, authenticated;
grant select, delete on table public.now_playing to authenticated;
grant insert (user_id, title, artist, album, artwork_url, track_url, source) on table public.now_playing to authenticated;
grant update (user_id, title, artist, album, artwork_url, track_url, source) on table public.now_playing to authenticated;

-- ── reading, with ages ───────────────────────────────────────────────────────

-- What the people on screen are listening to, with how old each row is *by the server's clock* — so a viewer's wrong system
-- clock can't make a stale track look fresh. SECURITY INVOKER: the policies above decide which rows come back. At most 100 ids.
create or replace function public.now_playing_for(p_ids uuid[])
returns table (user_id uuid, title text, artist text, album text, artwork_url text, track_url text, source text, age_seconds integer)
language sql stable security invoker set search_path = ''
as $$
  select n.user_id, n.title, n.artist, n.album, n.artwork_url, n.track_url, n.source,
         greatest(0, extract(epoch from now() - n.updated_at))::integer as age_seconds
  from public.now_playing n
  where n.user_id = any (p_ids[1:100])
$$;
revoke all on function public.now_playing_for(uuid[]) from public, anon;
grant execute on function public.now_playing_for(uuid[]) to authenticated;

-- ── Realtime ─────────────────────────────────────────────────────────────────
-- postgres_changes respects the policies above: a viewer is only sent rows they could select. (DELETE events carry no row
-- to check and are not relied on: viewers also expire rows by age.)

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'now_playing') then
    alter publication supabase_realtime add table public.now_playing;
  end if;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 3 / 11 — 20261120000000_activity.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: Activity — 24-hour notes, hearts on notes and on the song someone is listening to, public comments under notes, and a
-- small REAL inbox ("activity messages") that carries likes, comments and private replies.
--
-- Model
--   * A NOTE is a short line (≤ 60 characters) and/or one song a person pins for 24 hours (`status_notes`, one row per person).
--     Posting again replaces it: the row gets a new id and a fresh 24 hours, and the comments and hearts of the old note go with
--     it. Expired notes are invisible at once (the policies compare `expires_at` with the server's clock) and are deleted by the
--     next note anyone posts. Unlike the live "listening now" row, a note is something the person explicitly wrote, so it may be
--     kept for a day. There is still no listening history anywhere.
--   * WHO may see a person's notes is `profiles.notes_visibility`: `off`, `communities` (default — people who share a community
--     with them) or `everyone` (any signed-in person). Setting it to `off` deletes the note, in the database. The live song uses
--     the existing `profiles.now_playing_visibility` (a heart on a song needs that song to be visible to the person giving it).
--   * A LIKE (`activity_likes`) is a heart on a note (the subject is the note's id) or on the song someone is listening to now
--     (the subject is a key for the song). One per person per subject; never on yourself; you must be allowed to see the thing.
--     Only the person who gave it and the owner can read a like row — everyone else gets COUNTS (`activity_engagement`), never
--     names. Un-liking deletes the row.
--   * A COMMENT (`activity_comments`) is public text under a note: anyone who can see the note can read it; its author and the
--     note's owner can delete it. Comments die with their note.
--   * An ACTIVITY MESSAGE (`activity_messages`) is what lands in the recipient's inbox: a `like`, a `comment` or a `reply`, with a
--     SNAPSHOT of what it is about (`context`: the note's text and song, or the song) so it still makes sense after the note has
--     expired or the song has changed. Likes and comments are written ONLY by triggers on `activity_likes` / `activity_comments`
--     (so nobody can forge one); for a like or a comment the snapshot is built by the database from the note — or, for a song, from
--     the owner's Now playing row — never taken from the client. Clients may write only `reply` (whose snapshot is their own claim,
--     validated like all text), to someone whose note or song they can see or who already wrote to them. The recipient can mark
--     messages read and delete them.
--   * Retention: notes 24 hours; a like until it is taken back (or its note is replaced, expires or is deleted); a comment with its
--     note; an activity message until its recipient deletes it; everything of a person when their account is deleted.
--
-- Security notes
--   * Everything in a row came from someone else's browser: treat it as hostile. The database refuses what no honest client would
--     send — over-long text, control / invisible / bidi characters, and any song address that isn't https on the music service's OWN
--     hosts (the same `private.np_*` helpers as Now playing; an image address a person could choose would let them log the IP of
--     everyone who opens their note). No HTML is stored or produced anywhere: every field is plain text, rendered as text.
--   * Timestamps (`created_at`, `expires_at`, `read_at`) are stamped by the server and are not writable: column grants leave them
--     out and the guard triggers overwrite them anyway. Writes are rate-limited per person (10 notes / 60 likes / 30 comments /
--     30 replies an hour). Ids that identify a note are generated by the database.
--   * Column grants are minimal (a client cannot name a sender, an author, an actor, a kind of message other than the default
--     `reply`, a timestamp, an expiry). RLS is on every table; `anon` has nothing; no function here is executable by `anon`.
--     Helpers used by policies live in the unexposed `private` schema, SECURITY DEFINER only where a rule must read what the caller
--     can't (profiles, memberships, other people's likes), each pinning `search_path`.
--   * The two public RPCs return only what the caller may already see (their own rows, or counts about things they can see).
--   * Realtime: `status_notes`, `activity_messages` and `activity_likes` are published; postgres_changes respects the SELECT policies
--     (a person is only sent rows they could select). DELETE events carry only the primary key and are not relied on.
--   * Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql). Needs the Now playing migration.

grant usage on schema private to authenticated;

-- ── who may see a person's notes ─────────────────────────────────────────────

alter table public.profiles
  add column if not exists notes_visibility text not null default 'communities'
  constraint profiles_notes_visibility check (notes_visibility in ('off', 'communities', 'everyone'));

-- ── validation of the "what was liked / replied to" snapshot (pure; EXECUTE granted because CHECKs run as the caller) ──

-- A song as stored in a snapshot: camelCase keys like the app's Track; every address through the same allow-list as Now playing.
create or replace function private.act_track_ok(t jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  k text;
  v jsonb;
  src text;
begin
  if t is null or jsonb_typeof(t) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(t) loop
    if k not in ('title', 'artist', 'album', 'artworkUrl', 'trackUrl', 'source') then return false; end if;
  end loop;

  if jsonb_typeof(t -> 'source') is distinct from 'string' then return false; end if;
  src := t ->> 'source';
  if src not in ('spotify', 'youtube-music', 'soundcloud', 'apple-music', 'deezer', 'tidal') then return false; end if;

  if jsonb_typeof(t -> 'title') is distinct from 'string' then return false; end if;
  if char_length(btrim(t ->> 'title')) not between 1 and 150 or not private.np_text_ok(t ->> 'title') then return false; end if;

  foreach k in array array['artist', 'album'] loop
    v := t -> k;
    if v is not null and (jsonb_typeof(v) <> 'string' or char_length(t ->> k) > 150 or not private.np_text_ok(t ->> k)) then return false; end if;
  end loop;

  foreach k in array array['artworkUrl', 'trackUrl'] loop
    v := t -> k;
    if v is not null and jsonb_typeof(v) <> 'null' then
      if jsonb_typeof(v) <> 'string' or not private.np_url_ok(t ->> k, src, case k when 'artworkUrl' then 'artwork' else 'track' end) then return false; end if;
    end if;
  end loop;
  return true;
end;
$$;

-- { kind: 'note' | 'listening', text?: ≤ 60 chars, track?: { … } } and nothing else.
create or replace function private.act_context_ok(c jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  k text;
begin
  if c is null or jsonb_typeof(c) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(c) loop
    if k not in ('kind', 'text', 'track') then return false; end if;
  end loop;
  if jsonb_typeof(c -> 'kind') is distinct from 'string' or (c ->> 'kind') not in ('note', 'listening') then return false; end if;
  if c -> 'text' is not null and (jsonb_typeof(c -> 'text') <> 'string' or char_length(c ->> 'text') > 60 or not private.np_text_ok(c ->> 'text')) then
    return false;
  end if;
  if c -> 'track' is not null and not private.act_track_ok(c -> 'track') then return false; end if;
  return true;
end;
$$;

revoke all on function private.act_track_ok(jsonb), private.act_context_ok(jsonb) from public, anon;
grant execute on function private.act_track_ok(jsonb), private.act_context_ok(jsonb) to authenticated;

-- ── tables ───────────────────────────────────────────────────────────────────

-- One note per person. `id` is new for every posting (likes and comments point at a specific posting).
create table if not exists public.status_notes (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  body text not null default '',
  track_title text,
  track_artist text,
  track_album text,
  track_artwork_url text,
  track_url text,
  track_source text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  constraint status_notes_body_length check (char_length(body) <= 60),
  constraint status_notes_body_clean check (private.np_text_ok(body)),
  -- a note says something, or plays something
  constraint status_notes_not_empty check (char_length(body) > 0 or track_title is not null),
  -- a track is all or nothing: a title and a known service, or none of the track columns
  constraint status_notes_track_shape check (
    (track_title is not null and track_source is not null)
    or (track_title is null and track_source is null and track_artist is null and track_album is null and track_artwork_url is null and track_url is null)
  ),
  constraint status_notes_track_title check (track_title is null or (char_length(btrim(track_title)) between 1 and 150 and private.np_text_ok(track_title))),
  constraint status_notes_track_artist check (track_artist is null or (char_length(track_artist) <= 150 and private.np_text_ok(track_artist))),
  constraint status_notes_track_album check (track_album is null or (char_length(track_album) <= 150 and private.np_text_ok(track_album))),
  constraint status_notes_track_source check (track_source is null or track_source in ('spotify', 'youtube-music', 'soundcloud', 'apple-music', 'deezer', 'tidal')),
  constraint status_notes_track_artwork check (track_artwork_url is null or private.np_url_ok(track_artwork_url, track_source, 'artwork')),
  constraint status_notes_track_link check (track_url is null or private.np_url_ok(track_url, track_source, 'track'))
);
create index if not exists status_notes_expires_idx on public.status_notes (expires_at);
create index if not exists status_notes_created_idx on public.status_notes (created_at desc);

-- A heart. `subject_key` is the note's id (kind 'note') or a key for the song (kind 'listening').
create table if not exists public.activity_likes (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  subject_key text not null,
  context jsonb not null,
  created_at timestamptz not null default now(),
  constraint activity_likes_kind check (kind in ('note', 'listening')),
  constraint activity_likes_key check (char_length(subject_key) between 1 and 200 and private.np_text_ok(subject_key)),
  constraint activity_likes_no_self check (actor_id <> owner_id),
  constraint activity_likes_context check (private.act_context_ok(context)),
  constraint activity_likes_context_kind check (context ->> 'kind' = kind),
  constraint activity_likes_listening_song check (kind <> 'listening' or (context -> 'track') is not null),
  constraint activity_likes_once unique (actor_id, owner_id, kind, subject_key)
);
create index if not exists activity_likes_subject_idx on public.activity_likes (owner_id, kind, subject_key);

-- Public text under a note (`subject_key` = the note's id).
create table if not exists public.activity_comments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  subject_key text not null,
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint activity_comments_key check (char_length(subject_key) between 1 and 200),
  constraint activity_comments_body check (char_length(body) between 1 and 200 and private.np_text_ok(body))
);
create index if not exists activity_comments_subject_idx on public.activity_comments (owner_id, subject_key, created_at);
create index if not exists activity_comments_author_idx on public.activity_comments (author_id);

-- The inbox. `subject_kind` / `subject_key` are written by the triggers only (they make "one message per like" possible).
create table if not exists public.activity_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  kind text not null default 'reply',
  body text not null default '',
  context jsonb,
  subject_kind text,
  subject_key text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint activity_messages_kind check (kind in ('like', 'comment', 'reply')),
  constraint activity_messages_no_self check (sender_id <> recipient_id),
  constraint activity_messages_body check (
    (kind = 'like' and body = '') or (kind <> 'like' and char_length(body) between 1 and 500 and private.np_text_ok(body))
  ),
  constraint activity_messages_context check (context is null or private.act_context_ok(context)),
  constraint activity_messages_like_context check (kind <> 'like' or context is not null),
  constraint activity_messages_subject check (
    (subject_kind is null or subject_kind in ('note', 'listening')) and (subject_key is null or char_length(subject_key) between 1 and 200)
  ),
  constraint activity_messages_like_subject check (kind <> 'like' or (subject_kind is not null and subject_key is not null))
);
create index if not exists activity_messages_recipient_idx on public.activity_messages (recipient_id, created_at desc);
create index if not exists activity_messages_sender_idx on public.activity_messages (sender_id, created_at desc);
-- A person's heart on one thing notifies its owner once, however often it is taken back and given again.
create unique index if not exists activity_messages_like_once on public.activity_messages (sender_id, recipient_id, subject_kind, subject_key) where kind = 'like';

alter table public.status_notes enable row level security;
alter table public.activity_likes enable row level security;
alter table public.activity_comments enable row level security;
alter table public.activity_messages enable row level security;

-- ── rate limiting (a fixed window per person and kind of write) ──────────────

create table if not exists private.activity_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket text not null,
  window_start timestamptz not null,
  n integer not null,
  last_tx bigint not null,
  primary key (user_id, bucket)
);
alter table private.activity_limits enable row level security; -- (no policy on purpose: even a stray GRANT later shows nothing)
revoke all on table private.activity_limits from public, anon, authenticated;

-- Counts one write and refuses it (rolling everything back, the count included) when the window is full. `p_same_tx_free`: an upsert
-- that finds its row fires the guard twice in one transaction (as the INSERT, then as the UPDATE) — only the first firing counts.
create or replace function private.act_rate(p_uid uuid, p_bucket text, p_max integer, p_window interval, p_same_tx_free boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  tx bigint := txid_current();
  c integer;
begin
  insert into private.activity_limits as l (user_id, bucket, window_start, n, last_tx)
  values (p_uid, p_bucket, now(), 1, tx)
  on conflict (user_id, bucket) do update set
    window_start = case when l.window_start <= now() - p_window then now() else l.window_start end,
    n = case
      when l.window_start <= now() - p_window then 1
      when p_same_tx_free and l.last_tx = tx then l.n
      else l.n + 1
    end,
    last_tx = tx
  returning n into c;
  if c > p_max then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'Too many — wait a while.';
  end if;
end;
$$;
revoke all on function private.act_rate(uuid, text, integer, interval, boolean) from public, anon, authenticated;

-- ── who may see what (SECURITY DEFINER: they read profiles / memberships / notes on the caller's behalf) ──

-- May the signed-in person see `p_owner`'s notes ('note') or live song ('listening')? You can always see your own.
create or replace function private.act_can_see(p_owner uuid, p_kind text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.profiles p
    cross join lateral (select case p_kind when 'note' then p.notes_visibility when 'listening' then p.now_playing_visibility else 'off' end as v) s
    where p.id = p_owner
      and (p_owner = (select auth.uid()) or s.v = 'everyone' or (s.v = 'communities' and private.shares_community(p_owner)))
  )
$$;

-- Is there an unexpired note with this id? (Server clock. Says nothing about who may see it.)
create or replace function private.act_note_alive(p_owner uuid, p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.status_notes n where n.user_id = p_owner and n.id::text = p_key and n.expires_at > now()) $$;

-- An unexpired note the signed-in person may see.
create or replace function private.act_note_visible(p_owner uuid, p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.act_note_alive(p_owner, p_key) and private.act_can_see(p_owner, 'note') $$;

-- A note, or a song that person is listening to right now (a fresh row, as Now playing counts it) and lets the caller see.
create or replace function private.act_subject_visible(p_owner uuid, p_kind text, p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case p_kind
    when 'note' then private.act_note_visible(p_owner, p_key)
    when 'listening' then
      private.act_can_see(p_owner, 'listening')
      and (p_owner = (select auth.uid()) or exists (select 1 from public.now_playing np where np.user_id = p_owner and np.updated_at > now() - interval '2 minutes'))
    else false
  end
$$;

-- Hearts: only on someone else's thing that you can see.
create or replace function private.act_can_like(p_owner uuid, p_kind text, p_key text) returns boolean
language sql stable security definer set search_path = ''
as $$ select p_owner is distinct from (select auth.uid()) and private.act_subject_visible(p_owner, p_kind, p_key) $$;

-- Private replies: to someone else whose live note or song you can see, or who already wrote to you.
create or replace function private.act_can_message(p_to uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_to is distinct from (select auth.uid())
    and (
      exists (select 1 from public.status_notes n where n.user_id = p_to and n.expires_at > now() and private.act_can_see(p_to, 'note'))
      or (
        private.act_can_see(p_to, 'listening')
        and exists (select 1 from public.now_playing np where np.user_id = p_to and np.updated_at > now() - interval '2 minutes')
      )
      or exists (select 1 from public.activity_messages m where m.sender_id = p_to and m.recipient_id = (select auth.uid()))
    )
$$;

-- Has the signed-in person left notes on?
create or replace function private.act_notes_on() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.notes_visibility <> 'off') $$;

-- What a note looks like as a snapshot (the shape the app calls a MessageContext). Null when there is no such unexpired note.
create or replace function private.act_note_context(p_owner uuid, p_key text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'kind', 'note',
    'text', nullif(n.body, ''),
    'track', case when n.track_title is null then null else jsonb_build_object(
      'title', n.track_title, 'artist', coalesce(n.track_artist, ''), 'album', coalesce(n.track_album, ''),
      'artworkUrl', n.track_artwork_url, 'trackUrl', n.track_url, 'source', n.track_source) end))
  from public.status_notes n
  where n.user_id = p_owner and n.id::text = p_key and n.expires_at > now()
$$;

-- The same for a song: what `p_owner` is listening to right now (a fresh Now playing row). Null when nothing is playing.
create or replace function private.act_song_context(p_owner uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'kind', 'listening',
    'track', jsonb_build_object('title', np.title, 'artist', np.artist, 'album', np.album, 'artworkUrl', np.artwork_url, 'trackUrl', np.track_url, 'source', np.source)))
  from public.now_playing np
  where np.user_id = p_owner and np.updated_at > now() - interval '2 minutes'
$$;

-- Counts and "did I like it" for ONE subject — and nothing at all (no row) unless the caller may see the subject. It never names
-- anyone who liked. This is the one place likes are counted for people who can't read the like rows.
create or replace function private.act_engagement(p_owner uuid, p_kind text, p_key text)
returns table (likes integer, comments integer, liked_by_me boolean)
language sql stable security definer set search_path = ''
as $$
  select
    (select count(*)::integer from public.activity_likes l where l.owner_id = p_owner and l.kind = p_kind and l.subject_key = p_key),
    (select count(*)::integer from public.activity_comments c where p_kind = 'note' and c.owner_id = p_owner and c.subject_key = p_key),
    exists (select 1 from public.activity_likes l where l.owner_id = p_owner and l.kind = p_kind and l.subject_key = p_key and l.actor_id = (select auth.uid()))
  where private.act_subject_visible(p_owner, p_kind, p_key)
$$;

revoke all on function
  private.act_can_see(uuid, text), private.act_note_alive(uuid, text), private.act_note_visible(uuid, text), private.act_subject_visible(uuid, text, text),
  private.act_can_like(uuid, text, text), private.act_can_message(uuid), private.act_notes_on(), private.act_note_context(uuid, text),
  private.act_song_context(uuid), private.act_engagement(uuid, text, text)
  from public, anon;
-- (act_note_context and act_song_context are only called by the triggers below, which run as their owner)
grant execute on function
  private.act_can_see(uuid, text), private.act_note_alive(uuid, text), private.act_note_visible(uuid, text), private.act_subject_visible(uuid, text, text),
  private.act_can_like(uuid, text, text), private.act_can_message(uuid), private.act_notes_on(), private.act_engagement(uuid, text, text)
  to authenticated;
revoke all on function private.act_note_context(uuid, text), private.act_song_context(uuid) from authenticated;

-- ── guards: server clock, rate limits, tidy-up ───────────────────────────────

create or replace function private.status_notes_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'immutable_column' using errcode = 'P0001';
    end if;
    -- posting again ends the old note: its comments and hearts go with it
    delete from public.activity_comments where owner_id = old.user_id and subject_key = old.id::text;
    delete from public.activity_likes where owner_id = old.user_id and kind = 'note' and subject_key = old.id::text;
  end if;

  -- the server's clock and a new id for every posting, always: a client can't pick when a note expires or which note it is
  new.id := gen_random_uuid();
  new.created_at := now();
  new.expires_at := now() + interval '24 hours';

  new.body := btrim(new.body);
  new.track_title := nullif(btrim(new.track_title), '');
  new.track_artist := btrim(new.track_artist);
  new.track_album := btrim(new.track_album);
  if new.track_title is null then
    new.track_artist := nullif(new.track_artist, '');
    new.track_album := nullif(new.track_album, '');
  else
    new.track_artist := coalesce(new.track_artist, '');
    new.track_album := coalesce(new.track_album, '');
  end if;
  new.track_artwork_url := nullif(btrim(new.track_artwork_url), '');
  new.track_url := nullif(btrim(new.track_url), '');

  -- at most 10 postings an hour
  perform private.act_rate(new.user_id, 'note', 10, interval '1 hour', tg_op = 'UPDATE');

  -- every new posting (an upsert counts as one) first sweeps away notes that have expired — and, through the delete trigger, their comments and hearts
  if tg_op = 'INSERT' then
    delete from public.status_notes where expires_at <= now();
  end if;
  return new;
end;
$$;
revoke all on function private.status_notes_guard() from public, anon, authenticated;
drop trigger if exists status_notes_guard_trg on public.status_notes;
create trigger status_notes_guard_trg before insert or update on public.status_notes for each row execute function private.status_notes_guard();

-- A note that is deleted (by its owner, by expiry, by turning notes off, with the account) takes its comments and hearts with it.
create or replace function private.status_notes_deleted() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.activity_comments where owner_id = old.user_id and subject_key = old.id::text;
  delete from public.activity_likes where owner_id = old.user_id and kind = 'note' and subject_key = old.id::text;
  return old;
end;
$$;
revoke all on function private.status_notes_deleted() from public, anon, authenticated;
drop trigger if exists status_notes_deleted_trg on public.status_notes;
create trigger status_notes_deleted_trg after delete on public.status_notes for each row execute function private.status_notes_deleted();

-- Turning notes off deletes the note — here, in the database, not left to the client to remember.
create or replace function private.notes_visibility_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.notes_visibility = 'off' then
    delete from public.status_notes where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.notes_visibility_changed() from public, anon, authenticated;
drop trigger if exists profiles_notes_off_trg on public.profiles;
create trigger profiles_notes_off_trg
  after update of notes_visibility on public.profiles
  for each row when (old.notes_visibility is distinct from new.notes_visibility)
  execute function private.notes_visibility_changed();

-- Hearts: the server's clock, at most 60 an hour, and the snapshot is built by the database from the thing that is hearted — the
-- note itself, or the song the owner is playing right now — so what the owner is told can't differ from what was hearted, whatever
-- the client sent. (A snapshot that isn't even well formed, or names the wrong kind, is refused rather than quietly replaced.)
create or replace function private.activity_likes_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  snap jsonb;
begin
  new.created_at := now();
  if new.actor_id is null or new.owner_id is null then
    return new; -- NOT NULL refuses it
  end if;
  if not private.act_context_ok(new.context) or (new.context ->> 'kind') is distinct from new.kind then
    raise exception 'invalid_context' using errcode = '23514';
  end if;
  perform private.act_rate(new.actor_id, 'like', 60, interval '1 hour');
  if new.kind = 'note' then
    snap := private.act_note_context(new.owner_id, new.subject_key);
  elsif new.kind = 'listening' then
    snap := private.act_song_context(new.owner_id);
  end if;
  if snap is not null then new.context := snap; end if;
  return new;
end;
$$;
revoke all on function private.activity_likes_guard() from public, anon, authenticated;
drop trigger if exists activity_likes_guard_trg on public.activity_likes;
create trigger activity_likes_guard_trg before insert on public.activity_likes for each row execute function private.activity_likes_guard();

-- A new heart notifies its owner — once per (person, owner, kind, subject), however often it is taken back and given again.
create or replace function private.activity_likes_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.activity_messages (sender_id, recipient_id, kind, body, context, subject_kind, subject_key)
  values (new.actor_id, new.owner_id, 'like', '', new.context, new.kind, new.subject_key)
  on conflict (sender_id, recipient_id, subject_kind, subject_key) where kind = 'like' do nothing;
  return null;
end;
$$;
revoke all on function private.activity_likes_notify() from public, anon, authenticated;
drop trigger if exists activity_likes_notify_trg on public.activity_likes;
create trigger activity_likes_notify_trg after insert on public.activity_likes for each row execute function private.activity_likes_notify();

create or replace function private.activity_comments_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.created_at := now();
  new.body := btrim(new.body);
  if new.author_id is not null then
    perform private.act_rate(new.author_id, 'comment', 30, interval '1 hour');
  end if;
  return new;
end;
$$;
revoke all on function private.activity_comments_guard() from public, anon, authenticated;
drop trigger if exists activity_comments_guard_trg on public.activity_comments;
create trigger activity_comments_guard_trg before insert on public.activity_comments for each row execute function private.activity_comments_guard();

-- A comment notifies the note's owner (not when they comment on their own note), with a snapshot of the note taken now.
create or replace function private.activity_comments_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.author_id <> new.owner_id then
    insert into public.activity_messages (sender_id, recipient_id, kind, body, context, subject_kind, subject_key)
    values (new.author_id, new.owner_id, 'comment', new.body, private.act_note_context(new.owner_id, new.subject_key), 'note', new.subject_key);
  end if;
  return null;
end;
$$;
revoke all on function private.activity_comments_notify() from public, anon, authenticated;
drop trigger if exists activity_comments_notify_trg on public.activity_comments;
create trigger activity_comments_notify_trg after insert on public.activity_comments for each row execute function private.activity_comments_notify();

create or replace function private.activity_messages_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.read_at := null;
    new.body := btrim(new.body);
    -- likes and comments are rate-limited where they are made; a person's own replies are limited here (30 an hour)
    if new.kind = 'reply' and new.sender_id is not null then
      perform private.act_rate(new.sender_id, 'reply', 30, interval '1 hour');
    end if;
    return new;
  end if;

  -- UPDATE: the only thing that ever changes is when the recipient read it — stamped by the server, set once, never taken back
  if (new.id, new.sender_id, new.recipient_id, new.kind, new.body, new.context, new.subject_kind, new.subject_key, new.created_at)
     is distinct from (old.id, old.sender_id, old.recipient_id, old.kind, old.body, old.context, old.subject_kind, old.subject_key, old.created_at) then
    raise exception 'immutable_column' using errcode = 'P0001';
  end if;
  new.read_at := case when old.read_at is not null then old.read_at when new.read_at is not null then now() else null end;
  return new;
end;
$$;
revoke all on function private.activity_messages_guard() from public, anon, authenticated;
drop trigger if exists activity_messages_guard_trg on public.activity_messages;
create trigger activity_messages_guard_trg before insert or update on public.activity_messages for each row execute function private.activity_messages_guard();

-- ── policies ─────────────────────────────────────────────────────────────────

-- Notes: an unexpired note of someone who lets you see it (and your own). Writing needs notes to be on, and only ever your own row.
drop policy if exists "status_notes: read visible" on public.status_notes;
create policy "status_notes: read visible" on public.status_notes for select to authenticated
  using (expires_at > now() and private.act_can_see(user_id, 'note'));
drop policy if exists "status_notes: write own" on public.status_notes;
create policy "status_notes: write own" on public.status_notes for insert to authenticated
  with check ((select auth.uid()) = user_id and private.act_notes_on());
drop policy if exists "status_notes: update own" on public.status_notes;
create policy "status_notes: update own" on public.status_notes for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and private.act_notes_on());
drop policy if exists "status_notes: delete own" on public.status_notes;
create policy "status_notes: delete own" on public.status_notes for delete to authenticated using ((select auth.uid()) = user_id);

-- Likes: you can read yours, and the owner can read the likes on their things (to know who). Nobody else can read who liked.
drop policy if exists "activity_likes: read mine and on mine" on public.activity_likes;
create policy "activity_likes: read mine and on mine" on public.activity_likes for select to authenticated
  using ((select auth.uid()) = actor_id or (select auth.uid()) = owner_id);
drop policy if exists "activity_likes: like" on public.activity_likes;
create policy "activity_likes: like" on public.activity_likes for insert to authenticated
  with check ((select auth.uid()) = actor_id and private.act_can_like(owner_id, kind, subject_key));
drop policy if exists "activity_likes: take back" on public.activity_likes;
create policy "activity_likes: take back" on public.activity_likes for delete to authenticated using ((select auth.uid()) = actor_id);

-- Comments: public to whoever can see the (unexpired) note, plus its author and owner while it lasts.
drop policy if exists "activity_comments: read" on public.activity_comments;
create policy "activity_comments: read" on public.activity_comments for select to authenticated
  using (
    private.act_note_alive(owner_id, subject_key)
    and ((select auth.uid()) = author_id or (select auth.uid()) = owner_id or private.act_can_see(owner_id, 'note'))
  );
drop policy if exists "activity_comments: comment" on public.activity_comments;
create policy "activity_comments: comment" on public.activity_comments for insert to authenticated
  with check ((select auth.uid()) = author_id and private.act_note_visible(owner_id, subject_key));
drop policy if exists "activity_comments: delete mine or on my note" on public.activity_comments;
create policy "activity_comments: delete mine or on my note" on public.activity_comments for delete to authenticated
  using ((select auth.uid()) = author_id or (select auth.uid()) = owner_id);

-- Messages: the sender and the recipient read them. A client writes only replies (likes and comments come from the triggers);
-- only the recipient marks them read or deletes them.
drop policy if exists "activity_messages: read mine" on public.activity_messages;
create policy "activity_messages: read mine" on public.activity_messages for select to authenticated
  using ((select auth.uid()) = sender_id or (select auth.uid()) = recipient_id);
drop policy if exists "activity_messages: reply" on public.activity_messages;
create policy "activity_messages: reply" on public.activity_messages for insert to authenticated
  with check ((select auth.uid()) = sender_id and kind = 'reply' and recipient_id <> (select auth.uid()) and private.act_can_message(recipient_id));
drop policy if exists "activity_messages: mark read" on public.activity_messages;
create policy "activity_messages: mark read" on public.activity_messages for update to authenticated
  using ((select auth.uid()) = recipient_id) with check ((select auth.uid()) = recipient_id);
drop policy if exists "activity_messages: delete received" on public.activity_messages;
create policy "activity_messages: delete received" on public.activity_messages for delete to authenticated using ((select auth.uid()) = recipient_id);

-- ── privileges ───────────────────────────────────────────────────────────────
-- The columns a client may NAME: never an id, a sender / author / actor, a timestamp, an expiry, or the kind of a message
-- (it defaults to 'reply'; likes and comments are written by the triggers). Everything else is the server's.

revoke all on table public.status_notes, public.activity_likes, public.activity_comments, public.activity_messages from anon, authenticated;

grant select, delete on table public.status_notes to authenticated;
grant insert (user_id, body, track_title, track_artist, track_album, track_artwork_url, track_url, track_source) on table public.status_notes to authenticated;
grant update (user_id, body, track_title, track_artist, track_album, track_artwork_url, track_url, track_source) on table public.status_notes to authenticated;

grant select, delete on table public.activity_likes to authenticated;
grant insert (owner_id, kind, subject_key, context) on table public.activity_likes to authenticated;

grant select, delete on table public.activity_comments to authenticated;
grant insert (owner_id, subject_key, body) on table public.activity_comments to authenticated;

grant select, delete on table public.activity_messages to authenticated;
grant insert (recipient_id, body, context) on table public.activity_messages to authenticated;
grant update (read_at) on table public.activity_messages to authenticated;

-- ── reading ──────────────────────────────────────────────────────────────────

-- The feed: unexpired notes of the people the caller may see (and their own), newest first, with counts. SECURITY INVOKER: the
-- `status_notes` policy decides which notes come back; the counts come from `private.act_engagement`, which applies the same rule.
-- At most 50 a page; `p_before` is the `created_at` of the last note the caller already has.
create or replace function public.activity_feed(p_limit integer default 30, p_before timestamptz default null)
returns table (
  user_id uuid, id uuid, body text,
  track_title text, track_artist text, track_album text, track_artwork_url text, track_url text, track_source text,
  created_at timestamptz, expires_at timestamptz,
  likes integer, comments integer, liked_by_me boolean
)
language sql stable security invoker set search_path = ''
as $$
  select n.user_id, n.id, n.body,
         n.track_title, n.track_artist, n.track_album, n.track_artwork_url, n.track_url, n.track_source,
         n.created_at, n.expires_at,
         coalesce(e.likes, 0), coalesce(e.comments, 0), coalesce(e.liked_by_me, false)
  from public.status_notes n
  left join lateral private.act_engagement(n.user_id, 'note', n.id::text) e on true
  where n.expires_at > now() and (p_before is null or n.created_at < p_before)
  order by n.created_at desc, n.id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 50)
$$;

-- Likes / comments counts and "did I like it" for up to 100 subjects: [{ "owner_id": …, "kind": "note" | "listening", "subject_key": … }].
-- Subjects the caller may not see are simply absent from the answer, as are malformed entries. Nobody is ever named.
create or replace function public.activity_engagement(p_refs jsonb)
returns table (owner_id uuid, kind text, subject_key text, likes integer, comments integer, liked_by_me boolean)
language sql stable security invoker set search_path = ''
as $$
  select r.owner_id, r.kind, r.subject_key, e.likes, e.comments, e.liked_by_me
  from (
    select
      case when x ->> 'owner_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (x ->> 'owner_id')::uuid end as owner_id,
      x ->> 'kind' as kind,
      x ->> 'subject_key' as subject_key
    from jsonb_array_elements(case when jsonb_typeof(p_refs) = 'array' then p_refs else '[]'::jsonb end) with ordinality as t (x, i)
    where i <= 100 and jsonb_typeof(x) = 'object'
  ) r
  cross join lateral private.act_engagement(r.owner_id, r.kind, r.subject_key) e
  where r.owner_id is not null and r.kind is not null and r.subject_key is not null
$$;

revoke all on function public.activity_feed(integer, timestamptz), public.activity_engagement(jsonb) from public, anon;
grant execute on function public.activity_feed(integer, timestamptz), public.activity_engagement(jsonb) to authenticated;

-- ── Realtime ─────────────────────────────────────────────────────────────────
-- postgres_changes respects the SELECT policies above: a viewer is only sent rows they could select (a like row: only its giver and
-- its owner; a message: only its sender and recipient; a note: only people who may see it). DELETE events carry just the primary key.
-- Comments are not published: the owner learns of one from the activity message, and everyone else refetches when they look.

do $$
declare
  t text;
begin
  foreach t in array array['status_notes', 'activity_messages', 'activity_likes'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 4 / 11 — 20261121000000_efficiency.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: efficiency — keeps the project inside the free tier's limits as the user count grows.
--
--   * Indexes. Every index the hot queries need already exists (checked against the earlier migrations):
--       status_notes(expires_at)                        status_notes_expires_idx          (activity)
--       now_playing(updated_at)                         now_playing_updated_idx           (now playing)
--       activity_messages(recipient_id, created_at desc) activity_messages_recipient_idx  (activity)
--       activity_likes(owner_id, kind, subject_key)     activity_likes_subject_idx        (activity)
--       activity_comments(owner_id, subject_key, created_at)  activity_comments_subject_idx (activity)
--       messages(channel_id, created_at desc)           messages_channel_created_idx      (communities)
--     so only the one that is missing is added here: the inbox's "unread" lookups (`markRead` updates a person's unread rows,
--     optionally from one sender) touch only `read_at is null` rows, a tiny fraction of the table — a partial index makes them
--     index-only-small instead of scanning everything the person ever received.
--   * A scheduled sweep (pg_cron) of what has expired: notes past their 24 hours (their hearts and comments go with them, through the
--     delete trigger), "now playing" rows nobody has refreshed for ten minutes, and old invite-guess records. The tables also
--     tidy themselves on every write, but a quiet project writes nothing — this keeps the free tier's 500 MB from filling with rows
--     nobody will ever read. The schedule is created only where the `pg_cron` extension is installed (Dashboard → Database →
--     Extensions), so this migration still runs everywhere else, and re-running it never duplicates the job.
--   * Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql). Needs the Now playing, Activity and
--     Communities migrations.

-- ── the inbox's unread rows ──────────────────────────────────────────────────

create index if not exists activity_messages_unread_idx on public.activity_messages (recipient_id, sender_id) where read_at is null;

-- ── the sweep ────────────────────────────────────────────────────────────────

-- SECURITY DEFINER so it works the same whoever runs it (the cron job runs as the database owner); nobody else may call it.
create or replace function private.sweep_stale() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  -- notes past their end time: the delete trigger takes their comments and hearts along
  delete from public.status_notes where expires_at <= now();
  -- a track nobody has refreshed for ten minutes (a closed laptop, a crash) — the app counts anything older than two as "not listening"
  delete from public.now_playing where updated_at < now() - interval '10 minutes';
  -- wrong-code records only matter for an hour (join_community prunes them as well)
  delete from public.invite_attempts where at < now() - interval '1 day';
end;
$$;
revoke all on function private.sweep_stale() from public, anon, authenticated;

-- ── the schedule (only where pg_cron is installed) ───────────────────────────

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- one job under one name: replace it rather than add a second
    perform cron.unschedule(jobid) from cron.job where jobname = 'pact-sweep-stale';
    perform cron.schedule('pact-sweep-stale', '*/10 * * * *', 'select private.sweep_stale()');
  end if;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 5 / 11 — 20261122000000_metrics.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: first-party usage metrics — anonymous event counts for the owner, and the owner's dashboard data. Nothing else.
--
-- Model
--   * The app sends small batches of EVENTS ("section_view", "note_created", …: a name and, at most, a couple of short
--     enum-like values — never text a person wrote, a search, a link, a title, an IP address or a user-agent) to ONE function,
--     `public.track_events(jsonb)`. Each event carries a random per-install id (`install_id`) and a per-tab session id; the server
--     adds the time (its own clock — a device clock is never trusted) and, if the caller is signed in, the account id from the
--     JWT (`auth.uid()` — never from the payload). That is all a row holds (see `public.app_events`).
--   * "Unique user" = one person per day: the signed-in ACCOUNT when there is one (an install that has ever been seen signed in is
--     counted as that account, including its guest days, so someone who browses as a guest and then signs in is one person, not two),
--     otherwise the install. Signed-in accounts and guest installs are also reported separately.
--   * Raw events are kept 90 days (and never more than a row budget, so a flood can't fill the free tier); the numbers that matter
--     are rolled up per day (`private.metrics_daily`, `private.metrics_activity_daily`) and kept for good. Which anonymous id was
--     active on which day (no event details) is kept 120 days, for unique-user and retention counts.
--   * The owner reads it through SECURITY DEFINER functions that check `public.app_admins`: `is_admin()`, `admin_metrics_overview()`
--     and `admin_metrics_events()`. Nobody else — and no client — can read, change or delete a single metrics row.
--
-- Security notes
--   * `public.app_events` has RLS on and NO policy, and every privilege is revoked from anon / authenticated: the only way in is
--     `track_events`, and the only way out is the admin functions. Everything the function stores is re-validated here (the app's
--     own allow-list is only the first line): the event name must be in `private.metrics_catalog()` (src/lib/analytics/events.ts keeps
--     the same list and a test compares them), props keys must be that event's own, values are short strings of [A-Za-z0-9_.:-],
--     numbers are small integers, at most 4 keys and 512 bytes. Anything else is dropped SILENTLY — a bug (or an attacker) can never
--     make the app show an error or break.
--   * The public key can call `track_events`, so floods are bounded: per install (600 events / hour, 5 000 / day), per account, per
--     day for the whole project, and per day for brand-new installs — over the limit an event is dropped, not stored. A row budget
--     for each growing table is enforced by the sweep, so even a flood the limits miss cannot fill the database.
--   * `search_path` is pinned on every function; the private helpers cannot be executed by anon / authenticated. The admin
--     functions raise `not_admin` (SQLSTATE 42501) for everyone who is not in `app_admins` (anon can't even call them).
--   * Deleting an account deletes its events and unlinks its installs (trigger on auth.users).
--
-- Becoming the admin (once, in the SQL editor, with the email you signed in with):
--     insert into public.app_admins (user_id) select id from auth.users where email = 'you@example.com';
--
-- Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql). Needs the first migration
-- (`public.profiles`); pg_cron is optional — without it the dashboard refreshes the numbers itself and writes tidy up after themselves.

-- ── limits (change a number here, run `create or replace`, done) ─────────────

create or replace function private.metrics_limit(p_name text) returns integer
language sql stable set search_path = ''
as $$
  select case p_name
    when 'batch' then 25                -- events per call
    when 'install_hour' then 600        -- events per install per hour
    when 'install_day' then 5000
    when 'user_hour' then 1500          -- per signed-in account (all its installs)
    when 'user_day' then 12000
    when 'global_day' then 100000       -- events per day, everyone (split over 8 counters so calls don't queue on one row)
    when 'new_installs_day' then 5000   -- brand-new installs per day, everyone
    when 'raw_days' then 90             -- how long raw events live
    when 'raw_rows' then 600000         -- … and never more rows than this (the oldest go first)
    when 'active_days' then 120         -- how long "this anonymous id was active on this day" (and an idle install) lives
    when 'active_rows' then 400000
    when 'install_rows' then 300000
    when 'daily_keys' then 80           -- distinct values kept per event per day in the rollup; the tail becomes "(other)"
    when 'sweep_batch' then 20000       -- rows one sweep statement may delete when it runs inside someone's request
    when 'catch_up_days' then 10        -- days one dashboard refresh may roll up (an older backlog finishes over the next calls)
  end
$$;

-- ── what an event may be ─────────────────────────────────────────────────────

-- The catalog: every event name and the props keys it may carry. Mirrors EVENT_CATALOG in src/lib/analytics/events.ts (a test
-- compares them). A new event is one new line here AND there. STABLE (not immutable): a CHECK constraint must see an edited list.
create or replace function private.metrics_catalog() returns table (name text, keys text[])
language sql stable set search_path = ''
as $$
  select * from (values
    ('app_open', array[]::text[]),
    ('section_view', array['section']),
    ('sign_in', array['provider']),
    ('sign_out', array[]::text[]),
    ('onboarding_done', array[]::text[]),
    ('tour_done', array[]::text[]),
    ('tour_skipped', array[]::text[]),
    ('omnibox_open', array[]::text[]),
    ('omnibox_action', array['kind']),
    ('note_created', array[]::text[]),
    ('task_created', array[]::text[]),
    ('task_done', array[]::text[]),
    ('focus_started', array[]::text[]),
    ('focus_completed', array['minutes_bucket']),
    ('tool_used', array['tool']),
    ('quick_capture_saved', array['kind']),
    ('shortcut_added', array[]::text[]),
    ('style_changed', array['style']),
    ('theme_changed', array['mode']),
    ('effect_changed', array['effect']),
    ('roundness_changed', array['radius']),
    ('wallpaper_changed', array['kind']),
    ('home_layout_changed', array['preset']),
    ('nowplaying_enabled', array[]::text[]),
    ('nowplaying_shared', array['audience']),
    ('note_posted', array[]::text[]),
    ('heart_sent', array['kind']),
    ('comment_sent', array[]::text[]),
    ('reply_sent', array[]::text[]),
    ('community_joined', array[]::text[]),
    ('community_created', array[]::text[]),
    ('message_sent', array['surface']),
    ('vibeparty_created', array[]::text[]),
    ('vibeparty_joined', array[]::text[]),
    ('discover_opened', array[]::text[]),
    ('article_opened', array[]::text[]),
    ('camera_opened', array[]::text[]),
    ('client_error', array['kind', 'where']),
    ('ext_install', array[]::text[]),
    ('ext_update', array[]::text[])
  ) as v (name, keys)
$$;

-- Props: an object of at most 4 keys, all of them in `allowed`, at most 512 bytes; a value is a short string of [A-Za-z0-9_.:-]
-- (so an e-mail address, a URL, a sentence or a path can't be stored), a small non-negative integer, or a boolean.
create or replace function private.metrics_props_ok(p jsonb, allowed text[]) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  k text;
  v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 512 then return false; end if;
  if (select count(*) from jsonb_object_keys(p)) > 4 then return false; end if;
  for k, v in select key, value from jsonb_each(p) loop
    if k !~ '^[a-z][a-z0-9_]{0,15}$' or not (k = any (allowed)) then return false; end if;
    case jsonb_typeof(v)
      when 'string' then
        if (v #>> '{}') !~ '^[A-Za-z0-9_.:-]{1,40}$' then return false; end if;
      when 'number' then
        if (v #>> '{}') !~ '^[0-9]{1,6}$' then return false; end if;
      when 'boolean' then
        null;
      else
        return false;
    end case;
  end loop;
  return true;
end;
$$;

create or replace function private.metrics_event_ok(p_name text, p_props jsonb) returns boolean
language sql stable set search_path = ''
as $$
  select coalesce((select private.metrics_props_ok(p_props, c.keys) from private.metrics_catalog() c where c.name = p_name), false)
$$;

-- The values of a props object as one short key for the rollup: joined with "|" in key order ('' for none).
create or replace function private.metrics_props_key(p jsonb) returns text
language sql immutable set search_path = ''
as $$
  select coalesce(string_agg(value #>> '{}', '|' order by key), '') from jsonb_each(coalesce(p, '{}'::jsonb))
$$;

-- ── tables ───────────────────────────────────────────────────────────────────

-- The raw events. No IP address, user agent, URL, title or text of any kind: these columns are the whole list.
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),                                  -- the server's clock, never the device's
  day date generated always as ((at at time zone 'utc')::date) stored,    -- UTC day
  install_id uuid not null,                                               -- random per install; never derived from anything on the device
  user_id uuid,                                                           -- set by track_events from the JWT; null for guests; not a foreign key (so a deleted account can't make an insert fail)
  session_id uuid not null,                                               -- per tab session (30 minutes of quiet ends it)
  n integer not null default 1,                                           -- identical events of one flush are sent once, with a count
  name text not null,
  props jsonb not null default '{}'::jsonb,
  props_key text generated always as (private.metrics_props_key(props)) stored,
  app_version text,
  platform text,
  lang text,
  tz text,
  constraint app_events_event check (private.metrics_event_ok(name, props)),
  constraint app_events_n check (n between 1 and 1000),
  constraint app_events_app_version check (app_version is null or app_version ~ '^[0-9A-Za-z._+-]{1,20}$'),
  constraint app_events_platform check (platform is null or platform in ('chrome', 'firefox', 'other')),
  constraint app_events_lang check (lang is null or lang ~ '^[a-z]{2,8}$'),
  constraint app_events_tz check (tz is null or tz ~ '^[A-Za-z0-9_+/-]{1,40}$')
);
create index if not exists app_events_day_idx on public.app_events (day);

-- The owner's own user id goes here (see the top of this file). Nobody but the SQL editor / service role can touch it.
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- Everything below is derived or bookkeeping, and reachable only through the SECURITY DEFINER functions.
create table if not exists private.metrics_installs (
  install_id uuid primary key,
  first_day date not null,
  last_day date not null,
  user_id uuid,                                  -- the account most recently seen on this install (links its guest days to the account)
  app_version text,                              -- the latest values this install reported (the dashboard's version / platform / language splits)
  platform text,
  lang text,
  tz text
);
create index if not exists metrics_installs_first_day_idx on private.metrics_installs (first_day);

create table if not exists private.metrics_active (
  day date not null,
  install_id uuid not null,
  user_id uuid,
  sessions integer not null default 0,
  events bigint not null default 0,
  primary key (day, install_id)
);

create table if not exists private.metrics_daily (
  day date not null,
  name text not null,
  props_key text not null default '',
  events bigint not null,
  installs bigint not null,
  users bigint not null,
  primary key (day, name, props_key)
);

create table if not exists private.metrics_activity_daily (
  day date primary key,
  installs bigint not null default 0,            -- distinct installs active
  users bigint not null default 0,               -- distinct people active (accounts + guest installs) — "DAU"
  accounts bigint not null default 0,            -- … of which signed-in accounts
  guests bigint not null default 0,              -- … and guest installs (never seen signed in)
  sessions bigint not null default 0,
  events bigint not null default 0,
  new_installs bigint not null default 0,
  wau bigint not null default 0,                 -- distinct people over this day and the 6 before
  mau bigint not null default 0                  -- … and over this day and the 29 before
);

create table if not exists private.metrics_rate (k text primary key, b bigint not null, n integer not null);
create table if not exists private.metrics_state (k text primary key, at timestamptz not null);

alter table public.app_events enable row level security;
alter table public.app_admins enable row level security;
alter table private.metrics_installs enable row level security;
alter table private.metrics_active enable row level security;
alter table private.metrics_daily enable row level security;
alter table private.metrics_activity_daily enable row level security;
alter table private.metrics_rate enable row level security;
alter table private.metrics_state enable row level security;
-- (no policies on purpose: with RLS on and nothing allowed, even a stray GRANT later shows nothing)
revoke all on table public.app_events, public.app_admins from public, anon, authenticated;
revoke all on table private.metrics_installs, private.metrics_active, private.metrics_daily, private.metrics_activity_daily,
  private.metrics_rate, private.metrics_state from public, anon, authenticated;
revoke all on sequence public.app_events_id_seq from public, anon, authenticated;

-- ── limits per install / account / day ───────────────────────────────────────

create or replace function private.metrics_bucket(p_unit text) returns bigint
language sql stable set search_path = ''
as $$ select floor(extract(epoch from now()) / case p_unit when 'h' then 3600 else 86400 end)::bigint $$;

-- How much is left of the counter `p_key` right now (a new bucket starts it again). Locks the row, so the add below can't race.
create or replace function private.metrics_left(p_key text, p_bucket bigint, p_limit integer) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_b bigint;
  v_n integer;
begin
  select b, n into v_b, v_n from private.metrics_rate where k = p_key for update;
  if not found or v_b <> p_bucket then return greatest(p_limit, 0); end if;
  return greatest(p_limit - v_n, 0);
end;
$$;

create or replace function private.metrics_add(p_key text, p_bucket bigint, p_amount integer) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into private.metrics_rate as r (k, b, n) values (p_key, p_bucket, p_amount)
  on conflict (k) do update set n = case when r.b = p_bucket then r.n + p_amount else p_amount end, b = p_bucket;
end;
$$;

-- How many of `p_want` events this install / account may send right now, and the allowances are used up by exactly that many. The
-- smallest of the five allowances (project, account × 2, install × 2) decides, and nothing is used up when nothing is let through —
-- so a client that keeps sending past its limit does not eat into the rest of its day, or into anyone else's. `p_new`: this install
-- has never been seen; it needs room in today's allowance of new installs.
create or replace function private.metrics_quota(p_install uuid, p_user uuid, p_want integer, p_new boolean) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_h bigint := private.metrics_bucket('h');
  v_d bigint := private.metrics_bucket('d');
  v_g text := 'g:' || (hashtext(p_install::text) & 7) || ':d';
  v_take integer;
begin
  v_take := least(p_want, private.metrics_left(v_g, v_d, private.metrics_limit('global_day') / 8));
  if p_user is not null then
    v_take := least(v_take, private.metrics_left('u:' || p_user || ':d', v_d, private.metrics_limit('user_day')),
                            private.metrics_left('u:' || p_user || ':h', v_h, private.metrics_limit('user_hour')));
  end if;
  v_take := least(v_take, private.metrics_left('i:' || p_install || ':d', v_d, private.metrics_limit('install_day')),
                          private.metrics_left('i:' || p_install || ':h', v_h, private.metrics_limit('install_hour')));
  if v_take <= 0 then return 0; end if;
  if p_new then
    if private.metrics_left('ni:d', v_d, private.metrics_limit('new_installs_day')) < 1 then return 0; end if;
    perform private.metrics_add('ni:d', v_d, 1);
  end if;
  perform private.metrics_add(v_g, v_d, v_take);
  if p_user is not null then
    perform private.metrics_add('u:' || p_user || ':d', v_d, v_take);
    perform private.metrics_add('u:' || p_user || ':h', v_h, v_take);
  end if;
  perform private.metrics_add('i:' || p_install || ':d', v_d, v_take);
  perform private.metrics_add('i:' || p_install || ':h', v_h, v_take);
  return v_take;
end;
$$;

-- ── the one way in ───────────────────────────────────────────────────────────

-- p_events: a JSON array of at most 25 events:
--   { "install_id": uuid, "session_id": uuid, "name": "section_view", "props": {"section": "notes"}, "n": 1,
--     "app_version": "0.1.0", "platform": "chrome", "lang": "en", "tz": "Asia/Kolkata" }
-- Returns how many events were stored. NEVER raises: anything wrong with the call or with an item is dropped silently.
-- `user_id` is the caller's own account (from the JWT) or null — a `user_id` / `at` in the payload is ignored.
create or replace function public.track_events(p_events jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$';
  v_uid uuid := (select auth.uid());
  v_today date := (now() at time zone 'utc')::date;
  v_install uuid;
  v_len integer;
  v_rows jsonb := '[]'::jsonb;
  v_want integer := 0;
  v_take integer;
  v_done integer := 0;
  v_known boolean;
  e jsonb;
  r jsonb;
  v_name text;
  v_props jsonb;
  v_n integer;
  v_ver text;
  v_plat text;
  v_lang text;
  v_tz text;
  v_last_ver text;
  v_last_plat text;
  v_last_lang text;
  v_last_tz text;
begin
  begin
    if p_events is null or jsonb_typeof(p_events) <> 'array' or pg_column_size(p_events) > 65536 then return 0; end if;
    v_len := least(jsonb_array_length(p_events), private.metrics_limit('batch'));

    -- one batch belongs to one install: the first valid id wins, items of any other id are dropped
    for i in 0 .. v_len - 1 loop
      e := p_events -> i;
      if jsonb_typeof(e) = 'object' and jsonb_typeof(e -> 'install_id') = 'string' and (e ->> 'install_id') ~ c_uuid then
        v_install := (e ->> 'install_id')::uuid;
        exit;
      end if;
    end loop;
    if v_install is null then return 0; end if;

    for i in 0 .. v_len - 1 loop
      e := p_events -> i;
      -- (positive tests, so a missing field — NULL — fails them instead of slipping through a chain of "or")
      if not coalesce(
        jsonb_typeof(e) = 'object'
        and jsonb_typeof(e -> 'install_id') = 'string' and (e ->> 'install_id') ~ c_uuid and (e ->> 'install_id')::uuid = v_install
        and jsonb_typeof(e -> 'session_id') = 'string' and (e ->> 'session_id') ~ c_uuid
        and jsonb_typeof(e -> 'name') = 'string',
        false
      ) then
        continue;
      end if;
      v_name := e ->> 'name';
      v_props := coalesce(e -> 'props', '{}'::jsonb);
      if jsonb_typeof(v_props) = 'null' then v_props := '{}'::jsonb; end if;
      if not private.metrics_event_ok(v_name, v_props) then continue; end if;
      v_n := case when jsonb_typeof(e -> 'n') = 'number' and (e ->> 'n') ~ '^[0-9]{1,4}$' then least(greatest((e ->> 'n')::integer, 1), 1000) else 1 end;
      v_ver := case when jsonb_typeof(e -> 'app_version') = 'string' and (e ->> 'app_version') ~ '^[0-9A-Za-z._+-]{1,20}$' then e ->> 'app_version' end;
      v_plat := case when jsonb_typeof(e -> 'platform') = 'string' and (e ->> 'platform') in ('chrome', 'firefox', 'other') then e ->> 'platform' end;
      v_lang := case when jsonb_typeof(e -> 'lang') = 'string' and (e ->> 'lang') ~ '^[a-z]{2,8}$' then e ->> 'lang' end;
      v_tz := case when jsonb_typeof(e -> 'tz') = 'string' and (e ->> 'tz') ~ '^[A-Za-z0-9_+/-]{1,40}$' then e ->> 'tz' end;
      v_rows := v_rows || jsonb_build_array(
        jsonb_build_object('session_id', e ->> 'session_id', 'name', v_name, 'props', v_props, 'n', v_n, 'app_version', v_ver, 'platform', v_plat, 'lang', v_lang, 'tz', v_tz)
      );
      v_want := v_want + v_n;
    end loop;
    if v_want = 0 then return 0; end if;

    select exists (select 1 from private.metrics_installs where install_id = v_install) into v_known;
    v_take := private.metrics_quota(v_install, v_uid, v_want, not v_known);
    if v_take <= 0 then return 0; end if;

    for r in select value from jsonb_array_elements(v_rows) loop
      exit when v_done >= v_take;
      v_n := least((r ->> 'n')::integer, v_take - v_done);
      begin
        insert into public.app_events (install_id, user_id, session_id, name, props, n, app_version, platform, lang, tz)
        values (v_install, v_uid, (r ->> 'session_id')::uuid, r ->> 'name', r -> 'props', v_n, r ->> 'app_version', r ->> 'platform', r ->> 'lang', r ->> 'tz');
        v_done := v_done + v_n;
        v_last_ver := coalesce(r ->> 'app_version', v_last_ver);
        v_last_plat := coalesce(r ->> 'platform', v_last_plat);
        v_last_lang := coalesce(r ->> 'lang', v_last_lang);
        v_last_tz := coalesce(r ->> 'tz', v_last_tz);
      exception when others then
        null; -- an item the table refuses is dropped; the rest of the batch still goes in
      end;
    end loop;

    if v_done > 0 then
      insert into private.metrics_installs as inst (install_id, first_day, last_day, user_id, app_version, platform, lang, tz)
      values (v_install, v_today, v_today, v_uid, v_last_ver, v_last_plat, v_last_lang, v_last_tz)
      on conflict (install_id) do update set
        last_day = greatest(inst.last_day, excluded.last_day),
        user_id = coalesce(excluded.user_id, inst.user_id),
        app_version = coalesce(excluded.app_version, inst.app_version),
        platform = coalesce(excluded.platform, inst.platform),
        lang = coalesce(excluded.lang, inst.lang),
        tz = coalesce(excluded.tz, inst.tz);
      perform private.metrics_maybe_sweep();
    end if;
    return v_done;
  exception when others then
    return 0; -- analytics must never be the reason something fails
  end;
end;
$$;

-- ── the sweep (retention and the row budgets) ────────────────────────────────

-- Deletes what has aged out, and trims each growing table to its budget (oldest first). Every statement deletes at most `p_batch`
-- rows, so it is cheap enough to run inside a request; the pg_cron job (when there is one) passes a big number.
create or replace function private.sweep_metrics(p_batch integer default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_batch integer := coalesce(p_batch, private.metrics_limit('sweep_batch'));
  v_today date := (now() at time zone 'utc')::date;
  v_h bigint := private.metrics_bucket('h');
  v_d bigint := private.metrics_bucket('d');
  v_cut bigint;
  v_count bigint;
begin
  delete from public.app_events where id in (select id from public.app_events where day < v_today - private.metrics_limit('raw_days') order by id limit v_batch);
  select id into v_cut from public.app_events order by id desc offset private.metrics_limit('raw_rows') limit 1;
  if v_cut is not null then
    delete from public.app_events where id in (select id from public.app_events where id <= v_cut order by id limit v_batch);
  end if;

  delete from private.metrics_active where (day, install_id) in (select day, install_id from private.metrics_active where day < v_today - private.metrics_limit('active_days') limit v_batch);
  select count(*) into v_count from private.metrics_active;
  if v_count > private.metrics_limit('active_rows') then
    delete from private.metrics_active where (day, install_id) in (
      select day, install_id from private.metrics_active order by day limit least(v_batch, v_count - private.metrics_limit('active_rows')));
  end if;

  delete from private.metrics_installs where install_id in (select install_id from private.metrics_installs where last_day < v_today - private.metrics_limit('active_days') limit v_batch);
  select count(*) into v_count from private.metrics_installs;
  if v_count > private.metrics_limit('install_rows') then
    delete from private.metrics_installs where install_id in (
      select install_id from private.metrics_installs order by last_day limit least(v_batch, v_count - private.metrics_limit('install_rows')));
  end if;

  delete from private.metrics_daily where day < v_today - 800;
  delete from private.metrics_rate where (k like '%:h' and b < v_h - 3) or (k not like '%:h' and b < v_d - 2);

  insert into private.metrics_state (k, at) values ('sweep', now()) on conflict (k) do update set at = excluded.at;
end;
$$;

-- Called at the end of a successful track_events and by the dashboard: at most once every 6 hours, never two at once, never raises.
create or replace function private.metrics_maybe_sweep() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce((select at from private.metrics_state where k = 'sweep'), '-infinity'::timestamptz) > now() - interval '6 hours' then return; end if;
  if not pg_try_advisory_xact_lock(hashtext('pact-metrics-sweep')) then return; end if;
  begin
    perform private.sweep_metrics();
  exception when others then
    null; -- tidying up must never fail a caller
  end;
end;
$$;

-- ── the rollup ───────────────────────────────────────────────────────────────

-- Recomputes one UTC day from its raw events: who was active (`metrics_active`), what happened (`metrics_daily`, per event name and
-- per its prop values) and the day's totals incl. WAU / MAU (`metrics_activity_daily`). Safe to run again and again for any day
-- within the raw retention. A day whose raw events are gone (aged out, or trimmed by the budget) keeps the numbers it already has.
create or replace function private.rollup_metrics(p_day date) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
begin
  if p_day is null or p_day > v_today or p_day < v_today - private.metrics_limit('raw_days') then return; end if;
  perform pg_advisory_xact_lock(hashtext('pact-metrics-rollup'));
  if not exists (select 1 from public.app_events where day = p_day) then return; end if;

  delete from private.metrics_active where day = p_day;
  insert into private.metrics_active (day, install_id, user_id, sessions, events)
  select p_day, e.install_id, (array_agg(e.user_id order by e.id desc) filter (where e.user_id is not null))[1], count(distinct e.session_id), sum(e.n)
  from public.app_events e
  where e.day = p_day
  group by e.install_id;

  delete from private.metrics_daily where day = p_day;
  insert into private.metrics_daily (day, name, props_key, events, installs, users)
  with g as (
    select e.name, e.props_key as k, sum(e.n) as events, count(distinct e.install_id) as installs,
           count(distinct coalesce(e.user_id, i.user_id, e.install_id)) as users
    from public.app_events e
    left join private.metrics_installs i on i.install_id = e.install_id
    where e.day = p_day
    group by e.name, e.props_key
  ),
  ranked as (select g.*, row_number() over (partition by g.name order by g.events desc, g.k) as rk from g)
  -- an event only has a few real values (a style, a tool…); what is past the cap is a flood of made-up ones, folded into "(other)"
  -- (a name no real value can have: values never contain a parenthesis)
  select p_day, name, k, events, installs, users from ranked where rk <= private.metrics_limit('daily_keys')
  union all
  select p_day, name, '(other)', sum(events), sum(installs), sum(users) from ranked where rk > private.metrics_limit('daily_keys') group by name;

  insert into private.metrics_activity_daily as t (day, installs, users, accounts, guests, sessions, events, new_installs, wau, mau)
  select p_day,
    count(*),
    count(distinct coalesce(a.user_id, i.user_id, a.install_id)),
    count(distinct coalesce(a.user_id, i.user_id)),
    count(*) filter (where coalesce(a.user_id, i.user_id) is null),
    coalesce(sum(a.sessions), 0),
    coalesce(sum(a.events), 0)::bigint,
    (select count(*) from private.metrics_installs n where n.first_day = p_day),
    (select count(distinct coalesce(a2.user_id, i2.user_id, a2.install_id)) from private.metrics_active a2
       left join private.metrics_installs i2 on i2.install_id = a2.install_id where a2.day between p_day - 6 and p_day),
    (select count(distinct coalesce(a3.user_id, i3.user_id, a3.install_id)) from private.metrics_active a3
       left join private.metrics_installs i3 on i3.install_id = a3.install_id where a3.day between p_day - 29 and p_day)
  from private.metrics_active a
  left join private.metrics_installs i on i.install_id = a.install_id
  where a.day = p_day
  on conflict (day) do update set installs = excluded.installs, users = excluded.users, accounts = excluded.accounts, guests = excluded.guests,
    sessions = excluded.sessions, events = excluded.events, new_installs = excluded.new_installs, wau = excluded.wau, mau = excluded.mau;
end;
$$;

-- Rolls up the days since the last run (and the last one again — it may have been partial), at most `p_max` of them; the rest wait for
-- the next call. Returns how many days are still to go (0 = up to date, today included).
create or replace function private.rollup_catch_up(p_max integer default 10) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_first date := v_today - private.metrics_limit('raw_days');
  v_start date;
  v_end date;
  v_day date;
begin
  v_start := greatest(
    coalesce((select (at at time zone 'utc')::date from private.metrics_state where k = 'rolled_to') - 1, (select min(day) from public.app_events), v_today),
    v_first
  );
  v_end := least(v_today, v_start + greatest(coalesce(p_max, 10), 1) - 1);
  for v_day in select v_start + i from generate_series(0, v_end - v_start) i loop
    perform private.rollup_metrics(v_day);
  end loop;
  insert into private.metrics_state (k, at) values ('rolled_to', v_end::timestamp at time zone 'utc') on conflict (k) do update set at = excluded.at;
  return greatest(v_today - v_end, 0);
end;
$$;

-- What the dashboard calls first: roll up unless that was done in the last 2 minutes, and never two at once. Returns the days still to go.
create or replace function private.metrics_refresh() returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_left integer;
begin
  if coalesce((select at from private.metrics_state where k = 'rollup'), '-infinity'::timestamptz) > now() - interval '2 minutes' then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtext('pact-metrics-refresh')) then return 0; end if;
  v_left := private.rollup_catch_up(private.metrics_limit('catch_up_days'));
  if v_left = 0 then
    insert into private.metrics_state (k, at) values ('rollup', now()) on conflict (k) do update set at = excluded.at;
  end if;
  return v_left;
end;
$$;

create or replace function private.metrics_rollup_job() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.rollup_catch_up(1000);
  insert into private.metrics_state (k, at) values ('rollup', now()) on conflict (k) do update set at = excluded.at;
end;
$$;

create or replace function private.metrics_sweep_job() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.sweep_metrics(1000000);
end;
$$;

-- ── account deletion takes its analytics with it ─────────────────────────────

create or replace function private.metrics_forget_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.app_events where user_id = old.id;
  update private.metrics_installs set user_id = null where user_id = old.id;
  update private.metrics_active set user_id = null where user_id = old.id;
  -- the per-account allowance counters are keyed by the account id ('u:<id>:h' / ':d'); they would age out in two days, but not with the person
  delete from private.metrics_rate where k like 'u:' || old.id::text || ':%';
  return old;
end;
$$;
-- (Created only when missing, instead of `drop trigger if exists` + `create trigger`: dropping a trigger needs to OWN auth.users, which the
-- SQL editor's role may not — and this file is meant to run twice. The function above is replaced either way, so the trigger always runs the latest body.)
do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'metrics_forget_user_trg' and not tgisinternal) then
    create trigger metrics_forget_user_trg after delete on auth.users for each row execute function private.metrics_forget_user();
  end if;
end;
$$;

-- ── the owner's functions ────────────────────────────────────────────────────

create or replace function private.is_admin_uid(p_uid uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select p_uid is not null and exists (select 1 from public.app_admins a where a.user_id = p_uid) $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_admin_uid((select auth.uid())) $$;

-- Everything the dashboard shows, as one JSON document, for the last `p_days` days (1–90) ending today (UTC). Refreshes the rollup first.
--   totals      accounts (all sign-ups), installs_ever, today's dau / wau / mau / events / sessions / new installs / new accounts,
--               accounts and guest installs active in the last 30 days, raw events stored, rollup_pending (days still to catch up)
--   series      one row per day (zero-filled): dau, wau, mau, installs, accounts, guests, sessions, events, new_installs, new_accounts
--   retention   one row per day's cohort of new installs (the last 45 days at least): size, d1, d7, d30 (installs active again that day after; null = not yet known)
--   features    one row per event name: events, users + installs (distinct over the range), days[] (events per day)
--   breakdown   the same per (event, value): tools, styles, themes, effects, sections, error kinds …
--   errors      client_error by kind and file; versions / platforms / langs / timezones: installs active in the range, by their latest value
create or replace function public.admin_metrics_overview(p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 90);
  v_today date := (now() at time zone 'utc')::date;
  v_from date;
  v_ret_from date;
  v_pending integer;
  v_out jsonb;
begin
  if not private.is_admin_uid((select auth.uid())) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  v_from := v_today - (v_days - 1);
  v_ret_from := v_today - (greatest(v_days, 45) - 1); -- cohorts are shown further back than a short range, or D7 / D30 would never have a number
  v_pending := private.metrics_refresh();
  perform private.metrics_maybe_sweep();

  with
  days as (select v_from + i as day from generate_series(0, v_days - 1) i),
  ev as materialized (
    select e.name, e.props_key as k, coalesce(e.user_id, i.user_id, e.install_id) as ident, e.install_id
    from public.app_events e
    left join private.metrics_installs i on i.install_id = e.install_id
    where e.day between v_from and v_today
  ),
  ev_names as (select name, count(distinct ident) as users, count(distinct install_id) as installs from ev group by name),
  ev_keys as (select name, k, count(distinct ident) as users, count(distinct install_id) as installs from ev where k <> '' group by name, k),
  newacc as (
    select (p.created_at at time zone 'utc')::date as day, count(*) as n from public.profiles p where p.created_at >= v_from::timestamptz - interval '1 day' group by 1
  ),
  today as (select * from private.metrics_activity_daily where day = v_today),
  act as (
    select a.install_id, sum(a.events)::bigint as events, i.app_version, i.platform, i.lang, i.tz
    from private.metrics_active a
    left join private.metrics_installs i on i.install_id = a.install_id
    where a.day between v_from and v_today
    group by a.install_id, i.app_version, i.platform, i.lang, i.tz
  ),
  md_names as (
    select m.name, sum(coalesce(d.events, 0))::bigint as events, jsonb_agg(coalesce(d.events, 0) order by dd.day) as days
    from (select distinct name from private.metrics_daily where day between v_from and v_today) m
    cross join days dd
    left join (select day, name, sum(events) as events from private.metrics_daily where day between v_from and v_today group by day, name) d
      on d.day = dd.day and d.name = m.name
    group by m.name
  )
  select jsonb_build_object(
    'generated_at', now(),
    'range', jsonb_build_object('from', v_from, 'to', v_today, 'days', v_days),
    'totals', jsonb_build_object(
      'accounts', (select count(*) from public.profiles),
      'installs_ever', (select coalesce(sum(new_installs), 0) from private.metrics_activity_daily),
      'dau', coalesce((select users from today), 0),
      'wau', coalesce((select wau from today), 0),
      'mau', coalesce((select mau from today), 0),
      'events_today', coalesce((select events from today), 0),
      'sessions_today', coalesce((select sessions from today), 0),
      'new_installs_today', coalesce((select new_installs from today), 0),
      'new_accounts_today', coalesce((select n from newacc where day = v_today), 0),
      'active_accounts_30d', (select count(distinct coalesce(a.user_id, i.user_id)) from private.metrics_active a
                                left join private.metrics_installs i on i.install_id = a.install_id where a.day > v_today - 30),
      'active_guests_30d', (select count(distinct a.install_id) from private.metrics_active a
                              left join private.metrics_installs i on i.install_id = a.install_id
                              where a.day > v_today - 30 and coalesce(a.user_id, i.user_id) is null),
      'stored_events', (select count(*) from public.app_events),
      'oldest_event_day', (select min(day) from public.app_events),
      'rollup_pending', v_pending
    ),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', d.day, 'dau', coalesce(a.users, 0), 'wau', coalesce(a.wau, 0), 'mau', coalesce(a.mau, 0), 'installs', coalesce(a.installs, 0),
        'accounts', coalesce(a.accounts, 0), 'guests', coalesce(a.guests, 0), 'sessions', coalesce(a.sessions, 0), 'events', coalesce(a.events, 0),
        'new_installs', coalesce(a.new_installs, 0), 'new_accounts', coalesce(p.n, 0)) order by d.day), '[]'::jsonb)
      from days d
      left join private.metrics_activity_daily a on a.day = d.day
      left join newacc p on p.day = d.day
    ),
    'retention', (
      select coalesce(jsonb_agg(jsonb_build_object('day', c.day, 'size', c.size, 'd1', c.d1, 'd7', c.d7, 'd30', c.d30) order by c.day), '[]'::jsonb)
      from (
        select i.first_day as day, count(*) as size,
          case when i.first_day + 1 < v_today then count(*) filter (where exists (select 1 from private.metrics_active a where a.day = i.first_day + 1 and a.install_id = i.install_id)) end as d1,
          case when i.first_day + 7 < v_today then count(*) filter (where exists (select 1 from private.metrics_active a where a.day = i.first_day + 7 and a.install_id = i.install_id)) end as d7,
          case when i.first_day + 30 < v_today then count(*) filter (where exists (select 1 from private.metrics_active a where a.day = i.first_day + 30 and a.install_id = i.install_id)) end as d30
        from private.metrics_installs i
        where i.first_day between v_ret_from and v_today
        group by i.first_day
      ) c
    ),
    'features', (
      select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'events', m.events, 'users', coalesce(n.users, 0), 'installs', coalesce(n.installs, 0), 'days', m.days)
                                order by m.events desc, m.name), '[]'::jsonb)
      from md_names m left join ev_names n on n.name = m.name
    ),
    'breakdown', (
      select coalesce(jsonb_agg(x.j order by x.events desc, x.name, x.k), '[]'::jsonb) from (
        select m.name, m.k, sum(coalesce(d.events, 0)) as events,
               jsonb_build_object('name', m.name, 'key', m.k, 'events', sum(coalesce(d.events, 0)), 'users', coalesce(max(n.users), 0), 'installs', coalesce(max(n.installs), 0),
                                  'days', jsonb_agg(coalesce(d.events, 0) order by dd.day)) as j
        from (select distinct name, props_key as k from private.metrics_daily where day between v_from and v_today and props_key <> '') m
        cross join days dd
        left join private.metrics_daily d on d.day = dd.day and d.name = m.name and d.props_key = m.k
        left join ev_keys n on n.name = m.name and n.k = m.k
        group by m.name, m.k
        order by sum(coalesce(d.events, 0)) desc, m.name, m.k
        limit 400
      ) x
    ),
    'errors', (
      select coalesce(jsonb_agg(jsonb_build_object('kind', t.kind, 'where', t.wh, 'events', t.events, 'installs', t.installs, 'last_day', t.last_day, 'versions', t.versions)
                                order by t.events desc, t.kind, t.wh), '[]'::jsonb)
      from (
        select e.props ->> 'kind' as kind, e.props ->> 'where' as wh, sum(e.n)::bigint as events, count(distinct e.install_id) as installs, max(e.day) as last_day,
               coalesce(to_jsonb(array_agg(distinct e.app_version) filter (where e.app_version is not null)), '[]'::jsonb) as versions
        from public.app_events e
        where e.name = 'client_error' and e.day between v_from and v_today
        group by 1, 2
        order by sum(e.n) desc
        limit 50
      ) t
    ),
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('value', t.v, 'installs', t.installs, 'events', t.events) order by t.installs desc, t.v desc), '[]'::jsonb)
                 from (select app_version as v, count(*) as installs, sum(events)::bigint as events from act where app_version is not null group by 1 order by 2 desc, 1 desc limit 15) t),
    'platforms', (select coalesce(jsonb_agg(jsonb_build_object('value', t.v, 'installs', t.installs, 'events', t.events) order by t.installs desc, t.v), '[]'::jsonb)
                  from (select platform as v, count(*) as installs, sum(events)::bigint as events from act where platform is not null group by 1 order by 2 desc, 1 limit 15) t),
    'langs', (select coalesce(jsonb_agg(jsonb_build_object('value', t.v, 'installs', t.installs, 'events', t.events) order by t.installs desc, t.v), '[]'::jsonb)
              from (select lang as v, count(*) as installs, sum(events)::bigint as events from act where lang is not null group by 1 order by 2 desc, 1 limit 15) t),
    'timezones', (select coalesce(jsonb_agg(jsonb_build_object('value', t.v, 'installs', t.installs, 'events', t.events) order by t.installs desc, t.v), '[]'::jsonb)
                  from (select tz as v, count(*) as installs, sum(events)::bigint as events from act where tz is not null group by 1 order by 2 desc, 1 limit 15) t)
  ) into v_out;
  return v_out;
end;
$$;

-- The per-day rows behind the dashboard, for the CSV export / a closer look: one row per (day, event, value). At most 400 days and 20 000 rows.
create or replace function public.admin_metrics_events(p_from date, p_to date, p_name text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_to date;
  v_from date;
begin
  if not private.is_admin_uid((select auth.uid())) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  perform private.metrics_refresh();
  v_to := least(coalesce(p_to, v_today), v_today);
  v_from := greatest(coalesce(p_from, v_to - 29), v_to - 399);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('day', t.day, 'name', t.name, 'key', t.props_key, 'events', t.events, 'installs', t.installs, 'users', t.users)
                              order by t.day desc, t.events desc, t.name, t.props_key), '[]'::jsonb)
    from (
      select * from private.metrics_daily
      where day between v_from and v_to and (p_name is null or name = p_name)
      order by day desc, events desc, name, props_key
      limit 20000
    ) t
  );
end;
$$;

-- ── who may call what ────────────────────────────────────────────────────────

revoke all on function public.track_events(jsonb) from public, anon, authenticated;
grant execute on function public.track_events(jsonb) to anon, authenticated;

revoke all on function public.is_admin(), public.admin_metrics_overview(integer), public.admin_metrics_events(date, date, text) from public, anon, authenticated;
grant execute on function public.is_admin(), public.admin_metrics_overview(integer), public.admin_metrics_events(date, date, text) to authenticated;

revoke all on function
  private.metrics_limit(text), private.metrics_catalog(), private.metrics_props_ok(jsonb, text[]), private.metrics_event_ok(text, jsonb),
  private.metrics_props_key(jsonb), private.metrics_bucket(text), private.metrics_left(text, bigint, integer), private.metrics_add(text, bigint, integer),
  private.metrics_quota(uuid, uuid, integer, boolean), private.sweep_metrics(integer), private.metrics_maybe_sweep(), private.rollup_metrics(date),
  private.rollup_catch_up(integer), private.metrics_refresh(), private.metrics_rollup_job(), private.metrics_sweep_job(), private.metrics_forget_user(),
  private.is_admin_uid(uuid)
  from public, anon, authenticated;

-- ── the schedule (only where pg_cron is installed) ───────────────────────────

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- one job per name: replace it rather than add a second
    perform cron.unschedule(jobid) from cron.job where jobname in ('pact-metrics-rollup', 'pact-metrics-sweep');
    perform cron.schedule('pact-metrics-rollup', '*/15 * * * *', 'select private.metrics_rollup_job()');
    perform cron.schedule('pact-metrics-sweep', '23 3 * * *', 'select private.metrics_sweep_job()');
  end if;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 6 / 11 — 20261122100000_identity_hardening.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: identity hardening — two holes in the identity migration (20261119000000), closed in a migration of their own because that
-- one is already applied to the hosted project.
--
--   * The username lock could be undone: the guard only refused a new username while `onboarded` was TRUE, and `onboarded` was an
--     ordinary column — so `update profiles set onboarded = false`, then a new username, then `onboarded = true` changed it
--     from the API. Once the welcome form is done, `onboarded` now stays true (a write that says otherwise is ignored).
--   * `created_at` is the account's age (the owner's dashboard counts sign-ups by it) and is the server's alone: a write cannot
--     change it.
--   * A "Pinterest" link could point at `pinterest.<anything>` (`pinterest.evil.example`): the pattern accepted any text after
--     `pinterest.`. It now lists Pinterest's own country domains (src/lib/socialLinks.ts keeps the same list).
--
-- Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql). Needs the identity migration.

create or replace function private.profiles_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    if old.onboarded then
      new.onboarded := true; -- the welcome form is done for good: it can't be reopened to get at the username
      if new.username is distinct from old.username then
        raise exception 'username_locked' using errcode = 'P0001';
      end if;
    end if;
  else
    new.created_at := now();
  end if;
  if not private.valid_links(new.links) then
    raise exception 'invalid_links' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.profiles_guard() from public, anon, authenticated;

create or replace function private.valid_links(l jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  e jsonb;
  k text;
  u text;
  host_re text;
begin
  if l is null or jsonb_typeof(l) <> 'array' or jsonb_array_length(l) > 5 then return false; end if;
  for e in select * from jsonb_array_elements(l) loop
    if jsonb_typeof(e) <> 'object' or (select count(*) from jsonb_object_keys(e)) <> 2 then return false; end if;
    k := e ->> 'kind';
    u := e ->> 'url';
    if k is null or u is null or char_length(u) > 200 or u !~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(:443)?(/[^[:space:]]*)?$' then return false; end if;
    host_re := case k
      when 'instagram' then '(?:[a-z0-9-]+\.)?instagram\.com'
      when 'facebook' then '(?:[a-z0-9-]+\.)?(?:facebook\.com|fb\.com|fb\.me)'
      when 'x' then '(?:[a-z0-9-]+\.)?(?:x\.com|twitter\.com)'
      when 'snapchat' then '(?:[a-z0-9-]+\.)?snapchat\.com'
      when 'pinterest' then '(?:[a-z0-9-]+\.)?(?:pinterest\.(?:com|ca|de|fr|es|it|jp|ru|se|at|ch|cl|dk|ie|nz|ph|pt|co\.uk|co\.kr|com\.au|com\.mx|com\.pe)|pin\.it)'
      when 'linkedin' then '(?:[a-z0-9-]+\.)?linkedin\.com'
      when 'github' then '(?:[a-z0-9-]+\.)?github\.com'
      when 'youtube' then '(?:[a-z0-9-]+\.)?(?:youtube\.com|youtu\.be)'
      when 'tiktok' then '(?:[a-z0-9-]+\.)?tiktok\.com'
      when 'threads' then '(?:[a-z0-9-]+\.)?threads\.(?:net|com)'
      when 'reddit' then '(?:[a-z0-9-]+\.)?reddit\.com'
      when 'twitch' then '(?:[a-z0-9-]+\.)?twitch\.tv'
      when 'discord' then '(?:[a-z0-9-]+\.)?(?:discord\.gg|discord\.com)'
      when 'telegram' then '(?:[a-z0-9-]+\.)?(?:t\.me|telegram\.me)'
      when 'website' then '[^/]+'
      else null
    end;
    if host_re is null or u !~* ('^https://' || host_re || '(?::443)?(?:/|$)') then return false; end if;
  end loop;
  return true;
end;
$$;
revoke all on function private.valid_links(jsonb) from public, anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 7 / 11 — 20261123000000_activity_blocks.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: mute and block for Activity — a way to stop one person's hearts, comments and replies, and to stop seeing them.
--
-- Model (a private list per person: `activity_blocks`, one row per person they muted or blocked)
--   * MUTE is quiet. The muter stops seeing that person's notes, songs and activity: their notes and live song are gone from the
--     muter's feed, profile cards and Now playing, and what they send to the muter (hearts, comments, replies, and the inbox
--     messages that carry them) is stored but not returned by any read the muter makes — it does not appear in their inbox or
--     bell, and does not count in the hearts / comments numbers they see. The muted person is NOT told, sees nothing change and
--     can keep writing. Unmuting brings everything back.
--   * BLOCK is firm. Everything a mute does, in both directions: the blocked person can no longer see the blocker's notes, live
--     song or activity either, and the database refuses what they send toward the blocker — a heart, a comment, a reply — with
--     the same plain "not allowed" every other refusal gives (nothing says WHY, or that a block exists). The blocker cannot write
--     to the blocked person either. Blocking also removes the interactions between the two on each other's notes and songs (their
--     comments and hearts on yours, yours on theirs) — otherwise everyone else would keep seeing a harasser's comment on your note
--     while you, who can't see it any more, couldn't remove it. Unblocking restores what each can see; those removed comments and
--     hearts do not come back. The inbox messages are kept (hidden) and return with the person.
--   * Who can read or change a row: only the person who made it (`blocker_id`). The other person has no way to learn of it.
--     Rows are written ONLY by `set_relationship()` / `clear_relationship()` (the table grants SELECT and nothing else), which
--     rate-limit (120 changes an hour), refuse yourself, refuse an unknown person and cap the list at 500 people.
--   * Scope: the Activity features — `status_notes`, the live song as seen through Activity and Now playing, `activity_likes`,
--     `activity_comments`, `activity_messages`, the `activity_feed` / `activity_engagement` functions and the Realtime stream of
--     those tables. Communities (messages, members, profiles of people who share a community) and the simulated Direct messages
--     are NOT covered: a blocked person who shares a community with you still sees your profile there and your messages there.
--
-- How it is enforced: every rule about who may see what in Activity already goes through three helpers (`act_can_see`,
-- `act_can_message`, `np_can_see`) and the read policies. This migration adds ONE helper, `private.act_hidden(other)` — "is there a
-- mute or block between me and them (a mute counts only when I made it; a block counts either way)" — and uses it in those
-- helpers and policies, so the notes, the songs, the feed, the counts, the inbox and the write checks all follow from it.
--
-- Realtime: `status_notes`, `activity_messages` and `activity_likes` stay in the publication; `now_playing` too. postgres_changes
-- applies each subscriber's SELECT policy to every INSERT / UPDATE, and the policies below now include the hidden check, so a row
-- about a muted or blocked person is not delivered to the one who muted / blocked (a heart or a reply sent to a muter never
-- reaches them; a note of a blocker never reaches the blocked person). It evaluates at delivery time, so a block takes effect on
-- the next event. DELETE events are the one thing Realtime does not filter: they carry only the primary key (an opaque id), which
-- says nothing about who or what. The client does not rely on any of this alone: it drops anything about a hidden person again.
-- `activity_blocks` itself is not published (nobody needs to be told about someone else's list; it is read when the app starts).
--
-- Security notes
--   * RLS is on; `anon` has nothing; no function here is executable by `anon`. The functions pin `search_path`. The table grants
--     SELECT to a signed-in person (their own rows, by policy) and nothing else — no INSERT / UPDATE / DELETE privilege on any
--     column — and the policy for the other operations is own-rows-only as a second lock. Timestamps are the server's.
--   * `label` is the name the person saw when they muted / blocked (so the list in Settings can show who it was, also for people
--     whose profile they can't read). It is plain text the person wrote about their own list, ≤ 60 characters, cleaned like all
--     other text, and only they can read it.
--   * Deleting an account deletes its rows, in both columns (foreign keys with ON DELETE CASCADE): what a person muted, and every
--     row where someone muted or blocked them.
--   * Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql). Needs the Now playing and Activity
--     migrations (it replaces `private.act_can_see`, `act_can_message`, `act_engagement` and `np_can_see`, and four policies).

grant usage on schema private to authenticated;

-- ── the list ─────────────────────────────────────────────────────────────────

create table if not exists public.activity_blocks (
  blocker_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  label text not null default '',
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint activity_blocks_kind check (kind in ('block', 'mute')),
  constraint activity_blocks_no_self check (blocker_id <> blocked_id),
  constraint activity_blocks_label check (char_length(label) <= 60 and private.np_text_ok(label))
);
-- (the primary key answers "did I ... them" and "did THEY ... me" alike; this one is for deleting an account — the cascade finds rows by `blocked_id`)
create index if not exists activity_blocks_blocked_idx on public.activity_blocks (blocked_id);

alter table public.activity_blocks enable row level security;

-- Is there a mute or block between the signed-in person and `p_other` that hides them from each other? Mine always counts; theirs
-- counts only when it is a block (a mute is private: the muted person sees everything as before). Never true for yourself.
create or replace function private.act_hidden(p_other uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_other is not null and exists (
    select 1 from public.activity_blocks b
    where (b.blocker_id = (select auth.uid()) and b.blocked_id = p_other)
       or (b.blocker_id = p_other and b.blocked_id = (select auth.uid()) and b.kind = 'block')
  )
$$;
revoke all on function private.act_hidden(uuid) from public, anon;
grant execute on function private.act_hidden(uuid) to authenticated;

-- ── guard: the server's clock, the cap, nothing re-pointed ───────────────────

create or replace function private.activity_blocks_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if (new.blocker_id, new.blocked_id) is distinct from (old.blocker_id, old.blocked_id) then
      raise exception 'immutable_column' using errcode = 'P0001';
    end if;
    new.created_at := old.created_at;
    return new;
  end if;

  new.created_at := now();
  -- at most 500 people per person (changing the kind of someone already on the list is not "one more")
  if new.blocker_id is not null and new.blocked_id is not null
     and not exists (select 1 from public.activity_blocks b where b.blocker_id = new.blocker_id and b.blocked_id = new.blocked_id)
     and (select count(*) from public.activity_blocks b where b.blocker_id = new.blocker_id) >= 500 then
    raise exception 'too_many' using errcode = 'P0001', hint = 'The list is full.';
  end if;
  return new;
end;
$$;
revoke all on function private.activity_blocks_guard() from public, anon, authenticated;
drop trigger if exists activity_blocks_guard_trg on public.activity_blocks;
create trigger activity_blocks_guard_trg before insert or update on public.activity_blocks for each row execute function private.activity_blocks_guard();

-- ── the one place rows are written ───────────────────────────────────────────

-- Mute or block `p_user` (or change which). `p_label` = the name the caller saw, for their own list. Returns the kind that is now in force.
create or replace function public.set_relationship(p_user uuid, p_kind text, p_label text default '') returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  v_label text;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('block', 'mute') then raise exception 'invalid_kind' using errcode = '22023'; end if;
  if p_user is null or p_user = me or not exists (select 1 from public.profiles pr where pr.id = p_user) then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  perform private.act_rate(me, 'relationship', 120, interval '1 hour');

  -- a name that can't be stored is left out rather than turning "block" into an error
  v_label := left(btrim(coalesce(p_label, '')), 60);
  if not private.np_text_ok(v_label) then v_label := ''; end if;

  insert into public.activity_blocks as b (blocker_id, blocked_id, kind, label) values (me, p_user, p_kind, v_label)
  on conflict (blocker_id, blocked_id) do update
    set kind = excluded.kind, label = case when excluded.label <> '' then excluded.label else b.label end;

  -- A block cuts the ties on notes and songs, both ways (see the top): comments and hearts of either on the other's.
  if p_kind = 'block' then
    delete from public.activity_comments c where (c.owner_id = me and c.author_id = p_user) or (c.owner_id = p_user and c.author_id = me);
    delete from public.activity_likes l where (l.owner_id = me and l.actor_id = p_user) or (l.owner_id = p_user and l.actor_id = me);
  end if;
  return p_kind;
end;
$$;

-- Take `p_user` off the list. Nothing happens (and nothing is said) when they weren't on it.
create or replace function public.clear_relationship(p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_user is null then return; end if;
  perform private.act_rate(me, 'relationship', 120, interval '1 hour');
  delete from public.activity_blocks b where b.blocker_id = me and b.blocked_id = p_user;
end;
$$;

revoke all on function public.set_relationship(uuid, text, text), public.clear_relationship(uuid) from public, anon;
grant execute on function public.set_relationship(uuid, text, text), public.clear_relationship(uuid) to authenticated;

-- ── policies and privileges on the list itself ───────────────────────────────

drop policy if exists "activity_blocks: own rows" on public.activity_blocks;
create policy "activity_blocks: own rows" on public.activity_blocks for all to authenticated
  using ((select auth.uid()) = blocker_id) with check ((select auth.uid()) = blocker_id);

-- SELECT only: nothing writes this table except the two functions above.
revoke all on table public.activity_blocks from anon, authenticated;
grant select on table public.activity_blocks to authenticated;

-- ── seeing: the three helpers every Activity rule goes through ───────────────

-- May the signed-in person see `p_owner`'s notes ('note') or live song ('listening')? You can always see your own — and never someone
-- you muted or blocked, or who blocked you. (This is what also refuses a blocked person's heart, comment and the "who may I reply to".)
create or replace function private.act_can_see(p_owner uuid, p_kind text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.profiles p
    cross join lateral (select case p_kind when 'note' then p.notes_visibility when 'listening' then p.now_playing_visibility else 'off' end as v) s
    where p.id = p_owner
      and (
        p_owner = (select auth.uid())
        or ((s.v = 'everyone' or (s.v = 'communities' and private.shares_community(p_owner))) and not private.act_hidden(p_owner))
      )
  )
$$;

-- Private replies: to someone else whose live note or song you can see, or who already wrote to you — and not across a mute or block.
create or replace function private.act_can_message(p_to uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_to is distinct from (select auth.uid())
    and not private.act_hidden(p_to)
    and (
      exists (select 1 from public.status_notes n where n.user_id = p_to and n.expires_at > now() and private.act_can_see(p_to, 'note'))
      or (
        private.act_can_see(p_to, 'listening')
        and exists (select 1 from public.now_playing np where np.user_id = p_to and np.updated_at > now() - interval '2 minutes')
      )
      or exists (select 1 from public.activity_messages m where m.sender_id = p_to and m.recipient_id = (select auth.uid()))
    )
$$;

-- Counts and "did I like it" for ONE subject, as the caller sees them: hearts and comments of people the caller muted or blocked (or
-- who blocked them) are not counted. Still nothing at all (no row) unless the caller may see the subject, and nobody is ever named.
create or replace function private.act_engagement(p_owner uuid, p_kind text, p_key text)
returns table (likes integer, comments integer, liked_by_me boolean)
language sql stable security definer set search_path = ''
as $$
  select
    (select count(*)::integer from public.activity_likes l
      where l.owner_id = p_owner and l.kind = p_kind and l.subject_key = p_key and not private.act_hidden(l.actor_id)),
    (select count(*)::integer from public.activity_comments c
      where p_kind = 'note' and c.owner_id = p_owner and c.subject_key = p_key and not private.act_hidden(c.author_id)),
    exists (select 1 from public.activity_likes l where l.owner_id = p_owner and l.kind = p_kind and l.subject_key = p_key and l.actor_id = (select auth.uid()))
  where private.act_subject_visible(p_owner, p_kind, p_key)
$$;

-- Now playing's rule (the live "listening now" row of a person who lets you see it) — likewise never across a mute or block.
create or replace function private.np_can_see(owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = owner
      and (p.now_playing_visibility = 'everyone' or (p.now_playing_visibility = 'communities' and private.shares_community(owner)))
  ) and not private.act_hidden(owner)
$$;

revoke all on function private.act_can_see(uuid, text), private.act_can_message(uuid), private.act_engagement(uuid, text, text), private.np_can_see(uuid) from public, anon;
grant execute on function private.act_can_see(uuid, text), private.act_can_message(uuid), private.act_engagement(uuid, text, text), private.np_can_see(uuid) to authenticated;

-- ── reading: what each read policy now leaves out ────────────────────────────
-- (status_notes and now_playing need no new policy: they already ask `act_can_see` / `np_can_see`.)

-- Hearts: the owner no longer reads those of someone they muted or blocked (the giver always reads their own).
drop policy if exists "activity_likes: read mine and on mine" on public.activity_likes;
create policy "activity_likes: read mine and on mine" on public.activity_likes for select to authenticated
  using ((select auth.uid()) = actor_id or ((select auth.uid()) = owner_id and not private.act_hidden(actor_id)));

-- Comments: not those of a hidden author, and not under the note of a hidden owner.
drop policy if exists "activity_comments: read" on public.activity_comments;
create policy "activity_comments: read" on public.activity_comments for select to authenticated
  using (
    private.act_note_alive(owner_id, subject_key)
    and not private.act_hidden(author_id)
    and not private.act_hidden(owner_id)
    and ((select auth.uid()) = author_id or (select auth.uid()) = owner_id or private.act_can_see(owner_id, 'note'))
  );

-- The inbox: nothing of a conversation with someone hidden — what they sent, and what I sent them.
drop policy if exists "activity_messages: read mine" on public.activity_messages;
create policy "activity_messages: read mine" on public.activity_messages for select to authenticated
  using (
    ((select auth.uid()) = sender_id and not private.act_hidden(recipient_id))
    or ((select auth.uid()) = recipient_id and not private.act_hidden(sender_id))
  );

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 8 / 11 — 20261124000000_trust_safety.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: trust & safety — deleting your own account, reporting content, an admin's report queue, and server-side feature switches.
--
-- What is in here
--   1. `my_storage_paths()` and `delete_my_account(p_confirm)` — a person can erase everything that is theirs, from the app.
--   2. `content_reports`, `report_content()`, `admin_reports()`, `admin_resolve_report()` — "report this" on messages, notes, comments,
--      replies, profiles and communities, and the owner's queue of what was reported.
--   3. `feature_flags` table, `feature_flags()` and `admin_set_flag()` — the owner can switch a feature off for everyone without
--      shipping an update (the client reads `feature_flags()` once at start-up; a missing row means "on").
--
-- ── Deleting an account ──────────────────────────────────────────────────────────────────────────────────────────────────────────
-- `delete_my_account(p_confirm)` runs for the signed-in person only (it takes no user id: it is `auth.uid()` or nobody; `anon` cannot
-- execute it at all). `p_confirm` must be their @username (case-insensitive, a leading @ is ignored) — otherwise `confirm_mismatch`.
--
--   * What goes: the profile (and its private part: email, contact), notebooks and notes, community memberships, reactions, read
--     markers, the Now playing row, the note, hearts, comments, inbox messages (sent AND received), mutes and blocks (both ways),
--     activity limits, invites they made, admin role, the reports THEY filed, and their analytics (the account link: app_events rows
--     keyed to the account are deleted and the account is cut off the pseudonymous install rows by `metrics_forget_user`, which
--     fires on the auth.users delete; the install rows themselves stay). All of that is a foreign key `ON DELETE CASCADE` on
--     auth.users — the existing hardening test proves that no column of any table still holds the id afterwards — so the function's
--     last step is the delete of the auth.users row; what it does BEFORE is what a cascade cannot decide:
--   * Communities they are the ADMIN of. If anyone else is still a member the account cannot go yet: the function raises
--     `must_transfer` with a JSON list `[{"id": …, "name": …}, …]` in the error DETAIL (use `transfer_admin()` for each, then try
--     again). A community where they are the only member is deleted with them (its channels, messages, invites and bans too).
--     Communities they once created but handed over (`created_by` is the creator, which cascades) are re-pointed to the admin first,
--     so nothing other people use is taken away.
--   * Their community MESSAGES (decision): they are THEIR data, so they are erased — but not removed, because other people's
--     replies point at them (`reply_to` is a foreign key) and a conversation must keep reading. A message is tombstoned the way a
--     message the author deletes already is: `deleted_at` set, body and attachments blanked, any archived moderation original
--     dropped; its replies keep rendering as replies to "a deleted message". The only difference from a normal delete is that the
--     author is gone too, so `messages.author_id` becomes NULL (the foreign key is now ON DELETE SET NULL, and `author_id` is
--     nullable). A BEFORE UPDATE trigger turns "author became NULL" into the tombstone, so it holds on EVERY path that deletes an
--     auth.users row (this function, the dashboard, the API) — never a live message without an author.
--   * Reports about them: kept as the stored snapshot only (see the reports section): `target_owner_id` is nulled by its foreign key
--     (ON DELETE SET NULL) and, for a report against the profile itself, the `target` (their user id) is replaced too.
--   * A timeout they are serving does not block leaving: it is cleared first (the leave guard would otherwise refuse the cascade,
--     because inside this function the caller IS the member being removed).
--   * Rate limit: 3 per day through the same limiter as everything else. NOTE the limiter counts a call only if the transaction
--     commits, and every refusal rolls back — so in practice it can only ever count an attempt that went through, which deletes the
--     person. It is a backstop (and the mechanism is tested), not protection against someone guessing the confirmation: the
--     confirmation is the person's own username, so there is nothing to guess.
--   * Calling it twice: the first call deletes the user; the second finds no profile and fails `not_signed_in` (the JWT may still
--     verify for a while after its user is gone — the access token lives up to an hour — but no database row stands behind it).
--
--   FILES in Storage cannot be removed reliably from SQL (deleting rows in storage.objects leaves the blobs behind, and the
--   Storage API is what removes both). So the CLIENT removes them first: `my_storage_paths()` lists the caller's own files — profile
--   pictures (bucket `avatars`) and community attachments (bucket `community-media`) — and the app removes them through the Storage
--   API under the person's own session (the existing storage policies let an uploader remove their own files), THEN calls
--   `delete_my_account`. If files remain anyway (the browser was closed, the call failed, an old client): the function does not
--   fail on them. It (a) tombstones the messages that referenced them, so no one can open an attachment any more, (b) detaches
--   the Storage rows from the account (best effort — if the project's Storage version has a foreign key from storage.objects to
--   auth.users this is what lets the delete through) and (c) queues the leftover paths in `private.storage_orphans`, which only the
--   owner can read, so a service-role script can remove them later. Avatars are in a PUBLIC bucket: an orphaned avatar stays
--   reachable by its (unguessable) address until that script runs.
--
-- ── Reports ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- `content_reports`: RLS on, NO policy, no table privilege for anyone — only the functions below read or write it. `report_content`:
--   * signed-in only; the reporter must be able to SEE the thing (a member of the message's / community's community, the recipient of
--     the inbox message, someone who may see the note — comments follow their note — someone who shares a community with the
--     profile owner). Anything else, including an id that does not exist, is the same plain `not_allowed`, so nothing says whether
--     it exists. Muting or blocking someone does NOT stop you reporting them (you may well have blocked them because of it); being
--     blocked BY them does (you can no longer see what they write, and that is the rule for everything in Activity).
--   * not against yourself; one OPEN report per person per thing (a second one is quietly ignored: same answer, nothing stored, still
--     counted by the limiter); at most 20 a day; `reason` from a fixed list; `details` ≤ 500 characters and `snapshot` ≤ 1000
--     characters (the text or name as it was when reported — what the owner reads even after the thing is edited or deleted),
--     both with the same invisible / control / bidi-character rule as all other user text. Errors for bad input: `invalid_kind`,
--     `invalid_reason`, `invalid_details`.
--   * `admin_reports` / `admin_resolve_report`: the owner only (`is_admin()`; everyone else `not_admin`). Resolving is once: a
--     report that is no longer open is `already_resolved`.
--   * Retention: resolved reports are swept 180 days after they were resolved; open reports are never deleted automatically. The
--     sweep is `private.sweep_stale()` (the efficiency migration's job, extended here); the pg_cron schedule is (re)created below
--     only where the extension exists.
--
-- ── Feature flags ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- `feature_flags` (RLS on, no policy, no privilege): one row per switch that has ever been changed. `feature_flags()` returns an
-- object for the known keys only — party, nowPlaying, activity, communities, gifs, discover, signUps — `true` unless a row says
-- otherwise; it is callable by `anon` too (the sign-up page needs `signUps` before anyone is signed in) and returns nothing else.
-- `admin_set_flag(key, enabled)` is admin-only and refuses a key that is not on the list. Nothing is seeded. These are switches
-- for the CLIENT's UI: turning one off does not by itself close the matching database rules.
--
-- Security notes
--   * Every function is SECURITY DEFINER with `search_path = ''`; execute is revoked from public / anon / authenticated and granted
--     back only to who needs it (`feature_flags()` also to anon). The helpers live in `private` and are not executable by anyone.
--   * This migration never drops or alters anything of `auth.*` / `storage.*` (it only reads storage.objects and updates the owner
--     column's DATA, best effort) — it also creates no trigger on auth.users; the one that exists (`metrics_forget_user_trg`) is reused.
--   * Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql). Needs every earlier migration.

-- ── messages: an author that can be gone ─────────────────────────────────────────────────────────────────────────────────────────

alter table public.messages alter column author_id drop not null;

-- ON DELETE CASCADE → ON DELETE SET NULL (once). Found by what it is — the foreign key on author_id towards auth.users — not by name.
do $$
declare
  v_name text;
begin
  select k.conname into v_name
  from pg_constraint k
  where k.conrelid = 'public.messages'::regclass and k.contype = 'f' and k.confrelid = 'auth.users'::regclass
    and k.conkey = array[(select a.attnum from pg_attribute a where a.attrelid = 'public.messages'::regclass and a.attname = 'author_id')]
    and k.confdeltype <> 'n';
  if v_name is not null then
    execute format('alter table public.messages drop constraint %I', v_name);
    -- (a table of OURS gaining a reference to auth.users — nothing of auth's is altered)
    alter table public.messages add constraint messages_author_id_fkey foreign key (author_id)
      references auth.users (id) on delete set null;
  end if;
end;
$$;

-- When the author goes, the message is tombstoned (as when an author deletes their own): no text, no attachments, no archived original.
-- Named so that it fires AFTER `messages_guard_trg` (triggers of one kind run in name order): the guard has already left the moderation
-- columns alone, this only blanks the content.
create or replace function private.messages_orphaned() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.author_id is not null and new.author_id is null then
    delete from public.message_originals where message_id = old.id;
    new.body := '';
    new.attachments := '[]'::jsonb;
    new.deleted_at := coalesce(old.deleted_at, now());
  end if;
  return new;
end;
$$;
revoke all on function private.messages_orphaned() from public, anon, authenticated;
drop trigger if exists messages_orphaned_trg on public.messages;
create trigger messages_orphaned_trg before update of author_id on public.messages for each row execute function private.messages_orphaned();

-- ── files: what a person uploaded ────────────────────────────────────────────────────────────────────────────────────────────────

-- Files of `p_uid` that are in Storage right now: avatars/<uid>/<file> and community-media/<community>/<uid>/<file>.
create or replace function private.storage_files_of(p_uid uuid) returns table (bucket text, name text)
language sql stable security definer set search_path = ''
as $$
  select o.bucket_id, o.name from storage.objects o
  where p_uid is not null and (
    (o.bucket_id = 'avatars' and array_length(storage.foldername(o.name), 1) = 1 and (storage.foldername(o.name))[1] = p_uid::text)
    or (o.bucket_id = 'community-media' and array_length(storage.foldername(o.name), 1) = 2 and (storage.foldername(o.name))[2] = p_uid::text)
  )
$$;
revoke all on function private.storage_files_of(uuid) from public, anon, authenticated;

-- Paths that could not be removed before the account went (see the top); only the owner reads this table, from the SQL editor or a script.
create table if not exists private.storage_orphans (
  bucket text not null,
  name text not null,
  queued_at timestamptz not null default now(),
  primary key (bucket, name)
);
alter table private.storage_orphans enable row level security; -- (no policy on purpose: even a stray GRANT later shows nothing)
revoke all on table private.storage_orphans from public, anon, authenticated;

-- The caller's own files, for the app to remove before it deletes the account. At most 100 avatars and 5000 attachments per call
-- (call again after removing; a person has a handful of avatars and at most 300 files per community).
create or replace function public.my_storage_paths() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  return jsonb_build_object(
    'avatars', coalesce((select jsonb_agg(f.name order by f.name) from (select s.name from private.storage_files_of(me) s where s.bucket = 'avatars' order by s.name limit 100) f), '[]'::jsonb),
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', f.bucket, 'path', f.name) order by f.name)
      from (select s.bucket, s.name from private.storage_files_of(me) s where s.bucket = 'community-media' order by s.name limit 5000) f
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.my_storage_paths() from public, anon, authenticated;
grant execute on function public.my_storage_paths() to authenticated;

-- ── reports ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  target text not null,                                                     -- the id of the thing (a user id for a profile), as text
  target_owner_id uuid references auth.users (id) on delete set null,       -- whose it is; nulled when their account is deleted
  reason text not null,
  details text not null default '',
  snapshot text not null default '',                                        -- the text / name as it was when reported
  status text not null default 'open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  constraint content_reports_kind check (kind in ('message', 'note', 'comment', 'activity_message', 'profile', 'community')),
  constraint content_reports_target check (char_length(target) between 1 and 100),
  constraint content_reports_reason check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'illegal', 'self_harm', 'other')),
  constraint content_reports_details check (char_length(details) <= 500 and private.np_text_ok(details)),
  constraint content_reports_snapshot check (char_length(snapshot) <= 1000),
  constraint content_reports_status check (status in ('open', 'dismissed', 'actioned')),
  constraint content_reports_resolved check ((status = 'open') = (resolved_at is null))
);
-- one OPEN report per person per thing
create unique index if not exists content_reports_open_once on public.content_reports (reporter_id, kind, target) where status = 'open';
-- the admin's list (status filter, newest first)
create index if not exists content_reports_status_idx on public.content_reports (status, created_at desc);
-- the foreign keys (an account's deletion finds its rows by these) and the sweep
create index if not exists content_reports_target_owner_idx on public.content_reports (target_owner_id);
create index if not exists content_reports_resolved_by_idx on public.content_reports (resolved_by);
create index if not exists content_reports_resolved_at_idx on public.content_reports (resolved_at) where status <> 'open';

alter table public.content_reports enable row level security;
-- No policy and no privilege: nobody reads or writes this table directly; the SECURITY DEFINER functions below do (the owner's SQL editor too).
revoke all on table public.content_reports from public, anon, authenticated;

-- A report against a profile names the person by id in `target`; when that account is deleted the id must not stay behind.
-- (A random replacement keeps the one-open-report-per-person index from colliding.)
create or replace function private.reports_forget_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.content_reports r set target = 'deleted:' || gen_random_uuid()::text where r.kind = 'profile' and r.target = old.id::text;
  return old;
end;
$$;
revoke all on function private.reports_forget_profile() from public, anon, authenticated;
drop trigger if exists reports_forget_profile_trg on public.profiles;
create trigger reports_forget_profile_trg after delete on public.profiles for each row execute function private.reports_forget_profile();

-- Has `p_other` blocked the caller? (Not a mute: a mute is private. Not the caller's own mute or block: those never stop a report.)
create or replace function private.rpt_blocked_by(p_other uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_other is not null and exists (
    select 1 from public.activity_blocks b where b.blocker_id = p_other and b.blocked_id = (select auth.uid()) and b.kind = 'block'
  )
$$;

-- May the caller see `p_owner`'s note? The Activity rule (their setting; communities need a shared community) WITHOUT the caller's own
-- mute / block — but not when that person blocked the caller.
create or replace function private.rpt_can_see_note(p_owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.profiles p
    where p.id = p_owner
      and (
        p_owner = (select auth.uid())
        or ((p.notes_visibility = 'everyone' or (p.notes_visibility = 'communities' and private.shares_community(p_owner))) and not private.rpt_blocked_by(p_owner))
      )
  )
$$;
revoke all on function private.rpt_blocked_by(uuid), private.rpt_can_see_note(uuid) from public, anon, authenticated;

create or replace function public.report_content(p_kind text, p_target text, p_reason text, p_details text default '') returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  v_id uuid;
  v_owner uuid;
  v_snap text;
  v_details text;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;

  -- what the caller typed (says nothing about what exists)
  if p_kind is null or p_kind not in ('message', 'note', 'comment', 'activity_message', 'profile', 'community') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'illegal', 'self_harm', 'other') then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  v_details := btrim(coalesce(p_details, ''));
  if char_length(v_details) > 500 or not private.np_text_ok(v_details) then
    raise exception 'invalid_details' using errcode = '22023';
  end if;
  -- every reportable thing is identified by a uuid; anything else is as unknown as a uuid nobody has
  if p_target is null or btrim(p_target) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  v_id := btrim(p_target)::uuid;

  -- the caller must be able to see it (blocks they made themselves don't count — see the top)
  if p_kind = 'message' then
    select m.author_id, coalesce(nullif(m.body, ''), '[attachment]') into v_owner, v_snap
    from public.messages m
    where m.id = v_id and m.author_id is not null and m.deleted_at is null and m.hidden_at is null and private.is_member(m.community_id);
  elsif p_kind = 'note' then
    select n.user_id, concat_ws(' — ', nullif(n.body, ''), n.track_title) into v_owner, v_snap
    from public.status_notes n
    where n.id = v_id and n.expires_at > now() and private.rpt_can_see_note(n.user_id);
  elsif p_kind = 'comment' then
    select c.author_id, c.body into v_owner, v_snap
    from public.activity_comments c
    where c.id = v_id
      and private.act_note_alive(c.owner_id, c.subject_key)
      and (c.owner_id = me or c.author_id = me or private.rpt_can_see_note(c.owner_id))
      and not private.rpt_blocked_by(c.author_id) and not private.rpt_blocked_by(c.owner_id);
  elsif p_kind = 'activity_message' then
    select a.sender_id, coalesce(nullif(a.body, ''), '[' || a.kind || ']') into v_owner, v_snap
    from public.activity_messages a
    where a.id = v_id and a.recipient_id = me and not private.rpt_blocked_by(a.sender_id);
  elsif p_kind = 'profile' then
    select p.id, concat_ws(' — ', '@' || p.username, nullif(p.display_name, ''), nullif(p.bio, '')) into v_owner, v_snap
    from public.profiles p
    where p.id = v_id and (private.shares_community(p.id) or private.moderates_ban_of(p.id));
  else -- community
    select coalesce((select m.user_id from public.community_members m where m.community_id = c.id and m.role = 'admin'), c.created_by),
           concat_ws(' — ', c.name, nullif(c.description, ''))
      into v_owner, v_snap
    from public.communities c
    where c.id = v_id and private.is_member(c.id);
  end if;
  if not found or v_owner is null or v_owner = me then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- at most 20 a day (a repeat of an open report counts too: nothing is gained by hammering it)
  perform private.act_rate(me, 'report', 20, interval '1 day');

  insert into public.content_reports (reporter_id, kind, target, target_owner_id, reason, details, snapshot)
  values (me, p_kind, v_id::text, v_owner, p_reason, v_details, left(coalesce(v_snap, ''), 1000))
  on conflict (reporter_id, kind, target) where status = 'open' do nothing;
end;
$$;
revoke all on function public.report_content(text, text, text, text) from public, anon, authenticated;
grant execute on function public.report_content(text, text, text, text) to authenticated;

-- The owner's queue: newest first, `p_status` open | dismissed | actioned | all (null = open), at most `p_limit` (clamped 1–200).
create or replace function public.admin_reports(p_status text default 'open', p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_status text := coalesce(p_status, 'open');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not private.is_admin_uid((select auth.uid())) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if v_status not in ('open', 'dismissed', 'actioned', 'all') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id desc)
    from (
      select c.id, c.kind, c.target, c.reason, c.details, c.snapshot, c.reporter_id, c.target_owner_id, c.status, c.created_at, c.resolved_at, c.resolved_by
      from public.content_reports c
      where v_status = 'all' or c.status = v_status
      order by c.created_at desc, c.id desc
      limit v_limit
    ) r
  ), '[]'::jsonb);
end;
$$;

-- Close a report: 'dismiss' (nothing to do) or 'actioned' (something was done). Only an open report can be closed, once.
create or replace function public.admin_resolve_report(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  v_status text;
begin
  if not private.is_admin_uid(me) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('dismiss', 'actioned') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  select c.status into v_status from public.content_reports c where c.id = p_id for update;
  if not found then raise exception 'not_found' using errcode = '22023'; end if;
  if v_status <> 'open' then raise exception 'already_resolved' using errcode = 'P0001'; end if;
  update public.content_reports c
    set status = case p_action when 'dismiss' then 'dismissed' else 'actioned' end, resolved_at = now(), resolved_by = me
    where c.id = p_id;
end;
$$;
revoke all on function public.admin_reports(text, integer), public.admin_resolve_report(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_reports(text, integer), public.admin_resolve_report(uuid, text) to authenticated;

-- ── deleting an account ──────────────────────────────────────────────────────────────────────────────────────────────────────────

create or replace function public.delete_my_account(p_confirm text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  v_username text;
  v_blocking jsonb;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- two calls at once (a double click) take turns; the second then finds nobody
  perform pg_advisory_xact_lock(hashtextextended('pact-delete-account:' || me::text, 0));
  select p.username into v_username from public.profiles p where p.id = me;
  if not found then raise exception 'not_signed_in' using errcode = '42501'; end if;

  perform private.act_rate(me, 'delete_account', 3, interval '1 day');

  if lower(regexp_replace(btrim(coalesce(p_confirm, '')), '^@', '')) is distinct from lower(v_username) then
    raise exception 'confirm_mismatch' using errcode = 'P0001';
  end if;

  -- Communities this person administers: lock them (a joiner's insert waits for us, then finds no community), then refuse while
  -- anyone else is in one.
  perform 1 from public.communities c
    join public.community_members m on m.community_id = c.id and m.user_id = me and m.role = 'admin'
    for update of c;
  select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name, c.id) into v_blocking
  from public.communities c
  join public.community_members m on m.community_id = c.id and m.user_id = me and m.role = 'admin'
  where exists (select 1 from public.community_members o where o.community_id = c.id and o.user_id <> me);
  if v_blocking is not null then
    raise exception 'must_transfer' using errcode = 'P0001', detail = v_blocking::text, hint = 'Hand over the admin role of these communities first.';
  end if;

  -- the ones where they are the only member go with them
  delete from public.communities c
  where c.id in (select m.community_id from public.community_members m where m.user_id = me and m.role = 'admin');

  -- communities they created and handed over stay with the admin (`created_by` cascades)
  update public.communities c set created_by = a.user_id
  from public.community_members a
  where c.created_by = me and a.community_id = c.id and a.role = 'admin' and a.user_id <> me;

  -- a timeout being served must not stop the membership from being removed (the leave guard sees the caller as the one leaving)
  update public.community_members m set timeout_until = null where m.user_id = me and m.timeout_until is not null;

  -- files that are still in Storage: queue them for removal, and let go of the account (best effort; see the top)
  insert into private.storage_orphans (bucket, name) select f.bucket, f.name from private.storage_files_of(me) f on conflict do nothing;
  begin
    update storage.objects o set owner = null where o.owner = me;
  exception when others then
    null;
  end;

  -- everything else is a cascade of this one delete (messages become tombstones, see the top)
  delete from auth.users u where u.id = me;
end;
$$;
revoke all on function public.delete_my_account(text) from public, anon, authenticated;
grant execute on function public.delete_my_account(text) to authenticated;

-- ── feature flags ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.feature_flags (
  key text primary key,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create index if not exists feature_flags_updated_by_idx on public.feature_flags (updated_by);
alter table public.feature_flags enable row level security;
revoke all on table public.feature_flags from public, anon, authenticated; -- no policy either: only the functions below touch it

-- The switches that exist (the client's `FlagKey` list). A row for any other key is never shown.
create or replace function private.flag_keys() returns text[]
language sql immutable set search_path = ''
as $$ select array['party', 'nowPlaying', 'activity', 'communities', 'gifs', 'discover', 'signUps']::text[] $$;
revoke all on function private.flag_keys() from public, anon, authenticated;

-- { "party": true, … } for exactly the known keys; a key nobody changed is true. Anyone may ask, signed in or not.
create or replace function public.feature_flags() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k.key, coalesce(f.enabled, true)), '{}'::jsonb)
  from unnest(private.flag_keys()) as k (key)
  left join public.feature_flags f on f.key = k.key
$$;

create or replace function public.admin_set_flag(p_key text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if not private.is_admin_uid(me) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_key is null or p_key <> all (private.flag_keys()) then
    raise exception 'unknown_flag' using errcode = '22023';
  end if;
  if p_enabled is null then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  insert into public.feature_flags as f (key, enabled, updated_at, updated_by) values (p_key, p_enabled, now(), me)
  on conflict (key) do update set enabled = excluded.enabled, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
end;
$$;
revoke all on function public.feature_flags(), public.admin_set_flag(text, boolean) from public, anon, authenticated;
grant execute on function public.feature_flags() to anon, authenticated;
grant execute on function public.admin_set_flag(text, boolean) to authenticated;

-- ── retention: resolved reports go after 180 days ────────────────────────────────────────────────────────────────────────────────

-- The sweep of the efficiency migration, with one more line. (Open reports are never swept; a resolved one is kept 180 days from the
-- day it was resolved — the owner's record of what was decided and why.)
create or replace function private.sweep_stale() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  -- notes past their end time: the delete trigger takes their comments and hearts along
  delete from public.status_notes where expires_at <= now();
  -- a track nobody has refreshed for ten minutes (a closed laptop, a crash) — the app counts anything older than two as "not listening"
  delete from public.now_playing where updated_at < now() - interval '10 minutes';
  -- wrong-code records only matter for an hour (join_community prunes them as well)
  delete from public.invite_attempts where at < now() - interval '1 day';
  -- reports the owner has dealt with, 180 days after they were dealt with
  delete from public.content_reports where status <> 'open' and resolved_at < now() - interval '180 days';
end;
$$;
revoke all on function private.sweep_stale() from public, anon, authenticated;

-- (Only where pg_cron is installed; the same job the efficiency migration schedules — re-created, never duplicated, so enabling
-- the extension later and pasting this file again is enough.)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'pact-sweep-stale';
    perform cron.schedule('pact-sweep-stale', '*/10 * * * *', 'select private.sweep_stale()');
  end if;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 9 / 11 — 20261201000000_audit_hardening.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: audit hardening — the gaps a security audit (2026-12-01) found in what is already live. Nothing here changes what a normal person can
-- do; each item closes something one malicious account could do to everyone else. Safe to run twice (it is also pasted into the SQL editor
-- from supabase/pending-setup.sql). Needs the migrations before it (communities, community safety, metrics, identity hardening).
--
--   1. Write quotas. One account could fill the database or storage and put the project into read-only for all users: a note may hold 500,000
--      characters and there was no cap on how many; a message had no rate limit; the media quota counted files (300 x 25 MB per community)
--      not bytes. Now: at most 3,000 notes, 100 notebooks and 30 MB of note text per person (growth is refused with `quota_notes` /
--      `quota_bytes`; editing within the cap, and upserts that land on an existing row, are untouched); at most 60 community messages a
--      minute per person (`rate_limited`, the same error the Activity limits raise); and 200 MB of chat media per person across all their
--      communities.
--   2. A moderator could "ban" someone who is not a member — any uuid — and then read that person's profile through the ban (the profile
--      policy lets a moderator see whoever they banned). A ban now needs the target to be a member of that community.
--   3. Analytics: one anonymous call could zero the whole day's allowance for everyone (an event could claim to count 1,000) and the daily
--      allowance was sized for ~5,000 daily users. An event now counts at most 20, and the daily allowances are 10x higher.
--   4. Chat attachments must be in the sender's OWN folder of that community (`<community>/<author>/…`): before, any member who knew the
--      path of a file a moderator had hidden could attach it to a new message and make it readable again. And a member who is timed out
--      can no longer edit old messages (only new ones were refused).
--   5. Reserved usernames (admin, support, pact, …) can't be picked in the welcome form, so nobody can pass as the team. (Existing accounts
--      are untouched; the check runs only when a username is chosen.)
--   6. "Now playing" artwork may only point at YouTube Music's own image hosts, not at any `*.googleusercontent.com` name (rentable VMs live
--      there, and a profile card would then show the owner every viewer's address).

-- ── 1. quotas ────────────────────────────────────────────────────────────────

create or replace function private.notes_quota() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
  bytes bigint;
begin
  if (select auth.uid()) is distinct from new.owner_id then return new; end if; -- someone else's row is refused by row level security; tell them nothing
  -- The sync engine upserts, so a rewrite of an existing note fires this as an INSERT first: that is not a new note.
  if tg_op = 'INSERT' and not exists (select 1 from public.notes x where x.owner_id = new.owner_id and x.id = new.id) then
    select count(*) into n from public.notes x where x.owner_id = new.owner_id;
    if n >= 3000 then raise exception 'quota_notes' using errcode = 'P0001', hint = 'You have reached the limit of 3,000 notes.'; end if;
  end if;
  if tg_op = 'INSERT' or octet_length(new.body) > octet_length(old.body) then
    select coalesce(sum(octet_length(x.body)), 0) into bytes from public.notes x where x.owner_id = new.owner_id and x.id <> new.id;
    if bytes + octet_length(new.body) > 31457280 then raise exception 'quota_bytes' using errcode = 'P0001', hint = 'Your notes are over 30 MB in total.'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.notes_quota() from public, anon, authenticated;
drop trigger if exists notes_quota_trg on public.notes;
create trigger notes_quota_trg before insert or update on public.notes for each row execute function private.notes_quota();

create or replace function private.notebooks_quota() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is distinct from new.owner_id then return new; end if;
  if tg_op = 'INSERT' and not exists (select 1 from public.notebooks x where x.owner_id = new.owner_id and x.id = new.id)
     and (select count(*) from public.notebooks x where x.owner_id = new.owner_id) >= 100 then
    raise exception 'quota_notes' using errcode = 'P0001', hint = 'You have reached the limit of 100 notebooks.';
  end if;
  return new;
end;
$$;
revoke all on function private.notebooks_quota() from public, anon, authenticated;
drop trigger if exists notebooks_quota_trg on public.notebooks;
create trigger notebooks_quota_trg before insert on public.notebooks for each row execute function private.notebooks_quota();

-- Bytes of chat media one person has stored, over every community they belong to (each is a prefix scan of `<community>/<person>/`, which the
-- name index serves; `metadata.size` is set by Storage once the upload finishes, so one file can overshoot the cap by its own size at most).
create or replace function private.media_bytes(uid uuid) returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)::bigint
  from public.community_members m
  join storage.objects o on o.bucket_id = 'community-media' and o.name like m.community_id::text || '/' || uid::text || '/%'
  where m.user_id = uid
$$;
revoke all on function private.media_bytes(uuid) from public, anon;
grant execute on function private.media_bytes(uuid) to authenticated;

-- The upload policy already says `private.media_files(community, person) < 300`; policies on storage.objects belong to Storage, so instead of
-- touching the policy this function now answers "how full is this person's allowance", in files: the larger of the files they have in this
-- community and their bytes across ALL communities counted as 300ths of the 200 MB cap (so 200 MB stored anywhere reads as 300 = full).
create or replace function private.media_files(cid uuid, uid uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select greatest(
    (select count(*)::int from storage.objects o where o.bucket_id = 'community-media' and o.name like cid::text || '/' || uid::text || '/%'),
    (private.media_bytes(uid) / 699051)::int
  )
$$;

-- ── 2. bans need a member ────────────────────────────────────────────────────

drop policy if exists "bans: mods ban members" on public.community_bans;
create policy "bans: mods ban members" on public.community_bans for insert to authenticated
  with check (
    private.is_mod(community_id) and banned_by = (select auth.uid()) and user_id <> (select auth.uid())
    -- the target is in this community (a ban on a stranger would let a moderator read their profile)
    and exists (select 1 from public.community_members m where m.community_id = community_bans.community_id and m.user_id = community_bans.user_id)
    -- only the admin can ban a moderator; nobody can ban the admin
    and not exists (select 1 from public.community_members m where m.community_id = community_bans.community_id and m.user_id = community_bans.user_id and m.role = 'admin')
    and (private.is_admin(community_id) or not exists (select 1 from public.community_members m where m.community_id = community_bans.community_id and m.user_id = community_bans.user_id and m.role = 'mod'))
  );

-- ── 3. analytics allowances ──────────────────────────────────────────────────

create or replace function private.metrics_limit(p_name text) returns integer
language sql stable set search_path = ''
as $$
  select case p_name
    when 'batch' then 25                -- events per call
    when 'install_hour' then 600        -- events per install per hour
    when 'install_day' then 5000
    when 'user_hour' then 1500          -- per signed-in account (all its installs)
    when 'user_day' then 12000
    when 'global_day' then 1000000      -- events per day, everyone (split over 8 counters so calls don't queue on one row)
    when 'new_installs_day' then 20000  -- brand-new installs per day, everyone
    when 'raw_days' then 90             -- how long raw events live
    when 'raw_rows' then 600000         -- … and never more rows than this (the oldest go first)
    when 'active_days' then 120         -- how long "this anonymous id was active on this day" (and an idle install) lives
    when 'active_rows' then 400000
    when 'install_rows' then 300000
    when 'daily_keys' then 80           -- distinct values kept per event per day in the rollup; the tail becomes "(other)"
    when 'sweep_batch' then 20000       -- rows one sweep statement may delete when it runs inside someone's request
    when 'catch_up_days' then 10        -- days one dashboard refresh may roll up (an older backlog finishes over the next calls)
  end
$$;

create or replace function public.track_events(p_events jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$';
  v_uid uuid := (select auth.uid());
  v_today date := (now() at time zone 'utc')::date;
  v_install uuid;
  v_len integer;
  v_rows jsonb := '[]'::jsonb;
  v_want integer := 0;
  v_take integer;
  v_done integer := 0;
  v_known boolean;
  e jsonb;
  r jsonb;
  v_name text;
  v_props jsonb;
  v_n integer;
  v_ver text;
  v_plat text;
  v_lang text;
  v_tz text;
  v_last_ver text;
  v_last_plat text;
  v_last_lang text;
  v_last_tz text;
begin
  begin
    if p_events is null or jsonb_typeof(p_events) <> 'array' or pg_column_size(p_events) > 65536 then return 0; end if;
    v_len := least(jsonb_array_length(p_events), private.metrics_limit('batch'));

    -- one batch belongs to one install: the first valid id wins, items of any other id are dropped
    for i in 0 .. v_len - 1 loop
      e := p_events -> i;
      if jsonb_typeof(e) = 'object' and jsonb_typeof(e -> 'install_id') = 'string' and (e ->> 'install_id') ~ c_uuid then
        v_install := (e ->> 'install_id')::uuid;
        exit;
      end if;
    end loop;
    if v_install is null then return 0; end if;

    for i in 0 .. v_len - 1 loop
      e := p_events -> i;
      -- (positive tests, so a missing field — NULL — fails them instead of slipping through a chain of "or")
      if not coalesce(
        jsonb_typeof(e) = 'object'
        and jsonb_typeof(e -> 'install_id') = 'string' and (e ->> 'install_id') ~ c_uuid and (e ->> 'install_id')::uuid = v_install
        and jsonb_typeof(e -> 'session_id') = 'string' and (e ->> 'session_id') ~ c_uuid
        and jsonb_typeof(e -> 'name') = 'string',
        false
      ) then
        continue;
      end if;
      v_name := e ->> 'name';
      v_props := coalesce(e -> 'props', '{}'::jsonb);
      if jsonb_typeof(v_props) = 'null' then v_props := '{}'::jsonb; end if;
      if not private.metrics_event_ok(v_name, v_props) then continue; end if;
      v_n := case when jsonb_typeof(e -> 'n') = 'number' and (e ->> 'n') ~ '^[0-9]{1,4}$' then least(greatest((e ->> 'n')::integer, 1), 20) else 1 end;
      v_ver := case when jsonb_typeof(e -> 'app_version') = 'string' and (e ->> 'app_version') ~ '^[0-9A-Za-z._+-]{1,20}$' then e ->> 'app_version' end;
      v_plat := case when jsonb_typeof(e -> 'platform') = 'string' and (e ->> 'platform') in ('chrome', 'firefox', 'other') then e ->> 'platform' end;
      v_lang := case when jsonb_typeof(e -> 'lang') = 'string' and (e ->> 'lang') ~ '^[a-z]{2,8}$' then e ->> 'lang' end;
      v_tz := case when jsonb_typeof(e -> 'tz') = 'string' and (e ->> 'tz') ~ '^[A-Za-z0-9_+/-]{1,40}$' then e ->> 'tz' end;
      v_rows := v_rows || jsonb_build_array(
        jsonb_build_object('session_id', e ->> 'session_id', 'name', v_name, 'props', v_props, 'n', v_n, 'app_version', v_ver, 'platform', v_plat, 'lang', v_lang, 'tz', v_tz)
      );
      v_want := v_want + v_n;
    end loop;
    if v_want = 0 then return 0; end if;

    select exists (select 1 from private.metrics_installs where install_id = v_install) into v_known;
    v_take := private.metrics_quota(v_install, v_uid, v_want, not v_known);
    if v_take <= 0 then return 0; end if;

    for r in select value from jsonb_array_elements(v_rows) loop
      exit when v_done >= v_take;
      v_n := least((r ->> 'n')::integer, v_take - v_done);
      begin
        insert into public.app_events (install_id, user_id, session_id, name, props, n, app_version, platform, lang, tz)
        values (v_install, v_uid, (r ->> 'session_id')::uuid, r ->> 'name', r -> 'props', v_n, r ->> 'app_version', r ->> 'platform', r ->> 'lang', r ->> 'tz');
        v_done := v_done + v_n;
        v_last_ver := coalesce(r ->> 'app_version', v_last_ver);
        v_last_plat := coalesce(r ->> 'platform', v_last_plat);
        v_last_lang := coalesce(r ->> 'lang', v_last_lang);
        v_last_tz := coalesce(r ->> 'tz', v_last_tz);
      exception when others then
        null; -- an item the table refuses is dropped; the rest of the batch still goes in
      end;
    end loop;

    if v_done > 0 then
      insert into private.metrics_installs as inst (install_id, first_day, last_day, user_id, app_version, platform, lang, tz)
      values (v_install, v_today, v_today, v_uid, v_last_ver, v_last_plat, v_last_lang, v_last_tz)
      on conflict (install_id) do update set
        last_day = greatest(inst.last_day, excluded.last_day),
        user_id = coalesce(excluded.user_id, inst.user_id),
        app_version = coalesce(excluded.app_version, inst.app_version),
        platform = coalesce(excluded.platform, inst.platform),
        lang = coalesce(excluded.lang, inst.lang),
        tz = coalesce(excluded.tz, inst.tz);
      perform private.metrics_maybe_sweep();
    end if;
    return v_done;
  exception when others then
    return 0; -- analytics must never be the reason something fails
  end;
end;
$$;

-- ── 4. attachments in the sender's own folder, edits while timed out ─────────

create or replace function private.check_attachments(att jsonb, cid uuid, author uuid) returns void
language plpgsql set search_path = ''
as $$
declare item jsonb;
begin
  for item in select * from jsonb_array_elements(att) loop
    if jsonb_typeof(item) <> 'object' or (item ->> 'path') is null or (item ->> 'path') not like cid::text || '/' || author::text || '/%' then
      raise exception 'bad_attachment' using errcode = 'P0001';
    end if;
  end loop;
end;
$$;
revoke all on function private.check_attachments(jsonb, uuid, uuid) from public, anon, authenticated;

create or replace function private.messages_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  mod boolean;
  author boolean;
  link_re constant text := '(https?://|www\.)\S+';
begin
  if tg_op = 'INSERT' then
    new.created_at := clock_timestamp(); -- a client can't pin a message to the top (or backdate it past everyone's unread count)
    new.edited_at := null; new.deleted_at := null; new.hidden_at := null; new.hidden_by := null;
    new.hidden_reason := ''; new.links_removed_at := null;
    perform private.check_attachments(new.attachments, new.community_id, new.author_id);
    -- Posting rules. Only for a real member posting as themselves: anyone else is about to be refused by row level security,
    -- and shouldn't learn anything (when someone last posted, whether a channel exists) from which rule they hit first.
    if uid is not null and new.author_id = uid and private.is_member(new.community_id) then
      perform private.enforce_timeout(new.community_id, uid);
      perform private.enforce_slowmode(new.community_id, new.channel_id, uid);
      perform private.act_rate(uid, 'message', 60, interval '1 minute'); -- one account can't flood the table (slowmode is per channel and off by default)
    end if;
    return new;
  end if;

  if new.id <> old.id or new.community_id <> old.community_id or new.channel_id <> old.channel_id
     or new.author_id <> old.author_id or new.created_at <> old.created_at or new.reply_to is distinct from old.reply_to then
    raise exception 'immutable_column' using errcode = 'P0001';
  end if;

  mod := private.is_mod(old.community_id);
  author := old.author_id = uid;

  -- hide
  if old.hidden_at is null and new.hidden_at is not null then
    if not mod then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    insert into public.message_originals (message_id, community_id, body, attachments, saved_by)
      values (old.id, old.community_id, old.body, old.attachments, uid) on conflict (message_id) do nothing;
    new.hidden_at := now(); new.hidden_by := uid; new.body := ''; new.attachments := '[]'::jsonb;
    new.edited_at := old.edited_at; new.deleted_at := old.deleted_at; new.links_removed_at := old.links_removed_at;
    return new;
  end if;

  -- restore
  if old.hidden_at is not null and new.hidden_at is null then
    if not mod then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    select o.body, o.attachments into new.body, new.attachments from public.message_originals o where o.message_id = old.id;
    if not found then new.body := old.body; new.attachments := old.attachments; end if;
    delete from public.message_originals where message_id = old.id;
    if old.deleted_at is not null then
      -- the author deleted it while it was hidden: it stays gone, nothing is resurrected
      new.body := ''; new.attachments := '[]'::jsonb;
    elsif old.links_removed_at is not null then
      -- links a moderator removed stay removed
      new.body := regexp_replace(new.body, link_re, '[link removed]', 'gi');
    end if;
    new.hidden_by := null; new.hidden_reason := '';
    new.edited_at := old.edited_at; new.deleted_at := old.deleted_at; new.links_removed_at := old.links_removed_at;
    return new;
  end if;

  -- strip links
  if old.links_removed_at is null and new.links_removed_at is not null then
    if not mod then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    insert into public.message_originals (message_id, community_id, body, attachments, saved_by)
      values (old.id, old.community_id, old.body, old.attachments, uid) on conflict (message_id) do nothing;
    new.links_removed_at := now();
    new.body := regexp_replace(old.body, link_re, '[link removed]', 'gi');
    new.attachments := old.attachments; new.hidden_at := old.hidden_at; new.hidden_by := old.hidden_by;
    new.hidden_reason := old.hidden_reason; new.edited_at := old.edited_at; new.deleted_at := old.deleted_at;
    return new;
  end if;

  -- the author deletes their own message: gone for everyone, including any archived original
  if old.deleted_at is null and new.deleted_at is not null then
    if not author then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    delete from public.message_originals where message_id = old.id;
    new.deleted_at := now(); new.body := ''; new.attachments := '[]'::jsonb;
    new.hidden_at := old.hidden_at; new.hidden_by := old.hidden_by; new.hidden_reason := old.hidden_reason;
    new.links_removed_at := old.links_removed_at; new.edited_at := old.edited_at;
    return new;
  end if;

  -- the author edits their own message (only while it is intact)
  if new.body is distinct from old.body or new.attachments is distinct from old.attachments then
    if not author or old.hidden_at is not null or old.deleted_at is not null or old.links_removed_at is not null then
      raise exception 'not_allowed' using errcode = 'P0001';
    end if;
    perform private.enforce_timeout(old.community_id, uid); -- a timed-out member can't rewrite what they said either
    perform private.check_attachments(new.attachments, old.community_id, old.author_id);
    new.edited_at := now();
  end if;

  -- anything else must leave the moderation columns alone
  new.deleted_at := old.deleted_at; new.hidden_at := old.hidden_at; new.hidden_by := old.hidden_by;
  new.hidden_reason := old.hidden_reason; new.links_removed_at := old.links_removed_at;
  return new;
end;
$$;
revoke all on function private.messages_guard() from public, anon, authenticated;

-- ── 6. artwork hosts ─────────────────────────────────────────────────────────

-- (`<ip>.bc.googleusercontent.com` is a rented VM anyone controls: allowing all of googleusercontent.com let a profile's artwork URL point at it
-- and log every viewer's address. The exact image hosts YouTube Music uses are listed instead; src/features/nowplaying/sources.ts keeps the same list.)
create or replace function private.np_hosts(src text, kind text) returns text[]
language sql immutable set search_path = ''
as $$
  select case kind || ':' || src
    when 'track:spotify' then array['open.spotify.com']
    when 'track:youtube-music' then array['music.youtube.com']
    when 'track:soundcloud' then array['soundcloud.com']
    when 'track:apple-music' then array['music.apple.com']
    when 'track:deezer' then array['deezer.com']
    when 'track:tidal' then array['tidal.com']
    when 'artwork:spotify' then array['scdn.co', 'spotifycdn.com']
    when 'artwork:youtube-music' then array['lh3.googleusercontent.com', 'lh4.googleusercontent.com', 'lh5.googleusercontent.com', 'lh6.googleusercontent.com', 'yt3.googleusercontent.com', 'ytimg.com', 'ggpht.com']
    when 'artwork:soundcloud' then array['sndcdn.com']
    when 'artwork:apple-music' then array['mzstatic.com']
    when 'artwork:deezer' then array['dzcdn.net']
    when 'artwork:tidal' then array['tidal.com']
    else array[]::text[]
  end
$$;

-- ── 5. reserved usernames ────────────────────────────────────────────────────

create or replace function private.username_reserved(u text) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(lower(u) in (
    'admin', 'administrator', 'root', 'system', 'support', 'help', 'security', 'staff', 'team', 'official', 'moderator', 'mod', 'mods',
    'pact', 'pactapp', 'pact_team', 'pact_support', 'pact_official', 'pact_admin', 'announcements', 'abuse', 'privacy', 'legal', 'billing',
    'null', 'undefined', 'anonymous', 'everyone', 'here', 'channel'
  ), false)
$$;
revoke all on function private.username_reserved(text) from public, anon;

create or replace function private.profiles_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    -- choosing a username (or finishing the welcome form with the one suggested from the provider's handle) can't take a name that sounds official
    if (new.username is distinct from old.username or (new.onboarded and not old.onboarded)) and private.username_reserved(new.username) then
      raise exception 'username_reserved' using errcode = 'P0001';
    end if;
    if old.onboarded then
      new.onboarded := true; -- the welcome form is done for good: it can't be reopened to get at the username
      if new.username is distinct from old.username then
        raise exception 'username_locked' using errcode = 'P0001';
      end if;
    end if;
  else
    new.created_at := now();
  end if;
  if not private.valid_links(new.links) then
    raise exception 'invalid_links' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.profiles_guard() from public, anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 10 / 11 — 20261221000000_notes_sync_fixes.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: notes sync fixes — what a review of the sync engine (2026-12-21) found. Nothing here changes what a normal person does; it makes
-- two things that were wrong on the server side right. Safe to run twice (it is also pasted into the SQL editor from supabase/pending-setup.sql).
-- Needs the notes tables (the first migration) and the write quotas of 20261201000000_audit_hardening.sql, which it replaces in part.
--
--   1. The server's clock orders what a device pulls. Devices used to ask "what changed since the newest `modified_at` I have seen", but
--      `modified_at` is the DEVICE's clock: a device that edits offline and uploads an hour later stamps its rows an hour in the past, so every
--      other device (whose cursor had already moved on) never saw them, and a device with a fast clock could win every conflict for as long
--      as it stayed fast. Now every write also gets `server_modified_at` (the database's own clock, strictly increasing per row), which is
--      what devices page by; `modified_at` stays the device's word on whose EDIT is later, but can no longer be more than five minutes ahead
--      of the server. Existing rows start from their own `modified_at`.
--   2. Deleted notes stop counting. A soft-deleted note (a tombstone) used to keep its text and count toward the 3,000-note / 30 MB caps, so
--      deleting notes never made room. A tombstone now keeps no title or text (other devices only need to learn that it is gone), counts
--      for nothing, and bringing one back (an undo, or an edit that wins over a deletion) counts as the new note it is — so it can be
--      refused with `quota_notes` / `quota_bytes` like any other. Notebooks the same: only live ones count toward the 100, and the notebook
--      limit now says `quota_notebooks` (it said `quota_notes`, which made "you have too many notes" out of "you have too many notebooks").

-- ── 1. the server's clock ────────────────────────────────────────────────────

alter table public.notes add column if not exists server_modified_at timestamptz;
alter table public.notebooks add column if not exists server_modified_at timestamptz;

-- Rows a fast clock stamped far into the future are brought back to now (the same limit the trigger below applies from now on), then existing
-- rows keep the order they had (a device's `modified_at`, but never a time that hasn't come yet).
update public.notes set modified_at = now() where modified_at > now() + interval '5 minutes';
update public.notebooks set modified_at = now() where modified_at > now() + interval '5 minutes';
update public.notes set server_modified_at = least(modified_at, now()) where server_modified_at is null;
update public.notebooks set server_modified_at = least(modified_at, now()) where server_modified_at is null;

alter table public.notes alter column server_modified_at set default clock_timestamp();
alter table public.notebooks alter column server_modified_at set default clock_timestamp();
alter table public.notes alter column server_modified_at set not null;
alter table public.notebooks alter column server_modified_at set not null;

-- Pulls read "everything of mine since …, oldest first".
create index if not exists notes_owner_server_modified_idx on public.notes (owner_id, server_modified_at, id);
create index if not exists notebooks_owner_server_modified_idx on public.notebooks (owner_id, server_modified_at, id);

-- Stamped by the database on every insert and update (whatever the client sends is replaced). Per row it only ever grows, so "newer than the
-- version I have" is a comparison of two values from one clock. `modified_at` may run ahead of the server by up to five minutes (a clock that is
-- a little off is common and harmless) and no further.
create or replace function private.stamp_server_modified() returns trigger
language plpgsql set search_path = ''
as $$
declare
  t timestamptz := clock_timestamp();
begin
  if tg_op = 'UPDATE' then
    new.server_modified_at := greatest(t, old.server_modified_at + interval '1 microsecond');
  else
    new.server_modified_at := t;
  end if;
  new.modified_at := least(new.modified_at, t + interval '5 minutes');
  return new;
end;
$$;
revoke all on function private.stamp_server_modified() from public, anon, authenticated;

-- ── 2. deleted notes stop counting ───────────────────────────────────────────

-- Tombstones that were written before this: no text, nothing to count.
update public.notes set title = '', body = '' where deleted_at is not null and (title <> '' or body <> '');

create or replace function private.notes_quota() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  was_live boolean;   -- there is already a live note under this id (an edit, not a new note)
  was_bytes bigint;   -- … and this is how much text it holds (0 when there is none)
  n integer;
  bytes bigint;
begin
  -- A deleted note keeps no text. (Other devices only need to learn that it is gone.) Deleting never grows anything, so there is nothing to check.
  if new.deleted_at is not null then
    new.title := '';
    new.body := '';
    return new;
  end if;
  if (select auth.uid()) is distinct from new.owner_id then return new; end if; -- someone else's row is refused by row level security; tell them nothing
  if tg_op = 'UPDATE' then
    was_live := old.deleted_at is null;
    was_bytes := octet_length(old.body);
  else
    -- The sync engine upserts, so a rewrite of an existing note fires this as an INSERT first: that is not a new note.
    select x.deleted_at is null, octet_length(x.body) into was_live, was_bytes from public.notes x where x.owner_id = new.owner_id and x.id = new.id;
    if not found then was_live := false; end if;
  end if;
  was_bytes := case when was_live then coalesce(was_bytes, 0) else 0 end;
  if not was_live then
    -- a new note, or one that is coming back from deleted: either way one more live note
    select count(*) into n from public.notes x where x.owner_id = new.owner_id and x.deleted_at is null and x.id <> new.id;
    if n >= 3000 then raise exception 'quota_notes' using errcode = 'P0001', hint = 'You have reached the limit of 3,000 notes.'; end if;
  end if;
  if octet_length(new.body) > was_bytes then
    select coalesce(sum(octet_length(x.body)), 0) into bytes from public.notes x where x.owner_id = new.owner_id and x.deleted_at is null and x.id <> new.id;
    if bytes + octet_length(new.body) > 31457280 then raise exception 'quota_bytes' using errcode = 'P0001', hint = 'Your notes are over 30 MB in total.'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.notes_quota() from public, anon, authenticated;

create or replace function private.notebooks_quota() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  was_live boolean;
begin
  if new.deleted_at is not null then return new; end if;
  if (select auth.uid()) is distinct from new.owner_id then return new; end if;
  if tg_op = 'UPDATE' then
    was_live := old.deleted_at is null;
  else
    select x.deleted_at is null into was_live from public.notebooks x where x.owner_id = new.owner_id and x.id = new.id;
    if not found then was_live := false; end if;
  end if;
  if not was_live and (select count(*) from public.notebooks x where x.owner_id = new.owner_id and x.deleted_at is null and x.id <> new.id) >= 100 then
    raise exception 'quota_notebooks' using errcode = 'P0001', hint = 'You have reached the limit of 100 notebooks.';
  end if;
  return new;
end;
$$;
revoke all on function private.notebooks_quota() from public, anon, authenticated;

-- (Triggers of one kind fire in name order: the quota first — it may blank a deleted note — then the stamp.)
drop trigger if exists notes_quota_trg on public.notes;
create trigger notes_quota_trg before insert or update on public.notes for each row execute function private.notes_quota();
drop trigger if exists notes_stamp_trg on public.notes;
create trigger notes_stamp_trg before insert or update on public.notes for each row execute function private.stamp_server_modified();

drop trigger if exists notebooks_quota_trg on public.notebooks;
create trigger notebooks_quota_trg before insert or update on public.notebooks for each row execute function private.notebooks_quota();
drop trigger if exists notebooks_stamp_trg on public.notebooks;
create trigger notebooks_stamp_trg before insert or update on public.notebooks for each row execute function private.stamp_server_modified();

-- ═════════════════════════════════════════════════════════════════════════════════════════════════
-- 11 / 11 — 20261228000000_moderation_fixes.sql
-- ═════════════════════════════════════════════════════════════════════════════════════════════════

-- pact: moderation and username fixes — what an audit (2026-12-28) found by running the rules against each other. Safe to run twice (it is also
-- pasted into the SQL editor from supabase/pending-setup.sql). Needs the communities, trust & safety and audit hardening migrations.
--
--   1. A deleted moderator's id stayed behind. `messages.hidden_by` is ON DELETE SET NULL, but the messages guard put the old value straight
--      back, so every message a moderator had hidden kept the id of an account that no longer exists. The guard now lets it become NULL, and the
--      ids already left behind are cleared.
--   2. "Remove links" failed on a message full of short links: `[link removed]` is longer than `www.a`, so the result went over the 4,000
--      characters a message may hold and the whole action was refused (restoring such a message from hidden failed the same way). The result
--      is now cut to 4,000; the original is still in `message_originals`.
--   3. `username_available()` said yes to the names the welcome form then refuses (`admin`, `support`, `pact`…).

-- ── 1 and 2. the messages guard ──────────────────────────────────────────────

create or replace function private.messages_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  mod boolean;
  author boolean;
  link_re constant text := '(https?://|www\.)\S+';
begin
  if tg_op = 'INSERT' then
    new.created_at := clock_timestamp(); -- a client can't pin a message to the top (or backdate it past everyone's unread count)
    new.edited_at := null; new.deleted_at := null; new.hidden_at := null; new.hidden_by := null;
    new.hidden_reason := ''; new.links_removed_at := null;
    perform private.check_attachments(new.attachments, new.community_id, new.author_id);
    -- Posting rules. Only for a real member posting as themselves: anyone else is about to be refused by row level security,
    -- and shouldn't learn anything (when someone last posted, whether a channel exists) from which rule they hit first.
    if uid is not null and new.author_id = uid and private.is_member(new.community_id) then
      perform private.enforce_timeout(new.community_id, uid);
      perform private.enforce_slowmode(new.community_id, new.channel_id, uid);
      perform private.act_rate(uid, 'message', 60, interval '1 minute'); -- one account can't flood the table (slowmode is per channel and off by default)
    end if;
    return new;
  end if;

  if new.id <> old.id or new.community_id <> old.community_id or new.channel_id <> old.channel_id
     or new.author_id <> old.author_id or new.created_at <> old.created_at or new.reply_to is distinct from old.reply_to then
    raise exception 'immutable_column' using errcode = 'P0001';
  end if;

  mod := private.is_mod(old.community_id);
  author := old.author_id = uid;

  -- hide
  if old.hidden_at is null and new.hidden_at is not null then
    if not mod then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    insert into public.message_originals (message_id, community_id, body, attachments, saved_by)
      values (old.id, old.community_id, old.body, old.attachments, uid) on conflict (message_id) do nothing;
    new.hidden_at := now(); new.hidden_by := uid; new.body := ''; new.attachments := '[]'::jsonb;
    new.edited_at := old.edited_at; new.deleted_at := old.deleted_at; new.links_removed_at := old.links_removed_at;
    return new;
  end if;

  -- restore
  if old.hidden_at is not null and new.hidden_at is null then
    if not mod then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    select o.body, o.attachments into new.body, new.attachments from public.message_originals o where o.message_id = old.id;
    if not found then new.body := old.body; new.attachments := old.attachments; end if;
    delete from public.message_originals where message_id = old.id;
    if old.deleted_at is not null then
      -- the author deleted it while it was hidden: it stays gone, nothing is resurrected
      new.body := ''; new.attachments := '[]'::jsonb;
    elsif old.links_removed_at is not null then
      -- links a moderator removed stay removed
      new.body := left(regexp_replace(new.body, link_re, '[link removed]', 'gi'), 4000);
    end if;
    new.hidden_by := null; new.hidden_reason := '';
    new.edited_at := old.edited_at; new.deleted_at := old.deleted_at; new.links_removed_at := old.links_removed_at;
    return new;
  end if;

  -- strip links
  if old.links_removed_at is null and new.links_removed_at is not null then
    if not mod then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    insert into public.message_originals (message_id, community_id, body, attachments, saved_by)
      values (old.id, old.community_id, old.body, old.attachments, uid) on conflict (message_id) do nothing;
    new.links_removed_at := now();
    new.body := left(regexp_replace(old.body, link_re, '[link removed]', 'gi'), 4000); -- (the note can be longer than the link it replaces)
    new.attachments := old.attachments; new.hidden_at := old.hidden_at; new.hidden_by := old.hidden_by;
    new.hidden_reason := old.hidden_reason; new.edited_at := old.edited_at; new.deleted_at := old.deleted_at;
    return new;
  end if;

  -- the author deletes their own message: gone for everyone, including any archived original
  if old.deleted_at is null and new.deleted_at is not null then
    if not author then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    delete from public.message_originals where message_id = old.id;
    new.deleted_at := now(); new.body := ''; new.attachments := '[]'::jsonb;
    new.hidden_at := old.hidden_at; new.hidden_by := old.hidden_by; new.hidden_reason := old.hidden_reason;
    new.links_removed_at := old.links_removed_at; new.edited_at := old.edited_at;
    return new;
  end if;

  -- the author edits their own message (only while it is intact)
  if new.body is distinct from old.body or new.attachments is distinct from old.attachments then
    if not author or old.hidden_at is not null or old.deleted_at is not null or old.links_removed_at is not null then
      raise exception 'not_allowed' using errcode = 'P0001';
    end if;
    perform private.enforce_timeout(old.community_id, uid); -- a timed-out member can't rewrite what they said either
    perform private.check_attachments(new.attachments, old.community_id, old.author_id);
    new.edited_at := now();
  end if;

  -- anything else must leave the moderation columns alone
  new.deleted_at := old.deleted_at; new.hidden_at := old.hidden_at;
  -- (a client can't name `hidden_by` at all — it is in no grant. It becomes NULL only when the moderator's account is deleted: let it.)
  if new.hidden_by is not null then new.hidden_by := old.hidden_by; end if;
  new.hidden_reason := old.hidden_reason; new.links_removed_at := old.links_removed_at;
  return new;
end;
$$;
revoke all on function private.messages_guard() from public, anon, authenticated;

update public.messages m set hidden_by = null
where m.hidden_by is not null and not exists (select 1 from auth.users u where u.id = m.hidden_by);

-- ── 3. reserved usernames are not available ──────────────────────────────────

create or replace function public.username_available(name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select name ~ '^[a-z0-9_]{3,20}$'
    and not private.username_reserved(name)
    and not exists (select 1 from public.profiles p where p.username = name and p.id is distinct from (select auth.uid()))
$$;
revoke all on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated;
