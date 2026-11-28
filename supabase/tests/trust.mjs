// Trust & safety (20261124000000_trust_safety.sql): deleting your own account (what goes, what stays, who may call it), the list of
// a person's own files, reporting content (who may report what, once, a few a day), the owner's report queue, retention of resolved
// reports, the feature switches, and who can reach each of those functions and tables — tested as different users against the real migrations.
// Run with: bun supabase/tests/trust.mjs
import fs from 'node:fs';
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
/** The error a call raised (or null when it was allowed). */
const failure = async (p) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return null;
};

const MIGRATION = new URL('../migrations/20261124000000_trust_safety.sql', import.meta.url).pathname;
const sql = fs.readFileSync(MIGRATION, 'utf8');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const c = (...codes) => String.fromCodePoint(...codes);

const db = await boot();
const n = async (text, d = db) => (await d.query(text)).rows[0].n;
const rows = async (text, d = db) => (await d.query(text)).rows;
const mk = async (name) => {
  const id = await addUser(db, `${name}@x.test`);
  await db.query(`update public.profiles set username = $1 where id = $2`, [name, id]);
  return id;
};
const community = async (admin, name, members = []) => {
  const id = crypto.randomUUID();
  await as(db, admin, `insert into public.communities (id, name) values ('${id}', ${q(name)})`);
  for (const m of members) await db.query(`insert into public.community_members (community_id, user_id) values ('${id}', '${m}')`);
  const ch = (await rows(`select id from public.channels where community_id = '${id}' and name = 'general'`))[0].id;
  return { id, ch };
};
const say = async (uid, cm, body, extra = '') => (await as(db, uid, `insert into public.messages (community_id, channel_id, body ${extra ? ', attachments' : ''}) values ('${cm.id}', '${cm.ch}', ${q(body)} ${extra ? `, ${q(extra)}::jsonb` : ''}) returning id`))[0].id;
const setVis = (uid, col, v) => as(db, uid, `update public.profiles set ${col} = ${q(v)} where id = '${uid}'`);

// ── the shape: who can reach what ────────────────────────────────────────────

console.log('privileges');
await t('each new function is executable by a signed-in person; by anon only feature_flags; by nobody through PUBLIC', async () => {
  const fns = ['delete_my_account', 'my_storage_paths', 'report_content', 'admin_reports', 'admin_resolve_report', 'feature_flags', 'admin_set_flag'];
  const out = await rows(
    `select p.proname n, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u, coalesce(p.proacl::text, '') ~ '(^\\{|,)=' pub
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (${fns.map(q).join(',')}) order by 1`,
  );
  eq(out.map((r) => r.n), [...fns].sort());
  for (const r of out) {
    eq(r.u, true, `${r.n} (signed in):`);
    eq(r.a, r.n === 'feature_flags', `${r.n} (anon):`);
    eq(r.pub, false, `${r.n} (PUBLIC):`);
  }
  // none of them takes a user id: the account that is deleted, the files that are listed and the reporter are the caller's own
  eq((await rows(`select pg_get_function_identity_arguments(oid) a from pg_proc where proname = 'delete_my_account'`)).map((r) => r.a), ['p_confirm text']);
  eq((await rows(`select pg_get_function_identity_arguments(oid) a from pg_proc where proname = 'my_storage_paths'`)).map((r) => r.a), ['']);
});
await t('every helper of this migration is closed to everyone (they run only inside the functions above)', async () => {
  const names = ['messages_orphaned', 'storage_files_of', 'reports_forget_profile', 'rpt_blocked_by', 'rpt_can_see_note', 'flag_keys', 'sweep_stale'];
  const got = await rows(`select p.proname n, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in (${names.map(q).join(',')}) order by 1`);
  eq(got.map((r) => r.n), [...names].sort());
  for (const r of got) eq([r.a, r.u], [false, false], r.n);
});
await t('content_reports and feature_flags: RLS on, no policy, no privilege — nobody can read, write or even list them directly', async () => {
  for (const tbl of ['content_reports', 'feature_flags']) {
    eq((await rows(`select c.relrowsecurity r from pg_class c where c.oid = 'public.${tbl}'::regclass`))[0].r, true, `${tbl} RLS:`);
    eq(await rows(`select 1 from pg_policies where schemaname = 'public' and tablename = '${tbl}'`), [], `${tbl} policies:`);
    eq(await rows(`select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name = '${tbl}' and grantee in ('anon', 'authenticated', 'PUBLIC')`), [], `${tbl} grants:`);
  }
  const u = await mk('prober');
  for (const who of [u, null]) {
    for (const stmt of [
      'select * from public.content_reports',
      "insert into public.content_reports (reporter_id, kind, target, reason) values (gen_random_uuid(), 'profile', 'x', 'spam')",
      "update public.content_reports set status = 'dismissed'",
      'delete from public.content_reports',
      'select * from public.feature_flags',
      "insert into public.feature_flags (key, enabled) values ('party', false)",
      "update public.feature_flags set enabled = false",
      'delete from public.feature_flags',
    ])
      await denied(as(db, who, stmt), /permission denied/);
  }
});
await t('private.storage_orphans is closed too (RLS on, nothing granted)', async () => {
  eq((await rows(`select c.relrowsecurity r from pg_class c where c.oid = 'private.storage_orphans'::regclass`))[0].r, true);
  eq(await rows(`select 1 from information_schema.role_table_grants where table_schema = 'private' and table_name = 'storage_orphans' and grantee in ('anon', 'authenticated', 'PUBLIC')`), []);
});

// ── my files ─────────────────────────────────────────────────────────────────

console.log('my_storage_paths');
const files = async (uid, cm, tag) => {
  const av = `${uid}/${tag}avatar1.webp`;
  const att = `${cm.id}/${uid}/${tag}.png`;
  await db.query(`insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2), ('community-media', $3, $2)`, [av, uid, att]);
  return { av, att };
};
await t('lists the caller’s own profile pictures and community attachments — nobody else’s, nothing from another folder or bucket', async () => {
  const a = await mk('files_a');
  const b = await mk('files_b');
  const cm = await community(a, 'Files club', [b]);
  const fa = await files(a, cm, 'aa');
  const fb = await files(b, cm, 'bb');
  await db.query(`insert into storage.objects (bucket_id, name, owner) values ('community-media', $1, $2)`, [`${cm.id}/${a}/second.png`, a]);
  await db.query(`insert into storage.objects (bucket_id, name, owner) values ('link-previews', $1, null)`, [`${a}/preview.png`]); // a server's file: not a person's
  const mine = (await as(db, a, 'select public.my_storage_paths() p'))[0].p;
  eq(mine.avatars, [fa.av]);
  eq(Object.keys(mine).sort(), ['attachments', 'avatars']);
  eq(mine.attachments.map((x) => `${x.bucket}:${x.path}`), [`community-media:${fa.att}`, `community-media:${cm.id}/${a}/second.png`].sort());
  const theirs = (await as(db, b, 'select public.my_storage_paths() p'))[0].p;
  eq([theirs.avatars, theirs.attachments.map((x) => `${x.bucket}:${x.path}`)], [[fb.av], [`community-media:${fb.att}`]]);
});
await t('someone with no files gets two empty lists; anon is refused', async () => {
  const z = await mk('files_none');
  eq((await as(db, z, 'select public.my_storage_paths() p'))[0].p, { avatars: [], attachments: [] });
  await denied(as(db, null, 'select public.my_storage_paths()'), /permission denied/);
});

