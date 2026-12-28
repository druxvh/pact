/**
 * The engine behind `track()`: a small in-memory queue that is sent in batches, and never gets in the way.
 *
 *   • `track` only validates against the catalog and appends to an array — no I/O, no awaiting, never throws.
 *   • Every 60 s while the page is visible (and when the tab is hidden or closed) whatever is queued is sent: identical events of one
 *     tab session are folded into one with a count `n`, at most 25 per request. Requests are `keepalive`, so a closing tab still
 *     delivers.
 *   • A failed request (offline, 5xx, 429) puts the events back and waits — 1 min, 2, 4 … at most 30 (±20 %) — before trying again. A
 *     server that doesn't have the function yet (the SQL isn't applied) pauses sending for 6 hours. A request the server
 *     refuses (4xx) is dropped, not repeated.
 *   • What a page that is closing can't send (offline, or more than one request's worth) is kept in localStorage for the next page: at
 *     most 200 events, none older than 24 hours — the server stamps its own time, so a stale event would be counted on the wrong day.
 *   • The queue never holds more than 200 events, and a runaway caller is cut off at 100 events per 10 seconds.
 *   • Turning the setting off empties the queue (and the stored copy) and nothing more is queued or sent.
 *   • Consent is asked again AT SEND TIME (`allowed`): Firefox lets a person withdraw it in about:addons while pages stay open, so a
 *     remembered "yes" is not enough. Withdrawn → the queue is emptied and nothing is sent. (A closing page cannot await anything, so it
 *     goes by `enabled`, which a listener keeps current.)
 *
 * Everything the outside world provides comes in through `EngineDeps`, so the timing and failure rules are tested with fake timers.
 */
import { visiblePoll } from '@/lib/visiblePoll';
import { cleanEvent, type EventName, type EventProps } from './events';
import { type Environment, type Identity, isUuidV4, type KV } from './identity';

export const QUEUE_KEY = 'pact-analytics-queue';
export const MAX_QUEUE = 200;
export const MAX_PER_REQUEST = 25;
export const MAX_AGE_MS = 24 * 3_600_000;
export const FLUSH_MS = 60_000;
export const PAUSE_UNAVAILABLE_MS = 6 * 3_600_000;
const BURST_MS = 10_000;
const BURST_MAX = 100;

export type QueuedEvent = { name: EventName; props: Record<string, string>; session: string; at: number };

/** One item of the `p_events` array `track_events` takes (see the migration). */
export type WireEvent = {
  install_id: string;
  session_id: string;
  name: EventName;
  props: Record<string, string>;
  n: number;
  app_version: string;
  platform: string;
  lang: string | null;
  tz: string | null;
};

/** ok: stored · retry: try again later (network, 5xx, 429) · drop: the server refused it, don't repeat · unavailable: the function isn't there yet. */
export type SendResult = 'ok' | 'retry' | 'drop' | 'unavailable';

export type EngineDeps = {
  now: () => number;
  /** Is counting on? (The setting, the notice, a backend to count in.) Asked for every event and every send. */
  enabled: () => boolean;
  /**
   * Asked again right before each request (never when the page is closing: nothing can be awaited then). `false` — or a rejection, which counts as no —
   * empties the queue and sends nothing. Default: always allowed.
   */
  allowed?: () => Promise<boolean>;
  identity: Identity;
  environment: () => Environment;
  send: (events: WireEvent[]) => Promise<SendResult>;
  /** Can a request be started right now, without waiting for anything? (At unload nothing can be awaited.) */
  ready: () => boolean;
  online: () => boolean;
  visible: () => boolean;
  /** 0 ≤ r < 1, to spread retries out (tabs that failed together must not retry together). Default: Math.random. */
  random?: () => number;
  /** localStorage — for the events a closing page couldn't send. */
  store: KV;
  /** Where the page-level events come from (a test passes its own). */
  doc?: Document;
  win?: Window;
};

/** `visible`: the regular tick · `hide`: the tab went to the background (it may come back) · `close`: the page is going away. */
type Mode = 'visible' | 'hide' | 'close';

const backoff = (failures: number) => Math.min(30 * 60_000, 60_000 * 2 ** Math.max(0, failures - 1));

const propsKey = (p: Record<string, string>) =>
  Object.keys(p)
    .sort()
    .map((k) => `${k}=${p[k]}`)
    .join('&');

