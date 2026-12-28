import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPageGate, createRealtimeHub, HIDDEN_CLOSE_MS, type HubChannel, type HubClient, type PgSpec } from './realtimeGate';

vi.mock('@/lib/supabase/client', () => ({ supabase: null }));

/** A page whose visibility the test controls. */
function fakePage() {
  let hide = () => {};
  let show = () => {};
  const page = {
    isHidden: false,
    env: {
      hidden: () => page.isHidden,
      watch(h: () => void, s: () => void) {
        hide = h;
        show = s;
        return () => {
          hide = () => {};
          show = () => {};
        };
      },
    },
    goHidden() {
      page.isHidden = true;
      hide();
    },
    goVisible() {
      page.isHidden = false;
      show();
    },
  };
  return page;
}

type Bound = { spec: PgSpec; cb: (payload: unknown) => void };
type FakeChannel = HubChannel & { name: string; bound: Bound[]; fire(table: string, payload: unknown): void; join(): void };

function fakeClient() {
  const channels: FakeChannel[] = [];
  const removed: FakeChannel[] = [];
  let holding = false;
  const client: HubClient = {
    channel(name) {
      let joinCb: ((status: string) => void) | undefined;
      const ch: FakeChannel = {
        name,
        bound: [],
        on(_type, filter, cb) {
          ch.bound.push({ spec: { event: filter.event, table: filter.table, filter: filter.filter }, cb: cb as (p: unknown) => void });
          return ch;
        },
        subscribe(cb) {
          joinCb = cb;
          if (!holding) cb?.('SUBSCRIBED');
          return ch;
        },
        join() {
          joinCb?.('SUBSCRIBED');
        },
        fire(table, payload) {
          for (const b of ch.bound) if (b.spec.table === table) b.cb(payload);
        },
      };
      channels.push(ch);
      return ch;
    },
    removeChannel: async (ch) => {
      removed.push(ch as FakeChannel);
    },
  };
  return {
    client,
    channels,
    removed,
    /** The channels still open. */
    open: () => channels.filter((c) => !removed.includes(c)),
    /** While held, a channel's join is not answered until `join()` (the way a slow network behaves). */
    hold: (on: boolean) => {
      holding = on;
    },
  };
}

let page: ReturnType<typeof fakePage>;
let backend: ReturnType<typeof fakeClient>;

beforeEach(() => {
  vi.useFakeTimers();
  page = fakePage();
  backend = fakeClient();
});
afterEach(() => vi.useRealTimers());

const openTopics = () =>
  backend
    .open()
    .map((c) => c.name.split(':')[0])
    .sort();
const settle = (ms = 100) => vi.advanceTimersByTimeAsync(ms);
const newHub = () => createRealtimeHub({ getClient: () => backend.client, gate: createPageGate(page.env) });

describe('the page gate', () => {
  it('parks only after the page has been hidden for the whole minute, and resumes when it is shown', async () => {
    const gate = createPageGate(page.env);
    const park = vi.fn();
    const resume = vi.fn();
    gate.subscribe({ park, resume });
    page.goHidden();
    await vi.advanceTimersByTimeAsync(HIDDEN_CLOSE_MS - 1000);
    expect(park).not.toHaveBeenCalled();
    page.goVisible(); // a quick glance away and back: nothing was ever closed
    await vi.advanceTimersByTimeAsync(HIDDEN_CLOSE_MS);
    expect(park).not.toHaveBeenCalled();
    expect(resume).not.toHaveBeenCalled();

    page.goHidden();
    await vi.advanceTimersByTimeAsync(HIDDEN_CLOSE_MS);
    expect(park).toHaveBeenCalledTimes(1);
    expect(gate.parked()).toBe(true);
    page.goVisible();
    expect(resume).toHaveBeenCalledTimes(1);
    expect(gate.parked()).toBe(false);
  });

  it('opened in a background tab, it parks after a minute too', async () => {
    page.isHidden = true;
    const gate = createPageGate(page.env);
    const park = vi.fn();
    gate.subscribe({ park, resume: () => {} });
    await vi.advanceTimersByTimeAsync(HIDDEN_CLOSE_MS);
    expect(park).toHaveBeenCalledTimes(1);
  });

  it('stops watching the page when the last subscriber leaves', async () => {
    const gate = createPageGate(page.env);
    const park = vi.fn();
    const off = gate.subscribe({ park, resume: () => {} });
    off();
    page.goHidden();
    await vi.advanceTimersByTimeAsync(HIDDEN_CLOSE_MS * 2);
    expect(park).not.toHaveBeenCalled();
  });
});

