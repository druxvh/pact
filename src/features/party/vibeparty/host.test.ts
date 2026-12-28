import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PartyHost } from './host';
import { currentIdentity, stableClientId } from './host-page';
import type { BackgroundToContent, HostCommand, Identity } from './protocol';
import { VIBEPARTY_CLIENT_KEY, VIBEPARTY_IDENTITY_MIRROR_KEY } from './protocol';

const ROOM = 'friday-vibes';

function makeHost(opts: { saved?: unknown; who?: Identity | null } = {}) {
  const delivered: Array<{ tabId: number; msg: BackgroundToContent }> = [];
  const saves: unknown[] = [];
  let n = 0;
  const account = { who: opts.who === undefined ? ({ name: 'Alex' } as Identity | null) : opts.who };
  const host = new PartyHost({
    client: null, // no backend: everything local — enough to exercise the host's own job
    clientId: 'client-x',
    uuid: () => `peer-${++n}`,
    identity: () => account.who,
    deliver: (tabId, msg) => delivered.push({ tabId, msg }),
    storage: { load: () => opts.saved, save: (s) => saves.push(JSON.parse(JSON.stringify(s))) },
    persistDebounceMs: 100,
    pruneMs: 1_000,
  });
  return { host, delivered, saves, account };
}

const cmd = (c: HostCommand) => c;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('PartyHost commands', () => {
  it('routes the service worker’s commands to the controller and answers the ones that have an answer', () => {
    const { host, delivered } = makeHost();
    host.start();
    expect(host.handle(cmd({ type: 'vibeparty-host:ping' }))).toEqual({ ok: true });

    expect(host.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 4, room: ROOM }))).toEqual({ ok: true });
    expect(delivered.find((d) => d.tabId === 4)?.msg).toMatchObject({ type: 'vibeparty:joined', mode: 'local', reason: 'unconfigured' });

    host.handle(cmd({ type: 'vibeparty-host:content', tabId: 4, message: { type: 'vibeparty:chat', text: 'hi' } }));
    expect(delivered.some((d) => d.msg.type === 'vibeparty:chat')).toBe(true);

    expect(host.handle(cmd({ type: 'vibeparty-host:status' }))).toMatchObject({
      hostRunning: true,
      online: false,
      reason: 'unconfigured',
      rooms: [{ room: ROOM, peers: 1 }],
    });

    host.handle(cmd({ type: 'vibeparty-host:tab-closed', tabId: 4 }));
    expect(host.controller.appStatus().rooms).toEqual([]);
    expect(host.controller.idle).toBe(true);
    host.stop();
  });

  it('a tab we expect joins when it says hello; the host is not idle meanwhile', () => {
    const { host, delivered } = makeHost();
    host.start();
    host.handle(cmd({ type: 'vibeparty-host:expect-tab', tabId: 9, room: ROOM }));
    expect(host.controller.idle).toBe(false);
    host.handle(cmd({ type: 'vibeparty-host:content', tabId: 9, message: { type: 'vibeparty:hello' } }));
    expect(delivered.find((d) => d.tabId === 9)?.msg).toMatchObject({ type: 'vibeparty:joined', state: { room: ROOM, peers: [{ name: 'Alex' }] } });
    host.stop();
  });

  it('prunes tabs that stopped pinging on its own timer', () => {
    const { host } = makeHost();
    host.start();
    host.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 1, room: ROOM }));
    vi.advanceTimersByTime(120_000);
    expect(host.controller.idle).toBe(true);
    host.stop();
  });
});

