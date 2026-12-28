// Audit hardening (20261201000000_audit_hardening.sql): each hole the 2026-12-01 audit found, shown closed — write quotas (notes, notebooks, note
// bytes, chat messages per minute, chat-media bytes), bans that need a member, the analytics event cap, attachments in the sender's own folder,
// edits while timed out, reserved usernames and the Now playing artwork hosts — tested as different users against the real migrations.
// Run with: bun supabase/tests/audit.mjs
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

const db = await boot();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const rows = async (text) => (await db.query(text)).rows;
const n = async (text) => (await db.query(text)).rows[0].n;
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
const say = async (uid, cm, body, attachments = null) =>
  (await as(db, uid, `insert into public.messages (community_id, channel_id, body ${attachments ? ', attachments' : ''}) values ('${cm.id}', '${cm.ch}', ${q(body)} ${attachments ? `, ${q(attachments)}::jsonb` : ''}) returning id`))[0].id;

console.log('write quotas');
await t('notes: a person is capped at 3,000; rewriting an existing note (the sync engine upserts) is never "a new note"; others are unaffected', async () => {
  const u = await mk('noter');
  const other = await mk('other');
  await as(db, u, `insert into public.notebooks (id, name) values ('nb', 'Notes')`);
  await as(db, u, `insert into public.notes (id, notebook_id, title) select 'n' || g, 'nb', 't' from generate_series(1, 3000) g`);
  eq(await n(`select count(*)::int n from public.notes where owner_id = '${u}'`), 3000);
  await denied(as(db, u, `insert into public.notes (id, notebook_id, title) values ('one-more', 'nb', 'x')`), /quota_notes/);
  // an upsert that lands on an existing row still works at the cap
  await as(db, u, `insert into public.notes (id, notebook_id, title) values ('n1', 'nb', 'renamed') on conflict (owner_id, id) do update set title = excluded.title`);
  eq((await rows(`select title from public.notes where owner_id = '${u}' and id = 'n1'`))[0].title, 'renamed');
  await as(db, other, `insert into public.notebooks (id, name) values ('nb', 'Notes')`);
  await as(db, other, `insert into public.notes (id, notebook_id, title) values ('a', 'nb', 'fine')`);
});
await t('notes: 30 MB of text per person, on insert and when a note grows; shrinking or editing within the cap is fine', async () => {
  const u = await mk('writer');
  await as(db, u, `insert into public.notebooks (id, name) values ('nb', 'Notes')`);
  await as(db, u, `insert into public.notes (id, notebook_id, body) select 'big' || g, 'nb', repeat('x', 500000) from generate_series(1, 62) g`); // 31,000,000 bytes
  await denied(as(db, u, `insert into public.notes (id, notebook_id, body) values ('over', 'nb', repeat('x', 500000))`), /quota_bytes/);
  await as(db, u, `insert into public.notes (id, notebook_id, body) values ('small', 'nb', 'hello')`); // 31,000,005: still under 31,457,280
  await denied(as(db, u, `update public.notes set body = repeat('y', 500000) where id = 'small'`), /quota_bytes/);
  await as(db, u, `update public.notes set body = repeat('z', 400000) where id = 'big1'`); // shrinking
  await as(db, u, `update public.notes set body = 'hello world' where id = 'small'`); // a small edit
});
await t('notebooks: at most 100 per person (and the error names notebooks, not notes)', async () => {
  const u = await mk('shelver');
  await as(db, u, `insert into public.notebooks (id, name) select 'b' || g, 'x' from generate_series(1, 100) g`);
  await denied(as(db, u, `insert into public.notebooks (id, name) values ('b101', 'x')`), /quota_notebooks/);
  await as(db, u, `insert into public.notebooks (id, name) values ('b1', 'renamed') on conflict (owner_id, id) do update set name = excluded.name`);
});
await t('messages: 60 a minute per person, then rate_limited — and it only counts the person posting', async () => {
  const a = await mk('talker');
  const b = await mk('listener');
  const cm = await community(a, 'Chat', [b]);
  for (let i = 0; i < 60; i++) await say(a, cm, `m${i}`);
  await denied(say(a, cm, 'one too many'), /rate_limited/);
  await say(b, cm, 'still can talk');
});
await t('chat media: the allowance is the larger of the files here and the bytes everywhere (200 MB reads as full)', async () => {
  const a = await mk('uploader');
  const cm = await community(a, 'Media');
  const cm2 = await community(a, 'Media two');
  const put = (c, name, size) => db.query(`insert into storage.objects (bucket_id, name, owner, metadata) values ('community-media', $1, $2, $3::jsonb)`, [`${c.id}/${a}/${name}`, a, JSON.stringify({ size })]);
  await put(cm, 'a.mp4', 100_000_000);
  eq(await n(`select private.media_files('${cm.id}', '${a}') n`), 143);
  await put(cm2, 'b.mp4', 110_000_000); // another community: the bytes add up across all of them
  const full = await n(`select private.media_files('${cm.id}', '${a}') n`);
  if (full < 300) throw new Error(`expected a full allowance (>= 300), got ${full}`);
  // the real upload policy (unchanged) then refuses the next file
  await denied(as(db, a, `insert into storage.objects (bucket_id, name, owner) values ('community-media', '${cm.id}/${a}/c.mp4', '${a}')`), /row-level security/);
});

