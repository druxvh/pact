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