describe('the merged channels', () => {
  it('listeners of one topic share one channel, built once however many listen at the same moment', async () => {
    const hub = newHub();
    const a = vi.fn();
    const b = vi.fn();
    hub.listen('core', { event: 'INSERT', table: 'messages' }, a);
    hub.listen('core', { event: '*', table: 'notes', filter: 'owner_id=eq.me' }, b);
    await settle();
    expect(backend.channels).toHaveLength(1);
    expect(backend.channels[0]?.name).toMatch(/^core:/);
    expect(backend.channels[0]?.bound.map((x) => x.spec.table)).toEqual(['messages', 'notes']);
    backend.channels[0]?.fire('messages', { n: 1 });
    expect(a).toHaveBeenCalledWith({ n: 1 });
    expect(b).not.toHaveBeenCalled();
    expect(hub.channelCount()).toBe(1);
  });

  it('two listeners on the same stream share one binding, and both hear it', async () => {
    const hub = newHub();
    const a = vi.fn();
    const b = vi.fn(() => {
      throw new Error('one listener’s mistake');
    });
    const c = vi.fn();
    hub.listen('social', { event: 'INSERT', table: 'activity_messages', filter: 'recipient_id=eq.me' }, b);
    hub.listen('social', { event: 'INSERT', table: 'activity_messages', filter: 'recipient_id=eq.me' }, a);
    hub.listen('social', { event: 'INSERT', table: 'activity_messages', filter: 'recipient_id=eq.me' }, c);
    await settle();
    expect(backend.channels[0]?.bound).toHaveLength(1);
    backend.channels[0]?.fire('activity_messages', 'x');
    expect(a).toHaveBeenCalledWith('x');
    expect(c).toHaveBeenCalledWith('x');
  });

  it('topics are separate channels, so a project missing one feature’s tables cannot break another’s', async () => {
    const hub = newHub();
    hub.listen('core', { event: '*', table: 'notes' }, () => {});
    hub.listen('social', { event: '*', table: 'now_playing' }, () => {});
    await settle();
    expect(openTopics()).toEqual(['core', 'social']);
  });

  it('adding a stream rebuilds the channel with no gap and no double delivery: the old one stays live until the new one has joined', async () => {
    const hub = newHub();
    const first = vi.fn();
    hub.listen('core', { event: 'INSERT', table: 'messages' }, first);
    await settle();
    const old = backend.channels[0] as FakeChannel;
    backend.hold(true); // the replacement takes a while to join
    hub.listen('core', { event: '*', table: 'notes' }, () => {});
    await settle();
    expect(backend.channels).toHaveLength(2);
    expect(backend.removed).toEqual([]); // still on the old one
    old.fire('messages', 'while joining');
    backend.channels[1]?.fire('messages', 'not live yet: ignored');
    expect(first).toHaveBeenCalledTimes(1);
    backend.hold(false);
    backend.channels[1]?.join();
    expect(backend.removed).toEqual([old]);
    old.fire('messages', 'late echo from the old one');
    backend.channels[1]?.fire('messages', 'now');
    expect(first).toHaveBeenCalledTimes(2);
  });

  it('a replacement that is live takes over and the old channel is removed; events then come from the new one only', async () => {
    const hub = newHub();
    const first = vi.fn();
    hub.listen('core', { event: 'INSERT', table: 'messages' }, first);
    await settle();
    const old = backend.channels[0] as FakeChannel;
    hub.listen('core', { event: '*', table: 'notes' }, () => {});
    await settle();
    expect(backend.channels).toHaveLength(2);
    expect(backend.removed).toEqual([old]);
    old.fire('messages', 'stale');
    expect(first).not.toHaveBeenCalled();
    backend.channels[1]?.fire('messages', 'fresh');
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith('fresh');
  });

  it('removing the last listener closes the channel (and so the socket)', async () => {
    const hub = newHub();
    const off = hub.listen('core', { event: '*', table: 'notes' }, () => {});
    await settle();
    off();
    off();
    await settle();
    expect(backend.open()).toEqual([]);
    expect(hub.channelCount()).toBe(0);
  });

  it('a listener added later that needs no new stream does not rebuild anything', async () => {
    const hub = newHub();
    hub.listen('core', { event: 'INSERT', table: 'messages' }, () => {});
    await settle();
    const late = vi.fn();
    hub.listen('core', { event: 'INSERT', table: 'messages' }, late);
    await settle();
    expect(backend.channels).toHaveLength(1);
    backend.channels[0]?.fire('messages', 'x');
    expect(late).toHaveBeenCalledWith('x');
  });

  it('calls onOpen once when a listener first goes live', async () => {
    const hub = newHub();
    const onOpen = vi.fn();
    hub.listen('core', { event: '*', table: 'notes' }, () => {}, { onOpen });
    await settle();
    expect(onOpen).toHaveBeenCalledTimes(1);
    hub.listen('core', { event: 'INSERT', table: 'messages' }, () => {}); // rebuilds: the first listener is not "opened" again
    await settle();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a client (no backend in this build)', async () => {
    const hub = createRealtimeHub({ getClient: () => null, gate: createPageGate(page.env) });
    hub.listen('core', { event: '*', table: 'notes' }, () => {});
    await settle();
    expect(hub.channelCount()).toBe(0);
  });
});

