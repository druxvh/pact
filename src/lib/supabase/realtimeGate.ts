/**
 * Keeps pact's Realtime footprint small. Supabase's free tier allows ~200 concurrent Realtime connections (one per open,
 * signed-in tab, for as long as the tab holds at least one channel), so a tab should hold as few channels as it can, for as
 * short a time as it can:
 *
 *   • Listeners are MERGED per topic. Everything that listens to a `postgres_changes` stream registers a listener here instead
 *     of opening its own channel; listeners of one topic share one channel (rebuilt when the set of streams changes, with the
 *     old one kept until the new one is live — no gap, no event delivered twice). Today there are two topics, split by which
 *     migration their tables need, so a project that lacks one feature's tables can't take the other's channel down with it:
 *       "core"   — notes sync, the community unread/notification stream, and the open community   (base schema)
 *       "social" — the Activity inbox and the Now playing rows of the people on screen            (activity + now_playing)
 *     Idle, a signed-in tab therefore holds ≤ 2 channels; the Communities view adds one (private typing broadcast), a running
 *     VibeParty adds one more.
 *   • Optional listeners are PARKED when the page has been hidden for HIDDEN_CLOSE_MS (visibilityState / pagehide) and come back
 *     when it is shown again, followed by one `onResume` call so the owner can re-sync what it missed with a single cheap
 *     refetch. Listeners marked `essential` (the Activity inbox — it is what makes the bell work) are never parked; as long as
 *     one exists its channel stays open. A topic with nothing left to listen to closes its channel, and supabase-js closes the
 *     socket (the billed connection) when the last channel of the client goes.
 *
 *   • While the app is OFFLINE (lib/offline) every listener is parked, essential ones too: a channel can't deliver anything, and supabase-js
 *     would knock on the dead connection every ten seconds, for as long as the tab is open. When the connection is back the channels are
 *     rebuilt and every listener gets one `onResume`, like after being parked.
 *
 * What stays open on purpose: the Activity inbox ("social", essential) and a running VibeParty room (realtime-client.ts — a
 * host that is parked would drop the room's hub role) — while there is a connection. Everything else is optional.
 */
import { type Connectivity, connectivity } from '@/lib/offline';
import { supabase } from '@/lib/supabase/client';

/** A hidden page keeps its optional channels this long before they are closed. */
export const HIDDEN_CLOSE_MS = 60_000;
/** Adding or removing listeners within this window is applied as one rebuild. */
const REBUILD_MS = 50;
/** After a dropped connection comes back, listeners re-sync once — and not more often than this. */
const REJOIN_GAP_MS = 10_000;

// ── page visibility ──────────────────────────────────────────────────────────

export type PageGateHandlers = { park(): void; resume(): void };

type PageEnv = {
  hidden(): boolean;
  /** Calls `hide` when the page goes to the background / is being left and `show` when it is back. Returns the remover. */
  watch(hide: () => void, show: () => void): () => void;
};

const browserEnv: PageEnv = {
  hidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  watch(hide, show) {
    if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};
    const onVisibility = () => (document.visibilityState === 'hidden' ? hide() : show());
    const onShow = () => {
      if (document.visibilityState !== 'hidden') show();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', onShow);
      window.removeEventListener('focus', onShow);
    };
  },
};

export type PageGate = {
  /** Be told when the page has been hidden for `HIDDEN_CLOSE_MS` (`park`) and when it is shown again (`resume`). Returns the remover. */
  subscribe(handlers: PageGateHandlers): () => void;
  /** True between a `park` and the next `resume`. */
  parked(): boolean;
};

export function createPageGate(env: PageEnv = browserEnv, closeAfterMs = HIDDEN_CLOSE_MS): PageGate {
  const handlers = new Set<PageGateHandlers>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isParked = false;
  let detach: (() => void) | null = null;

  const hide = () => {
    if (timer !== undefined || isParked) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!env.hidden()) return;
      isParked = true;
      for (const h of [...handlers]) h.park();
    }, closeAfterMs);
  };
  const show = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!isParked) return;
    isParked = false;
    for (const h of [...handlers]) h.resume();
  };

  return {
    parked: () => isParked,
    subscribe(h) {
      handlers.add(h);
      if (!detach) {
        detach = env.watch(hide, show);
        if (env.hidden()) hide(); // opened in a background tab
      }
      return () => {
        handlers.delete(h);
        if (handlers.size === 0 && detach) {
          detach();
          detach = null;
          clearTimeout(timer);
          timer = undefined;
          isParked = false;
        }
      };
    },
  };
}

/** The page's gate. */
export const pageGate: PageGate = createPageGate();

// ── merged channels ──────────────────────────────────────────────────────────

