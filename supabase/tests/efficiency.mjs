// The free-tier housekeeping migration (20261121000000_efficiency.sql): the indexes the hot queries rely on, the sweep of expired
// rows, the pg_cron schedule (created only where the extension exists, never duplicated), and that supabase/pending-setup.sql — what
// gets pasted into the hosted project — brings a database that lacks the recent migrations up to the same state, twice over.
// Run with: bun supabase/tests/efficiency.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addUser, as, boot } from './setup.mjs';

let pass = 0;
let fail = 0;
const t = async (name, fn) => {
  try {
    await fn();
    pass++;
    console.log('  ok  ', name);
  } catch (e) {
    fail++;
    console.log('  FAIL', name, '→', e.message);
  }
};
const eq = (a, b, m = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
};
const denied = async (p, re = /./) => {
  try {
    await p;
  } catch (e) {
    if (re.test(e.message)) return;
    throw new Error(`wrong error: ${e.message}`);
  }
  throw new Error('was allowed (should be denied)');
};

const MIGRATION = new URL('../migrations/20261121000000_efficiency.sql', import.meta.url).pathname;
const PENDING = new URL('../pending-setup.sql', import.meta.url).pathname;
const sql = fs.readFileSync(MIGRATION, 'utf8');

const db = await boot();
const n = async (q) => (await db.query(q)).rows[0].n;
const indexDef = async (name) => (await db.query(`select indexdef d from pg_indexes where schemaname = 'public' and indexname = '${name}'`)).rows[0]?.d ?? null;

console.log('indexes');
await t('every index the hot queries need exists (the earlier migrations made them; this one must not have to)', async () => {
  const want = {
    status_notes_expires_idx: /status_notes.*\(expires_at\)/,
    now_playing_updated_idx: /now_playing.*\(updated_at\)/,
    activity_messages_recipient_idx: /activity_messages.*\(recipient_id, created_at DESC\)/,
    activity_likes_subject_idx: /activity_likes.*\(owner_id, kind, subject_key\)/,
    activity_comments_subject_idx: /activity_comments.*\(owner_id, subject_key, created_at\)/,
    messages_channel_created_idx: /messages.*\(channel_id, created_at DESC\)/,
  };
  for (const [name, re] of Object.entries(want)) {
    const d = await indexDef(name);
    if (!d || !re.test(d)) throw new Error(`${name}: ${d}`);
  }
});
await t('the unread index is partial: it holds only rows that have not been read', async () => {
  const d = await indexDef('activity_messages_unread_idx');
  if (!d || !/\(recipient_id, sender_id\)/.test(d) || !/WHERE \(read_at IS NULL\)/.test(d)) throw new Error(String(d));
});
await t('and it is what markRead uses', async () => {
  await db.exec('set enable_seqscan = off');
  const plan = (await db.query(`explain select 1 from public.activity_messages where recipient_id = gen_random_uuid() and read_at is null`)).rows.map((r) => r['QUERY PLAN']).join('\n');
  await db.exec('reset enable_seqscan');
  if (!/activity_messages_unread_idx/.test(plan)) throw new Error(plan);
});

// ── the sweep ────────────────────────────────────────────────────────────────

const alice = await addUser(db, 'alice@x.test');
const bob = await addUser(db, 'bob@x.test');
const carol = await addUser(db, 'carol@x.test');
const cid = crypto.randomUUID();
await as(db, alice, `insert into public.communities (id, name) values ('${cid}', 'Pact Club')`);
await db.query(`insert into public.community_members (community_id, user_id) values ('${cid}', '${bob}'), ('${cid}', '${carol}')`);

const post = (uid, body) => as(db, uid, `insert into public.status_notes (body) values ('${body}') on conflict (user_id) do update set body = excluded.body returning id`);
const age = async (table, trigger, col, uid, interval) => {
  await db.exec(`alter table public.${table} disable trigger ${trigger}`);
  await db.query(`update public.${table} set ${col} = now() - interval '${interval}' where user_id = '${uid}'`);
  await db.exec(`alter table public.${table} enable trigger ${trigger}`);
};

