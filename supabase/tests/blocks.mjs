// Mute and block for Activity: what each one hides (notes, songs, the feed, the counts, the inbox), who is refused what, that the other
// person is never told, that unmuting / unblocking restores, and the list itself (own rows only, a cap, a rate limit, hostile input,
// account deletion) — tested as different users against the real migrations.
// Run with: bun supabase/tests/blocks.mjs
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
/** The message a refusal carries (or null when it was allowed). */
const refusal = async (p) => {
  try {
    await p;
  } catch (e) {
    return e.message;
  }
  return null;
};

const db = await boot();
const alice = await addUser(db, 'alice@x.test'); // the one who mutes / blocks
const bob = await addUser(db, 'bob@x.test'); // the one who is muted / blocked
const carol = await addUser(db, 'carol@x.test'); // a bystander
const dave = await addUser(db, 'dave@x.test'); // someone who shares a community with alice and bob

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const json = (o) => `${q(JSON.stringify(o))}::jsonb`;
const n = async (sql) => (await db.query(sql)).rows[0].n;

const setVis = (uid, col, v) => as(db, uid, `update public.profiles set ${col} = ${q(v)} where id = '${uid}'`);
const everyone = async (...users) => {
  for (const u of users) {
    await setVis(u, 'notes_visibility', 'everyone');
    await setVis(u, 'now_playing_visibility', 'everyone');
  }
};

// ── helpers (the same shapes activity.mjs uses) ──────────────────────────────

const post = (uid, body = 'hello') =>
  as(db, uid, `insert into public.status_notes (user_id, body) values ('${uid}', ${q(body)}) on conflict (user_id) do update set body = excluded.body returning id`);
const noteId = async (uid) => (await db.query(`select id from public.status_notes where user_id = '${uid}'`)).rows[0]?.id;
const playing = (uid) =>
  db.query(
    `insert into public.now_playing (user_id, title, artist, album, artwork_url, source)
     values ('${uid}', 'Night Drive', 'The Tests', 'Fixtures', 'https://i.scdn.co/image/ab67616d00001e02', 'spotify')
     on conflict (user_id) do update set title = excluded.title`,
  );
const SONG_KEY = 'spotify|night drive|the tests';
const SONG_CTX = { kind: 'listening', track: { title: 'Night Drive', artist: 'The Tests', album: 'Fixtures', source: 'spotify' } };
const like = (actor, owner, kind, key, ctx) =>
  as(db, actor, `insert into public.activity_likes (owner_id, kind, subject_key, context) values ('${owner}', ${q(kind)}, ${q(key)}, ${json(ctx)}) returning id`);
const likeNote = async (actor, owner) => like(actor, owner, 'note', await noteId(owner), { kind: 'note' });
const commentNote = async (author, owner, body = 'nice') =>
  as(db, author, `insert into public.activity_comments (owner_id, subject_key, body) values ('${owner}', ${q(await noteId(owner))}, ${q(body)}) returning id`);
const reply = (from, to, body = 'hey') => as(db, from, `insert into public.activity_messages (recipient_id, body) values ('${to}', ${q(body)}) returning id`);

const mute = (u, other, label) => as(db, u, `select public.set_relationship('${other}', 'mute'${label === undefined ? '' : `, ${q(label)}`}) k`);
const block = (u, other, label) => as(db, u, `select public.set_relationship('${other}', 'block'${label === undefined ? '' : `, ${q(label)}`}) k`);
const clear = (u, other) => as(db, u, `select public.clear_relationship('${other}')`);
const list = (u) => as(db, u, `select blocked_id, kind, label from public.activity_blocks order by created_at, blocked_id`);
const rawList = (u) => db.query(`select blocker_id, blocked_id, kind from public.activity_blocks where blocker_id = '${u}'`).then((r) => r.rows);

const canSeeNote = async (viewer, owner) => (await as(db, viewer, `select id from public.status_notes where user_id = '${owner}'`)).length === 1;
const feedOwners = async (viewer) => (await as(db, viewer, 'select user_id from public.activity_feed(50, null)')).map((r) => r.user_id).sort();
const songFor = async (viewer, owner) => (await as(db, viewer, `select * from public.now_playing_for(array['${owner}']::uuid[])`)).length === 1;
const engagementOf = async (viewer, owner, kind, key) =>
  (await as(db, viewer, `select likes, comments, liked_by_me from public.activity_engagement(${json([{ owner_id: owner, kind, subject_key: key }])})`))[0] ?? null;