describe('PartyHost: the account is who joins', () => {
  it('answers "who would you join as?" — the host is the source of truth, and `null` means signed out', () => {
    const { host, account } = makeHost({ who: { name: 'Alex Rivera', username: 'alex' } });
    host.start();
    expect(host.handle(cmd({ type: 'vibeparty-host:identity' }))).toEqual({ identity: { name: 'Alex Rivera', username: 'alex' } });
    account.who = null;
    expect(host.handle(cmd({ type: 'vibeparty-host:identity' }))).toEqual({ identity: null });
    host.stop();
  });

  it('refuses to put a tab in a party — or to wait for one — when signed out, and says why', () => {
    const { host, delivered } = makeHost({ who: null });
    host.start();
    expect(host.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 4, room: ROOM }))).toEqual({ ok: false, reason: 'signed-out' });
    expect(delivered.find((d) => d.tabId === 4)?.msg).toMatchObject({ type: 'vibeparty:error', code: 'signed-out' });
    expect(host.handle(cmd({ type: 'vibeparty-host:expect-tab', tabId: 5, room: ROOM }))).toEqual({ ok: false, reason: 'signed-out' });
    expect(host.controller.idle).toBe(true);
    host.stop();
  });

  it('reports which party a tab is in (the popup asks) — and that a tab with none has none', () => {
    const { host } = makeHost();
    host.start();
    expect(host.handle(cmd({ type: 'vibeparty-host:tab-status', tabId: 4 }))).toEqual({ party: null });
    host.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 4, room: ROOM, intent: 'start' }));
    expect(host.handle(cmd({ type: 'vibeparty-host:tab-status', tabId: 4 }))).toEqual({
      party: { room: ROOM, mode: 'local', reason: 'unconfigured', peers: [{ id: 'peer-1', name: 'Alex' }] },
    });
    host.stop();
  });

  it('follows the account: a rename reaches the tabs, signing out ends the party', () => {
    const { host, delivered, account } = makeHost();
    host.start();
    host.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 4, room: ROOM }));
    account.who = { name: 'Alexandra' };
    host.identityChanged();
    expect(delivered.filter((d) => d.msg.type === 'vibeparty:presence').at(-1)?.msg).toMatchObject({ peers: [{ name: 'Alexandra' }] });

    account.who = null;
    host.identityChanged();
    expect(delivered.some((d) => d.tabId === 4 && d.msg.type === 'vibeparty:left')).toBe(true);
    expect(host.controller.idle).toBe(true);
    host.stop();
  });

  it('a host restarted while nobody is signed in does not bring the old party back', () => {
    const a = makeHost();
    a.host.start();
    a.host.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 3, room: ROOM }));
    vi.advanceTimersByTime(150);
    const saved = a.saves[0];
    a.host.stop();

    const b = makeHost({ saved, who: null });
    b.host.start();
    expect(b.host.controller.appStatus().rooms).toEqual([]);
    expect(b.host.controller.idle).toBe(true);
    b.host.stop();
  });
});

describe('PartyHost persistence', () => {
  it('saves its state shortly after a change (debounced), and a new host restores it with the same peer ids', () => {
    const a = makeHost();
    a.host.start();
    a.host.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 3, room: ROOM }));
    a.host.handle(cmd({ type: 'vibeparty-host:content', tabId: 3, message: { type: 'vibeparty:chat', text: 'kept' } }));
    expect(a.saves).toHaveLength(0);
    vi.advanceTimersByTime(150);
    expect(a.saves).toHaveLength(1); // one write for the burst
    const saved = a.saves[0];
    a.host.stop();

    const b = makeHost({ saved });
    b.host.start();
    expect(b.host.controller.appStatus().rooms).toMatchObject([{ room: ROOM, peers: 1 }]);
    b.host.handle(cmd({ type: 'vibeparty-host:content', tabId: 3, message: { type: 'vibeparty:hello' } }));
    const joined = b.delivered.find((d) => d.tabId === 3 && d.msg.type === 'vibeparty:joined')?.msg;
    expect(joined).toMatchObject({ selfId: 'peer-1', state: { chat: [{ text: 'kept' }] } });
    b.host.stop();
  });

  it('survives garbage in storage and a storage that throws', () => {
    for (const saved of [null, 'x', 5, { v: 99 }, { v: 1, rooms: 'no' }]) {
      const { host } = makeHost({ saved });
      expect(() => host.start()).not.toThrow();
      host.stop();
    }
    const throwing = new PartyHost({
      client: null,
      clientId: 'c',
      uuid: () => 'p',
      identity: () => ({ name: 'A' }),
      deliver: () => {},
      storage: {
        load: () => {
          throw new Error('nope');
        },
        save: () => {
          throw new Error('full');
        },
      },
      persistDebounceMs: 10,
    });
    expect(() => throwing.start()).not.toThrow();
    throwing.handle(cmd({ type: 'vibeparty-host:join-tab', tabId: 1, room: ROOM }));
    expect(() => vi.advanceTimersByTime(50)).not.toThrow();
    throwing.stop();
  });
});