// ── deleting an account ──────────────────────────────────────────────────────

console.log('delete_my_account');
await t('anon cannot call it', async () => denied(as(db, null, `select public.delete_my_account('anyone')`), /permission denied/));
await t('the confirmation must be the caller’s own @username: a wrong one, an empty one, null, and someone else’s all change nothing', async () => {
  const a = await mk('conf_a');
  const b = await mk('conf_b');
  for (const bad of ['', 'nope', 'conf_b', 'conf_a_', 'conf_a conf_a']) eq((await failure(as(db, a, `select public.delete_my_account(${q(bad)})`)))?.message, 'confirm_mismatch', bad);
  eq((await failure(as(db, a, 'select public.delete_my_account(null)')))?.message, 'confirm_mismatch');
  // b cannot delete a by naming a: the only account a call can touch is the caller's
  eq((await failure(as(db, b, `select public.delete_my_account('conf_a')`)))?.message, 'confirm_mismatch');
  eq(await n(`select count(*)::int n from auth.users where id in ('${a}', '${b}')`), 2);
  eq(await n(`select count(*)::int n from public.profiles where id in ('${a}', '${b}')`), 2);
});
await t('case does not matter and a leading @ is ignored', async () => {
  const a = await mk('case_a');
  const b = await mk('case_b');
  await as(db, a, `select public.delete_my_account('CASE_A')`);
  await as(db, b, `select public.delete_my_account('  @Case_B ')`);
  eq(await n(`select count(*)::int n from auth.users where id in ('${a}', '${b}')`), 0);
});
await t('the admin of a community that still has members must hand it over first: `must_transfer` with the list in DETAIL; after the transfer it goes through, and the community stays with its new admin', async () => {
  const a = await mk('adm_a');
  const b = await mk('adm_b');
  const c1 = await community(a, 'Zebra club', [b]);
  const c2 = await community(a, 'Alpha club', [b]);
  const solo = await community(a, 'Solo club');
  const e = await failure(as(db, a, `select public.delete_my_account('adm_a')`));
  eq(e?.message, 'must_transfer');
  eq(JSON.parse(e.detail), [{ id: c2.id, name: 'Alpha club' }, { id: c1.id, name: 'Zebra club' }]); // by name; the solo club is not in the list
  eq(await n(`select count(*)::int n from public.communities where id in ('${c1.id}', '${c2.id}', '${solo.id}')`), 3, 'nothing was deleted:');
  eq(await n(`select count(*)::int n from public.profiles where id = '${a}'`), 1);
  await as(db, a, `select public.transfer_admin('${c1.id}', '${b}')`);
  eq((await failure(as(db, a, `select public.delete_my_account('adm_a')`)))?.message, 'must_transfer', 'one transferred, one still to go');
  await as(db, a, `select public.transfer_admin('${c2.id}', '${b}')`);
  await as(db, a, `select public.delete_my_account('adm_a')`);
  eq(await n(`select count(*)::int n from auth.users where id = '${a}'`), 0);
  // the handed-over communities survive, owned by their new admin (and a cascade of the old creator did not take them)
  eq(await rows(`select c.name, c.created_by = '${b}' mine from public.communities c where c.id in ('${c1.id}', '${c2.id}') order by 1`), [{ name: 'Alpha club', mine: true }, { name: 'Zebra club', mine: true }]);
  eq(await rows(`select role from public.community_members where community_id = '${c1.id}' order by role`), [{ role: 'admin' }]);
  // …and the one where they were alone went with them
  eq(await n(`select count(*)::int n from public.communities where id = '${solo.id}'`), 0);
});

