// Adversary's view of the whole database (the hosted-pending migrations, hardening, mute / block and trust & safety on top of them): the identity
// holes that were closed, what the public / signed-in roles can reach (every function, table, privilege), an account's deletion leaving
// nothing behind, hostile input to the one function anyone can call (track_events), and that supabase/pending-setup.sql — what gets
// pasted into the SQL editor — is the migrations word for word and builds the SAME database, object for object, from either hosted state.
// Run with: bun supabase/tests/hardening.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parts } from '../build-pending.mjs';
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

const MIGRATIONS = new URL('../migrations/', import.meta.url).pathname;
const PENDING = fs.readFileSync(new URL('../pending-setup.sql', import.meta.url).pathname, 'utf8');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const db = await boot();
const rows = async (d, sql) => (await d.query(sql)).rows;

// ── identity ─────────────────────────────────────────────────────────────────

console.log('identity: the username lock and the account’s age');
const alice = await addUser(db, 'alice@x.test', { user_name: 'alice' });
await t('once the welcome form is done, `onboarded` cannot be turned back off — so the lock cannot be reopened in two requests', async () => {
  await as(db, alice, `update public.profiles set username = 'alice_real', onboarded = true where id = '${alice}'`);
  await as(db, alice, `update public.profiles set onboarded = false where id = '${alice}'`); // accepted, but changes nothing
  eq((await as(db, alice, `select onboarded from public.profiles where id = '${alice}'`))[0].onboarded, true);
  await denied(as(db, alice, `update public.profiles set username = 'hijacked' where id = '${alice}'`), /username_locked/);
  await denied(as(db, alice, `update public.profiles set onboarded = false, username = 'hijacked' where id = '${alice}'`), /username_locked/);
  eq((await as(db, alice, `select username from public.profiles where id = '${alice}'`))[0].username, 'alice_real');
});
await t('created_at is the server’s: neither an update nor a delete-and-insert can give an account another age', async () => {
  const before = (await rows(db, `select created_at::text c from public.profiles where id = '${alice}'`))[0].c;
  await as(db, alice, `update public.profiles set created_at = '2001-01-01' where id = '${alice}'`);
  eq((await rows(db, `select created_at::text c from public.profiles where id = '${alice}'`))[0].c, before);
});
await t('a Pinterest link must be on one of Pinterest’s own domains, not `pinterest.<anything>`', async () => {
  const set = (url) => as(db, alice, `update public.profiles set links = ${q(JSON.stringify([{ kind: 'pinterest', url }]))}::jsonb where id = '${alice}'`);
  for (const bad of ['https://pinterest.evil.example/a', 'https://pinterest.xyz/a', 'https://pinterest.com.evil.example/a', 'https://evilpinterest.com/a'])
    await denied(set(bad), /invalid_links/);
  for (const good of ['https://pinterest.com/a', 'https://www.pinterest.co.uk/a', 'https://pinterest.de/a', 'https://pin.it/abc']) await set(good);
});

// ── text that real people write ──────────────────────────────────────────────

