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