// the big one: a person with a footprint everywhere
const L = await mk('leaver');
const bob = await mk('bob');
const carol = await mk('carol');
const dave = await mk('dave');
const shared = await community(bob, 'Shared place', [L, carol, dave]);
const own = await community(L, 'Leavers own');
const soloMsg = await say(L, own, 'only me here');
let lmsg;
let lmsg2;
let lhidden;
let reply;
let carolMsg;
const atts = JSON.stringify([{ path: `${shared.id}/${L}/pic.png`, name: 'pic.png' }]);
const fix = await (async () => {
  await db.query(`insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2), ('community-media', $3, $2), ('community-media', $4, $2)`, [`${L}/gone0001.webp`, L, `${shared.id}/${L}/pic.png`, `${own.id}/${L}/mine.png`]);
  await db.query(`insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2), ('community-media', $3, $2)`, [`${carol}/carol001.webp`, carol, `${shared.id}/${carol}/pic.png`]);
  await db.query(`update public.profiles set display_name = 'Leaver L', notes_visibility = 'everyone', now_playing_visibility = 'everyone' where id = '${L}'`);
  for (const u of [bob, carol]) await setVis(u, 'notes_visibility', 'everyone');
  await setVis(bob, 'now_playing_visibility', 'everyone');
  // community messages: a plain one, one with a file, one a moderator hid; carol replies to the first; carol posts her own
  lmsg = await say(L, shared, 'secret words from L');
  lmsg2 = await say(L, shared, 'see attachment', atts);
  lhidden = await say(L, shared, 'rude words');
  reply = (await as(db, carol, `insert into public.messages (community_id, channel_id, body, reply_to) values ('${shared.id}', '${shared.ch}', 'replying to L', '${lmsg}') returning id`))[0].id;
  carolMsg = await say(carol, shared, 'carol was here');
  await as(db, bob, `update public.messages set hidden_at = now(), hidden_reason = 'rude' where id = '${lhidden}'`);
  await as(db, L, `insert into public.message_reactions (message_id, community_id, emoji) values ('${carolMsg}', '${shared.id}', '👍')`);
  await as(db, carol, `insert into public.message_reactions (message_id, community_id, emoji) values ('${lmsg}', '${shared.id}', '👍')`);
  await as(db, L, `insert into public.channel_reads (channel_id, community_id, last_read_at) values ('${shared.ch}', '${shared.id}', now())`);
  await as(db, L, `insert into public.invite_attempts (user_id) values ('${L}')`).catch(() => {});
  // a timeout being served (moderator = bob, the admin)
  await as(db, bob, `select public.timeout_member('${shared.id}', '${L}', 3600)`);
  // notebooks / notes
  await as(db, L, `insert into public.notebooks (id, name) values ('nb1', 'Mine')`);
  await as(db, L, `insert into public.notes (id, notebook_id, title, body) values ('n1', 'nb1', 't', 'private text')`);
  // Activity: a note, hearts and comments both ways, the song, inbox messages both ways, mute and block both ways
  await as(db, L, `insert into public.status_notes (body) values ('L note')`);
  await as(db, bob, `insert into public.status_notes (body) values ('bob note')`);
  await as(db, carol, `insert into public.status_notes (body) values ('carol note')`);
  const bobNote = (await rows(`select id from public.status_notes where user_id = '${bob}'`))[0].id;
  const lNote = (await rows(`select id from public.status_notes where user_id = '${L}'`))[0].id;
  await as(db, L, `insert into public.activity_comments (owner_id, subject_key, body) values ('${bob}', '${bobNote}', 'L comment')`);
  await as(db, carol, `insert into public.activity_comments (owner_id, subject_key, body) values ('${L}', '${lNote}', 'carol comment on L')`);
  await as(db, L, `insert into public.activity_likes (owner_id, kind, subject_key, context) values ('${bob}', 'note', '${bobNote}', '{"kind":"note"}')`);
  await as(db, carol, `insert into public.activity_likes (owner_id, kind, subject_key, context) values ('${L}', 'note', '${lNote}', '{"kind":"note"}')`);
  await as(db, L, `insert into public.now_playing (title, source) values ('Song', 'spotify')`);
  await as(db, L, `insert into public.activity_messages (recipient_id, body) values ('${bob}', 'L replies to bob')`);
  await as(db, bob, `insert into public.activity_messages (recipient_id, body) values ('${L}', 'bob replies to L')`);
  await as(db, L, `select public.set_relationship('${dave}', 'mute', 'Dave')`);
  await as(db, carol, `select public.set_relationship('${L}', 'block', 'L')`);
  // analytics (an account link on events) and the owner role
  const inst = crypto.randomUUID();
  await as(db, L, `select public.track_events(${q(JSON.stringify([{ install_id: inst, session_id: crypto.randomUUID(), name: 'app_open' }]))}::jsonb)`);
  await db.query(`insert into public.app_admins (user_id) values ('${L}')`);
  return { inst, bobNote, lNote };
})();
// reports: one L filed (against carol's message), one filed against L's message, one against L's profile, one against L's note
await as(db, L, `select public.report_content('message', '${carolMsg}', 'spam', 'L reports carol')`);
await as(db, carol, `select public.report_content('message', '${lmsg}', 'harassment', 'carol reports L')`);
await as(db, carol, `select public.report_content('profile', '${L}', 'other', '')`);
await as(db, bob, `select public.report_content('note', '${fix.lNote}', 'spam', '')`);
await as(db, dave, `select public.report_content('profile', '${carol}', 'spam', '')`); // a report about someone else, from someone else

await t('before the deletion the fixture really has a footprint everywhere (so the next tests prove something)', async () => {
  const seen = async () => {
    const cols = await rows(`select table_schema s, table_name t, column_name c from information_schema.columns where table_schema in ('public', 'private') and data_type in ('uuid', 'text', 'jsonb', 'character varying')`);
    const hits = [];
    for (const { s, t: tb, c: col } of cols) if (!(s === 'private' && tb === 'storage_orphans') && (await rows(`select 1 from ${s}.${tb} where ${col}::text like '%${L}%' limit 1`)).length) hits.push(`${s}.${tb}`);
    return [...new Set(hits)];
  };
  globalThis.__seen = seen;
  const before = await seen();
  for (const tbl of ['public.profiles', 'public.notebooks', 'public.notes', 'public.community_members', 'public.messages', 'public.message_reactions', 'public.channel_reads', 'public.status_notes', 'public.activity_likes', 'public.activity_comments', 'public.activity_messages', 'public.activity_blocks', 'public.now_playing', 'public.content_reports', 'public.app_admins', 'public.app_events', 'private.activity_limits'])
    if (!before.includes(tbl)) throw new Error(`no trace in ${tbl}`);
});
await t('rate limit: three a day through the shared limiter (an exhausted window refuses before anything is touched)', async () => {
  const r = await mk('rate_r');
  await db.query(`insert into private.activity_limits (user_id, bucket, window_start, n, last_tx) values ('${r}', 'delete_account', now(), 3, 0)`);
  eq((await failure(as(db, r, `select public.delete_my_account('rate_r')`)))?.message, 'rate_limited');
  eq(await n(`select count(*)::int n from auth.users where id = '${r}'`), 1);
  // a day later the window is open again
  await db.query(`update private.activity_limits set window_start = now() - interval '25 hours' where user_id = '${r}'`);
  await as(db, r, `select public.delete_my_account('rate_r')`);
  eq(await n(`select count(*)::int n from auth.users where id = '${r}'`), 0);
});

await as(db, L, `select public.delete_my_account('LEAVER')`);

