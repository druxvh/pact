#!/usr/bin/env node
// Opens the BUILT extension in a real headless Chrome with no internet and checks that the new tab still works (see docs/OFFLINE.md).
//
//   bun run build && node scripts/offline-check.mjs [--ext .output/chrome-mv3] [--shots <dir>] [--keep]
//
// Needs: Node 20+, Chrome/Chromium (CHROME=/path/to/chrome to choose one) and `openssl` (a throw-away certificate for the local stand-in of
// the backend). Nothing leaves the machine: every host except localhost fails to resolve, and the project's own host is pointed at a tiny
// local server that answers like a healthy backend when a scenario wants it to. No dependencies, no network, no Supabase account.
//
// Each scenario opens a fresh Chrome profile, seeds localStorage as a returning user (guest, or signed in with an EXPIRED token — the
// state of a laptop opened the next morning), opens the new tab and checks Home, the other pages and the console. Exit code 1 if anything fails.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const EXT = path.resolve(flag('ext', path.join(root, '.output/chrome-mv3')));
const SHOTS = flag('shots', '');
const CHROME =
  process.env.CHROME ??
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) =>
    fs.existsSync(p),
  );
if (!CHROME) throw new Error('No Chrome found: set CHROME=/path/to/chrome');
if (!fs.existsSync(path.join(EXT, 'manifest.json'))) throw new Error(`No built extension in ${EXT} — run \`bun run build\` first`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = '11111111-1111-4111-8111-111111111111';

/** The project's host, as baked into the build (it is public: it ships in every copy of the extension). */
function backendHost() {
  const dir = path.join(EXT, 'chunks');
  for (const f of fs.readdirSync(dir)) {
    const m = fs.readFileSync(path.join(dir, f), 'utf8').match(/https:\/\/([a-z0-9]{20})\.supabase\.co/);
    if (m) return m[1] ? `${m[1]}.supabase.co` : null;
  }
  return null;
}
const HOST = backendHost();

// ── a throw-away certificate and a stand-in backend ──────────────────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pact-offline-'));
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
    '-keyout',
    path.join(tmp, 'k.pem'),
    '-out',
    path.join(tmp, 'c.pem'),
  ],
  {
    stdio: 'ignore',
  },
);
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
  'access-control-expose-headers': '*',
};
const backend = { served: [] };
const server = https
  .createServer({ key: fs.readFileSync(path.join(tmp, 'k.pem')), cert: fs.readFileSync(path.join(tmp, 'c.pem')) }, (req, res) => {
    if (req.method === 'OPTIONS') return void res.writeHead(204, CORS).end();
    req.resume();
    req.on('end', () => {
      const url = new URL(req.url, 'https://x');
      backend.served.push(`${req.method} ${url.pathname}`);
      const json = (code, body) => res.writeHead(code, { ...CORS, 'content-type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body));
      const user = {
        id: USER,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'check@example.test',
        app_metadata: { provider: 'github' },
        user_metadata: { name: 'Check' },
      };
      if (url.pathname === '/auth/v1/token')
        return json(200, {
          access_token: 'a2',
          refresh_token: 'r2',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user,
        });
      if (url.pathname.startsWith('/auth/')) return json(200, {});
      if (url.pathname === '/rest/v1/profiles' && req.method === 'GET') {
        const row = { id: USER, username: 'check_user', display_name: 'Check', designation: '', bio: '', onboarded: true, avatar_path: null, links: [] };
        return json(200, (req.headers.accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
      }
      if (url.pathname === '/rest/v1/profile_private') return json(200, { contact_email: 'check@example.test' });
      if (url.pathname.startsWith('/rest/v1/')) return json(req.method === 'DELETE' ? 204 : 200, req.method === 'DELETE' ? undefined : []);
      json(200, {});
    });
  })
  .listen(0);
const PORT = server.address().port;

// ── a minimal DevTools client over a pipe ────────────────────────────────────
function launch(extraArgs) {
  const profile = fs.mkdtempSync(path.join(tmp, 'profile-'));
  const proc = spawn(
    CHROME,
    [
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--headless=new',
      '--disable-background-timer-throttling',
      '--ignore-certificate-errors',
      ...extraArgs,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const [, , , toChrome, fromChrome] = proc.stdio;
  let id = 0;
  let buf = '';
  const pending = new Map();
  const listeners = [];
  fromChrome.on('data', (d) => {
    buf += d.toString('utf8');
    for (let i = buf.indexOf('\0'); i >= 0; i = buf.indexOf('\0')) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!raw) continue;
      const msg = JSON.parse(raw);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) for (const l of listeners) l(msg);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      toChrome.write(`${JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : null) })}\0`);
    });
  const close = async () => {
    const exited = new Promise((r) => proc.once('exit', r));
    await send('Browser.close').catch(() => {});
    setTimeout(() => proc.kill(), 3000).unref();
    await exited;
  };
  return { send, on: (fn) => listeners.push(fn), close };
}

// ── one scenario ─────────────────────────────────────────────────────────────
const HOME_PROBE = `(() => {
  const text = (el) => (el?.innerText ?? '').replace(/\\s+/g, ' ').trim();
  const imgs = [...document.images].filter((i) => i.getAttribute('src') && i.complete && i.naturalWidth === 0);
  return JSON.stringify({
    main: text(document.querySelector('main')).slice(0, 200),
    search: !!document.querySelector('main input'),
    toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(text),
    broken: imgs.map((i) => i.getAttribute('src').slice(-50)),
    shimmer: document.querySelectorAll('main .animate-shimmer').length,
    chip: !!document.querySelector('[data-offline-chip]'),
    auth: !!localStorage.getItem('pact-auth'),
  });
})()`;

async function scenario({ name, signed, net, startOffline = false, recover = false }) {
  const results = [];
  const check = (label, ok, detail = '') => results.push({ label, ok, detail });
  // only the "connection returns" scenario has a backend to return to; everywhere else the project's host fails like any other
  const hosts = HOST && recover ? `MAP ${HOST} 127.0.0.1:${PORT}, ` : '';
  const c = launch([`--host-resolver-rules=${hosts}MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`, '--mute-audio']);
  const exceptions = [];
  const requests = new Set();
  c.on((m) => {
    if (m.method === 'Target.attachedToTarget') {
      const { sessionId } = m.params;
      void (async () => {
        for (const method of ['Network.enable', 'Runtime.enable']) await c.send(method, {}, sessionId).catch(() => {});
        await c.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {});
      })();
    }
    if (m.method === 'Runtime.exceptionThrown')
      exceptions.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text ?? '').slice(0, 200));
    // (every request is reported to each session that watches the page: count it once)
    if (m.method === 'Network.requestWillBeSent' && HOST && m.params.request.url.includes(HOST)) requests.add(m.params.requestId);
  });
  try {
    await c.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    const { id: extId } = await c.send('Extensions.loadUnpacked', { path: EXT });
    await sleep(1500);
    const open = async (url, { offline = false } = {}) => {
      const { targetId } = await c.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true });
      for (const method of ['Page.enable', 'Runtime.enable', 'Network.enable']) await c.send(method, {}, sessionId);
      await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
      if (offline) await c.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId);
      await c.send('Page.navigate', { url }, sessionId);
      return { targetId, sessionId };
    };
    const run = async (page, expression) => {
      const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, page.sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    const probe = async (page) => JSON.parse(await run(page, HOME_PROBE));
    const shot = async (page, label) => {
      if (!SHOTS) return;
      fs.mkdirSync(SHOTS, { recursive: true });
      const { data } = await c.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
      fs.writeFileSync(path.join(SHOTS, `${name.replace(/\W+/g, '-')}-${label}.png`), Buffer.from(data, 'base64'));
    };

    // a returning user's storage (written from an extension page of the same origin)
    const seed = await open(`chrome-extension://${extId}/privacy.html`);
    await sleep(1200);
    const now = new Date().toISOString();
    // (with a profile picture on the backend's storage, which an offline device may not be able to load)
    const picture = HOST ? { avatarPath: `${USER}/a.webp`, avatarUrl: `https://${HOST}/storage/v1/object/public/avatars/${USER}/a.webp` } : null;
    const person = { id: 'local-user', displayName: 'Check', username: 'check_user', designation: '', bio: '', email: '', isOnline: true, ...picture };
    const expired = Math.floor(Date.now() / 1000) - 7200;
    await run(
      seed,
      `localStorage.clear();
      localStorage.setItem('pact-tour', ${JSON.stringify(JSON.stringify({ state: { completed: { guest: true, full: true }, requested: false }, version: 1 }))});
      localStorage.setItem('pact-home', ${JSON.stringify(JSON.stringify({ state: { pinned: [{ id: 'a', title: 'Example', url: 'https://example.com/' }], hiddenHosts: [], recent: [], seeded: true }, version: 1 }))});
      ${
        signed
          ? `localStorage.setItem('pact-auth', ${JSON.stringify(JSON.stringify({ access_token: 'old', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expired, user: { id: USER, aud: 'authenticated', role: 'authenticated', email: 'check@example.test', app_metadata: { provider: 'github' }, user_metadata: { name: 'Check' } } }))});
             localStorage.setItem('pact-local-owner', '${USER}');
             localStorage.setItem('pact-user', ${JSON.stringify(JSON.stringify({ state: { currentUser: person, friendIds: [], friendRequests: [], onboarded: true }, version: 0 }))});
             localStorage.setItem('pact-notes', ${JSON.stringify(JSON.stringify({ state: { notebooks: [{ id: 'nb', name: 'Personal', memberIds: ['local-user'], nextNumber: 2, createdAt: now }], notes: [{ id: 'n1', notebookId: 'nb', number: 1, title: 'Groceries', body: 'milk', pinned: false, assigneeId: null, createdAt: now, updatedAt: now }], activeNotebookId: 'nb', selectedId: 'n1' }, version: 3 }))});`
          : ''
      }
      'ok'`,
    );
    await c.send('Target.closeTarget', { targetId: seed.targetId });

    const page = await open(`chrome-extension://${extId}/newtab.html`, { offline: net === 'offline' || startOffline });
    await sleep(4500);
    const home = await probe(page);
    await shot(page, 'home');
    check('Home renders (search box, greeting)', home.search && /Good (morning|afternoon|evening)/.test(home.main), home.main);
    check('no error toast', home.toasts.length === 0, home.toasts.join(' | '));
    check('no broken images', home.broken.length === 0, home.broken.join(', '));
    check('no skeleton left on Home', home.shimmer === 0, `${home.shimmer} placeholders`);
    if (signed) check('still signed in (the failed refresh did not sign out)', home.auth);
    if (signed || net === 'offline') check('"Offline" chip is showing', home.chip);
    const early = requests.size;
    check('almost nothing is sent to the backend while offline', early <= 6, `${early} requests`);

    // every page
    for (const route of signed ? ['notes', 'kanban', 'timer', 'tools', 'discover', 'settings', 'chat', 'party', 'admin'] : ['notes', 'tools']) {
      await run(page, `location.hash = '#/${route}'`);
      await sleep(1800);
      const p = await probe(page);
      await shot(page, route);
      const stuck = p.shimmer > 0 && route !== 'admin';
      check(`#/${route} shows something (no endless skeleton)`, p.main.length > 20 && !stuck, p.main.slice(0, 80));
      check(`#/${route} shows no error toast`, p.toasts.length === 0, p.toasts.join(' | '));
    }
    await run(page, `location.hash = '#/'`);
    await sleep(500);

    if (recover) {
      requests.clear();
      backend.served.length = 0;
      await c.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, page.sessionId);
      await sleep(7000);
      const back = await probe(page);
      const profile = backend.served.filter((s) => s === 'GET /rest/v1/profiles').length;
      check('back online: the chip goes away by itself', !back.chip);
      check('back online: the account reconnects (profile read again, no reload)', profile >= 1, `${profile} profile reads`);
      check('back online: one tidy wave, not a flurry', backend.served.length < 45, `${backend.served.length} requests in 7 s`);
      check('back online: still signed in', back.auth);
    }
    check('no uncaught errors or unhandled rejections', exceptions.length === 0, exceptions.join(' | '));
  } catch (err) {
    check('scenario ran to the end', false, String(err?.stack ?? err));
  } finally {
    await c.close().catch(() => {});
  }
  return { name, results };
}

const scenarios = [
  { name: 'guest · airplane mode', signed: false, net: 'offline' },
  { name: 'guest · Wi-Fi without internet', signed: false, net: 'dns' },
  ...(HOST
    ? [
        { name: 'signed in (expired token) · airplane mode', signed: true, net: 'offline' },
        { name: 'signed in (expired token) · Wi-Fi without internet', signed: true, net: 'dns' },
        { name: 'signed in (expired token) · starts offline, then the connection returns', signed: true, net: 'mock', startOffline: true, recover: true },
      ]
    : []),
];
if (!HOST) console.log('(this build has no backend configured: only the guest scenarios run)\n');

let failed = 0;
for (const s of scenarios) {
  const { name, results } = await scenario(s);
  console.log(`\n${name}`);
  for (const r of results) {
    if (!r.ok) failed++;
    console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.label}${r.ok || !r.detail ? '' : `  → ${r.detail}`}`);
  }
}
server.close();
if (!args.includes('--keep')) fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nAll offline checks passed');
process.exit(failed ? 1 : 0);