const inbox = async (viewer) => (await as(db, viewer, 'select sender_id, recipient_id, kind from public.activity_messages order by created_at, id')).length;
const inboxFrom = async (viewer, from) => (await as(db, viewer, `select id from public.activity_messages where sender_id = '${from}'`)).length;
const likesVisible = async (viewer) => (await as(db, viewer, 'select id from public.activity_likes')).length;
const commentsVisible = async (viewer, owner) => (await as(db, viewer, `select id from public.activity_comments where owner_id = '${owner}'`)).length;

const reset = async () => {
  await db.exec(`
    delete from public.activity_blocks; delete from public.activity_messages; delete from public.activity_likes; delete from public.activity_comments;
    delete from public.status_notes; delete from public.now_playing; delete from private.activity_limits; delete from private.now_playing_writes;`);
  await everyone(alice, bob, carol, dave);
};

// alice and bob share a community with dave
const cid = crypto.randomUUID();
await as(db, dave, `insert into public.communities (id, name) values ('${cid}', 'Pact Club')`);
await db.query(`insert into public.community_members (community_id, user_id) values ('${cid}', '${alice}'), ('${cid}', '${bob}')`);
await reset();

/** Both post a note and play a song; bob is nice to alice before anything is hidden. */
async function scene() {
  await reset();
  await post(alice, 'alice note');
  await post(bob, 'bob note');
  await playing(alice);
  await playing(bob);
}
/** bob has hearted and commented on alice's note, alice on bob's, and each replied — all before any mute / block. */
async function ties() {
  await likeNote(bob, alice);
  await commentNote(bob, alice, 'from bob');
  await reply(bob, alice, 'bob says hi');
  await likeNote(alice, bob);
  await commentNote(alice, bob, 'from alice');
  await reply(alice, bob, 'alice says hi');
}

// ── the list: who can do what ────────────────────────────────────────────────

