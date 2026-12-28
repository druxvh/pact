import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Environment, Identity, KV } from './identity';
import { createAnalytics, FLUSH_MS, MAX_AGE_MS, MAX_PER_REQUEST, MAX_QUEUE, PAUSE_UNAVAILABLE_MS, QUEUE_KEY, type SendResult, type WireEvent } from './queue';

const INSTALL = '11111111-1111-4111-8111-111111111111';
const SESSION = '22222222-2222-4222-8222-222222222222';
const OTHER_SESSION = '33333333-3333-4333-8333-333333333333';
const ENV: Environment = { app_version: '0.1.0', platform: 'chrome', lang: 'en', tz: 'Asia/Kolkata' };

const memoryKV = (): KV & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k) };
};

type Doc = EventTarget & { visibilityState: 'visible' | 'hidden' };

function harness(store: ReturnType<typeof memoryKV> = memoryKV()) {
  const sent: WireEvent[][] = [];
  const state = {
    enabled: true,
    online: true,
    visible: true,
    ready: true,
    result: 'ok' as SendResult,
    session: SESSION,
    throwOnSend: false,
    random: 0.5,
    /** `undefined`: the engine is given no `allowed` at all. */
    allowed: undefined as undefined | (() => Promise<boolean>),
  };
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as 'visible' | 'hidden' }) as Doc;
  const win = new EventTarget() as unknown as Window;
  const identity: Identity = {
    installId: async () => INSTALL,
    peekInstallId: () => INSTALL,
    sessionId: () => state.session,
    reset: async () => {},
  };
  const engine = createAnalytics({
    now: () => Date.now(),
    enabled: () => state.enabled,
    allowed: () => (state.allowed ?? (async () => true))(),
    identity,
    environment: () => ENV,
    send: async (events) => {
      if (state.throwOnSend) throw new Error('boom');
      sent.push(events);
      return state.result;
    },
    ready: () => state.ready,
    online: () => state.online,
    visible: () => state.visible,
    random: () => state.random, // 0.5 = no jitter
    store,
    doc: doc as unknown as Document,
    win,
  });
  const hide = () => {
    state.visible = false;
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  const pagehide = () => win.dispatchEvent(new Event('pagehide'));
  return { engine, sent, state, store, doc, win, hide, pagehide };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-19T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('track', () => {
  it('only queues; nothing is sent from a call (no I/O on the caller’s turn)', () => {
    const h = harness();
    h.engine.track('app_open');
    h.engine.track('section_view', { section: 'notes' });
    expect(h.engine.pending()).toBe(2);
    expect(h.sent).toEqual([]);
  });

  it('does nothing when counting is off, and when the event or its value is not in the catalog', async () => {
    const h = harness();
    h.state.enabled = false;
    h.engine.track('app_open');
    expect(h.engine.pending()).toBe(0);
    h.state.enabled = true;
    (h.engine.track as (n: string, p?: unknown) => void)('bogus_event');
    (h.engine.track as (n: string, p?: unknown) => void)('section_view', { section: 'two words' });
    (h.engine.track as (n: string, p?: unknown) => void)('section_view');
    (h.engine.track as (n: string, p?: unknown) => void)('app_open', { email: 'a@b.co' });
    expect(h.engine.pending()).toBe(1); // only the app_open (its stray key was dropped)
    await h.engine.flush();
    expect(h.sent[0]?.[0]).toMatchObject({ name: 'app_open', props: {} });
  });

  it('never throws, whatever its dependencies do', () => {
    const e = createAnalytics({
      now: () => {
        throw new Error('clock');
      },
      enabled: () => {
        throw new Error('setting');
      },
      identity: { installId: async () => INSTALL, peekInstallId: () => INSTALL, sessionId: () => SESSION, reset: async () => {} },
      environment: () => ENV,
      send: async () => 'ok',
      ready: () => true,
      online: () => true,
      visible: () => true,
      store: memoryKV(),
    });
    expect(() => e.track('app_open')).not.toThrow();
    expect(() => e.clear()).not.toThrow();
  });

  it('keeps at most 200 events (the oldest go), and refuses a runaway caller beyond 100 per 10 seconds', () => {
    const h = harness();
    for (let i = 0; i < 100; i++) h.engine.track('app_open');
    h.engine.track('app_open'); // the 101st within 10 s
    expect(h.engine.pending()).toBe(100);
    for (let round = 0; round < 3; round++) {
      vi.advanceTimersByTime(11_000);
      for (let i = 0; i < 100; i++) h.engine.track('tool_used', { tool: `t${round}` });
    }
    expect(h.engine.pending()).toBe(MAX_QUEUE);
  });
});

describe('flush', () => {
  it('sends the queue as one request: the install, session, version, browser, language and time zone, and no timestamp (the server stamps its own)', async () => {
    const h = harness();
    h.engine.track('app_open');
    h.engine.track('section_view', { section: 'notes' });
    await h.engine.flush();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toEqual([
      { install_id: INSTALL, session_id: SESSION, name: 'app_open', props: {}, n: 1, ...ENV },
      { install_id: INSTALL, session_id: SESSION, name: 'section_view', props: { section: 'notes' }, n: 1, ...ENV },
    ]);
    expect(Object.keys(h.sent[0]?.[0] ?? {}).sort()).toEqual(['app_version', 'install_id', 'lang', 'n', 'name', 'platform', 'props', 'session_id', 'tz']);
    expect(h.engine.pending()).toBe(0);
  });

  it('folds identical events of one session into one with a count, keeps different values and sessions apart', async () => {
    const h = harness();
    for (let i = 0; i < 5; i++) h.engine.track('section_view', { section: 'notes' });
    h.engine.track('section_view', { section: 'tools' });
    h.state.session = OTHER_SESSION;
    h.engine.track('section_view', { section: 'notes' });
    await h.engine.flush();
    const items = (h.sent[0] ?? []).map((e) => [e.session_id, e.props.section, e.n]);
    expect(items).toEqual([
      [SESSION, 'notes', 5],
      [SESSION, 'tools', 1],
      [OTHER_SESSION, 'notes', 1],
    ]);
  });

  it('sends at most 25 groups per request; the rest follows in the next request of the same flush', async () => {
    const h = harness();
    for (let i = 0; i < 60; i++) h.engine.track('tool_used', { tool: `tool-${i}` });
    await h.engine.flush();
    expect(h.sent.map((b) => b.length)).toEqual([MAX_PER_REQUEST, MAX_PER_REQUEST, 10]);
    expect(h.engine.pending()).toBe(0);
  });

  it('with nothing queued, sends nothing', async () => {
    const h = harness();
    await h.engine.flush();
    expect(h.sent).toEqual([]);
  });

  it('sends every minute while the page is visible — and not at all while it is hidden', async () => {
    const h = harness();
    const stop = h.engine.start();
    h.engine.track('app_open');
    await vi.advanceTimersByTimeAsync(FLUSH_MS - 1);
    expect(h.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(h.sent).toHaveLength(1);
    h.engine.track('app_open');
    h.state.visible = false; // hidden: the interval is cleared, not just skipped
    await vi.advanceTimersByTimeAsync(FLUSH_MS * 3);
    expect(h.sent).toHaveLength(1);
    stop();
  });

  it('sends when the tab is hidden (without waiting), once', async () => {
    const h = harness();
    h.engine.start();
    h.engine.track('app_open');
    h.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(1);
    expect(h.engine.pending()).toBe(0);
  });

  it('while offline nothing is sent; when the connection returns it is, at once', async () => {
    const h = harness();
    h.engine.start();
    h.state.online = false;
    h.engine.track('app_open');
    await vi.advanceTimersByTimeAsync(FLUSH_MS * 2);
    expect(h.sent).toEqual([]);
    expect(h.engine.pending()).toBe(1);
    h.state.online = true;
    h.win.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(1);
  });

  it('does not run two sends at once', async () => {
    const h = harness();
    let release: (r: SendResult) => void = () => {};
    const slow = createAnalytics({
      now: () => Date.now(),
      enabled: () => true,
      identity: { installId: async () => INSTALL, peekInstallId: () => INSTALL, sessionId: () => SESSION, reset: async () => {} },
      environment: () => ENV,
      send: () => new Promise<SendResult>((r) => (release = r)),
      ready: () => true,
      online: () => true,
      visible: () => true,
      store: h.store,
    });
    slow.track('app_open');
    const a = slow.flush();
    const b = slow.flush();
    expect(a).toBe(b);
    await vi.advanceTimersByTimeAsync(0); // the request starts after the (async) install id is known
    release('ok');
    await a;
  });
});

describe('when a send fails', () => {
  it('puts the events back in order, waits 1, 2, 4 … minutes (never more than 30), and resets after a success', async () => {
    const h = harness();
    h.engine.start();
    h.state.result = 'retry';
    h.engine.track('app_open');
    h.engine.track('tool_used', { tool: 'qr' });
    await vi.advanceTimersByTimeAsync(FLUSH_MS); // 1st try fails → wait 1 min
    expect(h.sent).toHaveLength(1);
    expect(h.engine.pending()).toBe(2);
    await vi.advanceTimersByTimeAsync(FLUSH_MS); // 2 min since the failure … the wait is 1 min: tries again, fails → wait 2 min
    expect(h.sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(FLUSH_MS); // still waiting
    expect(h.sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(h.sent).toHaveLength(3);
    expect(h.sent[2]?.map((e) => e.name)).toEqual(['app_open', 'tool_used']);
    h.state.result = 'ok';
    await vi.advanceTimersByTimeAsync(FLUSH_MS * 4);
    expect(h.engine.pending()).toBe(0);
    h.engine.track('app_open');
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(h.engine.pending()).toBe(0); // a success cleared the wait
  });

  it('spreads the wait by ±20 % so tabs that failed together do not retry together', async () => {
    const early = harness();
    early.state.random = 0; // 0.8 × 1 min
    early.engine.start();
    early.state.result = 'retry';
    early.engine.track('app_open');
    await vi.advanceTimersByTimeAsync(FLUSH_MS); // fails → waits 48 s
    expect(early.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FLUSH_MS); // the next tick (60 s later) is past 48 s: tries again
    expect(early.sent).toHaveLength(2);

    const late = harness();
    late.state.random = 0.999; // ~1.2 × 1 min = 72 s
    late.engine.start();
    late.state.result = 'retry';
    late.engine.track('app_open');
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(late.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FLUSH_MS); // 60 s < 72 s: still waiting
    expect(late.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(late.sent).toHaveLength(2);
  });

  it('a send that throws is treated as a failed send, not a crash', async () => {
    const h = harness();
    h.state.throwOnSend = true;
    h.engine.track('app_open');
    await expect(h.engine.flush()).resolves.toBeUndefined();
    expect(h.engine.pending()).toBe(1);
  });

  it('a refusal (4xx) drops that batch — it is not sent again — and the next batch still goes', async () => {
    const h = harness();
    h.state.result = 'drop';
    h.engine.track('app_open');
    await h.engine.flush();
    expect(h.engine.pending()).toBe(0);
    h.state.result = 'ok';
    h.engine.track('app_open');
    await h.engine.flush();
    expect(h.sent).toHaveLength(2);
  });

  it('"the function is not there" (the SQL is not applied) drops the batch and pauses sending for 6 hours', async () => {
    const h = harness();
    h.engine.start();
    h.state.result = 'unavailable';
    h.engine.track('app_open');
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(h.sent).toHaveLength(1);
    h.state.result = 'ok';
    h.engine.track('app_open');
    await vi.advanceTimersByTimeAsync(PAUSE_UNAVAILABLE_MS - FLUSH_MS * 2);
    expect(h.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FLUSH_MS * 3);
    expect(h.sent).toHaveLength(2);
  });
});

describe('when the page closes', () => {
  it('sends one request without waiting and has nothing left to keep', async () => {
    const h = harness();
    h.engine.start();
    h.engine.track('app_open');
    h.pagehide();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(1);
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
  });

  it('keeps what one request could not carry for the next page — and no longer holds it itself', async () => {
    const h = harness();
    h.engine.start();
    for (let i = 0; i < 40; i++) h.engine.track('tool_used', { tool: `tool-${i}` });
    h.pagehide();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toHaveLength(MAX_PER_REQUEST);
    const kept = JSON.parse(h.store.data.get(QUEUE_KEY) ?? '{}');
    expect(kept.e).toHaveLength(15);
    expect(h.engine.pending()).toBe(0); // a page restored from the back/forward cache must not send them twice
  });

  it('keeps the rest at once, not after the request answers (a closing page never gets that far)', () => {
    const h = harness();
    h.engine.start();
    for (let i = 0; i < 30; i++) h.engine.track('tool_used', { tool: `t${i}` });
    h.pagehide(); // …and nothing after this turn runs any more
    expect(h.sent[0]).toHaveLength(MAX_PER_REQUEST);
    expect(JSON.parse(h.store.get(QUEUE_KEY) ?? '{}').e).toHaveLength(5);
  });

  it('while offline (or before it could send) everything is kept for the next page instead', async () => {
    const h = harness();
    h.engine.start();
    h.state.online = false;
    h.engine.track('app_open');
    h.engine.track('camera_opened');
    h.pagehide();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toEqual([]);
    expect(JSON.parse(h.store.data.get(QUEUE_KEY) ?? '{}').e).toHaveLength(2);
    h.state.online = true;
    h.state.ready = false;
    h.engine.track('app_open');
    h.pagehide();
    expect(JSON.parse(h.store.data.get(QUEUE_KEY) ?? '{}').e).toHaveLength(3);
  });

  it('merges with what another closing page already left (two tabs closing together lose nothing)', async () => {
    const h = harness();
    h.state.online = false;
    h.engine.track('app_open');
    h.pagehide();
    const second = harness(h.store); // the same storage, as two tabs of one browser have
    second.state.online = false;
    second.engine.track('camera_opened');
    second.pagehide();
    expect(JSON.parse(h.store.data.get(QUEUE_KEY) ?? '{}').e.map((r: unknown[]) => r[0])).toEqual(['app_open', 'camera_opened']);
  });

  it('a tab that is only hidden sends but does NOT hand over the rest (it may come back)', async () => {
    const h = harness();
    h.engine.start();
    for (let i = 0; i < 40; i++) h.engine.track('tool_used', { tool: `tool-${i}` });
    h.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(1);
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
    expect(h.engine.pending()).toBe(15);
  });

  it('a page that never starts the engine (the capture popup) still delivers or keeps what it counted when it closes', async () => {
    const h = harness();
    h.engine.track('quick_capture_saved', { kind: 'note' });
    h.pagehide();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toHaveLength(1);
  });
});

describe('the next page adopts what the last one left', () => {
  const seed = (store: KV, events: Array<[string, Record<string, string>, string, number]>) => store.set(QUEUE_KEY, JSON.stringify({ v: 1, e: events }));

  it('on start: takes it out of storage, queues it, and sends it soon (not after a minute)', async () => {
    const h = harness();
    seed(h.store, [
      ['app_open', {}, SESSION, Date.now() - 60_000],
      ['section_view', { section: 'notes' }, SESSION, Date.now() - 30_000],
    ]);
    h.engine.start();
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
    expect(h.engine.pending()).toBe(2);
    await vi.advanceTimersByTimeAsync(3100);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]?.map((e) => e.name)).toEqual(['app_open', 'section_view']);
  });

  it('drops events older than 24 hours (the server would count them on the wrong day), invalid ones, and anything malformed', () => {
    const h = harness();
    h.store.set(
      QUEUE_KEY,
      JSON.stringify({
        v: 1,
        e: [
          ['app_open', {}, SESSION, Date.now() - MAX_AGE_MS - 1000],
          ['app_open', {}, SESSION, Date.now() - 1000],
          ['bogus', {}, SESSION, Date.now()],
          ['section_view', { section: 'two words' }, SESSION, Date.now()],
          ['app_open', {}, 'not-a-session', Date.now()],
          ['app_open', {}, SESSION, 'yesterday'],
          'garbage',
          null,
        ],
      }),
    );
    h.engine.start();
    expect(h.engine.pending()).toBe(1);
  });

  it('ignores a stored queue of the wrong version, broken JSON, or an absurd size', () => {
    for (const raw of ['{', JSON.stringify({ v: 2, e: [] }), JSON.stringify({ v: 1, e: 'x' }), 'x'.repeat(300_000)]) {
      const h = harness();
      h.store.set(QUEUE_KEY, raw);
      h.engine.start();
      expect(h.engine.pending()).toBe(0);
      expect(h.store.data.has(QUEUE_KEY)).toBe(false);
    }
  });

  it('when counting is off, a stored queue is just deleted — nothing stays behind on the device', () => {
    const h = harness();
    h.state.enabled = false;
    seed(h.store, [['app_open', {}, SESSION, Date.now()]]);
    h.engine.start();
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
    expect(h.engine.pending()).toBe(0);
  });
});

describe('turning counting off', () => {
  it('clear() empties the queue and the stored copy, and nothing more is queued or sent', async () => {
    const h = harness();
    h.engine.start();
    h.engine.track('app_open');
    h.store.set(QUEUE_KEY, JSON.stringify({ v: 1, e: [['app_open', {}, SESSION, Date.now()]] }));
    h.state.enabled = false;
    h.engine.clear();
    expect(h.engine.pending()).toBe(0);
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
    h.engine.track('app_open');
    expect(h.engine.pending()).toBe(0);
    await vi.advanceTimersByTimeAsync(FLUSH_MS * 3);
    h.pagehide();
    expect(h.sent).toEqual([]);
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
  });

  it('a flush that finds counting off empties the queue instead of sending it', async () => {
    const h = harness();
    h.engine.track('app_open');
    h.state.enabled = false;
    await h.engine.flush();
    expect(h.sent).toEqual([]);
    expect(h.engine.pending()).toBe(0);
  });

  it('events that were queued but are older than a day when the flush comes are not sent', async () => {
    const h = harness();
    h.engine.track('app_open');
    vi.advanceTimersByTime(MAX_AGE_MS + 5000);
    await h.engine.flush();
    expect(h.sent).toEqual([]);
  });
});

describe('start / stop', () => {
  it('stop removes the page hooks and the timer; start is safe to call twice (React StrictMode)', async () => {
    const h = harness();
    const stopA = h.engine.start();
    const stopB = h.engine.start();
    h.engine.track('app_open');
    stopA();
    stopB();
    await vi.advanceTimersByTimeAsync(FLUSH_MS * 3);
    h.hide();
    h.pagehide();
    expect(h.sent).toEqual([]);
  });
});

describe('consent is asked again at send time', () => {
  it('sends while allowed, and asks before every request', async () => {
    const h = harness();
    const asked = vi.fn(async () => true);
    h.state.allowed = asked;
    h.engine.track('app_open');
    await h.engine.flush();
    expect(h.sent).toHaveLength(1);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('withdrawn while the page stayed open: nothing is sent and what was waiting is forgotten, even if the cached flag still says yes', async () => {
    const h = harness();
    h.engine.track('app_open');
    h.engine.track('section_view', { section: 'notes' });
    h.state.allowed = async () => false; // about:addons → withdrawn; `enabled` (a listener's cache) has not caught up
    await h.engine.flush();
    expect(h.sent).toEqual([]);
    expect(h.engine.pending()).toBe(0);
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
    h.state.allowed = async () => true; // granted again: the old events are NOT resurrected
    await h.engine.flush();
    expect(h.sent).toEqual([]);
  });

  it('an unreadable answer counts as "no" (fail closed)', async () => {
    const h = harness();
    h.state.allowed = async () => {
      throw new Error('permissions API unavailable');
    };
    h.engine.track('app_open');
    await h.engine.flush();
    expect(h.sent).toEqual([]);
  });

  it('a closing page cannot await anything: it goes by `enabled`, so withdrawal that the listener saw also stops it', async () => {
    const h = harness();
    h.engine.track('app_open');
    h.state.enabled = false;
    h.pagehide();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sent).toEqual([]);
    expect(h.store.data.has(QUEUE_KEY)).toBe(false);
  });
});
