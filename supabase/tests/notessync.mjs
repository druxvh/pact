// Notes sync on the server (20261221000000_notes_sync_fixes.sql): the database's own clock orders what a device pulls (a device that uploads late,
// or whose clock is wrong, is still seen by everyone else), and deleted notes / notebooks stop counting toward the quotas — tested as different
// users against the real migrations, plus the move of rows that already exist from the state before the migration.
// Run with: bun supabase/tests/notessync.mjs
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

const MIGRATIONS = new URL('../migrations/', import.meta.url).pathname;
const THIS = '20261221000000_notes_sync_fixes.sql';
const db = await boot();
const rows = async (text) => (await db.query(text)).rows;
const n = async (text) => (await db.query(text)).rows[0].n;
const mk = async (name) => addUser(db, `${name}@x.test`);
const notebook = (u, id = 'nb') => as(db, u, `insert into public.notebooks (id, name) values ('${id}', 'Notes')`);
/** Seed `count` live notes of `body` for `u` as the table owner (no quota in the way), so a test can start AT a limit. */
const seed = async (u, count, body = '') => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`); // (nobody is signed in: the quota triggers leave the table owner alone)
  await db.query(`insert into public.notes (owner_id, id, notebook_id, title, body) select '${u}', 'n' || g, 'nb', 't', $1 from generate_series(1, ${count}) g`, [body]);
};

console.log('the server’s clock');
await t('every write is stamped by the database; whatever a device sends for it is replaced', async () => {
  const u = await mk('stamped');
  await notebook(u);
  await as(db, u, `insert into public.notes (id, notebook_id, server_modified_at) values ('a', 'nb', '2001-01-01T00:00:00Z')`);
  eq(await n(`select (server_modified_at > now() - interval '1 minute') n from public.notes where owner_id = '${u}' and id = 'a'`), true);
  await as(db, u, `update public.notes set server_modified_at = '2001-01-01T00:00:00Z', title = 'x' where id = 'a'`);
  eq(await n(`select (server_modified_at > now() - interval '1 minute') n from public.notes where owner_id = '${u}' and id = 'a'`), true);
  eq(await n(`select (server_modified_at > now() - interval '1 minute') n from public.notebooks where owner_id = '${u}' and id = 'nb'`), true);
});
await t('per row the stamp only ever grows — an update, an upsert and a soft delete each move it forward', async () => {
  const u = await mk('growing');
  await notebook(u);
  await as(db, u, `insert into public.notes (id, notebook_id) values ('a', 'nb')`);
  const seen = [];
  const stamp = async () => (await rows(`select server_modified_at::text s from public.notes where owner_id = '${u}' and id = 'a'`))[0].s;
  seen.push(await stamp());
  await as(db, u, `update public.notes set title = 'one' where id = 'a'`);
  seen.push(await stamp());
  await as(db, u, `insert into public.notes (id, notebook_id, title) values ('a', 'nb', 'two') on conflict (owner_id, id) do update set title = excluded.title`);
  seen.push(await stamp());
  await as(db, u, `update public.notes set deleted_at = now(), modified_at = now() where id = 'a'`);
  seen.push(await stamp());
  const sorted = [...seen].sort();
  eq(seen, sorted);
  eq(new Set(seen).size, seen.length);
});
await t('a stamp that is already ahead of the clock still moves forward (never back)', async () => {
  const u = await mk('ahead');
  await notebook(u);
  await as(db, u, `insert into public.notes (id, notebook_id) values ('a', 'nb')`);
  await db.query(`alter table public.notes disable trigger notes_stamp_trg`);
  await db.query(`update public.notes set server_modified_at = clock_timestamp() + interval '1 hour' where owner_id = '${u}' and id = 'a'`);
  await db.query(`alter table public.notes enable trigger notes_stamp_trg`);
  const stamp = async () => (await rows(`select server_modified_at::text s from public.notes where owner_id = '${u}' and id = 'a'`))[0].s;
  const before = await stamp();
  await as(db, u, `update public.notes set title = 'x' where id = 'a'`);
  const after = await stamp();
  eq(after > before, true);
});
await t('a device’s clock may be a little off, but not far ahead: modified_at is kept up to five minutes in the future and brought back beyond that', async () => {
  const u = await mk('skewed');
  await notebook(u);
  await as(db, u, `insert into public.notes (id, notebook_id, modified_at) values ('slow', 'nb', now() - interval '2 days')`);
  await as(db, u, `insert into public.notes (id, notebook_id, modified_at) values ('close', 'nb', now() + interval '2 minutes')`);
  await as(db, u, `insert into public.notes (id, notebook_id, modified_at) values ('fast', 'nb', now() + interval '3 days')`);
  const at = async (id) => (await rows(`select extract(epoch from modified_at - now())::int d from public.notes where owner_id = '${u}' and id = '${id}'`))[0].d;
  const slow = await at('slow');
  if (Math.abs(slow + 2 * 86400) > 60) throw new Error(`a clock in the past should be kept as sent, got ${slow}s`);
  const close = await at('close');
  if (close < 100 || close > 125) throw new Error(`two minutes ahead should be kept, got ${close}s`);
  const fast = await at('fast');
  if (fast > 305) throw new Error(`three days ahead should be brought back to five minutes, got ${fast}s`);
  // …and the same on an update and a soft delete
  await as(db, u, `update public.notes set modified_at = now() + interval '9 days' where id = 'slow'`);
  if ((await at('slow')) > 305) throw new Error('an update with a far-future clock was not clamped');
  await as(db, u, `update public.notes set deleted_at = now(), modified_at = now() + interval '9 days' where id = 'close'`);
  if ((await at('close')) > 305) throw new Error('a soft delete with a far-future clock was not clamped');
  await notebook(u, 'nb2');
  await as(db, u, `update public.notebooks set modified_at = now() + interval '9 days' where id = 'nb2'`);
  eq(await n(`select (modified_at < now() + interval '6 minutes') n from public.notebooks where owner_id = '${u}' and id = 'nb2'`), true);
});
await t('a device that edited offline and uploads later is seen by another device by the server clock — not by the device clock', async () => {
  const u = await mk('twodevices');
  await notebook(u);
  await as(db, u, `insert into public.notes (id, notebook_id, title) values ('seen-before', 'nb', 'b')`);
  // device B pulls now; its cursors are the newest value of each kind it has seen
  const cursors = (await rows(`select max(modified_at)::text by_device, max(server_modified_at)::text by_server from public.notes where owner_id = '${u}'`))[0];
  // device A (offline since this morning) uploads a note it edited three hours ago
  await as(db, u, `insert into public.notes (id, notebook_id, title, modified_at) values ('late', 'nb', 'offline edit', now() - interval '3 hours')`);
  const pull = (col, cursor, overlap = '0 seconds') =>
    as(db, u, `select id from public.notes where ${col} > '${cursor}'::timestamptz - interval '${overlap}' order by ${col}, id`).then((r) => r.map((x) => x.id));
  eq(await pull('modified_at', cursors.by_device), [], 'the old way (the device clock) never sees it');
  eq(await pull('server_modified_at', cursors.by_server), ['late'], 'the server clock does');
  // the small overlap re-reads what was written just before the cursor (a transaction that committed after a newer one), and costs nothing more
  const after = (await rows(`select max(server_modified_at)::text c from public.notes where owner_id = '${u}'`))[0].c;
  eq(await pull('server_modified_at', after), []);
  eq((await pull('server_modified_at', after, '15 seconds')).sort(), ['late', 'seen-before']);
});
await t('another person never sees a row, or its stamp (row level security is unchanged)', async () => {
  const a = await mk('privateone');
  const b = await mk('nosy');
  await notebook(a);
  await as(db, a, `insert into public.notes (id, notebook_id, title) values ('mine', 'nb', 's')`);
  eq((await as(db, b, `select id, server_modified_at from public.notes`)).length, 0);
  await denied(as(db, null, `select server_modified_at from public.notes`), /permission denied/);
});
await t('Realtime still carries the table: the publication holds notes and notebooks, so the new column rides along', async () => {
  const pub = (await rows(`select tablename from pg_publication_tables where pubname = 'supabase_realtime'`)).map((r) => r.tablename);
  eq(['notebooks', 'notes'].every((x) => pub.includes(x)), true);
});

console.log('deleted notes stop counting');
await t('a deleted note keeps no text and a tombstone counts for nothing: deleting at the 3,000-note cap makes room', async () => {
  const u = await mk('tidy');
  await notebook(u);
  await seed(u, 3000, 'text');
  await denied(as(db, u, `insert into public.notes (id, notebook_id) values ('extra', 'nb')`), /quota_notes/);
  await as(db, u, `update public.notes set deleted_at = now(), modified_at = now() where id = 'n1'`);
  const gone = (await rows(`select title, body from public.notes where owner_id = '${u}' and id = 'n1'`))[0];
  eq(gone, { title: '', body: '' });
  await as(db, u, `insert into public.notes (id, notebook_id) values ('extra', 'nb')`); // room
  await denied(as(db, u, `insert into public.notes (id, notebook_id) values ('extra2', 'nb')`), /quota_notes/);
  eq(await n(`select count(*)::int n from public.notes where owner_id = '${u}'`), 3001); // the tombstone is still a row
});
await t('a note that comes back from deleted is a new note again: refused at the cap, fine with room — by update or by upsert', async () => {
  const u = await mk('undo');
  await notebook(u);
  await seed(u, 3000, 'text');
  await as(db, u, `update public.notes set deleted_at = now(), modified_at = now() where id in ('n1', 'n2')`);
  await as(db, u, `insert into public.notes (id, notebook_id) values ('filler', 'nb')`); // takes one of the two free places
  await as(db, u, `update public.notes set deleted_at = null, title = 'back', body = 'x' where id = 'n1'`); // takes the other
  await denied(as(db, u, `update public.notes set deleted_at = null, title = 'back' where id = 'n2'`), /quota_notes/);
  await denied(
    as(db, u, `insert into public.notes (id, notebook_id, title, deleted_at) values ('n2', 'nb', 'back', null) on conflict (owner_id, id) do update set deleted_at = excluded.deleted_at, title = excluded.title`),
    /quota_notes/,
  );
  eq(await n(`select count(*)::int n from public.notes where owner_id = '${u}' and id = 'n2' and deleted_at is not null`), 1);
});
await t('30 MB: deleting notes frees their bytes; an upsert that shrinks or keeps a note is allowed even when the account is over the cap; growth is not', async () => {
  const u = await mk('bytes');
  await notebook(u);
  await seed(u, 70, 'x'.repeat(500000)); // 35,000,000 bytes: over the 31,457,280 cap (as if an older version had allowed more)
  await denied(as(db, u, `insert into public.notes (id, notebook_id, body) values ('over', 'nb', repeat('y', 500000))`), /quota_bytes/);
  const upsert = (id, size, c = 'z') =>
    as(db, u, `insert into public.notes (id, notebook_id, body) values ('${id}', 'nb', repeat('${c}', ${size})) on conflict (owner_id, id) do update set body = excluded.body`);
  await upsert('n1', 400000); // shrinks
  await upsert('n2', 500000); // the same size, other text: not growth
  await denied(upsert('n1', 400001), /quota_bytes/); // growth
  // deleting ten notes frees 5 MB: room for three more, then the cap is reached again
  await as(db, u, `update public.notes set deleted_at = now(), modified_at = now() where id in ('n3','n4','n5','n6','n7','n8','n9','n10','n11','n12')`);
  for (const id of ['fits1', 'fits2', 'fits3']) await as(db, u, `insert into public.notes (id, notebook_id, body) values ('${id}', 'nb', repeat('y', 500000))`);
  await denied(as(db, u, `insert into public.notes (id, notebook_id, body) values ('fits4', 'nb', repeat('y', 500000))`), /quota_bytes/);
  // a deleted note that comes back has to fit like a new one
  await denied(as(db, u, `update public.notes set deleted_at = null, body = repeat('b', 500000) where id = 'n3'`), /quota_bytes/);
  await as(db, u, `update public.notes set deleted_at = null, body = 'small' where id = 'n3'`);
});
await t('a tombstone written before this migration is blanked by it, and stops counting', async () => {
  // (a deletion made the old way: text kept) — the migration is run again on top of a database that already has it
  const u = await mk('legacy');
  await notebook(u);
  await db.query(`alter table public.notes disable trigger notes_quota_trg`);
  await db.query(`insert into public.notes (owner_id, id, notebook_id, title, body, deleted_at) values ('${u}', 'old', 'nb', 'secret title', 'secret text', now())`);
  await db.query(`alter table public.notes enable trigger notes_quota_trg`);
  eq((await rows(`select body from public.notes where owner_id = '${u}' and id = 'old'`))[0].body, 'secret text');
  await db.exec(fs.readFileSync(MIGRATIONS + THIS, 'utf8'));
  eq((await rows(`select title, body from public.notes where owner_id = '${u}' and id = 'old'`))[0], { title: '', body: '' });
});
await t('notebooks: only live ones count toward the 100; deleting makes room; bringing one back needs room; the error says notebooks', async () => {
  const u = await mk('shelves');
  await db.query(`insert into public.notebooks (owner_id, id, name) select '${u}', 'b' || g, 'x' from generate_series(1, 100) g`);
  await denied(as(db, u, `insert into public.notebooks (id, name) values ('b101', 'x')`), /quota_notebooks/);
  await as(db, u, `update public.notebooks set deleted_at = now(), modified_at = now() where id = 'b1'`);
  await as(db, u, `insert into public.notebooks (id, name) values ('b101', 'x')`);
  await denied(as(db, u, `update public.notebooks set deleted_at = null where id = 'b1'`), /quota_notebooks/);
  await denied(
    as(db, u, `insert into public.notebooks (id, name) values ('b1', 'x') on conflict (owner_id, id) do update set deleted_at = null, name = excluded.name`),
    /quota_notebooks/,
  );
  await as(db, u, `insert into public.notebooks (id, name) values ('b2', 'renamed') on conflict (owner_id, id) do update set name = excluded.name`); // an edit is fine
});

console.log('rows that already exist');
await t('a database from before this migration: rows start from their own modified_at (never from the future), and nothing is lost', async () => {
  const staged = fs.mkdtempSync(path.join(os.tmpdir(), 'pact-notessync-'));
  for (const f of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql') && f < THIS)) fs.copyFileSync(MIGRATIONS + f, path.join(staged, f));
  process.env.PACT_MIGRATIONS = staged;
  const { boot: bootStaged, addUser: addStaged } = await import('./setup.mjs?before-notes-sync');
  const old = await bootStaged();
  delete process.env.PACT_MIGRATIONS;
  const u = await addStaged(old, 'veteran@x.test');
  await old.query(`insert into public.notebooks (owner_id, id, name, modified_at) values ($1, 'nb', 'Notes', '2026-01-02T03:04:05.678Z'), ($1, 'ahead', 'Future', now() + interval '2 days')`, [u]);
  await old.query(
    `insert into public.notes (owner_id, id, notebook_id, title, body, modified_at, deleted_at) values
       ($1, 'a', 'nb', 'A', 'body a', '2026-02-03T04:05:06.789Z', null),
       ($1, 'future', 'nb', 'F', 'body f', now() + interval '2 days', null),
       ($1, 'dead', 'nb', 'D', 'body d', '2026-03-04T05:06:07Z', '2026-03-04T05:06:07Z')`,
    [u],
  );
  await old.exec(fs.readFileSync(MIGRATIONS + THIS, 'utf8'));
  const one = async (sql) => (await old.query(sql)).rows[0];
  eq((await one(`select to_char(server_modified_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS') s from public.notes where id = 'a'`)).s, '2026-02-03T04:05:06.789');
  eq((await one(`select to_char(server_modified_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS') s from public.notebooks where id = 'nb'`)).s, '2026-01-02T03:04:05.678');
  eq((await one(`select (server_modified_at <= now() and modified_at <= now() + interval '1 second') ok from public.notes where id = 'future'`)).ok, true);
  eq((await one(`select (server_modified_at <= now() and modified_at <= now() + interval '1 second') ok from public.notebooks where id = 'ahead'`)).ok, true);
  eq(await one(`select title, body, deleted_at is not null as gone from public.notes where id = 'dead'`), { title: '', body: '', gone: true });
  eq((await one(`select title, body from public.notes where id = 'a'`)), { title: 'A', body: 'body a' });
  // running it again moves nothing
  const before = (await old.query(`select id, server_modified_at::text s from public.notes order by id`)).rows;
  await old.exec(fs.readFileSync(MIGRATIONS + THIS, 'utf8'));
  eq((await old.query(`select id, server_modified_at::text s from public.notes order by id`)).rows, before);
  fs.rmSync(staged, { recursive: true, force: true });
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