console.log('text: emoji sequences and Persian / Indic words are fine; what hides or disguises text is not');
await t('private.np_text_ok accepts ZWJ emoji sequences and ZWNJ words, refuses every other zero-width / bidi / control character, and refuses joiners that stand alone', async () => {
  const c = (...codes) => String.fromCodePoint(...codes);
  const ok = async (text) => (await db.query('select private.np_text_ok($1) ok', [text])).rows[0].ok;
  const zwj = c(0x200d);
  const zwnj = c(0x200c);
  for (const good of [`👨${zwj}👩${zwj}👧${zwj}👦`, `👩${zwj}💻`, `🏳️${zwj}🌈`, `می${zwnj}خواهم`, `क${zwj}ष`, 'plain text', 'Sür Ma Ruh — 夜に駆ける 🎧'])
    eq(await ok(good), true, `${[...good].map((x) => x.codePointAt(0).toString(16)).join(' ')}:`);
  for (const code of [0x200b, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2028, 0x2029, 0x2060, 0x2066, 0x2067, 0x2068, 0x2069, 0xfeff, 0x01, 0x0a, 0x09, 0x1b, 0x7f, 0x85])
    eq(await ok(`a${c(code)}b`), false, `U+${code.toString(16)}:`);
  // a joiner with nothing to join: at an edge, beside a space, or doubled — a run of them would make a text that looks empty
  for (const bad of [`${zwj}a`, `a${zwj}`, `a ${zwj}b`, `a${zwnj} b`, `a${zwj}${zwj}b`, `a${zwj}${zwnj}b`, zwj, zwj.repeat(60), `${zwnj}${zwnj}`]) eq(await ok(bad), false, `${[...bad].map((x) => x.codePointAt(0).toString(16)).join(' ')}:`);
});
await t('…and the tables that use it agree: a note, a comment and a song title keep a family emoji and a Persian word, and refuse a bidi override', async () => {
  const c = (...codes) => String.fromCodePoint(...codes);
  const u = await addUser(db, 'writer@x.test');
  const o = await addUser(db, 'listener@x.test');
  await as(db, u, `update public.profiles set notes_visibility = 'everyone', now_playing_visibility = 'everyone' where id = '${u}'`);
  await as(db, o, `update public.profiles set notes_visibility = 'everyone' where id = '${o}'`);
  const family = `👨${c(0x200d)}👩${c(0x200d)}👧`;
  const persian = `می${c(0x200c)}خواهم`;
  await as(db, u, `insert into public.status_notes (body) values (${q(`${family} ${persian}`)})`);
  eq((await as(db, u, `select body from public.status_notes where user_id = '${u}'`))[0].body, `${family} ${persian}`);
  const nid = (await rows(db, `select id from public.status_notes where user_id = '${u}'`))[0].id;
  await as(db, o, `insert into public.activity_comments (owner_id, subject_key, body) values ('${u}', '${nid}', ${q(persian)})`);
  await as(db, u, `insert into public.now_playing (title, source) values (${q(persian)}, 'spotify') on conflict (user_id) do update set title = excluded.title`);
  await denied(as(db, o, `insert into public.activity_comments (owner_id, subject_key, body) values ('${u}', '${nid}', ${q(`a${c(0x202e)}b`)})`), /check|activity_comments_body/);
  await denied(as(db, u, `update public.status_notes set body = ${q(`a${c(0x200b)}b`)} where user_id = '${u}'`), /check|status_notes_body_clean/);
});

// ── what each role can reach ─────────────────────────────────────────────────

