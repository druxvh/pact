import { describe, expect, it, vi } from 'vitest';
import {
  createIdentity,
  detectPlatform,
  type ExtStore,
  INSTALL_KEY,
  isUuidV4,
  type KV,
  newUuid,
  readEnvironment,
  SESSION_IDLE_MS,
  SESSION_KEY,
} from './identity';

const memoryKV = (): KV & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k) };
};
const memoryExt = (): ExtStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void data.set(k, v),
    remove: async (k) => void data.delete(k),
  };
};
const setup = (now = { t: 1_000_000 }) => {
  const local = memoryKV();
  const session = memoryKV();
  const ext = memoryExt();
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  return { local, session, ext, now, uuid, id: createIdentity({ local, session, ext, now: () => now.t, uuid }) };
};

describe('newUuid', () => {
  it('is a random UUID v4', () => {
    const a = newUuid();
    expect(isUuidV4(a)).toBe(true);
    expect(newUuid()).not.toBe(a);
  });
  it('falls back to random bytes where randomUUID is missing, still a valid v4', () => {
    const real = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      for (let i = 0; i < 20; i++) expect(isUuidV4(newUuid())).toBe(true);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: real, configurable: true });
    }
  });
  it('only accepts v4 shapes', () => {
    for (const bad of ['', 'abc', '00000000-0000-0000-0000-000000000000', 'ZZZZZZZZ-0000-4000-8000-000000000000', 5, null]) expect(isUuidV4(bad)).toBe(false);
  });
});

describe('the install id', () => {
  it('is made on first use, stored in localStorage and mirrored in the extension store, and stays the same', async () => {
    const s = setup();
    expect(s.id.peekInstallId()).toBeNull();
    const first = await s.id.installId();
    expect(isUuidV4(first)).toBe(true);
    expect(s.local.data.get(INSTALL_KEY)).toBe(first);
    expect(s.ext.data.get(INSTALL_KEY)).toBe(first);
    expect(s.id.peekInstallId()).toBe(first);
    expect(await s.id.installId()).toBe(first);
  });

  it('is read back from localStorage by another page (a second identity over the same storage)', async () => {
    const s = setup();
    const first = await s.id.installId();
    const other = createIdentity({ local: s.local, session: memoryKV(), ext: memoryExt(), now: () => s.now.t, uuid: s.uuid });
    expect(await other.installId()).toBe(first);
  });

  it('is restored from the extension store when localStorage was cleared', async () => {
    const s = setup();
    const first = await s.id.installId();
    s.local.data.clear();
    const again = createIdentity({ local: s.local, session: memoryKV(), ext: s.ext, now: () => s.now.t, uuid: s.uuid });
    expect(await again.installId()).toBe(first);
    expect(s.local.data.get(INSTALL_KEY)).toBe(first);
  });

  it('ignores a stored value that is not a v4 UUID (hand-edited, truncated) and makes a fresh one', async () => {
    const s = setup();
    s.local.data.set(INSTALL_KEY, 'not-an-id');
    s.ext.data.set(INSTALL_KEY, '12345');
    const id = await s.id.installId();
    expect(isUuidV4(id)).toBe(true);
    expect(s.local.data.get(INSTALL_KEY)).toBe(id);
  });

  it('when two pages race to make one, they agree on the first written', async () => {
    const s = setup();
    const slow: ExtStore = {
      ...s.ext,
      get: async () => {
        await Promise.resolve();
        return null;
      },
    };
    const a = createIdentity({ local: s.local, session: memoryKV(), ext: slow, now: () => s.now.t, uuid: () => '11111111-1111-4111-8111-111111111111' });
    const b = createIdentity({ local: s.local, session: memoryKV(), ext: slow, now: () => s.now.t, uuid: () => '22222222-2222-4222-8222-222222222222' });
    const [x, y] = await Promise.all([a.installId(), b.installId()]);
    expect(x).toBe(y);
  });

  it('is derived from nothing: two installs on the same "machine" differ', async () => {
    const a = setup();
    const b = setup();
    a.id = createIdentity({ ...a, local: memoryKV(), session: memoryKV(), ext: memoryExt(), now: () => 1, uuid: newUuid });
    b.id = createIdentity({ ...b, local: memoryKV(), session: memoryKV(), ext: memoryExt(), now: () => 1, uuid: newUuid });
    expect(await a.id.installId()).not.toBe(await b.id.installId());
  });

  it('reset (Erase everything) forgets it here and in the extension store; the next use makes a new one', async () => {
    const s = setup();
    const first = await s.id.installId();
    await s.id.reset();
    expect(s.local.data.has(INSTALL_KEY)).toBe(false);
    expect(s.ext.data.has(INSTALL_KEY)).toBe(false);
    expect(s.id.peekInstallId()).toBeNull();
    expect(await s.id.installId()).not.toBe(first);
  });

  it('survives storage that throws (a private window): the id lives in memory for the page', async () => {
    const broken: KV = { get: () => null, set: () => {}, remove: () => {} };
    const ext: ExtStore = { get: async () => null, set: async () => {}, remove: async () => {} };
    const id = createIdentity({ local: broken, session: broken, ext, now: () => 1, uuid: newUuid });
    const first = await id.installId();
    expect(await id.installId()).toBe(first);
  });
});