describe('a connection that drops and comes back', () => {
  it('re-syncs every listener once when the live channel is joined again, because what was written meanwhile was never delivered', async () => {
    const hub = newHub();
    const inbox = vi.fn();
    const resume = vi.fn();
    const optionalResume = vi.fn();
    hub.listen('social', { event: 'INSERT', table: 'activity_messages' }, () => {}, { essential: true, onResume: inbox });
    hub.listen('social', { event: '*', table: 'now_playing' }, () => {}, { onResume: optionalResume });
    hub.listen('core', { event: '*', table: 'notes' }, () => {}, { onResume: resume });
    await settle();
    expect(inbox).not.toHaveBeenCalled(); // the first join is not a re-join
    const social = backend.open().find((c) => c.name.startsWith('social')) as FakeChannel;

    social.join(); // supabase-js re-joined after a Wi-Fi blip
    expect(inbox).toHaveBeenCalledTimes(1);
    expect(optionalResume).toHaveBeenCalledTimes(1);
    expect(resume).not.toHaveBeenCalled(); // another channel: it did not drop

    social.join(); // a flapping connection: not another re-read
    expect(inbox).toHaveBeenCalledTimes(1);
    await settle(11_000);
    social.join();
    expect(inbox).toHaveBeenCalledTimes(2);
    expect(hub.channelCount()).toBe(2); // and nothing was rebuilt
  });

  it('a drop soon after another re-sync is still caught up on, once, when the pause is over', async () => {
    const hub = newHub();
    const inbox = vi.fn();
    hub.listen('social', { event: 'INSERT', table: 'activity_messages' }, () => {}, { essential: true, onResume: inbox });
    await settle();
    const social = backend.open()[0] as FakeChannel;
    social.join();
    await settle(3_000);
    social.join(); // dropped again: what was written in between was not delivered
    social.join();
    expect(inbox).toHaveBeenCalledTimes(1);
    await settle(8_000);
    expect(inbox).toHaveBeenCalledTimes(2);
    await settle(30_000);
    expect(inbox).toHaveBeenCalledTimes(2);
  });

  it('a listener that was removed hears nothing, and a throwing one does not stop the others', async () => {
    const hub = newHub();
    const gone = vi.fn();
    const kept = vi.fn();
    const off = hub.listen('core', { event: '*', table: 'notes' }, () => {}, { onResume: gone });
    hub.listen('core', { event: '*', table: 'notes' }, () => {}, {
      onResume: () => {
        throw new Error('boom');
      },
    });
    hub.listen('core', { event: '*', table: 'notebooks' }, () => {}, { onResume: kept });
    await settle();
    off();
    await settle();
    (backend.open()[0] as FakeChannel).join();
    expect(gone).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });
});