console.log('the list (activity_blocks)');
await t('anon can do nothing: no table privilege, no function privilege', async () => {
  await denied(as(db, null, 'select * from public.activity_blocks'), /permission denied/);
  await denied(as(db, null, `insert into public.activity_blocks (blocker_id, blocked_id, kind) values ('${alice}', '${bob}', 'mute')`), /permission denied/);
  await denied(as(db, null, `select public.set_relationship('${bob}', 'mute')`), /permission denied/);
  await denied(as(db, null, `select public.clear_relationship('${bob}')`), /permission denied/);
  eq((await db.query(`select has_function_privilege('anon', 'private.act_hidden(uuid)', 'execute') a`)).rows[0].a, false);
});
await t('a signed-in person has SELECT on the table and nothing else — no INSERT / UPDATE / DELETE, no column grant of any kind', async () => {
  const rows = (await db.query(`select grantee, privilege_type, count(*)::int c from information_schema.column_privileges where table_schema = 'public' and table_name = 'activity_blocks' and grantee in ('anon', 'authenticated') group by 1, 2 order by 1, 2`)).rows;
  eq(rows.map((r) => `${r.grantee}:${r.privilege_type}`), ['authenticated:SELECT']);
  const tbl = (await db.query(`select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'activity_blocks' and grantee in ('anon', 'authenticated') order by 1, 2`)).rows;
  eq(tbl.map((r) => `${r.grantee}:${r.privilege_type}`), ['authenticated:SELECT']);
  eq((await db.query(`select count(*)::int c from pg_attribute where attrelid = 'public.activity_blocks'::regclass and attnum > 0 and attacl is not null`)).rows[0].c, 0);
  await denied(as(db, alice, `insert into public.activity_blocks (blocker_id, blocked_id, kind) values ('${alice}', '${bob}', 'mute')`), /permission denied/);
  await denied(as(db, alice, `insert into public.activity_blocks (blocked_id, kind) values ('${bob}', 'block')`), /permission denied/);
  await denied(as(db, alice, `update public.activity_blocks set kind = 'block'`), /permission denied/);
  await denied(as(db, alice, `delete from public.activity_blocks`), /permission denied/);
  await denied(as(db, alice, `insert into public.activity_blocks as b (blocker_id, blocked_id, kind) values ('${alice}', '${bob}', 'mute') on conflict (blocker_id, blocked_id) do update set kind = 'block'`), /permission denied/);
});
await t('RLS is on, and the one policy is own-rows-only', async () => {
  eq((await db.query(`select relrowsecurity r from pg_class where oid = 'public.activity_blocks'::regclass`)).rows[0].r, true);
  const pol = (await db.query(`select policyname, cmd, qual, with_check from pg_policies where tablename = 'activity_blocks'`)).rows;
  eq(pol.length, 1);
  if (!/auth\.uid\(\).*blocker_id|blocker_id.*auth\.uid\(\)/.test(`${pol[0].qual}`) || !/blocker_id/.test(`${pol[0].with_check}`)) throw new Error(`policy is not own-rows: ${JSON.stringify(pol[0])}`);
});
await t('someone else’s list is unreadable: the muted person, a bystander and the muter’s friend all see an empty table', async () => {
  await reset();
  await mute(alice, bob, 'Bob');
  await block(alice, carol, 'Carol');
  eq((await list(alice)).length, 2);
  for (const u of [bob, carol, dave]) eq(await as(db, u, 'select * from public.activity_blocks'), []);
  // …and naming the muter doesn't help: the policy filters, whatever the WHERE says
  eq(await as(db, bob, `select * from public.activity_blocks where blocker_id = '${alice}' or blocked_id = '${bob}'`), []);
});
await t('clearing someone else’s row is impossible: a person can only ever remove their own', async () => {
  await reset();
  await mute(alice, carol);
  await clear(bob, carol); // bob never muted carol
  await clear(bob, alice);
  eq((await rawList(alice)).length, 1);
  await clear(alice, carol);
  eq((await rawList(alice)).length, 0);
  await clear(alice, carol); // clearing what isn't there says nothing
});
await t('muting yourself is refused (by the function, and by the table even for the owner of the database)', async () => {
  await denied(mute(alice, alice), /invalid_target/);
  await denied(block(alice, alice), /invalid_target/);
  await denied(db.query(`insert into public.activity_blocks (blocker_id, blocked_id, kind) values ('${alice}', '${alice}', 'mute')`), /activity_blocks_no_self|check/);
});
await t('an unknown person, a missing person and a made-up kind are refused with nothing stored', async () => {
  await reset();
  const ghost = crypto.randomUUID();
  await denied(mute(alice, ghost), /invalid_target/);
  await denied(as(db, alice, `select public.set_relationship(null, 'mute')`), /invalid_target/);
  for (const kind of ['BLOCK', 'Mute', 'ban', '', ' mute', "mute'; drop table public.activity_blocks; --"])
    await denied(as(db, alice, `select public.set_relationship('${bob}', ${q(kind)})`), /invalid_kind/);
  await denied(as(db, alice, `select public.set_relationship('${bob}', null)`), /invalid_kind/);
  eq((await rawList(alice)).length, 0);
  eq((await db.query(`select to_regclass('public.activity_blocks') t`)).rows[0].t !== null, true);
});
await t('the kind can be changed (mute to block and back) without adding a row, and the first time stays', async () => {
  await reset();
  await mute(alice, bob, 'Bob');
  const first = (await db.query(`select created_at::text c from public.activity_blocks`)).rows[0].c;
  eq((await block(alice, bob))[0].k, 'block');
  eq((await list(alice)).map((r) => [r.kind, r.label]), [['block', 'Bob']]); // an empty label doesn't wipe the name
  eq((await mute(alice, bob))[0].k, 'mute');
  eq((await rawList(alice)).length, 1);
  eq((await db.query(`select created_at::text c from public.activity_blocks`)).rows[0].c, first);
});
await t('the list holds at most 500 people; one more is refused, changing someone already on it is not "one more", and a freed place can be used', async () => {
  await reset();
  await db.query(`insert into auth.users (id, email) select gen_random_uuid(), 'bulk' || g || '@x.test' from generate_series(1, 500) g`);
  const bulk = (await db.query(`select id from auth.users where email like 'bulk%@x.test' order by email`)).rows.map((r) => r.id);
  eq(bulk.length, 500);
  await db.query(`insert into public.activity_blocks (blocker_id, blocked_id, kind) select '${alice}', id, 'mute' from auth.users where email like 'bulk%@x.test'`);
  eq(await n(`select count(*)::int n from public.activity_blocks where blocker_id = '${alice}'`), 500);
  await denied(mute(alice, bob), /too_many/);
  await denied(db.query(`insert into public.activity_blocks (blocker_id, blocked_id, kind) values ('${alice}', '${bob}', 'mute')`), /too_many/);
  await block(alice, bulk[0]); // already on the list: a change of kind
  eq(await n(`select count(*)::int n from public.activity_blocks where blocker_id = '${alice}'`), 500);
  await clear(alice, bulk[1]);
  await mute(alice, bob);
  eq(await n(`select count(*)::int n from public.activity_blocks where blocker_id = '${alice}'`), 500);
  await mute(carol, bob); // the cap is per person
  await db.query(`delete from auth.users where email like 'bulk%@x.test'`);
  eq(await n(`select count(*)::int n from public.activity_blocks where blocker_id = '${alice}'`), 1); // (the cascade took the rest)
});
await t('changes are rate-limited (120 an hour per person); the limit is the person’s, not the target’s', async () => {
  await reset();
  for (let i = 0; i < 60; i++) {
    await mute(alice, bob);
    await clear(alice, bob);
  }
  await denied(mute(alice, bob), /rate_limited/);
  await denied(clear(alice, bob), /rate_limited/);
  await mute(carol, bob); // someone else is unaffected
  await db.exec('delete from private.activity_limits');
  await mute(alice, bob);
});
await t('the label is plain text the person wrote for their own list: cut to 60, cleaned, never an error', async () => {
  await reset();
  const c = (...codes) => String.fromCodePoint(...codes);
  await mute(alice, bob, 'Bob the Builder');
  eq((await list(alice))[0].label, 'Bob the Builder');
  await mute(alice, bob, 'x'.repeat(5000));
  eq((await list(alice))[0].label, 'x'.repeat(60));
  await clear(alice, bob);
  for (const bad of [`Bo${c(0x202e)}b`, `a${c(0x200b)}b`, `${c(0x200d)}x`, 'line\nbreak', `tab\there`]) {
    await mute(alice, bob, bad);
    eq((await list(alice))[0].label, '', `label ${JSON.stringify(bad)}:`);
    await clear(alice, bob);
  }
  await mute(alice, bob, "'; delete from public.profiles; --");
  eq((await list(alice))[0].label, "'; delete from public.profiles; --"); // stored as text, nothing was run
  eq(await n(`select count(*)::int n from public.profiles`) > 3, true);
  await mute(alice, bob, `🎧 ${c(0x1f468, 0x200d, 0x1f469)} Persian می${c(0x200c)}خواهم`);
  eq((await list(alice))[0].label.startsWith('🎧'), true);
  await mute(alice, bob, null);
  await mute(alice, bob, '   ');
  eq((await list(alice)).length, 1);
  // the table's own check is the backstop for anything written around the function
  await denied(db.query(`update public.activity_blocks set label = ${q('a'.repeat(61))}`), /activity_blocks_label|check/);
  await denied(db.query(`update public.activity_blocks set label = ${q(`a${c(0x202e)}b`)}`), /activity_blocks_label|check/);
});
await t('a row cannot be re-pointed or re-dated, even by a privileged update', async () => {
  await reset();
  await mute(alice, bob);
  await denied(db.query(`update public.activity_blocks set blocked_id = '${carol}'`), /immutable_column/);
  await denied(db.query(`update public.activity_blocks set blocker_id = '${carol}'`), /immutable_column/);
  const before = (await db.query(`select created_at::text c from public.activity_blocks`)).rows[0].c;
  await db.query(`update public.activity_blocks set created_at = '2001-01-01', kind = 'block'`);
  eq((await db.query(`select created_at::text c, kind from public.activity_blocks`)).rows[0], { c: before, kind: 'block' });
});
await t('the new functions are not reachable by anon, pin an empty search_path, and the table has row-level security', async () => {
  const rows = (await db.query(`select p.proname n, p.prosecdef d, coalesce(array_to_string(p.proconfig, ','), '') cfg, has_function_privilege('anon', p.oid, 'execute') anon
    from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname in ('set_relationship', 'clear_relationship', 'act_hidden', 'activity_blocks_guard')`)).rows;
  eq(rows.map((r) => r.n).sort(), ['act_hidden', 'activity_blocks_guard', 'clear_relationship', 'set_relationship']);
  for (const r of rows) {
    eq(r.anon, false, `${r.n} anon:`);
    eq(r.d, true, `${r.n} security definer:`);
    if (!/search_path=""/.test(r.cfg)) throw new Error(`${r.n} does not pin search_path: ${r.cfg}`);
  }
  // a trigger function can't be called by hand at all, and nobody but the table's own trigger needs it
  eq((await db.query(`select has_function_privilege('authenticated', 'private.activity_blocks_guard()', 'execute') a`)).rows[0].a, false);
});