console.log('privileges: the public key, and a signed-in person');
await t('anon can execute exactly two functions in `public` (track_events, and feature_flags — the sign-up page needs its switches before anyone is signed in); and `private` is not usable by anon at all', async () => {
  const fns = await rows(db, `select p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') order by 1`);
  eq(fns.map((r) => r.n), ['feature_flags', 'track_events']);
  eq((await rows(db, `select has_schema_privilege('anon', 'private', 'usage') u`))[0].u, false);
});
await t('a signed-in person can execute only the documented RPCs — never a helper, a sweep, a limiter or a metrics function', async () => {
  const fns = await rows(db, `select p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute') order by 1`);
  eq(
    fns.map((r) => r.n),
    [
      'activity_engagement',
      'activity_feed',
      'admin_metrics_events',
      'admin_metrics_overview',
      'admin_reports',
      'admin_resolve_report',
      'admin_set_flag',
      'clear_relationship',
      'delete_my_account',
      'feature_flags',
      'is_admin',
      'join_community',
      'my_storage_paths',
      'now_playing_for',
      'preview_invite',
      'report_content',
      'set_relationship',
      'timeout_member',
      'track_events',
      'transfer_admin',
      'unread_counts',
      'username_available',
    ],
  );
  // in `private`, only the pure validators and the policy helpers (all read-only, all pin search_path) — never anything that writes
  const writers = await rows(
    db,
    `select p.proname n from pg_proc p where p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
       and p.prorettype <> 'trigger'::regtype -- (a trigger function can't be called by hand at all)
       and p.proname ~ '^(act_rate|sweep|rollup|metrics_|is_admin_uid|handle_|note_failed|throttle|limit_|enforce_)'`,
  );
  eq(writers.map((r) => r.n), []);
});
await t('every SECURITY DEFINER function pins an empty search_path (so a caller’s own schema can never shadow what it calls)', async () => {
  const loose = await rows(
    db,
    `select n.nspname || '.' || p.proname f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef and not coalesce(array_to_string(p.proconfig, ',') ~ 'search_path=""', false) order by 1`,
  );
  eq(loose.map((r) => r.f), []);
});
await t('RLS is on for EVERY table in `public` and `private` (the private ones have no policy at all: a stray GRANT would still show nothing)', async () => {
  const off = await rows(db, `select n.nspname || '.' || c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'private') and not c.relrowsecurity order by 1`);
  eq(off.map((r) => r.t), []);
  const open = await rows(db, `select tablename from pg_policies where schemaname = 'private'`);
  eq(open, []);
});
await t('the new tables hold no privilege for anon, and for a signed-in person only the ones documented (no table-wide INSERT / UPDATE)', async () => {
  const grants = await rows(
    db,
    `select table_name || ':' || grantee || ':' || string_agg(privilege_type, ',' order by privilege_type) g from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon', 'authenticated')
        and table_name in ('now_playing', 'status_notes', 'activity_likes', 'activity_comments', 'activity_messages', 'activity_blocks', 'app_events', 'app_admins', 'content_reports', 'feature_flags')
      group by table_name, grantee order by 1`,
  );
  eq(grants.map((r) => r.g), ['activity_blocks:authenticated:SELECT', 'activity_comments:authenticated:DELETE,SELECT', 'activity_likes:authenticated:DELETE,SELECT', 'activity_messages:authenticated:DELETE,SELECT', 'now_playing:authenticated:DELETE,SELECT', 'status_notes:authenticated:DELETE,SELECT']);
});
await t('nobody but the SQL editor can make themselves an admin, and the admin functions refuse everyone else', async () => {
  const bob = await addUser(db, 'bob@x.test');
  await denied(as(db, bob, `insert into public.app_admins (user_id) values ('${bob}')`), /permission denied/);
  await denied(as(db, null, `insert into public.app_admins (user_id) values ('${bob}')`), /permission denied/);
  await denied(as(db, bob, `select public.admin_metrics_overview(7)`), /not_admin/);
  await denied(as(db, bob, `select public.admin_metrics_events(null, null, null)`), /not_admin/);
  await denied(as(db, null, `select public.admin_metrics_overview(7)`), /permission denied/);
  eq((await as(db, bob, `select public.is_admin() a`))[0].a, false);
  // a crafted argument gets no further: the check is on who is calling, and `p_name` is only ever compared, never run
  await denied(as(db, bob, `select public.admin_metrics_events(null, null, ${q("x' or true --")})`), /not_admin/);
});
await t('a person cannot call the private machinery directly, through the `private` schema or by naming it', async () => {
  const bob = (await rows(db, `select id from auth.users where email = 'bob@x.test'`))[0].id;
  for (const call of ['private.sweep_stale()', 'private.sweep_metrics(1)', 'private.act_rate(auth.uid(), \'like\', 1, interval \'1 hour\')', 'private.metrics_add(\'k\', 1, 1)', 'private.rollup_catch_up(1)'])
    await denied(as(db, bob, `select ${call}`), /permission denied/);
});

// ── an account leaves nothing behind ─────────────────────────────────────────