await t('the account, and everything of theirs in every table, is gone — the profile, notes, Activity, blocks both ways, limits, events, the admin role — nothing mentions the id any more', async () => {
  eq(await n(`select count(*)::int n from auth.users where id = '${L}'`), 0);
  eq(await globalThis.__seen(), []);
});
await t('what other people have is untouched: their notes, hearts on others, comments, messages, memberships, reactions, relationships of their own', async () => {
  eq(await n(`select count(*)::int n from public.status_notes where user_id in ('${bob}', '${carol}')`), 2);
  eq(await n(`select count(*)::int n from public.activity_messages`), 0, 'only messages to or from L existed:');
  eq(await n(`select count(*)::int n from public.activity_blocks`), 0, 'both ways, theirs and the one against them:');
  eq(await n(`select count(*)::int n from public.activity_comments where subject_key = '${fix.bobNote}'`), 0, 'L’s comment on bob’s note:');
  eq(await n(`select count(*)::int n from public.activity_likes`), 0);
  eq(await n(`select count(*)::int n from public.communities where id = '${shared.id}'`), 1);
  eq((await rows(`select user_id from public.community_members where community_id = '${shared.id}' order by role, user_id`)).map((r) => r.user_id).sort(), [bob, carol, dave].sort());
  eq(await n(`select count(*)::int n from public.message_reactions where message_id = '${lmsg}' and user_id = '${carol}'`), 1, 'carol’s reaction on the tombstone:');
  eq(await n(`select count(*)::int n from public.notes where owner_id = '${carol}'`), 0);
  eq(await n(`select count(*)::int n from public.profiles where id in ('${bob}', '${carol}', '${dave}')`), 3);
});
await t('their community messages are erased but stay as tombstones — no text, no files, no author, no archived original — and the replies to them still render', async () => {
  const gone = await rows(`select id, body, attachments, author_id, deleted_at is not null deleted, hidden_at is not null hidden from public.messages where id in ('${lmsg}', '${lmsg2}', '${lhidden}') order by id`);
  eq(gone.length, 3);
  for (const m of gone) eq([m.body, m.attachments, m.author_id, m.deleted], ['', [], null, true], m.id);
  eq(gone.find((m) => m.id === lhidden).hidden, true, 'a moderator’s hide stays on record:');
  eq(await n(`select count(*)::int n from public.message_originals where message_id in ('${lmsg}', '${lmsg2}', '${lhidden}')`), 0);
  // carol's reply is intact, still points at the tombstone, and a member can read both through the API
  const read = await as(db, carol, `select r.body, r.reply_to, p.deleted_at is not null parent_deleted, p.body parent_body from public.messages r join public.messages p on p.id = r.reply_to where r.id = '${reply}'`);
  eq(read, [{ body: 'replying to L', reply_to: lmsg, parent_deleted: true, parent_body: '' }]);
  eq((await as(db, carol, `select body from public.messages where id = '${carolMsg}'`))[0].body, 'carol was here');
  // the file in the attachment can no longer be opened by a member (no visible message references it)
  eq((await as(db, dave, `select private.can_read_media('${shared.id}/${L}/pic.png') ok`))[0].ok, false);
});
await t('the community where they were alone went with them (and its messages)', async () => {
  eq(await n(`select count(*)::int n from public.communities where id = '${own.id}'`), 0);
  eq(await n(`select count(*)::int n from public.messages where id = '${soloMsg}'`), 0);
});
await t('reports: the ones THEY filed are gone; the ones against them stay as a snapshot with no owner, and a profile report no longer names them', async () => {
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${L}' or details = 'L reports carol'`), 0);
  const left = await rows(`select kind, target, target_owner_id, snapshot, status from public.content_reports where reporter_id in ('${carol}', '${bob}') order by kind`);
  eq(left.length, 3);
  const byKind = Object.fromEntries(left.map((r) => [r.kind, r]));
  eq([byKind.message.target, byKind.message.target_owner_id, byKind.message.snapshot, byKind.message.status], [lmsg, null, 'secret words from L', 'open']);
  eq([byKind.note.target_owner_id, byKind.note.snapshot], [null, 'L note']);
  eq(byKind.profile.target_owner_id, null);
  if (byKind.profile.target.includes(L) || !byKind.profile.target.startsWith('deleted:')) throw new Error(`profile target still names them: ${byKind.profile.target}`);
  eq(byKind.profile.snapshot.startsWith('@leaver'), true, 'the snapshot (what was reported) is kept:');
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${dave}'`), 1, 'someone else’s report is untouched:');
});
await t('their files are queued for removal (only the ones still in Storage, only theirs), and their Storage rows no longer name the account', async () => {
  eq((await rows(`select bucket, name from private.storage_orphans order by name`)).map((r) => `${r.bucket}:${r.name}`).sort(), [`avatars:${L}/gone0001.webp`, `community-media:${shared.id}/${L}/pic.png`, `community-media:${own.id}/${L}/mine.png`].sort());
  eq(await n(`select count(*)::int n from storage.objects where owner = '${L}'`), 0);
  eq(await n(`select count(*)::int n from storage.objects where owner = '${carol}'`), 2);
});
await t('the analytics link goes (events of the account deleted, the pseudonymous install row stays unlinked)', async () => {
  eq(await n(`select count(*)::int n from public.app_events where user_id = '${L}'`), 0);
  eq(await n(`select count(*)::int n from private.metrics_installs where install_id = '${fix.inst}' and user_id is null`), 1);
});
await t('calling it again after success fails as "not signed in" — nobody is left to delete — and a deleted account’s token cannot do anything else either', async () => {
  eq((await failure(as(db, L, `select public.delete_my_account('leaver')`)))?.message, 'not_signed_in');
  eq((await failure(as(db, L, `select public.report_content('profile', '${bob}', 'spam')`)))?.message === undefined, false);
  eq(await n(`select count(*)::int n from auth.users`) > 0, true);
});
await t('removing an auth.users row any other way (the dashboard, a script) tombstones their messages the same way — never a live message with no author', async () => {
  const x = await mk('dash_x');
  const y = await mk('dash_y');
  const cm = await community(x, 'Dash club', [y]);
  const m = await say(y, cm, 'live words');
  const r = (await as(db, x, `insert into public.messages (community_id, channel_id, body, reply_to) values ('${cm.id}', '${cm.ch}', 'a reply', '${m}') returning id`))[0].id;
  await db.query(`delete from auth.users where id = '${y}'`);
  eq(await rows(`select body, author_id, deleted_at is not null d from public.messages where id = '${m}'`), [{ body: '', author_id: null, d: true }]);
  eq(await n(`select count(*)::int n from public.messages where id = '${r}' and reply_to = '${m}'`), 1);
});
await t('a timeout still being served does not keep an account from leaving (its leave guard is cleared first)', async () => {
  const mod = await mk('to_admin');
  const x = await mk('to_member');
  const cm = await community(mod, 'Timeout club', [x]);
  await as(db, mod, `select public.timeout_member('${cm.id}', '${x}', 7200)`);
  await denied(as(db, x, `delete from public.community_members where community_id = '${cm.id}' and user_id = '${x}'`), /timed_out/); // leaving by hand is still refused
  await as(db, x, `select public.delete_my_account('to_member')`);
  eq(await n(`select count(*)::int n from auth.users where id = '${x}'`), 0);
});
await t('files that are still in Storage never stop the deletion (nothing to remove, and nothing that could fail)', async () => {
  const x = await mk('files_late');
  const cm = await community(x, 'Late files');
  await files(x, cm, 'late');
  await as(db, x, `select public.delete_my_account('files_late')`);
  eq(await n(`select count(*)::int n from auth.users where id = '${x}'`), 0);
  eq(await n(`select count(*)::int n from private.storage_orphans where name like '%${x}%'`), 2);
});

