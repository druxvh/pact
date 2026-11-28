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