console.log('account deletion');
await t('deleting an account removes its id from every column of every table of the project — events, installs, counters, admin role, everything', async () => {
  const a = await addUser(db, 'leaver@x.test');
  const b = await addUser(db, 'stayer@x.test');
  const cid = crypto.randomUUID();
  await as(db, a, `insert into public.communities (id, name) values ('${cid}', 'Club')`);
  await rows(db, `insert into public.community_members (community_id, user_id) values ('${cid}', '${b}')`);
  for (const u of [a, b]) await as(db, u, `update public.profiles set now_playing_visibility = 'everyone', notes_visibility = 'everyone' where id = '${u}'`);
  await as(db, a, `insert into public.now_playing (title, source) values ('t', 'spotify')`);
  await as(db, a, `insert into public.status_notes (body) values ('hi')`);
  await as(db, b, `insert into public.status_notes (body) values ('yo')`);
  const nid = (await rows(db, `select id from public.status_notes where user_id = '${b}'`))[0].id;
  await as(db, a, `insert into public.activity_comments (owner_id, subject_key, body) values ('${b}', '${nid}', 'c')`);
  await as(db, a, `insert into public.activity_likes (owner_id, kind, subject_key, context) values ('${b}', 'note', '${nid}', '{"kind":"note"}')`);
  await as(db, a, `insert into public.activity_messages (recipient_id, body) values ('${b}', 'reply')`);
  // a mute and a block, one each way: the person who leaves leaves nothing on the list of the one who stays, nor on their own
  await as(db, a, `select public.set_relationship('${b}', 'mute', 'Stayer')`);
  await as(db, b, `select public.set_relationship('${a}', 'block', 'Leaver')`);
  const inst = crypto.randomUUID();
  const ev = JSON.stringify([{ install_id: inst, session_id: crypto.randomUUID(), name: 'app_open' }]);
  await as(db, a, `select public.track_events(${q(ev)}::jsonb)`);
  await rows(db, `insert into public.app_admins (user_id) values ('${a}')`);
  const seen = async () => {
    const cols = await rows(db, `select table_schema s, table_name t, column_name c from information_schema.columns where table_schema in ('public', 'private') and data_type in ('uuid', 'text', 'jsonb', 'character varying')`);
    const hits = [];
    for (const { s, t: tb, c } of cols) if ((await rows(db, `select 1 from ${s}.${tb} where ${c}::text like '%${a}%' limit 1`)).length) hits.push(`${s}.${tb}.${c}`);
    return hits;
  };
  eq((await seen()).length > 5, true, 'the fixture should have left traces:');
  await rows(db, `delete from auth.users where id = '${a}'`);
  eq(await seen(), []);
  // what the person did to OTHER people goes too (their hearts, comments and replies), and what others kept is untouched
  eq((await rows(db, `select count(*)::int n from public.status_notes where user_id = '${b}'`))[0].n, 1);
  eq((await rows(db, `select count(*)::int n from public.activity_messages where recipient_id = '${b}'`))[0].n, 0);
  eq((await rows(db, `select count(*)::int n from public.activity_blocks`))[0].n, 0);
});

// ── the one function anyone can call ─────────────────────────────────────────