// ── mute ─────────────────────────────────────────────────────────────────────

console.log('mute: quiet, one-sided');
await t('before anything, everything is visible both ways (the baseline the next tests change)', async () => {
  await scene();
  await ties();
  for (const [a, b] of [[alice, bob], [bob, alice]]) {
    eq(await canSeeNote(a, b), true);
    eq(await songFor(a, b), true);
  }
  eq(await feedOwners(alice), [alice, bob].sort());
  eq((await engagementOf(alice, alice, 'note', await noteId(alice))), { likes: 1, comments: 1, liked_by_me: false });
  eq(await inboxFrom(alice, bob), 3); // bob's heart, his comment and his reply each arrived as a message
});
await t('after alice mutes bob she no longer sees his note, song, feed card or anything he sent — and nobody else’s view changes', async () => {
  await mute(alice, bob, 'Bob');
  eq(await canSeeNote(alice, bob), false);
  eq(await songFor(alice, bob), false);
  eq(await as(db, alice, `select * from public.now_playing where user_id = '${bob}'`), []);
  eq(await feedOwners(alice), [alice]);
  eq(await engagementOf(alice, bob, 'note', await noteId(bob)), null); // nothing at all for a subject she can't see
  eq(await engagementOf(alice, bob, 'listening', SONG_KEY), null);
  // what bob sent her: stored, never returned (the one heart she can still read is her own, on his note)
  eq(await likesVisible(alice), 1);
  eq(await as(db, alice, `select id from public.activity_likes where actor_id = '${bob}'`), []);
  eq(await commentsVisible(alice, alice), 0);
  eq(await inbox(alice), 0);
  eq(await inboxFrom(alice, bob), 0);
  eq(await n(`select count(*)::int n from public.activity_messages where sender_id = '${bob}' and recipient_id = '${alice}'`) >= 2, true); // (stored)
  // the numbers on her own note leave bob's heart and comment out
  eq(await engagementOf(alice, alice, 'note', await noteId(alice)), { likes: 0, comments: 0, liked_by_me: false });
  // a bystander still sees all of it
  eq(await canSeeNote(carol, bob), true);
  eq(await canSeeNote(carol, alice), true);
  eq(await engagementOf(carol, alice, 'note', await noteId(alice)), { likes: 1, comments: 1, liked_by_me: false });
  eq(await commentsVisible(carol, alice), 1);
});
await t('bob is not told and nothing changes for him: he still sees her note and song, his own writes, and an empty list', async () => {
  eq(await canSeeNote(bob, alice), true);
  eq(await songFor(bob, alice), true);
  eq(await feedOwners(bob), [alice, bob].sort());
  eq(await as(db, bob, 'select * from public.activity_blocks'), []);
  eq(await engagementOf(bob, alice, 'note', await noteId(alice)), { likes: 1, comments: 1, liked_by_me: true });
  eq(await inboxFrom(bob, alice), 3); // what alice sent him (a heart, a comment, a reply) is still there for him
});
await t('a muted person can keep writing, with no error and no hint: hearts, comments and replies are stored — and still hidden from the muter', async () => {
  await reset();
  await post(alice, 'alice note');
  await playing(alice);
  await mute(alice, bob);
  await likeNote(bob, alice);
  await commentNote(bob, alice, 'still here');
  await reply(bob, alice, 'hello?');
  await like(bob, alice, 'listening', SONG_KEY, SONG_CTX);
  eq(await n(`select count(*)::int n from public.activity_likes where actor_id = '${bob}'`), 2);
  eq(await n(`select count(*)::int n from public.activity_comments where author_id = '${bob}'`), 1);
  eq(await n(`select count(*)::int n from public.activity_messages where sender_id = '${bob}' and recipient_id = '${alice}'`), 4); // a like per heart, the comment's, the reply
  eq(await likesVisible(alice), 0);
  eq(await commentsVisible(alice, alice), 0);
  eq(await inbox(alice), 0);
  eq(await engagementOf(alice, alice, 'note', await noteId(alice)), { likes: 0, comments: 0, liked_by_me: false });
  eq(await engagementOf(alice, alice, 'listening', SONG_KEY), { likes: 0, comments: 0, liked_by_me: false });
  eq((await as(db, alice, `select * from public.activity_messages where recipient_id = '${alice}'`)).length, 0);
  // the new message is not selectable by its primary key either (that is what Realtime checks before it delivers an INSERT)
  const id = (await db.query(`select id from public.activity_messages where sender_id = '${bob}' order by created_at desc limit 1`)).rows[0].id;
  eq(await as(db, alice, `select id from public.activity_messages where id = '${id}'`), []);
  // bob sees his own words, and his heart
  eq(await as(db, bob, `select id from public.activity_messages where sender_id = '${bob}'`).then((r) => r.length), 4);
  eq(await engagementOf(bob, alice, 'note', await noteId(alice)), { likes: 1, comments: 1, liked_by_me: true });
});
await t('the muter cannot reach the person she muted either: no heart, no comment, no reply (she would not see the answer)', async () => {
  await reset();
  await post(bob, 'bob note');
  await playing(bob);
  await mute(alice, bob);
  await denied(likeNote(alice, bob), /row-level security/);
  await denied(like(alice, bob, 'listening', SONG_KEY, SONG_CTX), /row-level security/);
  await denied(commentNote(alice, bob), /row-level security/);
  await denied(reply(alice, bob), /row-level security/);
  await post(carol);
  await likeNote(alice, carol); // others are unaffected
});
await t('unmuting restores everything: note, song, feed, counts, the hearts, comments and messages that arrived while muted', async () => {
  await scene();
  await mute(alice, bob);
  await likeNote(bob, alice);
  await commentNote(bob, alice, 'during the mute');
  await reply(bob, alice, 'reply during the mute');
  eq(await canSeeNote(alice, bob), false);
  eq(await clear(alice, bob).then(() => 'cleared'), 'cleared');
  eq(await canSeeNote(alice, bob), true);
  eq(await songFor(alice, bob), true);
  eq(await feedOwners(alice), [alice, bob].sort());
  eq(await engagementOf(alice, alice, 'note', await noteId(alice)), { likes: 1, comments: 1, liked_by_me: false });
  eq(await likesVisible(alice), 1);
  eq(await commentsVisible(alice, alice), 1);
  eq(await inboxFrom(alice, bob), 3); // like, comment, reply — all there
  await likeNote(alice, bob); // and she can write to him again
  await reply(alice, bob, 'welcome back');
  eq(await rawList(alice), []);
});
await t('mute is one person at a time: muting bob leaves dave and carol exactly as they were', async () => {
  await scene();
  await post(dave, 'dave note');
  await mute(alice, bob);
  eq(await feedOwners(alice), [alice, dave].sort());
  eq(await canSeeNote(alice, dave), true);
  await likeNote(dave, alice);
  eq(await likesVisible(alice), 1);
});

