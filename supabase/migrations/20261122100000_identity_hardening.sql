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