console.log('bans');
await t('a ban needs a member: a stranger cannot be "banned" to read their profile through it; a real member can be banned', async () => {
  const mod = await mk('modder');
  const stranger = await mk('stranger');
  const member = await mk('member');
  const cm = await community(mod, 'Rules', [member]);
  await denied(as(db, mod, `insert into public.community_bans (community_id, user_id, banned_by) values ('${cm.id}', '${stranger}', '${mod}')`), /row-level security/);
  eq((await as(db, mod, `select id from public.profiles where id = '${stranger}'`)).length, 0); // still can't see them
  await as(db, mod, `insert into public.community_bans (community_id, user_id, banned_by) values ('${cm.id}', '${member}', '${mod}')`);
  eq(await n(`select count(*)::int n from public.community_members where community_id = '${cm.id}' and user_id = '${member}'`), 0);
});

console.log('analytics');
const uuid = () => crypto.randomUUID();
const ev = (install, extra = {}) => ({ install_id: install, session_id: uuid(), name: 'app_open', props: {}, n: 1, app_version: '0.1.0', platform: 'chrome', lang: 'en', tz: 'Asia/Kolkata', ...extra });
await t('an event counts for at most 20, however large it claims to be', async () => {
  const i = uuid();
  const stored = (await as(db, null, 'select public.track_events($1::jsonb) as n', [JSON.stringify([ev(i, { n: 1000 })])]))[0].n;
  eq(stored, 20); // (the call reports the events it counted, and one claiming 1,000 counts 20)
  eq(await n(`select coalesce(sum(n), 0)::int n from public.app_events where install_id = '${i}'`), 20);
});
await t('the daily allowances are sized for tens of thousands of people', async () => {
  eq(await n(`select private.metrics_limit('global_day') n`), 1000000);
  eq(await n(`select private.metrics_limit('new_installs_day') n`), 20000);
});

console.log('chat attachments and timeouts');
await t('attachments must be in the SENDER’s own folder: another member’s path (e.g. a file a moderator hid) cannot be re-attached', async () => {
  const mod = await mk('hider');
  const c1 = await mk('sender');
  const c2 = await mk('copier');
  const cm = await community(mod, 'Files', [c1, c2]);
  const theirs = `[{"path":"${cm.id}/${c1}/pic.png","name":"pic.png","type":"image/png","size":5}]`;
  await say(c1, cm, 'mine', theirs); // their own folder: fine
  await denied(say(c2, cm, 'copy', theirs), /bad_attachment/); // someone else's folder: refused
  const msg = await say(c2, cm, 'plain');
  await denied(as(db, c2, `update public.messages set attachments = ${q(theirs)}::jsonb where id = '${msg}'`), /bad_attachment/); // and not through an edit either
});
await t('a timed-out member cannot edit their old messages either', async () => {
  const admin = await mk('boss');
  const m = await mk('muted');
  const cm = await community(admin, 'Quiet', [m]);
  const id = await say(m, cm, 'before');
  await as(db, admin, `select public.timeout_member('${cm.id}', '${m}', 600)`);
  await denied(as(db, m, `update public.messages set body = 'rewritten' where id = '${id}'`), /timed_out/);
  await denied(say(m, cm, 'new'), /timed_out/);
  eq((await rows(`select body from public.messages where id = '${id}'`))[0].body, 'before');
});

