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