console.log('the sweep');
await t('removes expired notes with their hearts and comments, and keeps the live ones', async () => {
  const [{ id: old }] = await post(alice, 'old news');
  const [{ id: fresh }] = await post(bob, 'fresh');
  await as(db, bob, `insert into public.activity_comments (owner_id, subject_key, body) values ('${alice}', '${old}', 'hi')`);
  await as(db, bob, `insert into public.activity_likes (owner_id, kind, subject_key, context) values ('${alice}', 'note', '${old}', '{"kind":"note"}'::jsonb)`);
  await as(db, alice, `insert into public.activity_comments (owner_id, subject_key, body) values ('${bob}', '${fresh}', 'nice')`);
  await age('status_notes', 'status_notes_guard_trg', 'expires_at', alice, '1 hour');
  await db.query('select private.sweep_stale()');
  eq(await n(`select count(*)::int n from public.status_notes where user_id = '${alice}'`), 0);
  eq(await n(`select count(*)::int n from public.activity_comments where subject_key = '${old}'`), 0);
  eq(await n(`select count(*)::int n from public.activity_likes where subject_key = '${old}'`), 0);
  eq(await n(`select count(*)::int n from public.status_notes where user_id = '${bob}'`), 1);
  eq(await n(`select count(*)::int n from public.activity_comments where subject_key = '${fresh}'`), 1);
});
await t('removes "now playing" rows nobody refreshed for ten minutes, keeps the rest', async () => {
  await as(db, alice, `update public.profiles set now_playing_visibility = 'communities' where id = '${alice}'`);
  await as(db, bob, `update public.profiles set now_playing_visibility = 'communities' where id = '${bob}'`);
  for (const u of [alice, bob]) await as(db, u, `insert into public.now_playing (user_id, title, source) values ('${u}', 'Night Drive', 'spotify')`);
  await age('now_playing', 'now_playing_guard_trg', 'updated_at', alice, '11 minutes');
  await age('now_playing', 'now_playing_guard_trg', 'updated_at', bob, '9 minutes');
  await db.query('select private.sweep_stale()');
  eq((await db.query('select user_id from public.now_playing')).rows.map((r) => r.user_id), [bob]);
});
await t('removes day-old invite guesses only', async () => {
  await db.query(`insert into public.invite_attempts (user_id, at) values ('${carol}', now() - interval '2 days'), ('${carol}', now() - interval '10 minutes')`);
  await db.query('select private.sweep_stale()');
  eq(await n(`select count(*)::int n from public.invite_attempts where user_id = '${carol}'`), 1);
});
await t('is idempotent, and nobody but the database owner may run it', async () => {
  await db.query('select private.sweep_stale()');
  await db.query('select private.sweep_stale()');
  for (const u of [alice, null]) await denied(as(db, u, 'select private.sweep_stale()'), /permission denied|does not exist/);
});

// ── the schedule ─────────────────────────────────────────────────────────────

console.log('the schedule');
await t('without pg_cron the migration still runs, twice, and schedules nothing', async () => {
  await db.exec(sql);
  await db.exec(sql);
  eq(await n(`select count(*)::int n from pg_extension where extname = 'pg_cron'`), 0);
});
await t('with pg_cron it creates one job, and running it again replaces it instead of adding another', async () => {
  // A stand-in for the extension (PGlite has none): the same objects the migration touches — cron.job, cron.schedule, cron.unschedule.
  const fake = await boot();
  await fake.exec(`
    create schema cron;
    create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
    create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
      insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid $$;
    create function cron.unschedule(job_id bigint) returns boolean language sql as $$
      with d as (delete from cron.job where jobid = job_id returning 1) select exists (select 1 from d) $$;
  `);
  // pretend the extension is installed
  await fake.exec(`insert into pg_extension (oid, extname, extowner, extnamespace, extrelocatable, extversion) values (900001, 'pg_cron', 10, 2200, false, '1.6')`);
  await fake.exec(sql);
  await fake.exec(sql);
  await fake.exec(sql);
  const jobs = (await fake.query('select jobname, schedule, command from cron.job')).rows;
  eq(jobs, [{ jobname: 'pact-sweep-stale', schedule: '*/10 * * * *', command: 'select private.sweep_stale()' }]);
  await fake.close?.();
});

// ── the hosted rollout ───────────────────────────────────────────────────────

console.log('pending-setup.sql');
await t('brings a database that lacks the recent migrations up to the current state — and is safe to run twice', async () => {
  // the hosted project has everything up to the party Realtime migration; identity, now playing, activity and this one are pending
  const staged = fs.mkdtempSync(path.join(os.tmpdir(), 'pact-staged-'));
  const dir = new URL('../migrations/', import.meta.url).pathname;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql') && f < '20261119')) fs.copyFileSync(dir + f, path.join(staged, f));
  process.env.PACT_MIGRATIONS = staged;
  const { boot: bootStaged } = await import('./setup.mjs?staged');
  const hosted = await bootStaged();
  delete process.env.PACT_MIGRATIONS;
  const pending = fs.readFileSync(PENDING, 'utf8');
  const lacking = (await hosted.query(`select count(*)::int n from information_schema.tables where table_schema = 'public' and table_name in ('now_playing', 'status_notes')`)).rows[0].n;
  eq(lacking, 0, 'the staged database should lack the recent migrations:');
  await hosted.exec(pending);
  await hosted.exec(pending);
  const have = async (q) => (await hosted.query(q)).rows[0].n;
  eq(await have(`select count(*)::int n from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'links'`), 1);
  eq(await have(`select count(*)::int n from information_schema.tables where table_schema = 'public' and table_name in ('now_playing', 'status_notes', 'activity_likes', 'activity_comments', 'activity_messages')`), 5);
  eq(await have(`select count(*)::int n from pg_indexes where indexname = 'activity_messages_unread_idx'`), 1);
  eq(await have(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and p.proname = 'sweep_stale'`), 1);
  // …and it is the same database a full migration run produces
  const shape = async (d) =>
    (await d.query(`select 'idx:' || indexname as k from pg_indexes where schemaname = 'public' union all select 'fn:' || p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'private') order by 1`)).rows.map((r) => r.k);
  eq(await shape(hosted), await shape(db));
  fs.rmSync(staged, { recursive: true, force: true });
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