// ── reporting ────────────────────────────────────────────────────────────────

console.log('report_content');
await db.query('delete from public.content_reports'); // (the deletion tests above left reports around)
const alice = await mk('alice');
const rb = await mk('rbee'); // the author of what gets reported
const rc = await mk('rcee'); // the reporter
const eve = await mk('eve'); // shares nothing with anyone
const cm = await community(alice, 'Reports club', [rb, rc]);
const rep = (uid, kind, target, reason = 'spam', details = '') => as(db, uid, 'select public.report_content($1, $2, $3, $4)', [kind, target, reason, details]);
const reports = async (where = 'true') => rows(`select * from public.content_reports where ${where} order by created_at, id`);
for (const u of [alice, rb, rc, eve]) await setVis(u, 'notes_visibility', 'communities');
const rbMsg = await say(rb, cm, 'a message that someone reports');
const REFUSED = 'not_allowed';
await t('a member reports a message they can see: one row, with the text as it was, the author as owner, the reason and the details', async () => {
  await rep(rc, 'message', rbMsg, 'harassment', '  it was aimed at me  ');
  const [r] = await reports(`kind = 'message'`);
  eq([r.reporter_id, r.target, r.target_owner_id, r.reason, r.details, r.snapshot, r.status, r.resolved_at], [rc, rbMsg, rb, 'harassment', 'it was aimed at me', 'a message that someone reports', 'open', null]);
});
await t('you cannot report what you cannot see — and the answer is the same plain `not_allowed` whether it exists or not', async () => {
  const outsider = (await failure(rep(eve, 'message', rbMsg)))?.message;
  const missing = (await failure(rep(eve, 'message', crypto.randomUUID())))?.message;
  const missingMember = (await failure(rep(rc, 'message', crypto.randomUUID())))?.message;
  eq([outsider, missing, missingMember], [REFUSED, REFUSED, REFUSED]);
  for (const kind of ['note', 'comment', 'activity_message', 'profile', 'community']) eq((await failure(rep(eve, kind, crypto.randomUUID())))?.message, REFUSED, kind);
  for (const junk of ['', 'not-a-uuid', "x' or true --", rbMsg.toUpperCase().slice(0, -2), null]) eq((await failure(rep(rc, 'message', junk)))?.message, REFUSED, String(junk));
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${eve}'`), 0);
});
await t('not against yourself: your own message, your own profile, a community you administer', async () => {
  eq((await failure(rep(rb, 'message', rbMsg)))?.message, REFUSED);
  eq((await failure(rep(rb, 'profile', rb)))?.message, REFUSED);
  eq((await failure(rep(alice, 'community', cm.id)))?.message, REFUSED);
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id in ('${rb}', '${alice}')`), 0);
});
await t('one OPEN report per person per thing: the second is quietly ignored (first reason kept); after it is closed you may report again', async () => {
  await rep(rc, 'message', rbMsg, 'spam', 'second time');
  await rep(rc, 'message', rbMsg.toUpperCase(), 'spam', 'third time, shouting'); // same id, written differently
  eq((await reports(`kind = 'message' and reporter_id = '${rc}'`)).map((r) => [r.reason, r.details]), [['harassment', 'it was aimed at me']]);
  await rep(alice, 'message', rbMsg, 'hate'); // someone else may
  eq(await n(`select count(*)::int n from public.content_reports where target = '${rbMsg}'`), 2);
  await db.query(`update public.content_reports set status = 'dismissed', resolved_at = now() where reporter_id = '${rc}' and target = '${rbMsg}'`);
  await rep(rc, 'message', rbMsg, 'illegal');
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${rc}' and target = '${rbMsg}'`), 2);
});
await t('a note: only whoever may see it (their setting, a shared community); expired and unknown notes are not reportable; a comment follows its note', async () => {
  await as(db, rb, `insert into public.status_notes (body) values ('note of rb')`);
  const note = (await rows(`select id from public.status_notes where user_id = '${rb}'`))[0].id;
  await rep(rc, 'note', note, 'sexual');
  eq((await reports(`kind = 'note'`)).map((r) => [r.target_owner_id, r.snapshot, r.reason]), [[rb, 'note of rb', 'sexual']]);
  eq((await failure(rep(eve, 'note', note)))?.message, REFUSED); // no shared community, setting is "communities"
  await setVis(rb, 'notes_visibility', 'everyone');
  await rep(eve, 'note', note);
  await as(db, eve, `insert into public.activity_comments (owner_id, subject_key, body) values ('${rb}', '${note}', 'eve was here')`);
  const comment = (await rows(`select id from public.activity_comments where author_id = '${eve}'`))[0].id;
  await rep(alice, 'comment', comment, 'harassment', 'on the note of rb'); // alice shares a community with rb: sees the note and its comments
  await rep(rb, 'comment', comment); // the owner of the note may report a comment on it
  eq((await reports(`kind = 'comment'`)).map((r) => [r.target_owner_id, r.snapshot]), [[eve, 'eve was here'], [eve, 'eve was here']]);
  eq((await failure(rep(eve, 'comment', comment)))?.message, REFUSED, 'a comment of your own'); // self
  await setVis(rb, 'notes_visibility', 'communities');
  const stranger = await mk('stranger');
  eq((await failure(rep(stranger, 'comment', comment)))?.message, REFUSED);
  await db.query(`update public.status_notes set expires_at = now() - interval '1 minute' where user_id = '${rb}'`);
  eq((await failure(rep(alice, 'note', note)))?.message, REFUSED, 'an expired note');
  eq((await failure(rep(alice, 'comment', comment)))?.message, REFUSED, 'a comment under an expired note');
  await db.query(`delete from public.status_notes where user_id = '${rb}'`);
});
await t('an Activity message: only its recipient; not the sender (that is you), not a bystander', async () => {
  await as(db, rb, `insert into public.status_notes (body) values ('rb is around')`);
  await as(db, rc, `insert into public.activity_messages (recipient_id, body) values ('${rb}', 'a private reply')`);
  const am = (await rows(`select id from public.activity_messages where sender_id = '${rc}' and recipient_id = '${rb}'`))[0].id;
  await rep(rb, 'activity_message', am, 'harassment');
  eq((await reports(`kind = 'activity_message'`)).map((r) => [r.reporter_id, r.target_owner_id, r.snapshot]), [[rb, rc, 'a private reply']]);
  eq((await failure(rep(rc, 'activity_message', am)))?.message, REFUSED, 'sender');
  eq((await failure(rep(alice, 'activity_message', am)))?.message, REFUSED, 'bystander');
});
await t('a profile: whoever shares a community with them; a community: its members only', async () => {
  await rep(rc, 'profile', rb, 'other', 'strange profile');
  const [r] = await reports(`kind = 'profile' and reporter_id = '${rc}'`);
  eq([r.target, r.target_owner_id, r.snapshot.startsWith('@rb')], [rb, rb, true]);
  eq((await failure(rep(eve, 'profile', rb)))?.message, REFUSED);
  await rep(rc, 'community', cm.id, 'illegal');
  const [c2] = await reports(`kind = 'community'`);
  eq([c2.target, c2.target_owner_id, c2.snapshot], [cm.id, alice, 'Reports club']);
  eq((await failure(rep(eve, 'community', cm.id)))?.message, REFUSED);
});
await t('a message that is deleted, hidden or in a community you left cannot be reported (nothing to see); but the snapshot of a report already filed stays', async () => {
  const m2 = await say(rb, cm, 'to be deleted soon');
  await rep(rc, 'message', m2, 'spam');
  await as(db, rb, `update public.messages set deleted_at = now() where id = '${m2}'`);
  eq((await reports(`target = '${m2}'`)).map((r) => r.snapshot), ['to be deleted soon']);
  eq((await failure(rep(alice, 'message', m2)))?.message, REFUSED, 'deleted');
  const m3 = await say(rb, cm, 'to be hidden soon');
  await as(db, alice, `update public.messages set hidden_at = now() where id = '${m3}'`);
  eq((await failure(rep(rc, 'message', m3)))?.message, REFUSED, 'hidden');
  const m4 = await say(rb, cm, 'before rc leaves');
  await as(db, rc, `delete from public.community_members where community_id = '${cm.id}' and user_id = '${rc}'`);
  eq((await failure(rep(rc, 'message', m4)))?.message, REFUSED, 'no longer a member');
  await db.query(`insert into public.community_members (community_id, user_id) values ('${cm.id}', '${rc}')`);
});
await t('muting or blocking someone does not stop you reporting them; being blocked BY them does (you can’t see what they write)', async () => {
  const p = await mk('rep_p');
  const w = await mk('rep_w');
  const cm2 = await community(p, 'Block club', [w]);
  await as(db, p, `insert into public.status_notes (body) values ('p note')`);
  await setVis(p, 'notes_visibility', 'everyone');
  const pn = (await rows(`select id from public.status_notes where user_id = '${p}'`))[0].id;
  const pm = await say(p, cm2, 'p says');
  await as(db, w, `insert into public.activity_messages (recipient_id, body) values ('${p}', 'hi p')`).catch(() => {});
  await as(db, p, `insert into public.activity_messages (recipient_id, body) values ('${w}', 'hi w')`).catch(() => {});
  await as(db, w, `select public.set_relationship('${p}', 'block', 'p')`);
  eq((await as(db, w, `select count(*)::int n from public.status_notes where user_id = '${p}'`))[0].n, 0, 'w really cannot see p’s note any more:');
  await rep(w, 'note', pn, 'harassment');
  await rep(w, 'message', pm, 'harassment');
  await rep(w, 'profile', p, 'harassment');
  await as(db, w, `select public.set_relationship('${p}', 'mute', 'p')`);
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${w}'`), 3);
  // now p blocks w: w can no longer see p's note (so can't report it) — nor, in this model, p's Activity messages
  await as(db, w, `select public.clear_relationship('${p}')`);
  const w2 = await mk('rep_w2');
  await db.query(`insert into public.community_members (community_id, user_id) values ('${cm2.id}', '${w2}')`);
  await as(db, p, `select public.set_relationship('${w2}', 'block', 'w2')`);
  eq((await failure(rep(w2, 'note', pn)))?.message, REFUSED);
});
await t('bad input is refused with a name of its own, before anything is looked up: kind, reason, details too long, invisible or control characters', async () => {
  const bad = async (kind, reason, details, want) => eq((await failure(rep(rc, kind, crypto.randomUUID(), reason, details)))?.message, want, `${kind}/${reason}/${String(details).slice(0, 12)}`);
  await bad('nonsense', 'spam', '', 'invalid_kind');
  await bad('', 'spam', '', 'invalid_kind');
  await bad('message', 'rude', '', 'invalid_reason');
  await bad('message', '', '', 'invalid_reason');
  await bad('message', 'spam', 'x'.repeat(501), 'invalid_details');
  await bad('message', 'spam', `a${c(0x200b)}b`, 'invalid_details'); // zero-width space
  await bad('message', 'spam', `a${c(0x202e)}b`, 'invalid_details'); // bidi override
  await bad('message', 'spam', 'line one\nline two', 'invalid_details'); // a control character
  await bad('message', 'spam', `${c(0x200d)}a`, 'invalid_details'); // a joiner standing alone
  for (const [k, r] of [[null, 'spam'], ['message', null]]) eq((await failure(as(db, rc, 'select public.report_content($1, $2, $3)', [k, crypto.randomUUID(), r])))?.message, k === null ? 'invalid_kind' : 'invalid_reason');
  // the edge: exactly 500 characters, and a family emoji / Persian word, are fine
  await rep(rc, 'message', (await say(rb, cm, 'edge')), 'other', 'x'.repeat(500));
  const emoji = `👨${c(0x200d)}👩 می${c(0x200c)}خواهم`;
  await rep(alice, 'message', (await say(rb, cm, 'emoji')), 'other', emoji);
  eq((await reports(`snapshot in ('edge', 'emoji')`)).map((r) => r.details).sort(), ['x'.repeat(500), emoji].sort());
});
await t('a long message is stored as a snapshot of at most 1000 characters; an attachment-only message as "[attachment]"', async () => {
  const long = await say(rb, cm, 'y'.repeat(4000));
  await rep(rc, 'message', long);
  eq((await reports(`target = '${long}'`))[0].snapshot.length, 1000);
  const onlyFile = await say(rb, cm, '', JSON.stringify([{ path: `${cm.id}/${rb}/f.png` }]));
  await rep(rc, 'message', onlyFile);
  eq((await reports(`target = '${onlyFile}'`))[0].snapshot, '[attachment]');
});
await t('at most 20 a day, per person; a repeat of an open report counts too; another person is not affected; the next day it opens again', async () => {
  const f = await mk('frank');
  const g = await mk('gina');
  const cmf = await community(alice, 'Limit club', [f, g, rb]);
  const msgs = [];
  for (let i = 0; i < 22; i++) msgs.push(await say(rb, cmf, `msg ${i}`));
  for (let i = 0; i < 20; i++) await rep(f, 'message', msgs[i]);
  eq((await failure(rep(f, 'message', msgs[20])))?.message, 'rate_limited');
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${f}'`), 20);
  await rep(g, 'message', msgs[20]); // someone else may
  await db.query(`update private.activity_limits set window_start = now() - interval '25 hours' where user_id = '${f}' and bucket = 'report'`);
  await rep(f, 'message', msgs[20]);
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${f}'`), 21);
  // repeating one open report 20 times uses the allowance up without storing anything
  const h = await mk('hank');
  await db.query(`insert into public.community_members (community_id, user_id) values ('${cmf.id}', '${h}')`);
  for (let i = 0; i < 20; i++) await rep(h, 'message', msgs[0]);
  eq(await n(`select count(*)::int n from public.content_reports where reporter_id = '${h}'`), 1);
  eq((await failure(rep(h, 'message', msgs[1])))?.message, 'rate_limited');
});
await t('anon cannot report', async () => denied(as(db, null, `select public.report_content('message', '${rbMsg}', 'spam')`), /permission denied/));
await t('a report outlives the thing it is about: when the author’s account goes (any way), the row stays with no owner and the snapshot', async () => {
  const gone = await mk('rep_gone');
  const cm3 = await community(alice, 'Gone club', [gone, rc]);
  const gm = await say(gone, cm3, 'words that were reported');
  await rep(rc, 'message', gm, 'violence');
  await rep(rc, 'profile', gone, 'violence');
  await db.query(`delete from auth.users where id = '${gone}'`);
  const r = await reports(`reporter_id = '${rc}' and (target = '${gm}' or kind = 'profile' and target like 'deleted:%')`);
  eq(r.map((x) => [x.kind, x.target_owner_id, x.snapshot.startsWith('@rep_gone') || x.snapshot === 'words that were reported']).sort(), [['message', null, true], ['profile', null, true]]);
  eq(await n(`select count(*)::int n from public.content_reports where target like '%${gone}%' or target_owner_id = '${gone}' or reporter_id = '${gone}'`), 0);
});