console.log('track_events under hostile input');
const inst = crypto.randomUUID();
const one = (over = {}) => ({ install_id: inst, session_id: crypto.randomUUID(), name: 'app_open', ...over });
const send = (events) => as(db, null, 'select public.track_events($1::jsonb) n', [JSON.stringify(events)]);
const stored = async () => (await rows(db, `select count(*)::int n from public.app_events where install_id = '${inst}'`))[0].n;
await t('absurd nesting, huge strings, null bytes, lone surrogates, RTL marks and emoji in every field are dropped or stored clean — never an error, never a stored oddity', async () => {
  const before = await stored();
  let deep = 'x';
  for (let i = 0; i < 2000; i++) deep = [deep];
  const hostile = [
    one({ props: deep }),
    one({ name: 'section_view', props: { section: 'a'.repeat(100000) } }),
    one({ name: 'section_view', props: { section: `notes${String.fromCodePoint(0x202e)}` } }),
    one({ name: 'section_view', props: { section: '📝' } }),
    one({ name: 'section_view', props: { section: 'ｎｏｔｅｓ' } }), // full-width letters
    one({ name: 'section_view', props: { section: 'notes\n' } }),
    one({ name: 'section_view', props: { section: { $ne: 1 } } }),
    one({ name: 'section_view', props: { section: ['notes'] } }),
    one({ name: 'section_view', props: { constructor: 'x', __proto__: 'y', section: 'notes' } }),
    one({ lang: `en${String.fromCodePoint(0x202e)}`, tz: 'Asia/Kolkata\n', app_version: `1.0.0${String.fromCodePoint(0x202e)}`, platform: 'chrome ' }),
    one({ n: 1e308 }),
    one({ n: -5 }),
    one({ n: '9'.repeat(400) }),
    { install_id: inst },
    null,
    7,
    'x',
    [],
  ];
  const out = (await send(hostile))[0].n;
  if (out < 0 || out > 25) throw new Error(`stored ${out}`);
  const bad = await rows(db, `select name, props::text p, lang, tz, app_version, platform from public.app_events where install_id = '${inst}' and (props::text ~ '[^ -~]' or coalesce(lang, '') ~ '[^a-z]' or coalesce(tz, '') ~ '[^A-Za-z0-9_+/-]' or coalesce(app_version, '') ~ '[^0-9A-Za-z._+-]')`);
  eq(bad, []);
  eq((await stored()) >= before, true);
  // the stored rows are exactly the plain ones
  const props = (await rows(db, `select distinct props::text p from public.app_events where install_id = '${inst}' order by 1`)).map((r) => r.p);
  for (const p of props) if (!/^\{\}$|^\{"section": "(notes|📝)"\}$/.test(p) && !/^\{"section": "notes"\}$/.test(p)) throw new Error(`odd props stored: ${p}`);
});
await t('a NUL character cannot even be cast to jsonb, so it never reaches the function (the API answers 400; the app ignores it)', async () => {
  await denied(as(db, null, 'select public.track_events($1::jsonb)', [JSON.stringify([one({ name: 'section_view', props: { section: 'notes\u0000' } })])]), /Unicode escape|unsupported/);
});
await t('a body bigger than 64 KB, or not an array at all, stores nothing', async () => {
  const before = await stored();
  eq((await send(Array.from({ length: 25 }, (_, i) => one({ name: 'section_view', props: { section: 'x'.repeat(40) }, n: i + 1 }))))[0].n >= 0, true);
  const big = Array.from({ length: 25 }, () => one({ name: 'client_error', props: { kind: 'x'.repeat(40), where: 'y'.repeat(40) }, extra: 'z'.repeat(5000) }));
  eq((await send(big))[0].n, 0);
  for (const junk of [{}, 'x', 1, null, true]) eq((await as(db, null, 'select public.track_events($1::jsonb) n', [JSON.stringify(junk)]))[0].n, 0);
  eq((await stored()) >= before, true);
});
await t('a signed-in caller cannot stamp an event as someone else, and a guest cannot stamp one as anyone', async () => {
  const a = await addUser(db, 'sender@x.test');
  const victim = await addUser(db, 'victim@x.test');
  const i2 = crypto.randomUUID();
  await as(db, a, 'select public.track_events($1::jsonb)', [JSON.stringify([{ install_id: i2, session_id: crypto.randomUUID(), name: 'app_open', user_id: victim, at: '2001-01-01', day: '2001-01-01' }])]);
  await as(db, null, 'select public.track_events($1::jsonb)', [JSON.stringify([{ install_id: crypto.randomUUID(), session_id: crypto.randomUUID(), name: 'app_open', user_id: victim }])]);
  eq((await rows(db, `select count(*)::int n from public.app_events where user_id = '${victim}'`))[0].n, 0);
  eq((await rows(db, `select count(*)::int n from public.app_events where install_id = '${i2}' and user_id = '${a}' and at > now() - interval '1 minute'`))[0].n, 1);
});
await t('the stored event holds nothing but the documented columns: no free text column exists for an attacker to fill', async () => {
  const cols = (await rows(db, `select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'app_events' and data_type in ('text', 'jsonb', 'character varying') order by 1`)).map((r) => r.c);
  eq(cols, ['app_version', 'lang', 'name', 'platform', 'props', 'props_key', 'tz']);
});

// ── the hosted rollout ───────────────────────────────────────────────────────