// ── block ────────────────────────────────────────────────────────────────────

console.log('block: firm, both ways');
await t('a block hides each person from the other: notes, songs, the feed, the counts', async () => {
  await scene();
  await block(alice, bob, 'Bob');
  for (const [a, b] of [[alice, bob], [bob, alice]]) {
    eq(await canSeeNote(a, b), false);
    eq(await songFor(a, b), false);
    eq(await as(db, a, `select * from public.now_playing where user_id = '${b}'`), []);
    eq(await engagementOf(a, b, 'note', await noteId(b)), null);
    eq(await engagementOf(a, b, 'listening', SONG_KEY), null);
  }
  eq(await feedOwners(alice), [alice]);
  eq(await feedOwners(bob), [bob]);
  // their own are still theirs
  eq(await canSeeNote(alice, alice), true);
  eq(await canSeeNote(bob, bob), true);
  // a bystander sees both, and the two still see the bystander
  eq(await feedOwners(carol), [alice, bob].sort());
  eq(await feedOwners(alice).then((r) => r.length), 1);
  await post(carol, 'carol note');
  eq(await feedOwners(alice), [alice, carol].sort());
  eq(await feedOwners(bob), [bob, carol].sort());
});
await t('the blocked person’s heart, comment and reply are refused — and with the very same plain error as when the note is simply not shared with them', async () => {
  await scene();
  await post(dave, 'dave note');
  await block(alice, bob);
  const blockedLike = await refusal(likeNote(bob, alice));
  const blockedSong = await refusal(like(bob, alice, 'listening', SONG_KEY, SONG_CTX));
  const blockedComment = await refusal(commentNote(bob, alice));
  const blockedReply = await refusal(reply(bob, alice));
  for (const m of [blockedLike, blockedSong, blockedComment, blockedReply]) if (!m || !/row-level security/.test(m)) throw new Error(`not the plain refusal: ${m}`);
  // the same attempts against someone who simply doesn't share anything with bob
  await setVis(carol, 'notes_visibility', 'off');
  await setVis(carol, 'now_playing_visibility', 'off');
  await db.exec(`delete from public.status_notes where user_id = '${carol}'`);
  await post(dave); // (a note to heart)
  await setVis(dave, 'notes_visibility', 'communities');
  await setVis(dave, 'now_playing_visibility', 'communities');
  await db.query(`delete from public.community_members where user_id = '${bob}'`);
  const notShared = await refusal(likeNote(bob, dave));
  const notSharedComment = await refusal(commentNote(bob, dave));
  eq(blockedLike, notShared, 'the like refusal:');
  eq(blockedComment, notSharedComment, 'the comment refusal:');
  await db.query(`insert into public.community_members (community_id, user_id) values ('${cid}', '${bob}')`);
  // nothing got stored
  eq(await n(`select count(*)::int n from public.activity_likes where actor_id = '${bob}'`), 0);
  eq(await n(`select count(*)::int n from public.activity_comments where author_id = '${bob}'`), 0);
  eq(await n(`select count(*)::int n from public.activity_messages where sender_id = '${bob}'`), 0);
  await everyone(carol, dave);
});
await t('the one who blocked cannot write to the blocked person either (she would not see the answer)', async () => {
  await scene();
  await block(alice, bob);
  await denied(likeNote(alice, bob), /row-level security/);
  await denied(commentNote(alice, bob), /row-level security/);
  await denied(reply(alice, bob), /row-level security/);
  await denied(like(alice, bob, 'listening', SONG_KEY, SONG_CTX), /row-level security/);
});
await t('a block cuts the ties on notes and songs both ways — comments and hearts of each on the other — and hides, but keeps, the messages', async () => {
  await scene();
  await post(carol);
  await ties();
  await likeNote(carol, alice); // a bystander's reaction stays
  await commentNote(carol, alice, 'carol was here');
  await like(bob, alice, 'listening', SONG_KEY, SONG_CTX);
  await block(alice, bob);
  eq(await n(`select count(*)::int n from public.activity_likes where actor_id = '${bob}' or owner_id = '${bob}'`), 0);
  eq(await n(`select count(*)::int n from public.activity_comments where author_id = '${bob}' or owner_id = '${bob}'`), 0);
  eq(await n(`select count(*)::int n from public.activity_likes where actor_id = '${carol}'`), 1);
  eq(await n(`select count(*)::int n from public.activity_comments where author_id = '${carol}'`), 1);
  eq(await engagementOf(carol, alice, 'note', await noteId(alice)), { likes: 1, comments: 1, liked_by_me: true });
  // the inbox: hidden from both sides, still in the table
  eq(await inboxFrom(alice, bob), 0);
  eq(await inboxFrom(bob, alice), 0);
  eq(await inbox(alice), await n(`select count(*)::int n from public.activity_messages where (sender_id = '${alice}' or recipient_id = '${alice}') and '${bob}' not in (sender_id, recipient_id)`));
  eq(await n(`select count(*)::int n from public.activity_messages where (sender_id = '${bob}' and recipient_id = '${alice}') or (sender_id = '${alice}' and recipient_id = '${bob}')`) >= 4, true);
});
await t('the blocked person cannot tell: no row to read, no error text, the same note simply "isn’t there" — and nothing they can call names the blocker', async () => {
  await scene();
  await block(alice, bob, 'Bob');
  eq(await as(db, bob, 'select * from public.activity_blocks'), []);
  eq(await as(db, bob, `select * from public.activity_blocks where blocker_id = '${alice}'`), []);
  eq(await as(db, bob, `select public.clear_relationship('${alice}') x`).then((r) => r.length), 1); // a no-op for him, and it removes nothing of hers
  eq((await rawList(alice)).length, 1);
  // the public functions give him no extra hint: a note that isn't visible yields the same empty answers as one that was never there
  eq(await as(db, bob, `select * from public.activity_feed(50, null) where user_id = '${alice}'`), []);
  eq(await engagementOf(bob, alice, 'note', await noteId(alice)), null);
  eq(await engagementOf(bob, alice, 'note', crypto.randomUUID()), null);
});
await t('unblocking restores what each can see and do; what the block removed stays removed, the kept messages return', async () => {
  await scene();
  await ties();
  await block(alice, bob);
  await clear(alice, bob);
  for (const [a, b] of [[alice, bob], [bob, alice]]) {
    eq(await canSeeNote(a, b), true);
    eq(await songFor(a, b), true);
  }
  eq(await feedOwners(alice), [alice, bob].sort());
  eq(await feedOwners(bob), [alice, bob].sort());
  eq(await likesVisible(alice), 0); // bob's heart was removed by the block
  eq(await commentsVisible(alice, alice), 0);
  eq(await inboxFrom(alice, bob), 3); // …but his messages are back
  eq(await inboxFrom(bob, alice), 3);
  await likeNote(bob, alice);
  await commentNote(bob, alice, 'fresh start');
  await reply(bob, alice, 'hi again');
  await likeNote(alice, bob);
});
await t('mute and block combine: a block keeps hiding both ways until it is cleared; downgrading it to a mute gives bob his view back', async () => {
  await scene();
  await mute(alice, bob);
  eq(await canSeeNote(bob, alice), true);
  await block(alice, bob);
  eq(await canSeeNote(bob, alice), false);
  await mute(alice, bob);
  eq(await canSeeNote(bob, alice), true);
  eq(await canSeeNote(alice, bob), false);
  await clear(alice, bob);
  eq(await canSeeNote(alice, bob), true);
});
await t('both can block each other: clearing one side leaves the other hiding', async () => {
  await scene();
  await block(alice, bob);
  await block(bob, alice);
  await clear(alice, bob);
  eq(await canSeeNote(alice, bob), false);
  eq(await canSeeNote(bob, alice), false);
  await clear(bob, alice);
  eq(await canSeeNote(alice, bob), true);
});
await t('a block follows the person into every visibility: "communities" and "everyone" alike, also for someone who shares a community with the blocker', async () => {
  await scene();
  for (const u of [alice, bob]) {
    await setVis(u, 'notes_visibility', 'communities');
    await setVis(u, 'now_playing_visibility', 'communities');
  }
  eq(await canSeeNote(bob, alice), true); // they share a community with dave, and with each other through it
  await block(alice, bob);
  eq(await canSeeNote(bob, alice), false);
  eq(await songFor(bob, alice), false);
  await clear(alice, bob);
  eq(await canSeeNote(bob, alice), true);
  await everyone(alice, bob);
});

