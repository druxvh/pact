// First-party usage metrics (20261122000000_metrics.sql): the only way in (track_events) and what it refuses, the limits that stop a flood,
// the rollups (DAU / WAU / MAU, retention, identity), retention and the row budgets, the owner's functions and who may call them, account
// deletion, that the migration is idempotent, and that supabase/pending-setup.sql — what gets pasted into the hosted project — contains it.
// Run with: bun supabase/tests/metrics.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EVENT_CATALOG } from '../../src/lib/analytics/events.ts';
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
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const eq = (a, b, m = '') => {
  if (JSON.stringify(canon(a)) !== JSON.stringify(canon(b))) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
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

const MIGRATION = new URL('../migrations/20261122000000_metrics.sql', import.meta.url).pathname;
const PENDING = new URL('../pending-setup.sql', import.meta.url).pathname;
const sql = fs.readFileSync(MIGRATION, 'utf8');

const db = await boot();
const one = async (q, p) => (await db.query(q, p)).rows[0];
const n = async (q) => (await db.query(q)).rows[0].n;
const events = (where = 'true') => n(`select count(*)::int n from public.app_events where ${where}`);
const sumN = (where = 'true') => n(`select coalesce(sum(n), 0)::int n from public.app_events where ${where}`);
const today = async () => (await one(`select (now() at time zone 'utc')::date::text d`)).d;

const uuid = () => crypto.randomUUID();
const sessions = new Map();
const sessionOf = (install) => {
  if (!sessions.has(install)) sessions.set(install, uuid());
  return sessions.get(install);
};
/** One event as the app sends it. */
const ev = (install, name, props = {}, extra = {}) => ({
  install_id: install,
  session_id: sessionOf(install),
  name,
  props,
  n: 1,
  app_version: '0.1.0',
  platform: 'chrome',
  lang: 'en',
  tz: 'Asia/Kolkata',
  ...extra,
});
/** Call track_events as `uid` (null = anon) and return what it says. */
const call = async (uid, list) => (await as(db, uid, 'select public.track_events($1::jsonb) as n', [JSON.stringify(list)]))[0].n;
const callRaw = async (uid, raw) => (await as(db, uid, 'select public.track_events($1::jsonb) as n', [raw]))[0].n;

const alice = await addUser(db, 'alice@x.test');
const bob = await addUser(db, 'bob@x.test');
const owner = await addUser(db, 'owner@x.test');
await db.query('insert into public.app_admins (user_id) values ($1)', [owner]);
const reset = async () => {
  await db.exec('truncate public.app_events; truncate private.metrics_installs, private.metrics_active, private.metrics_daily, private.metrics_activity_daily, private.metrics_rate, private.metrics_state');
};

// ── what is exposed to whom ──────────────────────────────────────────────────

console.log('privileges and RLS');
await t('app_events, app_admins and every private metrics table have RLS on and no policy at all', async () => {
  const rows = (await db.query(`
    select c.relname, c.relrowsecurity, (select count(*)::int from pg_policy p where p.polrelid = c.oid) policies
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where c.relkind = 'r' and ((s.nspname = 'public' and c.relname in ('app_events', 'app_admins')) or (s.nspname = 'private' and c.relname like 'metrics\\_%'))
    order by c.relname`)).rows;
  eq(rows.length, 8);
  for (const r of rows) {
    if (!r.relrowsecurity) throw new Error(`${r.relname} has RLS off`);
    eq(r.policies, 0, r.relname);
  }
});
await t('anon and authenticated hold no privilege on any of them (not select, not insert, not the sequence)', async () => {
  const tables = ['public.app_events', 'public.app_admins', 'private.metrics_installs', 'private.metrics_active', 'private.metrics_daily', 'private.metrics_activity_daily', 'private.metrics_rate', 'private.metrics_state'];
  for (const role of ['anon', 'authenticated', 'public']) {
    for (const tb of tables) {
      for (const priv of ['select', 'insert', 'update', 'delete']) {
        const ok = role === 'public' ? false : (await one(`select has_table_privilege('${role}', '${tb}', '${priv}') ok`)).ok;
        if (ok) throw new Error(`${role} can ${priv} ${tb}`);
      }
    }
    if (role !== 'public' && (await one(`select has_sequence_privilege('${role}', 'public.app_events_id_seq', 'usage') ok`)).ok) throw new Error(`${role} can use the sequence`);
  }
});
await t('track_events is callable by anon and authenticated; the owner functions only by authenticated; the helpers by nobody', async () => {
  const can = async (role, fn) => (await one(`select has_function_privilege('${role}', '${fn}', 'execute') ok`)).ok;
  eq([await can('anon', 'public.track_events(jsonb)'), await can('authenticated', 'public.track_events(jsonb)')], [true, true]);
  for (const fn of ['public.is_admin()', 'public.admin_metrics_overview(integer)', 'public.admin_metrics_events(date, date, text)']) {
    eq([fn, await can('anon', fn), await can('authenticated', fn)], [fn, false, true]);
  }
  for (const fn of [
    'private.rollup_metrics(date)', 'private.rollup_catch_up(integer)', 'private.sweep_metrics(integer)', 'private.metrics_refresh()', 'private.metrics_left(text, bigint, integer)',
    'private.metrics_add(text, bigint, integer)', 'private.metrics_quota(uuid, uuid, integer, boolean)', 'private.metrics_event_ok(text, jsonb)', 'private.metrics_catalog()', 'private.is_admin_uid(uuid)', 'private.metrics_forget_user()',
  ]) {
    eq([fn, await can('anon', fn), await can('authenticated', fn)], [fn, false, false]);
  }
});
await t('a row holds no IP address, user agent, URL, title or text: the columns are exactly the documented ones', async () => {
  const cols = (await db.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'app_events' order by ordinal_position`)).rows.map((r) => r.column_name);
  eq(cols, ['id', 'at', 'day', 'install_id', 'user_id', 'session_id', 'n', 'name', 'props', 'props_key', 'app_version', 'platform', 'lang', 'tz']);
});
await t('every function that may run as its owner pins search_path', async () => {
  const rows = (await db.query(`
    select p.proname, coalesce(p.proconfig @> array['search_path=""']::text[], false) pinned from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname in ('public', 'private') and (p.proname like 'metrics\\_%' or p.proname in ('track_events', 'is_admin', 'admin_metrics_overview', 'admin_metrics_events', 'sweep_metrics', 'rollup_metrics', 'rollup_catch_up', 'is_admin_uid'))`)).rows;
  if (rows.length < 20) throw new Error(`only found ${rows.length} functions`);
  for (const r of rows) if (!r.pinned) throw new Error(`${r.proname} does not pin search_path`);
});

// ── the only way in ──────────────────────────────────────────────────────────

console.log('track_events');
await t('anon can send events: rows land with the server clock and a null user_id', async () => {
  const i = uuid();
  eq(await call(null, [ev(i, 'app_open'), ev(i, 'section_view', { section: 'notes' })]), 2);
  const rows = (await db.query(`select name, props, user_id, extract(epoch from now() - at)::float s, day::text, props_key from public.app_events where install_id = '${i}' order by id`)).rows;
  eq(rows.map((r) => [r.name, r.props, r.user_id, r.props_key]), [['app_open', {}, null, ''], ['section_view', { section: 'notes' }, null, 'notes']]);
  for (const r of rows) if (r.s < 0 || r.s > 5) throw new Error('not stamped by the server clock');
  eq(rows[0].day, await today());
});
await t('a signed-in caller gets their own account id; a user_id in the payload is ignored (also for anon)', async () => {
  const i = uuid();
  eq(await call(alice, [{ ...ev(i, 'app_open'), user_id: bob }]), 1);
  eq((await one(`select user_id from public.app_events where install_id = '${i}'`)).user_id, alice);
  const j = uuid();
  await call(null, [{ ...ev(j, 'app_open'), user_id: bob }]);
  eq((await one(`select user_id from public.app_events where install_id = '${j}'`)).user_id, null);
});
await t('a client-supplied time is ignored: only the server stamps `at`', async () => {
  const i = uuid();
  await call(null, [{ ...ev(i, 'app_open'), at: '2001-01-01T00:00:00Z', created_at: '2001-01-01T00:00:00Z', day: '2001-01-01' }]);
  eq((await one(`select (at > now() - interval '1 minute') ok from public.app_events where install_id = '${i}'`)).ok, true);
});
await t('neither role can read, write, change or delete the table directly', async () => {
  for (const uid of [null, alice]) {
    await denied(as(db, uid, 'select * from public.app_events'), /permission denied/);
    await denied(as(db, uid, `insert into public.app_events (install_id, session_id, name) values (gen_random_uuid(), gen_random_uuid(), 'app_open')`), /permission denied/);
    await denied(as(db, uid, `update public.app_events set n = 5`), /permission denied/);
    await denied(as(db, uid, 'delete from public.app_events'), /permission denied/);
    await denied(as(db, uid, 'select * from public.app_admins'), /permission denied/);
    await denied(as(db, uid, `insert into public.app_admins (user_id) values ('${uid ?? alice}')`), /permission denied/);
    await denied(as(db, uid, 'select * from private.metrics_daily'), /permission denied/);
    await denied(as(db, uid, 'select private.rollup_catch_up(5)'), /permission denied/);
    await denied(as(db, uid, 'select private.sweep_metrics()'), /permission denied/);
  }
});
await t('an unknown event is dropped without an error, the valid ones in the same batch still go in', async () => {
  const i = uuid();
  eq(await call(null, [ev(i, 'bogus_event'), ev(i, 'app_open'), ev(i, 'APP_OPEN'), ev(i, 'tool_used', { tool: 'qr' })]), 2);
  eq((await db.query(`select name from public.app_events where install_id = '${i}' order by id`)).rows.map((r) => r.name), ['app_open', 'tool_used']);
});
await t('props must be the event’s own keys with short plain values — an address, a URL, a sentence, nesting or a stray key is dropped', async () => {
  const i = uuid();
  const bad = [
    ev(i, 'section_view', { section: 'a@b.co' }),
    ev(i, 'section_view', { section: 'https://x.test/a' }),
    ev(i, 'section_view', { section: 'two words' }),
    ev(i, 'section_view', { section: 'ünïcode' }),
    ev(i, 'section_view', { section: 'x'.repeat(41) }),
    ev(i, 'section_view', { section: { a: 1 } }),
    ev(i, 'section_view', { section: ['a'] }),
    ev(i, 'section_view', { section: null }),
    ev(i, 'section_view', { other: 'notes' }),
    ev(i, 'section_view', { section: 'notes', extra: 'x' }),
    ev(i, 'app_open', { section: 'notes' }),
    ev(i, 'client_error', { kind: 'TypeError', where: 'C:\\Users\\me\\app.js' }),
  ];
  eq(await call(null, bad), 0);
  eq(await events(`install_id = '${i}'`), 0);
  eq(await call(null, [ev(i, 'section_view', { section: 'x'.repeat(40) }), ev(i, 'client_error', { kind: 'TypeError', where: 'NotesView-3f9a2b.js' })]), 2);
});
await t('props_ok itself: at most 4 keys, 512 bytes, only strings of [A-Za-z0-9_.:-], small integers or booleans', async () => {
  const ok = async (p, allowed = ['a', 'b', 'c', 'd', 'e']) => (await one(`select private.metrics_props_ok($1::jsonb, $2::text[]) ok`, [JSON.stringify(p), allowed])).ok;
  eq(await ok({ a: 'x', b: 'y', c: 'z', d: 'w' }), true);
  eq(await ok({ a: 'x', b: 'y', c: 'z', d: 'w', e: 'v' }), false, 'five keys');
  eq([await ok({ a: 5 }), await ok({ a: true }), await ok({ a: -5 }), await ok({ a: 1.5 }), await ok({ a: 1234567 })], [true, true, false, false, false]);
  eq([await ok({ a: 'x:y.z-w_1' }), await ok({ a: 'x y' }), await ok({ a: '' }), await ok({ a: 'x/y' })], [true, false, false, false]);
  eq([await ok([]), await ok('x'), await ok(5)], [false, false, false]);
  eq(await ok({ A: 'x' }), false, 'upper-case key');
});
await t('more than 25 events in one call: only the first 25 are stored', async () => {
  const i = uuid();
  eq(await call(null, Array.from({ length: 40 }, () => ev(i, 'app_open'))), 25);
  eq(await events(`install_id = '${i}'`), 25);
});
await t('anything that is not an array of events (object, string, number, null, empty, huge) is ignored without raising', async () => {
  for (const raw of ['{"a":1}', '"hello"', '42', 'null', '[]', '[1,2,3]', '[null]', '[[]]', '[{}]', '[{"name":"app_open"}]', JSON.stringify([ev(uuid(), 'app_open', {}, { padding: 'x'.repeat(70000) })])]) {
    eq(await callRaw(null, raw), 0, raw.slice(0, 30));
  }
  eq((await as(db, null, 'select public.track_events(null) n'))[0].n, 0);
});
await t('ids must be well-formed v4 UUIDs: a bad install or session id drops the event', async () => {
  const i = uuid();
  eq(await call(null, [ev('not-a-uuid', 'app_open'), ev('00000000-0000-0000-0000-000000000000', 'app_open'), ev(i, 'app_open', {}, { session_id: 'nope' }), ev(i, 'app_open', {}, { session_id: null })]), 0);
  eq(await call(null, [ev(i, 'app_open')]), 1);
});
await t('one call belongs to one install: the first valid id wins, other ids are dropped', async () => {
  const a = uuid();
  const b = uuid();
  eq(await call(null, [ev('x', 'app_open'), ev(a, 'app_open'), ev(b, 'app_open'), ev(a, 'tool_used', { tool: 'qr' })]), 2);
  eq([await events(`install_id = '${a}'`), await events(`install_id = '${b}'`)], [2, 0]);
});
await t('an odd platform, language, time zone or version is stored as null; the event itself is kept', async () => {
  const i = uuid();
  eq(await call(null, [ev(i, 'app_open', {}, { platform: 'safari', lang: 'EN-us', tz: 'Not A Zone', app_version: 'v'.repeat(30) })]), 1);
  const r = await one(`select platform, lang, tz, app_version from public.app_events where install_id = '${i}'`);
  eq([r.platform, r.lang, r.tz, r.app_version], [null, null, null, null]);
});
await t('a count (n) is kept when it is a small integer, otherwise it is 1', async () => {
  const i = uuid();
  await call(null, [ev(i, 'app_open', {}, { n: 7 }), ev(i, 'app_open', {}, { n: 'abc' }), ev(i, 'app_open', {}, { n: 1.5 }), ev(i, 'app_open', {}, { n: -3 }), ev(i, 'app_open', {}, { n: 0 })]);
  eq((await db.query(`select n from public.app_events where install_id = '${i}' order by id`)).rows.map((r) => r.n), [7, 1, 1, 1, 1]);
});
await t('the table refuses what the function would never send (defence in depth: CHECK constraints), and `day` is the UTC day', async () => {
  const bad = (cols, vals) => db.query(`insert into public.app_events (install_id, session_id, ${cols}) values (gen_random_uuid(), gen_random_uuid(), ${vals})`);
  await denied(bad('name', `'bogus'`), /app_events_event/);
  await denied(bad('name, props', `'section_view', '{"section":"a b"}'`), /app_events_event/);
  await denied(bad('name, platform', `'app_open', 'safari'`), /app_events_platform/);
  await denied(bad('name, n', `'app_open', 0`), /app_events_n/);
  await denied(bad('name, tz', `'app_open', 'a b'`), /app_events_tz/);
  await db.query(`insert into public.app_events (install_id, session_id, name, at) values (gen_random_uuid(), gen_random_uuid(), 'app_open', '2026-01-01 23:30:00-05')`);
  eq((await one(`select day::text d from public.app_events order by id desc limit 1`)).d, '2026-01-02');
  await db.query(`delete from public.app_events where at = '2026-01-01 23:30:00-05'`);
});

// ── limits ───────────────────────────────────────────────────────────────────

console.log('limits');
await t('one install may send 600 events an hour; after that events are dropped, quietly — and the rejected calls do not use up its day', async () => {
  const i = uuid();
  let stored = 0;
  for (let k = 0; k < 24; k++) stored += await call(null, Array.from({ length: 25 }, () => ev(i, 'app_open')));
  eq(stored, 600);
  for (let k = 0; k < 5; k++) eq(await call(null, [ev(i, 'app_open')]), 0);
  eq(await sumN(`install_id = '${i}'`), 600);
  eq((await one(`select n from private.metrics_rate where k = 'i:${i}:d'`)).n, 600, 'only what was stored is counted');
});
await t('the hour counter restarts with the next hour, the day counter keeps counting', async () => {
  const i = uuid();
  await call(null, [ev(i, 'app_open')]);
  await db.query(`update private.metrics_rate set n = 600 where k in ('i:${i}:h', 'i:${i}:d')`); // (one event can no longer claim to be 600)
  eq(await call(null, [ev(i, 'app_open')]), 0);
  await db.query(`update private.metrics_rate set b = b - 1 where k = 'i:${i}:h'`);
  eq(await call(null, [ev(i, 'app_open')]), 1);
  eq((await one(`select n from private.metrics_rate where k = 'i:${i}:d'`)).n, 601);
});
await t('5 000 a day per install: the allowance runs out part-way through a batch', async () => {
  const i = uuid();
  await call(null, [ev(i, 'app_open')]);
  await db.query(`update private.metrics_rate set n = 4990 where k = 'i:${i}:d'`);
  eq(await call(null, Array.from({ length: 25 }, () => ev(i, 'tool_used', { tool: 'qr' }))), 10);
  eq(await call(null, [ev(i, 'app_open')]), 0);
});
await t('an account has its own allowance across all its installs (1 500 an hour); another account is unaffected', async () => {
  const carol = await addUser(db, 'carol@x.test');
  const a = uuid();
  const b = uuid();
  await call(carol, [ev(a, 'app_open')]);
  await db.query(`update private.metrics_rate set n = 1495 where k = 'u:${carol}:h'`);
  eq(await call(carol, Array.from({ length: 10 }, () => ev(b, 'app_open'))), 5);
  eq(await call(carol, [ev(a, 'app_open')]), 0);
  eq(await call(bob, [ev(uuid(), 'app_open')]), 1);
});
await t('the whole project has a daily allowance too: once it is used up nobody is stored — a flood of fresh install ids included', async () => {
  const bucket = (await one(`select private.metrics_bucket('d') b`)).b;
  for (let s = 0; s < 8; s++) await db.query(`insert into private.metrics_rate (k, b, n) values ('g:${s}:d', ${bucket}, 125000) on conflict (k) do update set n = 125000, b = ${bucket}`);
  const before = await events();
  const installsBefore = await n('select count(*)::int n from private.metrics_installs');
  let stored = 0;
  for (let k = 0; k < 20; k++) stored += await call(null, [ev(uuid(), 'app_open')]);
  eq(stored, 0);
  eq(await events(), before);
  eq(await n('select count(*)::int n from private.metrics_installs'), installsBefore, 'no install rows for dropped events');
  await db.query(`delete from private.metrics_rate where k like 'g:%'`);
});
await t('brand-new installs have a daily allowance (20 000): an unseen install is refused, a known one still works', async () => {
  const known = uuid();
  await call(null, [ev(known, 'app_open')]);
  const bucket = (await one(`select private.metrics_bucket('d') b`)).b;
  await db.query(`insert into private.metrics_rate (k, b, n) values ('ni:d', ${bucket}, 20000) on conflict (k) do update set n = 20000, b = ${bucket}`);
  const fresh = uuid();
  eq(await call(null, [ev(fresh, 'app_open')]), 0);
  eq(await n(`select count(*)::int n from private.metrics_installs where install_id = '${fresh}'`), 0);
  eq(await call(null, [ev(known, 'app_open')]), 1);
  await db.query(`delete from private.metrics_rate where k = 'ni:d'`);
  eq(await call(null, [ev(fresh, 'app_open')]), 1);
});
await t('the install row follows the caller: first/last day, the account it was signed in as, the latest version/platform/language/time zone', async () => {
  const dave = await addUser(db, 'dave@x.test');
  const i = uuid();
  await call(null, [ev(i, 'app_open', {}, { app_version: '0.1.0', lang: 'en' })]);
  eq(await one(`select user_id, app_version, lang from private.metrics_installs where install_id = '${i}'`), { user_id: null, app_version: '0.1.0', lang: 'en' });
  await call(dave, [ev(i, 'app_open', {}, { app_version: '0.2.0', lang: 'hi', platform: 'firefox', tz: 'Europe/Paris' })]);
  const r = await one(`select user_id, app_version, lang, platform, tz, first_day::text f, last_day::text l from private.metrics_installs where install_id = '${i}'`);
  eq([r.user_id, r.app_version, r.lang, r.platform, r.tz], [dave, '0.2.0', 'hi', 'firefox', 'Europe/Paris']);
  eq([r.f, r.l], [await today(), await today()]);
  await call(null, [ev(i, 'app_open')]); // a guest call later does not unlink it
  eq((await one(`select user_id from private.metrics_installs where install_id = '${i}'`)).user_id, dave);
});

// ── rollups: a fabricated week, with known answers ───────────────────────────

console.log('rollups');
await reset();
const T = await today();
const A = uuid(); // guest throughout
const B = uuid(); // guest at T-3, signed in as alice at T-1 (firefox, Hindi)
const C = uuid(); // signed in as bob from T-2
const D = uuid(); // guest, first seen T-1 (French, Paris)
const E = uuid(); // guest, first seen today (an "other" browser)
const F = uuid(); // first seen T-40, back at T-33 and T-10
const envelopes = new Map([
  [B, { app_version: '0.1.1', platform: 'firefox', lang: 'hi' }],
  [D, { lang: 'fr', tz: 'Europe/Paris' }],
  [E, { platform: 'other' }],
]);
const evt = (install, name, props, extra) => ev(install, name, props, { ...envelopes.get(install), ...extra });
/** Run `fn` (which sends events) and then move what it stored `days` days into the past. */
const onDay = async (days, fn) => {
  const before = (await one('select coalesce(max(id), 0)::int m from public.app_events')).m;
  await fn();
  await db.query(`update public.app_events set at = at - ($1 || ' days')::interval where id > $2`, [String(days), before]);
};
await onDay(40, () => call(null, [evt(F, 'app_open', {}, { app_version: '0.0.9' })]));
await onDay(33, () => call(null, [evt(F, 'app_open')]));
await onDay(10, () => call(null, [evt(F, 'app_open')]));
await onDay(3, async () => {
  await call(null, [evt(A, 'app_open'), evt(A, 'app_open', {}, { session_id: uuid() }), evt(A, 'section_view', { section: 'notes' })]);
  await call(null, [evt(B, 'app_open')]);
});
await onDay(2, async () => {
  await call(null, [evt(A, 'app_open')]);
  await call(bob, [evt(C, 'app_open'), evt(C, 'tool_used', { tool: 'qr' })]);
});
await onDay(1, async () => {
  await call(alice, [evt(B, 'app_open'), evt(B, 'tool_used', { tool: 'qr' }), evt(B, 'client_error', { kind: 'TypeError', where: 'app.js' })]);
  await call(bob, [evt(C, 'app_open')]);
  await call(null, [evt(D, 'app_open')]);
});
await call(null, [evt(A, 'app_open')]);
await call(null, [evt(E, 'app_open')]);
await call(bob, [evt(C, 'app_open'), evt(C, 'client_error', { kind: 'TypeError', where: 'app.js' })]);
// the install rows were stamped "today" when the events went in: put their first/last days where the events are
await db.exec(`update private.metrics_installs i set first_day = s.f, last_day = s.l from (select install_id, min(day) f, max(day) l from public.app_events group by install_id) s where s.install_id = i.install_id`);
const day = async (offset) => (await one(`select ('${T}'::date - ${offset})::text d`)).d;
const D0 = await day(0);
const D1 = await day(1);
const D2 = await day(2);
const D3 = await day(3);
const DF = await day(40);
const overview = async (days) => (await as(db, owner, `select public.admin_metrics_overview(${days}) j`))[0].j;
/** Call the dashboard until it has caught up (a backlog is rolled up ten days per call). */
const settled = async (days) => {
  let out;
  for (let k = 0; k < 20; k++) {
    out = await overview(days);
    if (!out.totals.rollup_pending) return out;
  }
  throw new Error('never caught up');
};

await t('the first dashboard calls roll everything up by themselves (no cron): one row per active day, a person counted once', async () => {
  const first = await overview(60);
  eq(first.totals.rollup_pending, 31, 'events go back 40 days: ten days of the backlog per call');
  const out = await settled(60);
  eq(out.totals.rollup_pending, 0);
  const rows = (await db.query(`select day::text d, installs, users, accounts, guests, sessions, events, new_installs, wau, mau from private.metrics_activity_daily order by day`)).rows;
  const by = Object.fromEntries(rows.map((r) => [r.d, r]));
  // T-3: A (a guest) and B (a guest at the time — but it signed in later, so that is alice): 2 people, 1 account, 1 guest
  eq(by[D3], { d: D3, installs: 2, users: 2, accounts: 1, guests: 1, sessions: 3, events: 4, new_installs: 2, wau: 2, mau: 3 });
  eq(by[D2], { d: D2, installs: 2, users: 2, accounts: 1, guests: 1, sessions: 2, events: 3, new_installs: 1, wau: 3, mau: 4 });
  eq(by[D1], { d: D1, installs: 3, users: 3, accounts: 2, guests: 1, sessions: 3, events: 5, new_installs: 1, wau: 4, mau: 5 });
  eq(by[D0], { d: D0, installs: 3, users: 3, accounts: 1, guests: 2, sessions: 3, events: 4, new_installs: 1, wau: 5, mau: 6 });
  eq(by[DF], { d: DF, installs: 1, users: 1, accounts: 0, guests: 1, sessions: 1, events: 1, new_installs: 1, wau: 1, mau: 1 });
  eq(Object.keys(by).length, 7, 'F’s three days, plus these four');
});
await t('"unique users" count a person once: without the link an install that signed in later would be a guest on one day and an account on the next', async () => {
  const withLink = (await one(`select users from private.metrics_activity_daily where day = '${D3}'`)).users;
  // the naive definition, coalesce(user_id, install_id), per day over the last four days
  const naive = (await one(`select count(distinct coalesce(user_id::text, install_id::text))::int n from public.app_events where day between '${D3}' and '${D0}'`)).n;
  const linked = (await one(`select wau from private.metrics_activity_daily where day = '${D0}'`)).wau;
  eq(withLink, 2);
  eq([naive, linked], [6, 5], 'A, B-as-guest, B-as-alice, bob, D, E against A, alice, bob, D, E');
});
await t('events per name and value per day: the count (n) summed, installs and people distinct', async () => {
  const rows = (await db.query(`select name, props_key k, events::int, installs::int, users::int from private.metrics_daily where day = '${D1}' order by name, props_key`)).rows;
  eq(rows, [
    { name: 'app_open', k: '', events: 3, installs: 3, users: 3 },
    { name: 'client_error', k: 'TypeError|app.js', events: 1, installs: 1, users: 1 },
    { name: 'tool_used', k: 'qr', events: 1, installs: 1, users: 1 },
  ]);
  const t3 = (await db.query(`select name, props_key k, events::int from private.metrics_daily where day = '${D3}' order by name`)).rows;
  eq(t3, [{ name: 'app_open', k: '', events: 3 }, { name: 'section_view', k: 'notes', events: 1 }]);
});
await t('re-running a day changes nothing (idempotent), also when called by hand any number of times', async () => {
  const snapshot = async () => JSON.stringify([(await db.query('select * from private.metrics_daily order by 1,2,3')).rows, (await db.query('select * from private.metrics_activity_daily order by 1')).rows, (await db.query('select * from private.metrics_active order by 1,2')).rows]);
  const before = await snapshot();
  for (let k = 0; k < 3; k++) for (const d of [D3, D2, D1, D0]) await db.query(`select private.rollup_metrics('${d}'::date)`);
  eq(await snapshot(), before);
});
await t('a day in the future, older than the raw retention, or with no raw events at all is left alone', async () => {
  const before = (await one(`select count(*)::int n from private.metrics_activity_daily`)).n;
  await db.query(`select private.rollup_metrics(('${T}'::date + 1))`);
  await db.query(`select private.rollup_metrics(('${T}'::date - 200))`);
  await db.query(`select private.rollup_metrics(('${T}'::date - 20))`); // nothing happened that day
  await db.query(`select private.rollup_metrics(null)`);
  eq((await one(`select count(*)::int n from private.metrics_activity_daily`)).n, before);
});
await t('retention by day-one cohort: D1 / D7 / D30 are counted only once those days are over', async () => {
  const out = await overview(60);
  const by = Object.fromEntries(out.retention.map((r) => [r.day, r]));
  eq(by[DF], { day: DF, size: 1, d1: 0, d7: 1, d30: 1 });
  eq(by[D3], { day: D3, size: 2, d1: 1, d7: null, d30: null });
  eq(by[D2], { day: D2, size: 1, d1: 1, d7: null, d30: null });
  eq(by[D1], { day: D1, size: 1, d1: null, d7: null, d30: null }, 'D1 of yesterday’s cohort is today, which is not over');
  eq(by[D0], { day: D0, size: 1, d1: null, d7: null, d30: null });
  eq(out.retention.length, 5);
});
await t('the overview: totals, a zero-filled series, accounts and guests, sign-ups per day', async () => {
  const out = await overview(10);
  eq(out.range, { from: await day(9), to: D0, days: 10 });
  eq(out.series.length, 10);
  const s = Object.fromEntries(out.series.map((r) => [r.day, r]));
  const profiles = await n('select count(*)::int n from public.profiles');
  eq([s[D0].dau, s[D0].new_installs, s[D0].new_accounts, s[D0].events], [3, 1, profiles, 4], 'every account in this test signed up today');
  eq(s[await day(5)], { day: await day(5), dau: 0, wau: 0, mau: 0, installs: 0, accounts: 0, guests: 0, sessions: 0, events: 0, new_installs: 0, new_accounts: 0 });
  eq(out.totals.accounts, profiles);
  eq([out.totals.dau, out.totals.wau, out.totals.mau, out.totals.new_installs_today, out.totals.installs_ever], [3, 5, 6, 1, 6]);
  eq([out.totals.events_today, out.totals.sessions_today, out.totals.new_accounts_today], [4, 3, profiles]);
  eq([out.totals.active_accounts_30d, out.totals.active_guests_30d], [2, 4], 'alice and bob / A, D, E and F (10 days ago is inside 30)');
  eq(out.totals.stored_events, await events());
});
await t('features: one row per event with events, distinct people and installs over the range, and the per-day counts', async () => {
  const out = await overview(10);
  const f = Object.fromEntries(out.features.map((r) => [r.name, r]));
  eq([f.app_open.events, f.app_open.users, f.app_open.installs], [11, 5, 5], 'F’s app_open 10 days ago is outside a 10-day range');
  eq(f.app_open.days, [0, 0, 0, 0, 0, 0, 3, 2, 3, 3]);
  eq([f.tool_used.events, f.tool_used.users], [2, 2]);
  eq(out.features[0].name, 'app_open', 'busiest first');
  const bd = Object.fromEntries(out.breakdown.map((r) => [`${r.name}:${r.key}`, r]));
  eq(Object.keys(bd).sort(), ['client_error:TypeError|app.js', 'section_view:notes', 'tool_used:qr']);
  eq([bd['tool_used:qr'].events, bd['tool_used:qr'].users], [2, 2]);
});
await t('errors by kind and file with versions, installs and the last day; version / platform / language / time zone splits count installs by their latest value', async () => {
  const out = await overview(30);
  eq(out.errors.map((e) => [e.kind, e.where, e.events, e.installs, e.last_day]), [['TypeError', 'app.js', 2, 2, D0]]);
  eq(out.errors[0].versions.slice().sort(), ['0.1.0', '0.1.1']);
  eq(out.versions.map((v) => [v.value, v.installs]), [['0.1.0', 5], ['0.1.1', 1]]);
  eq(out.platforms.map((v) => [v.value, v.installs]), [['chrome', 4], ['firefox', 1], ['other', 1]]);
  eq(out.langs.map((v) => [v.value, v.installs]), [['en', 4], ['fr', 1], ['hi', 1]]);
  eq(out.timezones.map((v) => [v.value, v.installs]), [['Asia/Kolkata', 5], ['Europe/Paris', 1]]);
});
await t('admin_metrics_events returns the per-day rows, filtered by name and range', async () => {
  const all = (await as(db, owner, `select public.admin_metrics_events(($1::date - 60), null) j`, [T]))[0].j;
  eq(all.length, 12, 'F’s three days, then 2 + 2 + 3 + 2');
  eq((await as(db, owner, `select jsonb_array_length(public.admin_metrics_events(null, null)) n`))[0].n, 10, 'by default the last 30 days');
  const some = (await as(db, owner, `select public.admin_metrics_events($1::date, $2::date, 'tool_used') j`, [D2, D0]))[0].j;
  eq(some.map((r) => [r.day, r.name, r.key, r.events, r.users]), [[D1, 'tool_used', 'qr', 1, 1], [D2, 'tool_used', 'qr', 1, 1]]);
  eq((await as(db, owner, `select jsonb_array_length(public.admin_metrics_events('2000-01-01', '2000-02-01')) n`))[0].n, 0);
  eq((await as(db, owner, `select jsonb_array_length(public.admin_metrics_events('2000-01-01', null, 'nope')) n`))[0].n, 0);
});
await t('p_days is clamped to 1…90 and defaults to 30', async () => {
  const days = async (arg) => (await as(db, owner, `select (public.admin_metrics_overview(${arg}) -> 'range' ->> 'days')::int d`))[0].d;
  eq([await days('0'), await days('-5'), await days('1000'), await days('null'), await days('7')], [1, 1, 90, 30, 7]);
  eq((await as(db, owner, "select (public.admin_metrics_overview() -> 'range' ->> 'days')::int d"))[0].d, 30);
});
await t('the dashboard picks up events sent after its last refresh (the refresh runs at most every 2 minutes)', async () => {
  const i = uuid();
  await call(null, [ev(i, 'camera_opened')]);
  const stale = await overview(7);
  eq(stale.features.some((f) => f.name === 'camera_opened'), false, 'refreshed less than 2 minutes ago: still the old numbers');
  await db.query(`update private.metrics_state set at = now() - interval '3 minutes' where k = 'rollup'`);
  const fresh = await overview(7);
  eq(fresh.features.find((f) => f.name === 'camera_opened')?.events, 1);
});
await t('a backlog is rolled up in steps (10 days a call): the answer says how many days are still to go, and it ends at 0', async () => {
  await db.exec(`delete from private.metrics_state; delete from private.metrics_daily; delete from private.metrics_activity_daily; delete from private.metrics_active;`);
  const first = (await overview(90)).totals.rollup_pending;
  eq(first, 31);
  let p = first;
  const seen = [first];
  for (let k = 0; k < 10 && p > 0; k++) {
    p = (await overview(90)).totals.rollup_pending;
    seen.push(p);
  }
  eq(seen, [31, 23, 15, 7, 0], 'each call starts one day back (the last day may have been partial) and takes ten');
  eq((await one(`select users from private.metrics_activity_daily where day = '${D0}'`)).users, 4, 'A, E, bob and the install that sent camera_opened above');
});
await t('a day whose raw events have gone keeps the numbers it already had', async () => {
  await db.query(`delete from public.app_events where day = '${D2}'`);
  await db.query(`select private.rollup_metrics('${D2}')`);
  eq((await one(`select users, wau from private.metrics_activity_daily where day = '${D2}'`)), { users: 2, wau: 3 });
  eq(await n(`select count(*)::int n from private.metrics_daily where day = '${D2}'`), 2);
});


console.log('the owner’s functions');
await t('only people in app_admins may call them: everyone else — signed in or not — is refused, with nothing in the message', async () => {
  for (const fn of ['public.admin_metrics_overview(7)', `public.admin_metrics_events(null, null)`]) {
    for (const uid of [alice, bob]) {
      try {
        await as(db, uid, `select ${fn}`);
        throw new Error('allowed');
      } catch (e) {
        eq([e.message, e.code], ['not_admin', '42501'], fn);
      }
    }
    await denied(as(db, null, `select ${fn}`), /permission denied for function/);
  }
});
await t('is_admin() is true for the owner only (and anon cannot ask)', async () => {
  eq(await as(db, owner, 'select public.is_admin() a'), [{ a: true }]);
  eq(await as(db, alice, 'select public.is_admin() a'), [{ a: false }]);
  await denied(as(db, null, 'select public.is_admin()'), /permission denied/);
});
await t('app_admins only takes real users, and an admin who is deleted loses the role', async () => {
  await denied(db.query(`insert into public.app_admins (user_id) values (gen_random_uuid())`), /foreign key|violates/);
  const temp = await addUser(db, 'temp-admin@x.test');
  await db.query('insert into public.app_admins (user_id) values ($1)', [temp]);
  eq(await as(db, temp, 'select public.is_admin() a'), [{ a: true }]);
  await db.query('delete from auth.users where id = $1', [temp]);
  eq(await n(`select count(*)::int n from public.app_admins where user_id = '${temp}'`), 0);
});
await t('deleting an account deletes its events and unlinks its installs (the guest rows of the same install stay, anonymous)', async () => {
  const doomed = await addUser(db, 'doomed@x.test');
  const i = uuid();
  await call(null, [ev(i, 'app_open')]);
  await call(doomed, [ev(i, 'tool_used', { tool: 'qr' })]);
  eq(await events(`user_id = '${doomed}'`), 1);
  await db.query('delete from auth.users where id = $1', [doomed]);
  eq(await events(`user_id = '${doomed}'`), 0);
  eq(await events(`install_id = '${i}'`), 1);
  eq((await one(`select user_id from private.metrics_installs where install_id = '${i}'`)).user_id, null);
});

// ── retention of the data itself ─────────────────────────────────────────────

console.log('retention and budgets');
await t('raw events older than 90 days are deleted, the 90th day is kept', async () => {
  await reset();
  const i = uuid();
  await call(null, [ev(i, 'app_open'), ev(i, 'app_open'), ev(i, 'app_open')]);
  const ids = (await db.query(`select id from public.app_events order by id`)).rows.map((r) => r.id);
  await db.query(`update public.app_events set at = now() - interval '91 days' where id = $1`, [ids[0]]);
  await db.query(`update public.app_events set at = now() - interval '90 days' where id = $1`, [ids[1]]);
  await db.query('select private.sweep_metrics()');
  eq((await db.query('select id from public.app_events order by id')).rows.map((r) => r.id), ids.slice(1));
});
await t('"active that day" records live 120 days, idle installs likewise; daily counts and rate counters age out on their own schedule', async () => {
  await db.exec(`
    insert into private.metrics_active (day, install_id, sessions, events) values (current_date - 121, gen_random_uuid(), 1, 1), (current_date - 119, gen_random_uuid(), 1, 1);
    insert into private.metrics_installs (install_id, first_day, last_day) values (gen_random_uuid(), current_date - 300, current_date - 121), (gen_random_uuid(), current_date - 300, current_date - 5);
    insert into private.metrics_daily (day, name, props_key, events, installs, users) values (current_date - 801, 'app_open', '', 1, 1, 1), (current_date - 799, 'app_open', '', 1, 1, 1);
    insert into private.metrics_rate (k, b, n) values ('i:old:h', private.metrics_bucket('h') - 5, 1), ('i:new:h', private.metrics_bucket('h') - 1, 1), ('i:old:d', private.metrics_bucket('d') - 3, 1), ('i:new:d', private.metrics_bucket('d') - 1, 1);
  `);
  await db.query('select private.sweep_metrics()');
  eq(await n(`select count(*)::int n from private.metrics_active where day < current_date - 120`), 0);
  eq(await n(`select count(*)::int n from private.metrics_active where day = current_date - 119`), 1);
  eq(await n(`select count(*)::int n from private.metrics_installs where last_day < current_date - 120`), 0);
  eq(await n(`select count(*)::int n from private.metrics_installs where last_day = current_date - 5`), 1);
  eq(await n(`select count(*)::int n from private.metrics_daily where day < current_date - 800`), 0);
  eq(await n(`select count(*)::int n from private.metrics_daily where day = current_date - 799`), 1);
  eq((await db.query(`select k from private.metrics_rate where k in ('i:old:h', 'i:new:h', 'i:old:d', 'i:new:d') order by k`)).rows.map((r) => r.k), ['i:new:d', 'i:new:h']);
});
await t('a sweep inside someone’s request is bounded: each statement deletes at most the batch it is given', async () => {
  const i = uuid();
  await call(null, Array.from({ length: 10 }, (_, k) => ev(i, 'app_open', {}, { n: 1 + (k % 2) })));
  await db.query(`update public.app_events set at = now() - interval '100 days' where install_id = '${i}'`);
  eq(await events(`install_id = '${i}'`), 10);
  await db.query('select private.sweep_metrics(3)');
  eq(await events(`install_id = '${i}'`), 7);
  await db.query('select private.sweep_metrics(1000)');
  eq(await events(`install_id = '${i}'`), 0);
});
await t('track_events tidies up after itself, at most once every 6 hours (no cron needed)', async () => {
  const old = uuid();
  await call(null, [ev(old, 'app_open')]);
  await db.query(`update public.app_events set at = now() - interval '200 days' where install_id = '${old}'`);
  await db.query(`delete from private.metrics_state where k = 'sweep'`);
  await call(null, [ev(uuid(), 'app_open')]);
  const first = (await one(`select at from private.metrics_state where k = 'sweep'`)).at;
  eq(await events(`install_id = '${old}'`), 0, 'the old rows went with the first call after the sweep was due');
  const again = uuid();
  await call(null, [ev(again, 'app_open')]);
  await db.query(`update public.app_events set at = now() - interval '200 days' where install_id = '${again}'`);
  await call(null, [ev(uuid(), 'app_open')]);
  eq(await events(`install_id = '${again}'`), 1, 'not again within the 6 hours');
  eq((await one(`select at from private.metrics_state where k = 'sweep'`)).at.toISOString(), first.toISOString());
  await db.query(`update private.metrics_state set at = now() - interval '7 hours' where k = 'sweep'`);
  await call(null, [ev(uuid(), 'app_open')]);
  eq(await events(`install_id = '${again}'`), 0, 'but once the 6 hours are over, it does');
});
await t('row budgets: a flood the limits did not catch still cannot grow a table past its budget (the oldest rows go first)', async () => {
  // a smaller budget, the way the owner would tune it: edit the number, run `create or replace`
  const tuned = sql
    .match(/create or replace function private\.metrics_limit[\s\S]*?\n\$\$;/)[0]
    .replace(`'raw_rows' then 600000`, `'raw_rows' then 5`)
    .replace(`'active_rows' then 400000`, `'active_rows' then 4`)
    .replace(`'install_rows' then 300000`, `'install_rows' then 3`);
  await db.exec(tuned);
  await reset();
  const installs = Array.from({ length: 8 }, () => uuid());
  for (const i of installs) await call(null, [ev(i, 'app_open'), ev(i, 'app_open', {}, { session_id: uuid() })]);
  for (let d = 0; d < 8; d++) await db.query(`insert into private.metrics_active (day, install_id, sessions, events) values (current_date - ${d}, '${installs[d]}', 1, 1)`);
  eq(await events(), 16);
  await db.query('select private.sweep_metrics(1000)');
  eq(await events(), 5);
  const span = await one(`select (max(id) - min(id))::int s from public.app_events`);
  eq(span.s, 4, 'the newest five stay');
  eq(await n('select count(*)::int n from private.metrics_active'), 4);
  eq((await one(`select min(day)::text d from private.metrics_active`)).d, await day(3), 'and of the active-day rows the newest four');
  eq(await n('select count(*)::int n from private.metrics_installs'), 3);
  await db.exec(sql); // the migration runs again: the real budgets are back
  eq((await one(`select private.metrics_limit('raw_rows') v`)).v, 600000);
});
await t('the rollup folds a flood of made-up values into "(other)" instead of growing without end', async () => {
  await reset();
  const i = uuid();
  for (let k = 0; k < 4; k++) await call(null, Array.from({ length: 25 }, (_, j) => ev(i, 'tool_used', { tool: `made-up-${k * 25 + j}` })));
  await call(null, [ev(i, 'tool_used', { tool: 'qr' }, { n: 50 })]);
  await db.query(`select private.rollup_metrics(current_date)`);
  const rows = (await db.query(`select props_key k, events::int from private.metrics_daily where name = 'tool_used' order by events desc, props_key`)).rows;
  eq(rows.length, 81, '80 values and one "(other)"');
  eq(rows[0], { k: 'qr', events: 50 });
  eq(rows.find((r) => r.k === '(other)'), { k: '(other)', events: 21 }, '100 made-up values + qr, 80 kept → the 21 beyond the cap');
});

// ── the catalog, the migration, the hosted rollout ───────────────────────────

console.log('catalog, migration, hosted rollout');
await t('the DB allow-list and src/lib/analytics/events.ts list exactly the same events with the same props keys', async () => {
  const rows = (await db.query(`select name, keys from private.metrics_catalog() order by name`)).rows;
  const ts = Object.entries(EVENT_CATALOG)
    .map(([name, spec]) => ({ name, keys: Object.keys(spec) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  eq(rows.map((r) => r.name), ts.map((r) => r.name).sort());
  const byName = Object.fromEntries(rows.map((r) => [r.name, r.keys]));
  for (const e of ts) eq(byName[e.name], e.keys, e.name);
  eq(rows.length, 40);
});
await t('every event of the app’s catalog is accepted with its valid values (so a new style, tool or section is never refused)', async () => {
  await reset();
  const i = uuid();
  const list = [];
  for (const [name, spec] of Object.entries(EVENT_CATALOG)) {
    const props = {};
    for (const [k, s] of Object.entries(spec)) props[k] = s.kind === 'oneOf' ? s.values[0] : s.kind === 'slug' ? 'brand-new_style2' : s.kind === 'ident' ? 'ChunkLoadError' : 'NotesView-3f9a2b.js';
    list.push(ev(i, name, props));
  }
  let stored = 0;
  for (let k = 0; k < list.length; k += 25) stored += await call(null, list.slice(k, k + 25));
  eq(stored, list.length);
});
await t('the migration can run again and again: nothing is duplicated or lost, and the tables keep their rows', async () => {
  const before = JSON.stringify([await events(), await n('select count(*)::int n from private.metrics_installs'), await n('select count(*)::int n from pg_policy where polrelid = \'public.app_events\'::regclass')]);
  await db.exec(sql);
  await db.exec(sql);
  eq(JSON.stringify([await events(), await n('select count(*)::int n from private.metrics_installs'), await n('select count(*)::int n from pg_policy where polrelid = \'public.app_events\'::regclass')]), before);
  eq(await n(`select count(*)::int n from pg_trigger where tgname = 'metrics_forget_user_trg'`), 1);
  eq((await one(`select has_function_privilege('anon', 'public.track_events(jsonb)', 'execute') ok`)).ok, true);
  eq((await one(`select has_function_privilege('anon', 'public.admin_metrics_overview(integer)', 'execute') ok`)).ok, false);
});
await t('without pg_cron it schedules nothing; with it, two jobs — one each — however often it runs', async () => {
  eq(await n(`select count(*)::int n from pg_extension where extname = 'pg_cron'`), 0);
  const fake = await boot();
  await fake.exec(`
    create schema cron;
    create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
    create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
      insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid $$;
    create function cron.unschedule(job_id bigint) returns boolean language sql as $$
      with d as (delete from cron.job where jobid = job_id returning 1) select exists (select 1 from d) $$;
    insert into pg_extension (oid, extname, extowner, extnamespace, extrelocatable, extversion) values (900001, 'pg_cron', 10, 2200, false, '1.6');
  `);
  await fake.exec(sql);
  await fake.exec(sql);
  await fake.exec(sql);
  const jobs = (await fake.query('select jobname, schedule, command from cron.job order by jobname')).rows;
  eq(jobs, [
    { jobname: 'pact-metrics-rollup', schedule: '*/15 * * * *', command: 'select private.metrics_rollup_job()' },
    { jobname: 'pact-metrics-sweep', schedule: '23 3 * * *', command: 'select private.metrics_sweep_job()' },
  ]);
  // …and what the jobs run works
  await fake.exec('select private.metrics_rollup_job(); select private.metrics_sweep_job();');
  await fake.close?.();
});
await t('supabase/pending-setup.sql carries this migration word for word, and brings a hosted-like database up to the same state — twice over', async () => {
  const pending = fs.readFileSync(PENDING, 'utf8');
  const body = sql.slice(sql.indexOf('-- pact: first-party usage metrics')).trim();
  if (!pending.includes(body)) throw new Error('pending-setup.sql does not contain the migration as it is now (paste it again)');
  const staged = fs.mkdtempSync(path.join(os.tmpdir(), 'pact-staged-'));
  const dir = new URL('../migrations/', import.meta.url).pathname;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql') && f < '20261119')) fs.copyFileSync(dir + f, path.join(staged, f));
  process.env.PACT_MIGRATIONS = staged;
  const { boot: bootStaged } = await import('./setup.mjs?staged-metrics');
  const hosted = await bootStaged();
  delete process.env.PACT_MIGRATIONS;
  eq((await hosted.query(`select count(*)::int n from pg_proc where proname = 'track_events'`)).rows[0].n, 0);
  await hosted.exec(pending);
  await hosted.exec(pending);
  const i = uuid();
  const r = await as(hosted, null, 'select public.track_events($1::jsonb) n', [JSON.stringify([ev(i, 'app_open'), ev(i, 'tool_used', { tool: 'qr' })])]);
  eq(r[0].n, 2);
  const admin = await addUser(hosted, 'owner@hosted.test');
  await hosted.query('insert into public.app_admins (user_id) values ($1)', [admin]);
  eq((await as(hosted, admin, 'select (public.admin_metrics_overview(7) -> \'totals\' ->> \'events_today\')::int e'))[0].e, 2);
  const names = async (d) => (await d.query(`select name from private.metrics_catalog() order by name`)).rows.map((x) => x.name);
  eq(await names(hosted), await names(db));
  fs.rmSync(staged, { recursive: true, force: true });
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
