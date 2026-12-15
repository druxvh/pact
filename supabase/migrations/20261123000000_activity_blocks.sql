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