export type PgEvent = 'INSERT' | 'UPDATE' | 'DELETE' | '*';
export type PgSpec = { event: PgEvent; table: string; filter?: string };

export type ListenOptions = {
  /** Never parked while the page is hidden (the Activity inbox). */
  essential?: boolean;
  /** The stream was closed while the page was hidden and is open again: re-sync what was missed, once, cheaply. */
  onResume?: () => void;
  /** The stream has just become live (a first subscription, or a rebuilt channel that now covers this listener): catch up on what happened while it was not. */
  onOpen?: () => void;
};

/** The slice of supabase-js a hub needs (so tests can fake it). */
export type HubChannel = {
  on(type: 'postgres_changes', filter: { event: PgEvent; schema: 'public'; table: string; filter?: string }, callback: (payload: never) => void): HubChannel;
  subscribe(callback?: (status: string) => void): HubChannel;
};
export type HubClient = { channel(name: string): HubChannel; removeChannel(channel: HubChannel): PromiseLike<unknown> };

type Row = { spec: PgSpec; handler: (payload: never) => void; opts: ListenOptions; announced: boolean };
type Built = { channel: HubChannel; sig: string; rows: Set<Row> };

const specKey = (s: PgSpec) => `${s.event}|${s.table}|${s.filter ?? ''}`;

class Topic {
  private readonly rows = new Set<Row>();
  private current: Built | null = null;
  private building: Built | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;
  /** Parked rows that must hear `onResume` once the channel is back. */
  private resumed = new Set<Row>();

  constructor(
    private readonly name: string,
    private readonly hub: Hub,
  ) {}

  listen(spec: PgSpec, handler: (payload: never) => void, opts: ListenOptions): () => void {
    const row: Row = { spec, handler, opts, announced: false };
    this.rows.add(row);
    this.hub.attach();
    this.schedule();
    return () => {
      if (!this.rows.delete(row)) return;
      this.resumed.delete(row);
      this.schedule();
      this.hub.detachIfIdle();
    };
  }

  get size(): number {
    return this.rows.size;
  }

  channelCount(): number {
    return this.current ? 1 : 0;
  }

  park(): void {
    for (const r of this.rows) if (!r.opts.essential) this.resumed.add(r);
    this.flush();
  }

  resume(): void {
    this.flush();
  }

  /** Close everything (sign-out, tests). */
  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    clearTimeout(this.rejoinTimer);
    this.rejoinTimer = undefined;
    this.rows.clear();
    this.resumed.clear();
    this.reconcile();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.reconcile(), REBUILD_MS);
  }

  private flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.reconcile();
  }

  /** The connection was lost or came back: close everything, or rebuild it — with every listener told to re-sync. */
  netChanged(offline: boolean): void {
    if (offline) for (const r of this.rows) this.resumed.add(r);
    this.flush();
  }

  /** The rows that should be live right now. */
  private wanted(): Row[] {
    if (this.hub.net.offline()) return [];
    const parked = this.hub.gate.parked();
    return [...this.rows].filter((r) => !parked || r.opts.essential);
  }

  private reconcile(): void {
    this.timer = undefined;
    const client = this.hub.getClient();
    const wanted = this.wanted();
    const sig = [...new Set(wanted.map((r) => specKey(r.spec)))].sort().join('\n');
    if (!client || wanted.length === 0) {
      this.drop(client, this.building);
      this.building = null;
      this.drop(client, this.current);
      this.current = null;
      return;
    }
    if (this.current?.sig === sig) {
      // the channel we have already carries every stream wanted (a replacement that was being built is forgotten)
      this.drop(client, this.building);
      this.building = null;
      this.current.rows = new Set(wanted);
      this.announce(this.current);
      return;
    }
    if (this.building?.sig === sig) {
      this.building.rows = new Set(wanted);
      return;
    }
    this.drop(client, this.building);
    this.building = null;
    this.build(client, sig, wanted);
  }

  private build(client: HubClient, sig: string, wanted: Row[]): void {
    const groups = new Map<string, PgSpec>();
    for (const r of wanted) groups.set(specKey(r.spec), r.spec);
    const built: Built = { channel: undefined as unknown as HubChannel, sig, rows: new Set(wanted) };
    let channel = client.channel(`${this.name}:${++this.seq}`);
    for (const [key, spec] of groups) {
      channel = channel.on(
        'postgres_changes',
        { event: spec.event, schema: 'public', table: spec.table, ...(spec.filter ? { filter: spec.filter } : null) },
        (payload) => {
          if (this.current !== built) return; // a channel being replaced (or already replaced) must not deliver
          for (const row of [...this.rows]) {
            if (specKey(row.spec) !== key) continue;
            try {
              row.handler(payload);
            } catch {
              /* one listener's mistake must not stop the others */
            }
          }
        },
      );
    }
    built.channel = channel;
    this.building = built;
    channel.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      if (this.current === built) {
        // supabase-js joined this channel AGAIN after the connection dropped (a Wi-Fi blip, sleep): whatever was written while it was
        // down was not delivered, so every listener re-syncs once — as after being parked.
        this.rejoined(built);
        return;
      }
      if (this.building !== built) return;
      this.building = null;
      const old = this.current;
      this.current = built;
      this.drop(this.hub.getClient(), old);
      this.announce(built);
    });
  }

  private lastRejoin = 0;
  private rejoinTimer: ReturnType<typeof setTimeout> | undefined;

  private rejoined(built: Built): void {
    const t = Date.now();
    const wait = Math.min(REJOIN_GAP_MS, this.lastRejoin + REJOIN_GAP_MS - t);
    if (wait > 0) {
      // a flapping connection must not turn into a re-read per flap — but what was written during the last flap is still owed: once, later
      this.rejoinTimer ??= setTimeout(() => {
        this.rejoinTimer = undefined;
        this.lastRejoin = 0;
        if (this.current) this.rejoined(this.current);
      }, wait);
      return;
    }
    this.lastRejoin = t;
    for (const row of [...built.rows]) {
      if (!this.rows.has(row) || !row.opts.onResume) continue;
      try {
        row.opts.onResume();
      } catch {
        /* a failed re-sync is retried by the owner's own poll */
      }
    }
  }

  /** Tell the rows this channel has just made live what they need to hear (once each). */
  private announce(built: Built): void {
    const opens: Array<() => void> = [];
    for (const row of built.rows) {
      if (!this.rows.has(row)) continue;
      if (this.resumed.delete(row)) {
        row.announced = true;
        if (row.opts.onResume) opens.push(row.opts.onResume);
      } else if (!row.announced) {
        row.announced = true;
        if (row.opts.onOpen) opens.push(row.opts.onOpen);
      }
    }
    for (const fn of opens) {
      try {
        fn();
      } catch {
        /* a failed re-sync is retried by the owner's own poll */
      }
    }
  }

  private drop(client: HubClient | null, built: Built | null): void {
    if (!built || !client) return;
    void Promise.resolve(client.removeChannel(built.channel)).catch(() => {});
  }
}

