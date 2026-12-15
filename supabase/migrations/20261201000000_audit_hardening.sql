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