// ── the owner's queue ────────────────────────────────────────────────────────

console.log('admin_reports / admin_resolve_report');
const boss = await mk('boss');
await db.query(`insert into public.app_admins (user_id) values ('${boss}')`);
await t('only the owner: everybody else gets not_admin, anon cannot even call it', async () => {
  for (const who of [alice, rc, eve]) {
    eq((await failure(as(db, who, `select public.admin_reports()`)))?.message, 'not_admin');
    eq((await failure(as(db, who, `select public.admin_resolve_report(gen_random_uuid(), 'dismiss')`)))?.message, 'not_admin');
  }
  await denied(as(db, null, `select public.admin_reports()`), /permission denied/);
  await denied(as(db, null, `select public.admin_resolve_report(gen_random_uuid(), 'dismiss')`), /permission denied/);
});
await t('returns the open reports newest first with exactly the documented fields; a crafted status is refused', async () => {
  const list = (await as(db, boss, `select public.admin_reports() r`))[0].r;
  eq(list.length > 3, true);
  eq(Object.keys(list[0]).sort(), ['created_at', 'details', 'id', 'kind', 'reason', 'reporter_id', 'resolved_at', 'resolved_by', 'snapshot', 'status', 'target', 'target_owner_id']);
  for (const r of list) eq(r.status, 'open');
  for (let i = 1; i < list.length; i++) if (list[i - 1].created_at < list[i].created_at) throw new Error('not newest first');
  eq(list.length, await n(`select count(*)::int n from public.content_reports where status = 'open'`));
  eq((await failure(as(db, boss, `select public.admin_reports('open; drop table x')`)))?.message, 'invalid_status');
  eq((await as(db, boss, `select public.admin_reports(null) r`))[0].r.length, list.length);
});
await t('resolving: dismiss and actioned stamp who and when; once only; unknown ids and actions refused; the status filter follows', async () => {
  const [a1, a2] = (await as(db, boss, `select public.admin_reports('open', 2) r`))[0].r;
  await as(db, boss, `select public.admin_resolve_report('${a1.id}', 'dismiss')`);
  await as(db, boss, `select public.admin_resolve_report('${a2.id}', 'actioned')`);
  const [d] = (await as(db, boss, `select public.admin_reports('dismissed') r`))[0].r;
  eq([d.id, d.status, d.resolved_by], [a1.id, 'dismissed', boss]);
  eq(d.resolved_at !== null, true);
  const [x] = (await as(db, boss, `select public.admin_reports('actioned') r`))[0].r;
  eq([x.id, x.status], [a2.id, 'actioned']);
  eq((await as(db, boss, `select public.admin_reports('all', 200) r`))[0].r.length, await n(`select count(*)::int n from public.content_reports`));
  eq((await failure(as(db, boss, `select public.admin_resolve_report('${a1.id}', 'dismiss')`)))?.message, 'already_resolved');
  eq((await failure(as(db, boss, `select public.admin_resolve_report('${a1.id}', 'actioned')`)))?.message, 'already_resolved');
  eq((await as(db, boss, `select public.admin_reports('dismissed') r`))[0].r[0].status, 'dismissed', 'the first decision stands:');
  eq((await failure(as(db, boss, `select public.admin_resolve_report(gen_random_uuid(), 'dismiss')`)))?.message, 'not_found');
  const [open] = (await as(db, boss, `select public.admin_reports('open', 1) r`))[0].r;
  for (const bad of ['delete', '', 'DISMISS', null]) eq((await failure(as(db, boss, `select public.admin_resolve_report('${open.id}', $1)`, [bad])))?.message, 'invalid_action');
  eq(await n(`select count(*)::int n from public.content_reports where id = '${open.id}' and status = 'open'`), 1);
});
await t('the limit is clamped to 1–200 (and defaults to 50)', async () => {
  await db.query(`insert into public.content_reports (reporter_id, kind, target, reason) select '${rc}', 'profile', 'bulk-' || g, 'spam' from generate_series(1, 230) g`);
  const len = async (lim) => (await as(db, boss, `select jsonb_array_length(public.admin_reports('open', ${lim})) l`))[0].l;
  eq(await len('1000'), 200);
  eq(await len('200'), 200);
  eq(await len('0'), 1);
  eq(await len('-5'), 1);
  eq(await len('7'), 7);
  eq(await len('null'), 50);
  eq((await as(db, boss, `select jsonb_array_length(public.admin_reports()) l`))[0].l, 50);
  await db.query(`delete from public.content_reports where target like 'bulk-%'`);
});