export type Analytics = {
  track<N extends EventName>(name: N, ...props: keyof EventProps<N> extends never ? [] : [props: EventProps<N>]): void;
  /** Send what is queued now (`close`: the page is going away — one request without waiting, the rest is kept for the next page). */
  flush(mode?: Mode): Promise<void>;
  /** Hook the page (visibility, unload, back online), adopt what the last page left behind, and send every minute while visible. */
  start(): () => void;
  /** Forget everything queued, here and in storage. */
  clear(): void;
  /** How many events are waiting. */
  pending(): number;
};

export function createAnalytics(deps: EngineDeps): Analytics {
  let queue: QueuedEvent[] = [];
  let flushing: Promise<void> | null = null;
  let retryAt = 0;
  let failures = 0;
  let pausedUntil = 0;
  let burstStart = 0;
  let burstCount = 0;
  let listening = false;
  let stopPoll: (() => void) | undefined;
  let firstFlush: ReturnType<typeof setTimeout> | undefined;
  const doc = () => deps.doc ?? (typeof document === 'undefined' ? undefined : document);
  const win = () => deps.win ?? (typeof window === 'undefined' ? undefined : window);

  const trim = () => {
    if (queue.length > MAX_QUEUE) queue = queue.slice(queue.length - MAX_QUEUE);
  };
  const fresh = (e: QueuedEvent) => deps.now() - e.at <= MAX_AGE_MS;

  // ── what a closing page leaves for the next one ──
  const parseStored = (raw: string | null): QueuedEvent[] => {
    try {
      if (!raw || raw.length > 200_000) return [];
      const parsed = JSON.parse(raw) as { v?: unknown; e?: unknown };
      if (parsed.v !== 1 || !Array.isArray(parsed.e)) return [];
      const out: QueuedEvent[] = [];
      for (const row of parsed.e as unknown[]) {
        if (!Array.isArray(row)) continue;
        const [name, props, session, at] = row as [unknown, unknown, unknown, unknown];
        const clean = cleanEvent(name, props && typeof props === 'object' ? (props as Record<string, unknown>) : null);
        if (!clean || !isUuidV4(session) || typeof at !== 'number') continue;
        out.push({ ...clean, session, at });
      }
      return out.filter(fresh).slice(-MAX_QUEUE);
    } catch {
      return [];
    }
  };
  /** Writes `events` after whatever another page already left (two pages closing together lose nothing). */
  const persist = (events: QueuedEvent[]) => {
    try {
      const mine = events.filter(fresh);
      if (mine.length === 0) return;
      const merged = [...parseStored(deps.store.get(QUEUE_KEY)), ...mine].slice(-MAX_QUEUE);
      deps.store.set(QUEUE_KEY, JSON.stringify({ v: 1, e: merged.map((e) => [e.name, e.props, e.session, e.at]) }));
    } catch {
      /* storage full or blocked: these events are simply not counted */
    }
  };
  const clear = () => {
    queue = [];
    deps.store.remove(QUEUE_KEY);
  };

  function track(name: EventName, props?: Record<string, string>): void {
    try {
      if (!deps.enabled()) return;
      const clean = cleanEvent(name, props);
      if (!clean) return;
      const now = deps.now();
      if (now - burstStart > BURST_MS) {
        burstStart = now;
        burstCount = 0;
      }
      if (++burstCount > BURST_MAX) return;
      queue.push({ ...clean, session: deps.identity.sessionId(), at: now });
      trim();
      listen(); // a page that never calls start() (the capture popup) still delivers, or keeps, what it counted when it closes
    } catch {
      /* counting must never be the reason something breaks */
    }
  }

  /** Up to 25 groups of identical events (same tab session, name and values) → one item each with a count. */
  function takeBatch(id: string, env: Environment) {
    const groups = new Map<string, { first: QueuedEvent; members: QueuedEvent[] }>();
    for (const e of queue) {
      const key = `${e.session}|${e.name}|${propsKey(e.props)}`;
      let g = groups.get(key);
      if (!g) {
        if (groups.size >= MAX_PER_REQUEST) continue; // the rest waits for the next request
        g = { first: e, members: [] };
        groups.set(key, g);
      }
      g.members.push(e);
    }
    const taken = new Set<QueuedEvent>();
    const items: WireEvent[] = [];
    for (const g of groups.values()) {
      for (const m of g.members) taken.add(m);
      items.push({
        install_id: id,
        session_id: g.first.session,
        name: g.first.name,
        props: g.first.props,
        n: g.members.length,
        app_version: env.app_version,
        platform: env.platform,
        lang: env.lang,
        tz: env.tz,
      });
    }
    return { items, taken: queue.filter((e) => taken.has(e)) };
  }

  /** The page is going away: keep what is left for the next page, and don't also hold it here (a page restored from the back/forward cache would send it twice). */
  const handOver = () => {
    persist(queue);
    queue = [];
  };

  async function run(mode: Mode): Promise<void> {
    try {
      if (!deps.enabled()) {
        clear();
        return;
      }
      queue = queue.filter(fresh);
      if (queue.length === 0) return;
      const t = deps.now();
      if (mode !== 'close' && (t < retryAt || t < pausedUntil)) return;
      if (mode === 'close' && t < pausedUntil) {
        handOver(); // the server isn't taking them now; the next page may find it ready
        return;
      }
      // closing: nothing may be awaited before the request starts, so the id this page already has is used
      const closing = mode === 'close';
      if (!deps.online() || (closing && !deps.ready())) {
        if (closing) handOver();
        return;
      }
      if (!closing && deps.allowed) {
        let ok = false;
        try {
          ok = await deps.allowed();
        } catch {
          /* fail closed: an unreadable answer is "not allowed" */
        }
        if (!ok || !deps.enabled()) {
          clear(); // withdrawn while this page stayed open: forget what was waiting too
          return;
        }
      }
      const id = closing ? deps.identity.peekInstallId() : await deps.identity.installId();
      if (!id) {
        if (closing) handOver();
        return;
      }
      const env = deps.environment();
      for (let round = 0; round < (mode === 'visible' ? 4 : 1) && queue.length > 0; round++) {
        const { items, taken } = takeBatch(id, env);
        if (items.length === 0) break;
        const gone = new Set(taken);
        queue = queue.filter((e) => !gone.has(e));
        if (closing) handOver(); // now, not after the answer: a page that is going away never gets that far
        let result: SendResult;
        try {
          result = await deps.send(items);
        } catch {
          result = 'retry';
        }
        if (result === 'ok') {
          failures = 0;
          retryAt = 0;
          continue;
        }
        if (result === 'retry') {
          queue = [...taken, ...queue];
          trim();
          failures++;
          retryAt = deps.now() + Math.round(backoff(failures) * (0.8 + (deps.random ?? Math.random)() * 0.4));
          if (closing) handOver();
          return;
        }
        if (result === 'unavailable') {
          pausedUntil = deps.now() + PAUSE_UNAVAILABLE_MS;
          return; // the batch is dropped: nothing would take it
        }
        // 'drop': refused as it is — don't send it again
      }
      if (closing) handOver();
    } catch {
      /* never throws */
    }
  }

  function flush(mode: Mode = 'visible'): Promise<void> {
    if (flushing) {
      // a request is already out; a closing page still keeps what it has not sent
      if (mode === 'close') handOver();
      return flushing;
    }
    flushing = run(mode).finally(() => {
      flushing = null;
    });
    return flushing;
  }

  const onVisibility = () => {
    if (doc()?.visibilityState === 'hidden') void flush('hide');
  };
  const onPageHide = () => void flush('close');
  const onOnline = () => {
    retryAt = 0;
    void flush();
  };

  function listen() {
    if (listening) return;
    const d = doc();
    const w = win();
    if (!d || !w) return;
    listening = true;
    d.addEventListener('visibilitychange', onVisibility);
    w.addEventListener('pagehide', onPageHide);
    w.addEventListener('online', onOnline);
  }
  function unlisten() {
    if (!listening) return;
    listening = false;
    doc()?.removeEventListener('visibilitychange', onVisibility);
    win()?.removeEventListener('pagehide', onPageHide);
    win()?.removeEventListener('online', onOnline);
  }

  function start() {
    try {
      // what the last page left behind joins this one's queue (and, when counting is off, is simply deleted)
      const raw = deps.store.get(QUEUE_KEY);
      let adopted = false;
      if (raw !== null) {
        deps.store.remove(QUEUE_KEY);
        if (deps.enabled()) {
          const left = parseStored(raw);
          adopted = left.length > 0;
          queue = [...left, ...queue];
          trim();
        }
      }
      listen();
      stopPoll?.();
      stopPoll = visiblePoll(() => flush(), FLUSH_MS, { visible: deps.visible });
      if (adopted) {
        clearTimeout(firstFlush);
        firstFlush = setTimeout(() => {
          if (queue.length > 0 && deps.visible()) void flush();
        }, 3000);
      }
    } catch {
      /* ignore */
    }
    return () => {
      stopPoll?.();
      stopPoll = undefined;
      clearTimeout(firstFlush);
      unlisten();
    };
  }

  return {
    track: track as Analytics['track'],
    flush,
    start,
    clear,
    pending: () => queue.length,
  };
}