describe('the session id', () => {
  it('stays for 30 idle minutes, renews after, and is kept per tab (sessionStorage) across a reload', () => {
    const s = setup();
    const a = s.id.sessionId();
    s.now.t += SESSION_IDLE_MS - 1000;
    expect(s.id.sessionId()).toBe(a);
    s.now.t += SESSION_IDLE_MS - 1000; // each event restarts the 30 minutes
    expect(s.id.sessionId()).toBe(a);
    s.now.t += SESSION_IDLE_MS + 1000;
    const b = s.id.sessionId();
    expect(b).not.toBe(a);
    // a reload of the tab: a new identity object over the same sessionStorage
    const reloaded = createIdentity({ local: s.local, session: s.session, ext: s.ext, now: () => s.now.t, uuid: s.uuid });
    expect(reloaded.sessionId()).toBe(b);
    expect(JSON.parse(s.session.data.get(SESSION_KEY) ?? '{}').id).toBe(b);
  });

  it('a new tab (empty sessionStorage) starts a new session', () => {
    const s = setup();
    const a = s.id.sessionId();
    const tab2 = createIdentity({ local: s.local, session: memoryKV(), ext: s.ext, now: () => s.now.t, uuid: s.uuid });
    expect(tab2.sessionId()).not.toBe(a);
  });

  it('ignores a broken stored session', () => {
    const s = setup();
    s.session.data.set(SESSION_KEY, '{nope');
    expect(isUuidV4(s.id.sessionId())).toBe(true);
    s.session.data.set(SESSION_KEY, JSON.stringify({ id: 'x', at: 1 }));
    expect(isUuidV4(createIdentity({ local: s.local, session: s.session, ext: s.ext, now: () => 5, uuid: newUuid }).sessionId())).toBe(true);
  });
});

describe('the environment: version, browser family, language, time zone — nothing else', () => {
  it('reads coarse values', () => {
    expect(readEnvironment({ version: '0.1.0', language: 'en-GB', timeZone: 'Asia/Kolkata', platform: 'chrome' })).toEqual({
      app_version: '0.1.0',
      platform: 'chrome',
      lang: 'en',
      tz: 'Asia/Kolkata',
    });
  });
  it('turns anything unusable into null / "unknown" instead of sending it', () => {
    const e = readEnvironment({ version: 'v'.repeat(30), language: 'zh-Hans-CN', timeZone: 'not a zone!', platform: 'other' });
    expect(e).toEqual({ app_version: 'unknown', platform: 'other', lang: 'zh', tz: null });
    expect(readEnvironment({ version: 'dev', language: '', timeZone: '' }).lang).toBeNull();
  });
  it('detects the browser family from the build (Chromium browsers all count as chrome)', () => {
    expect(detectPlatform({ FIREFOX: true })).toBe('firefox');
    expect(detectPlatform({ BROWSER: 'firefox' })).toBe('firefox');
    expect(detectPlatform({ CHROME: true })).toBe('chrome');
    expect(detectPlatform({ EDGE: true })).toBe('chrome');
    expect(detectPlatform({ BROWSER: 'edge' })).toBe('chrome');
    expect(detectPlatform({})).toBe('other');
  });
  it('has no user agent, screen, fonts or address in it', () => {
    const keys = Object.keys(readEnvironment({ version: '1', language: 'en', timeZone: 'UTC', platform: 'chrome' }));
    expect(keys.sort()).toEqual(['app_version', 'lang', 'platform', 'tz']);
  });
  it('uses the real navigator and Intl when given nothing', () => {
    const spy = vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-CA');
    const e = readEnvironment({ version: '1', platform: 'other' });
    spy.mockRestore();
    expect(e.lang).toBe('fr');
    expect(e.tz).toMatch(/^[A-Za-z0-9_+/-]{1,40}$/);
  });
});