// ── the rest of the reading surface ──────────────────────────────────────────

console.log('everything that reads Activity follows');
await t('the feed, hearts, comments and the inbox as a bystander sees them are unchanged by someone else’s mute', async () => {
  await scene();
  await ties();
  await mute(alice, bob);
  await block(dave, bob);
  eq(await feedOwners(carol), [alice, bob].sort());
  eq((await engagementOf(carol, alice, 'note', await noteId(alice))).likes, 1);
  eq(await commentsVisible(carol, bob), 1);
  eq(await inbox(carol), 0);
});
await t('the feed’s own counts leave out a muted person’s hearts and comments (they come from the same function the counts do)', async () => {
  await scene();
  await post(carol);
  await likeNote(bob, carol);
  await likeNote(dave, carol);
  await commentNote(bob, carol, 'bob on carol');
  eq((await as(db, alice, `select likes, comments from public.activity_feed(50, null) where user_id = '${carol}'`))[0], { likes: 2, comments: 1 });
  await mute(alice, bob);
  eq((await as(db, alice, `select likes, comments from public.activity_feed(50, null) where user_id = '${carol}'`))[0], { likes: 1, comments: 0 });
  eq(await commentsVisible(alice, carol), 0);
  eq((await engagementOf(carol, carol, 'note', await noteId(carol))).likes, 2); // carol's own view is unchanged
  eq(await as(db, alice, `select liked_by_me from public.activity_engagement(${json([{ owner_id: carol, kind: 'note', subject_key: await noteId(carol) }])})`).then((r) => r[0].liked_by_me), false);
});
await t('a person’s own hearts and comments are still theirs to see and take back, whoever they are about', async () => {
  await scene();
  await post(carol);
  await likeNote(alice, carol);
  await commentNote(alice, carol, 'mine');
  await mute(alice, carol); // she muted carol AFTER reacting: the thing she did is still hers to undo
  eq(await as(db, alice, `select id from public.activity_likes where actor_id = '${alice}'`).then((r) => r.length), 1);
  eq(await as(db, alice, `delete from public.activity_likes where actor_id = '${alice}' returning id`).then((r) => r.length), 1);
});
await t('only the pair is hidden: reading with a mute in place does not slow to a different answer for the muter’s other reads (her own note, her own settings)', async () => {
  await scene();
  await mute(alice, bob);
  eq(await canSeeNote(alice, alice), true);
  eq((await as(db, alice, `select notes_visibility from public.profiles where id = '${alice}'`))[0].notes_visibility, 'everyone');
  await post(alice, 'a second note');
  eq((await as(db, alice, `select body from public.status_notes where user_id = '${alice}'`))[0].body, 'a second note');
});

// ── account deletion ─────────────────────────────────────────────────────────

console.log('account deletion');
await t('deleting an account removes what it muted AND every row where someone muted or blocked it; nobody else’s rows are touched', async () => {
  await reset();
  const gone = await addUser(db, 'gone@x.test');
  await mute(alice, gone, 'Gone');
  await block(carol, gone);
  await mute(gone, alice);
  await block(gone, bob);
  await mute(alice, bob);
  eq(await n(`select count(*)::int n from public.activity_blocks`), 5);
  await db.query(`delete from auth.users where id = '${gone}'`);
  const left = (await db.query(`select blocker_id, blocked_id from public.activity_blocks`)).rows;
  eq(left, [{ blocker_id: alice, blocked_id: bob }]);
  const traces = (await db.query(`select 1 from public.activity_blocks where blocker_id::text = '${gone}' or blocked_id::text = '${gone}' or label like '%Gone%'`)).rows;
  eq(traces, []);
  // the one who muted is deleted too: their list goes
  await db.query(`delete from auth.users where id = '${alice}'`);
  eq(await n(`select count(*)::int n from public.activity_blocks`), 0);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