// ── retention ────────────────────────────────────────────────────────────────

console.log('retention');
await t('the sweep removes resolved reports 180 days after they were resolved — and never an open one, however old', async () => {
  await db.query(`delete from public.content_reports`);
  const add = (target, status, resolvedDaysAgo, createdDaysAgo = 400) =>
    db.query(
      `insert into public.content_reports (reporter_id, kind, target, reason, status, created_at, resolved_at) values ($1, 'profile', $2, 'spam', $3, now() - ($4 || ' days')::interval, ${resolvedDaysAgo === null ? 'null' : `now() - (${resolvedDaysAgo} || ' days')::interval`})`,
      [rc, target, status, String(createdDaysAgo)],
    );
  await add('old-dismissed', 'dismissed', 181);
  await add('old-actioned', 'actioned', 200);
  await add('fresh-dismissed', 'dismissed', 179);
  await add('resolved-today-old-report', 'actioned', 0, 900);
  await add('ancient-open', 'open', null, 700);
  await db.query('select private.sweep_stale()');
  eq((await rows(`select target from public.content_reports order by 1`)).map((r) => r.target), ['ancient-open', 'fresh-dismissed', 'resolved-today-old-report']);
  await db.query('select private.sweep_stale()'); // again: nothing more
  eq(await n(`select count(*)::int n from public.content_reports`), 3);
  await db.query(`delete from public.content_reports`);
  // the sweep still does what it did before: day-old invite guesses go, recent ones stay
  await db.query(`insert into public.invite_attempts (user_id, at) values ('${rc}', now() - interval '2 days'), ('${rc}', now() - interval '10 minutes')`);
  await db.query('select private.sweep_stale()');
  eq(await n(`select count(*)::int n from public.invite_attempts where user_id = '${rc}'`), 1);
});
await t('the migration runs twice without a change; with pg_cron it (re)schedules the one sweep job and never duplicates it; without pg_cron it schedules nothing', async () => {
  await db.exec(sql);
  await db.exec(sql);
  const fake = await boot();
  await fake.exec(`
    create schema cron;
    create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
    create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
      insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid $$;
    create function cron.unschedule(job_id bigint) returns boolean language sql as $$
      with d as (delete from cron.job where jobid = job_id returning 1) select exists (select 1 from d) $$;
  `);
  await fake.exec(`insert into pg_extension (oid, extname, extowner, extnamespace, extrelocatable, extversion) values (900001, 'pg_cron', 10, 2200, false, '1.6')`);
  await fake.exec(sql);
  await fake.exec(sql);
  eq((await fake.query('select jobname, schedule, command from cron.job')).rows, [{ jobname: 'pact-sweep-stale', schedule: '*/10 * * * *', command: 'select private.sweep_stale()' }]);
  await fake.close?.();
});