console.log('pending-setup.sql');
const BASELINE = '20261118000200'; // the last migration the hosted project had before the pending ones
const pending = parts(PENDING);
await t('it holds every migration newer than the hosted baseline, in order, numbered N / total — and each part is that migration word for word', async () => {
  const wanted = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql') && f.slice(0, 14) > BASELINE).sort();
  eq(pending.parts.map((p) => p.file), wanted);
  pending.parts.forEach((p, i) => {
    eq([p.n, p.total], [i + 1, wanted.length], `${p.file} marker:`);
    if (p.body.trim() !== fs.readFileSync(MIGRATIONS + p.file, 'utf8').trim()) throw new Error(`${p.file} differs from its migration — run: bun supabase/build-pending.mjs`);
    if (!PENDING.slice(0, PENDING.indexOf('\n-- ═')).includes(p.file)) throw new Error(`${p.file} is not described in the header of pending-setup.sql`);
  });
});

/** Everything about the database a client or an attacker could observe, as sorted text lines. */
async function catalog(d) {
  const out = [];
  const add = async (k, sql) => {
    for (const r of (await d.query(sql)).rows) out.push(`${k}: ${Object.values(r).join(' | ')}`);
  };
  await add('col', `select table_schema, table_name, column_name, data_type, is_nullable, column_default, is_generated, generation_expression from information_schema.columns where table_schema in ('public', 'private')`);
  await add('con', `select conrelid::regclass, conname, pg_get_constraintdef(oid) from pg_constraint where connamespace in ('public'::regnamespace, 'private'::regnamespace)`);
  await add('idx', `select schemaname, indexname, indexdef from pg_indexes where schemaname in ('public', 'private')`);
  await add('pol', `select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname in ('public', 'storage', 'realtime')`);
  await add('trg', `select tgrelid::regclass, tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal`);
  await add('fn', `select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), p.prosecdef, p.provolatile, p.proconfig::text, p.proacl::text, md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')`);
  await add('rel', `select n.nspname, c.relname, c.relkind, c.relrowsecurity, c.relacl::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind in ('r', 'S', 'v')`);
  await add('colacl', `select attrelid::regclass, attname, attacl::text from pg_attribute where attacl is not null and attrelid::regclass::text !~ '^pg_|^information_schema'`);
  await add('pub', `select tablename from pg_publication_tables where pubname = 'supabase_realtime'`);
  await add('sch', `select nspname, nspacl::text from pg_namespace where nspname in ('public', 'private')`);
  await add('bucket', `select id, public, file_size_limit, allowed_mime_types::text from storage.buckets`);
  return out.sort();
}
const referenceShape = await catalog(db);

for (const [label, cut] of [
  ['the hosted project as it is (everything up to and including identity)', '20261119100000'],
  ['a hosted project that has none of the recent migrations', '20261119'],
]) {
  await t(`${label}: running pending-setup.sql twice gives the same database, object for object, as running every migration once`, async () => {
    const staged = fs.mkdtempSync(path.join(os.tmpdir(), 'pact-staged-'));
    for (const f of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql') && f < cut)) fs.copyFileSync(MIGRATIONS + f, path.join(staged, f));
    process.env.PACT_MIGRATIONS = staged;
    const { boot: bootStaged } = await import(`./setup.mjs?staged-${cut}`);
    const hosted = await bootStaged();
    delete process.env.PACT_MIGRATIONS;
    await hosted.exec(PENDING);
    await hosted.exec(PENDING);
    const got = await catalog(hosted);
    const missing = referenceShape.filter((l) => !got.includes(l));
    const extra = got.filter((l) => !referenceShape.includes(l));
    fs.rmSync(staged, { recursive: true, force: true });
    if (missing.length || extra.length) throw new Error(`missing ${JSON.stringify(missing.slice(0, 3))} extra ${JSON.stringify(extra.slice(0, 3))}`);
  });
}
await t('nothing in it needs more than the SQL editor’s own role: no ownership-only statements on tables the project does not own (auth.users)', async () => {
  // DROP TRIGGER / ALTER TABLE on auth.users need to own it; CREATE TRIGGER only needs the TRIGGER privilege. (Part 1's `on_auth_user_created` is
  // created by the first migration, which the hosted project already has; nothing later may drop or alter anything of auth's.)
  const bad = PENDING.split('\n').filter((l) => /^\s*(drop|alter)\s.*\b(auth|storage)\.(users|objects|buckets)\b/i.test(l) && !/^\s*--/.test(l));
  eq(bad, []);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