export type Hub = {
  gate: PageGate;
  net: Pick<Connectivity, 'offline' | 'subscribe'>;
  getClient(): HubClient | null;
  attach(): void;
  detachIfIdle(): void;
};

export type RealtimeHub = {
  /**
   * Listen to a Postgres change stream on a shared topic channel. Returns the remover (idempotent). `handler` receives the raw
   * Realtime payload, as `.on('postgres_changes', …)` would give it.
   */
  listen<P = unknown>(topic: string, spec: PgSpec, handler: (payload: P) => void, opts?: ListenOptions): () => void;
  /** How many channels are open right now (for tests and diagnostics). */
  channelCount(): number;
  /** Close everything this hub holds. */
  dispose(): void;
};

export function createRealtimeHub(deps: { getClient: () => HubClient | null; gate?: PageGate; net?: Hub['net'] }): RealtimeHub {
  const gate = deps.gate ?? pageGate;
  const net = deps.net ?? connectivity;
  const topics = new Map<string, Topic>();
  let detach: (() => void) | null = null;
  let detachNet: (() => void) | null = null;
  const self: Hub = {
    gate,
    net,
    getClient: deps.getClient,
    attach() {
      detach ??= gate.subscribe({
        park: () => {
          for (const t of topics.values()) t.park();
        },
        resume: () => {
          for (const t of topics.values()) t.resume();
        },
      });
      detachNet ??= net.subscribe((offline) => {
        for (const t of topics.values()) t.netChanged(offline);
      });
    },
    detachIfIdle() {
      if (detach && [...topics.values()].every((t) => t.size === 0)) {
        detach();
        detach = null;
        detachNet?.();
        detachNet = null;
      }
    },
  };
  return {
    listen(topic, spec, handler, opts = {}) {
      let t = topics.get(topic);
      if (!t) {
        t = new Topic(topic, self);
        topics.set(topic, t);
      }
      return t.listen(spec, handler as (payload: never) => void, opts);
    },
    channelCount: () => [...topics.values()].reduce((n, t) => n + t.channelCount(), 0),
    dispose() {
      for (const t of topics.values()) t.dispose();
      topics.clear();
      detach?.();
      detach = null;
      detachNet?.();
      detachNet = null;
    },
  };
}

/** The app's hub, on the one Supabase client (a no-op without a backend). */
export const realtimeHub: RealtimeHub = createRealtimeHub({ getClient: () => supabase as unknown as HubClient | null });
