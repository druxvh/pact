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