describe('the browser’s identity in Presence', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
  };

  it('is created once and then stays the same across restarts', () => {
    const store = memory();
    const first = stableClientId(store);
    expect(first).toMatch(/^[\w-]{8,64}$/);
    expect(stableClientId(store)).toBe(first);
    expect(store.data.get(VIBEPARTY_CLIENT_KEY)).toBe(first);
  });

  it('replaces a stored value that isn’t a plausible id, and copes with storage that throws or is missing', () => {
    const store = memory();
    store.setItem(VIBEPARTY_CLIENT_KEY, '<script>');
    const id = stableClientId(store);
    expect(id).not.toBe('<script>');
    expect(store.data.get(VIBEPARTY_CLIENT_KEY)).toBe(id);

    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(stableClientId(broken)).toMatch(/^[\w-]{8,64}$/);
    expect(stableClientId(null)).toMatch(/^[\w-]{8,64}$/);
  });
});

describe('who the host page joins parties as', () => {
  const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
  const published = { v: 1, userId: UID, name: 'Alex Rivera', username: 'alex', avatar: `${UID}/ab12cd34ef56ab12.webp` };
  const signIn = (id: string) => localStorage.setItem('pact-auth', JSON.stringify({ access_token: 'x', refresh_token: 'y', user: { id } }));
  const store = (value: unknown) => ({ getItem: (k: string) => (k === VIBEPARTY_IDENTITY_MIRROR_KEY && value !== undefined ? JSON.stringify(value) : null) });

  beforeEach(() => localStorage.clear());

  it('is the account’s published identity — name, @username, picture path — and never carries the account id into a room', () => {
    signIn(UID);
    expect(currentIdentity(store(published))).toStrictEqual({ name: 'Alex Rivera', username: 'alex', avatar: published.avatar });
  });

  it('is nobody when signed out, when nothing is published, or when what is published belongs to another account', () => {
    expect(currentIdentity(store(published))).toBeNull(); // no session on this device
    signIn(UID);
    expect(currentIdentity(store(undefined))).toBeNull();
    signIn('11111111-2222-4333-8444-555555555555'); // a different account signed in since it was published
    expect(currentIdentity(store(published))).toBeNull();
    signIn(UID);
    expect(currentIdentity(store({ ...published, v: 9 }))).toBeNull();
  });

  it('is nobody — not a crash — when storage can’t be read', () => {
    signIn(UID);
    expect(
      currentIdentity({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBeNull();
    expect(currentIdentity(null)).toBeNull();
  });
});

describe('after the computer slept', () => {
  it('no tab is dropped for having been silent while nothing ran; one that stays silent still is', () => {
    const { host } = makeHost();
    host.start();
    host.handle({ type: 'vibeparty-host:join-tab', tabId: 4, room: ROOM });
    host.handle({ type: 'vibeparty-host:join-tab', tabId: 5, room: ROOM });
    vi.setSystemTime(Date.now() + 60 * 60_000); // the clock moved on, no timer ran
    host.handle({ type: 'vibeparty-host:content', tabId: 5, message: { type: 'vibeparty:ping', room: ROOM } });
    vi.advanceTimersByTime(1_000);
    expect(host.controller.appStatus().rooms[0]?.tabs).toEqual([4, 5]);
    vi.advanceTimersByTime(75_000);
    expect(host.controller.appStatus().rooms).toEqual([]);
    host.stop();
  });
});