console.log('usernames and artwork');
await t('a reserved username cannot be chosen, nor kept when finishing the welcome form; an ordinary one can', async () => {
  const u = await mk('freshuser');
  await db.query(`update public.profiles set onboarded = false where id = '${u}'`);
  await denied(as(db, u, `update public.profiles set username = 'admin' where id = '${u}'`), /username_reserved/);
  await denied(as(db, u, `update public.profiles set username = 'pact_support' where id = '${u}'`), /username_reserved/);
  await db.query('alter table public.profiles disable trigger profiles_guard_trg');
  await db.query(`update public.profiles set username = 'support' where id = '${u}'`); // as if the provider handle had been "support"
  await db.query('alter table public.profiles enable trigger profiles_guard_trg');
  await denied(as(db, u, `update public.profiles set onboarded = true where id = '${u}'`), /username_reserved/);
  await as(db, u, `update public.profiles set username = 'real_person_1', onboarded = true where id = '${u}'`);
  eq((await rows(`select username from public.profiles where id = '${u}'`))[0].username, 'real_person_1');
});
await t('a signup can still get a default username that happens to be reserved (the check runs when a person chooses, never at sign-up)', async () => {
  const id = await addUser(db, 'admin@x.test'); // handle_new_user derives a username from the email
  eq((await rows(`select count(*)::int n from public.profiles where id = '${id}'`))[0].n, 1);
});
await t('Now playing artwork: YouTube Music’s own image hosts, not any googleusercontent.com name', async () => {
  const ok = (u) => n(`select private.np_url_ok(${q(u)}, 'youtube-music', 'artwork') n`).then(Boolean);
  eq(await ok('https://lh3.googleusercontent.com/abc=w512'), true);
  eq(await ok('https://yt3.googleusercontent.com/abc'), true);
  eq(await ok('https://i.ytimg.com/vi/x/hq.jpg'), true);
  eq(await ok('https://34-12-9-1.bc.googleusercontent.com/x.png'), false);
  eq(await ok('https://googleusercontent.com.evil.example/x.png'), false);
});

console.log('moderation fixes (20261228000000)');
await t('a deleted moderator’s id does not stay on the messages they hid; the messages stay hidden', async () => {
  const [admin, mod, member] = [await mk('fixadmin'), await mk('fixmod'), await mk('fixmember')];
  const cm = await community(admin, 'Fixes', [mod, member]);
  await db.query(`update public.community_members set role = 'mod' where user_id = '${mod}'`);
  const m = await say(member, cm, 'rude');
  await as(db, mod, `update public.messages set hidden_at = now() where id = '${m}'`);
  eq((await rows(`select hidden_by from public.messages where id = '${m}'`))[0].hidden_by, mod);
  await as(db, mod, `select public.delete_my_account('fixmod')`);
  eq((await rows(`select hidden_by, hidden_at is not null as hidden, body from public.messages where id = '${m}'`))[0], { hidden_by: null, hidden: true, body: '' });
});
await t('"remove links" works on a message full of short links (and restoring it from hidden too)', async () => {
  const [admin, member] = [await mk('linkadmin'), await mk('linkmember')];
  const cm = await community(admin, 'Links', [member]);
  const m = await say(member, cm, 'www.a '.repeat(600).trim());
  await as(db, admin, `update public.messages set links_removed_at = now() where id = '${m}'`);
  const body = async () => (await rows(`select body from public.messages where id = '${m}'`))[0].body;
  eq([(await body()).length, /www\./.test(await body())], [4000, false]);
  await as(db, admin, `update public.messages set hidden_at = now() where id = '${m}'`);
  await as(db, admin, `update public.messages set hidden_at = null where id = '${m}'`);
  eq([(await body()).length, /www\./.test(await body())], [4000, false]);
});
await t('a reserved username is not "available"', async () => {
  const u = await mk('chooser');
  const free = async (name) => (await as(db, u, `select public.username_available(${q(name)}) a`))[0].a;
  eq([await free('admin'), await free('pact_support'), await free('someone_new'), await free('chooser')], [false, false, true, true]);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