describe('parking while the page is hidden', () => {
  it('closes optional streams after a minute, keeps the essential one, and on return reopens them and re-syncs once', async () => {
    const hub = newHub();
    const inbox = vi.fn();
    const noteResume = vi.fn();
    const playResume = vi.fn();
    hub.listen('social', { event: 'INSERT', table: 'activity_messages', filter: 'recipient_id=eq.me' }, inbox, { essential: true });
    hub.listen('social', { event: '*', table: 'now_playing' }, () => {}, { onResume: playResume });
    hub.listen('core', { event: '*', table: 'notes' }, () => {}, { onResume: noteResume });
    await settle();
    expect(openTopics()).toEqual(['core', 'social']);

    page.goHidden();
    await settle(HIDDEN_CLOSE_MS);
    // core had only optional listeners: gone. social keeps the inbox, without now_playing
    expect(openTopics()).toEqual(['social']);
    expect(backend.open()[0]?.bound.map((b) => b.spec.table)).toEqual(['activity_messages']);
    backend.open()[0]?.fire('activity_messages', 'while hidden');
    expect(inbox).toHaveBeenCalledWith('while hidden');
    expect(hub.channelCount()).toBe(1);

    page.goVisible();
    await settle();
    expect(openTopics()).toEqual(['core', 'social']);
    expect(noteResume).toHaveBeenCalledTimes(1);
    expect(playResume).toHaveBeenCalledTimes(1);
    expect(
      backend
        .open()
        .find((c) => c.name.startsWith('social'))
        ?.bound.map((b) => b.spec.table),
    ).toEqual(['activity_messages', 'now_playing']);

    // a second short absence changes nothing and re-syncs nothing
    page.goHidden();
    await settle(HIDDEN_CLOSE_MS / 2);
    page.goVisible();
    await settle();
    expect(noteResume).toHaveBeenCalledTimes(1);
  });

  it('with nothing essential, a hidden page holds no channel at all', async () => {
    const hub = newHub();
    hub.listen('core', { event: '*', table: 'notes' }, () => {});
    hub.listen('social', { event: '*', table: 'now_playing' }, () => {});
    await settle();
    page.goHidden();
    await settle(HIDDEN_CLOSE_MS);
    expect(backend.open()).toEqual([]);
    expect(hub.channelCount()).toBe(0);
  });

  it('a stream added while parked waits for the page to come back', async () => {
    const hub = newHub();
    hub.listen('social', { event: 'INSERT', table: 'activity_messages' }, () => {}, { essential: true });
    await settle();
    page.goHidden();
    await settle(HIDDEN_CLOSE_MS);
    hub.listen('social', { event: '*', table: 'now_playing' }, () => {});
    await settle();
    expect(backend.open()[0]?.bound.map((b) => b.spec.table)).toEqual(['activity_messages']);
    page.goVisible();
    await settle();
    expect(backend.open()[0]?.bound.map((b) => b.spec.table)).toEqual(['activity_messages', 'now_playing']);
  });

  it('dispose closes everything', async () => {
    const hub = newHub();
    hub.listen('core', { event: '*', table: 'notes' }, () => {});
    hub.listen('social', { event: '*', table: 'now_playing' }, () => {});
    await settle();
    hub.dispose();
    expect(backend.open()).toEqual([]);
  });
});

describe('while the app is offline', () => {
  /** A connection the test controls (the slice of lib/offline the hub uses). */
  const fakeNet = () => {
    const subs = new Set<(o: boolean) => void>();
    const net = {
      isOffline: false,
      offline: () => net.isOffline,
      subscribe: (fn: (o: boolean) => void) => {
        subs.add(fn);
        return () => void subs.delete(fn);
      },
      set(next: boolean) {
        net.isOffline = next;
        for (const fn of [...subs]) fn(next);
      },
    };
    return net;
  };

  it('closes every channel — the essential one too, which nothing can deliver to — and on return rebuilds them and re-syncs every listener once', async () => {
    const net = fakeNet();
    const hub = createRealtimeHub({ getClient: () => backend.client, gate: createPageGate(page.env), net });
    const inboxResume = vi.fn();
    const noteResume = vi.fn();
    hub.listen('social', { event: 'INSERT', table: 'activity_messages' }, () => {}, { essential: true, onResume: inboxResume });
    hub.listen('core', { event: '*', table: 'notes' }, () => {}, { onResume: noteResume });
    await settle();
    expect(openTopics()).toEqual(['core', 'social']);

    net.set(true);
    await settle();
    expect(openTopics()).toEqual([]);
    expect(hub.channelCount()).toBe(0);

    net.set(false);
    await settle();
    expect(openTopics()).toEqual(['core', 'social']);
    expect(inboxResume).toHaveBeenCalledTimes(1);
    expect(noteResume).toHaveBeenCalledTimes(1);
  });

  it('a stream added while offline waits for the connection, and then goes live as a first subscription', async () => {
    const net = fakeNet();
    net.isOffline = true;
    const hub = createRealtimeHub({ getClient: () => backend.client, gate: createPageGate(page.env), net });
    const open = vi.fn();
    hub.listen('core', { event: '*', table: 'notes' }, () => {}, { onOpen: open });
    await settle();
    expect(openTopics()).toEqual([]);
    net.set(false);
    await settle();
    expect(openTopics()).toEqual(['core']);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