// ── feature flags ────────────────────────────────────────────────────────────

console.log('feature_flags');
const KEYS = ['activity', 'communities', 'discover', 'gifs', 'nowPlaying', 'party', 'signUps'];
const flags = async (who) => (await as(db, who, 'select public.feature_flags() f'))[0].f;
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
await t('nothing is seeded; anon and a signed-in person both read every known key as true (a missing row means on)', async () => {
  eq(await n(`select count(*)::int n from public.feature_flags`), 0);
  const all = Object.fromEntries(KEYS.map((k) => [k, true]));
  eq(sorted(await flags(null)), all);
  eq(sorted(await flags(rc)), all);
});
await t('it is STABLE, and returns nothing but the known keys: a row for any other key never appears', async () => {
  eq((await rows(`select provolatile v from pg_proc where proname = 'feature_flags' and pronamespace = 'public'::regnamespace and prorettype = 'jsonb'::regtype`))[0].v, 's');
  await db.query(`insert into public.feature_flags (key, enabled) values ('secretBackdoor', false), ('Party', false), ('', false)`);
  eq(Object.keys(await flags(null)).sort(), KEYS);
  eq((await flags(null)).party, true, 'a wrong-case key is not the key:');
  await db.query(`delete from public.feature_flags`);
});
await t('only the owner switches a flag: everyone else gets not_admin, anon cannot call it; the change is seen by everyone at once and records who and when', async () => {
  for (const who of [alice, rc]) eq((await failure(as(db, who, `select public.admin_set_flag('party', false)`)))?.message, 'not_admin');
  await denied(as(db, null, `select public.admin_set_flag('party', false)`), /permission denied/);
  eq(await n(`select count(*)::int n from public.feature_flags`), 0);
  await as(db, boss, `select public.admin_set_flag('party', false)`);
  await as(db, boss, `select public.admin_set_flag('signUps', false)`);
  eq(sorted(await flags(null)), sorted({ ...Object.fromEntries(KEYS.map((k) => [k, true])), party: false, signUps: false }));
  const [row] = await rows(`select enabled, updated_by, updated_at > now() - interval '1 minute' fresh from public.feature_flags where key = 'party'`);
  eq([row.enabled, row.updated_by, row.fresh], [false, boss, true]);
  await as(db, boss, `select public.admin_set_flag('party', true)`);
  eq((await flags(rc)).party, true);
  eq(await n(`select count(*)::int n from public.feature_flags where key = 'party'`), 1, 'one row per key:');
});
await t('an unknown key (or a null value) is refused and writes nothing', async () => {
  for (const key of ['bogus', 'Party', 'PARTY', '', ' party', "party'; drop table x; --"]) eq((await failure(as(db, boss, `select public.admin_set_flag($1, true)`, [key])))?.message, 'unknown_flag', key);
  eq((await failure(as(db, boss, `select public.admin_set_flag(null, true)`)))?.message, 'unknown_flag');
  eq((await failure(as(db, boss, `select public.admin_set_flag('party', null)`)))?.message, 'invalid_value');
  eq(await n(`select count(*)::int n from public.feature_flags where key not in ('party', 'signUps')`), 0);
});
await t('an admin who deletes their account leaves the switch (the row keeps its value, not the id)', async () => {
  const b2 = await mk('boss2');
  await db.query(`insert into public.app_admins (user_id) values ('${b2}')`);
  await as(db, b2, `select public.admin_set_flag('gifs', false)`);
  await as(db, b2, `select public.delete_my_account('boss2')`);
  eq(await rows(`select enabled, updated_by from public.feature_flags where key = 'gifs'`), [{ enabled: false, updated_by: null }]);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
