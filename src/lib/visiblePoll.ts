import { type Connectivity, connectivity } from '@/lib/offline';

/**
 * Runs `fn` every `ms` while the page is visible — and does nothing at all while it is hidden or the browser is offline (the timer
 * is cleared, not just skipped). Coming back to the page runs `fn` once straight away if the last run was at least `resumeAfterMs` ago
 * (default: `ms`), then the regular rhythm starts again; so does the connection coming back (after a short random pause, so the
 * loops that waited together don't all ask at the same instant). This is how pact keeps low-urgency data (feed counts, the Activity
 * feed, Now playing's backstop) fresh without holding a Realtime channel for it.
 *
 * `fn` is never run twice at once from here, and a throw (or rejection) is swallowed: the next tick tries again.
 */
export type VisiblePollOptions = {
  /** On return to the page, run at once if the last run is at least this old. Default: `ms`. */
  resumeAfterMs?: number;
  /** Run once now (if visible) when started. Default: false. */
  immediate?: boolean;
  /** Is the page visible? Default: `document.visibilityState !== 'hidden'`. (Stores take it as a dependency so tests can flip it.) */
  visible?: () => boolean;
  /** Where "offline" comes from. Default: the app's connectivity state (lib/offline). */
  net?: Pick<Connectivity, 'hardOffline' | 'subscribe'>;
  /** 0 ≤ r < 1: spreads the catch-up run after the connection is back. */
  random?: () => number;
};

/** The catch-up run after the connection is back waits this long (plus up to the same again, at random). */
const BACK_ONLINE_PAUSE_MS = 500;
/** …and is skipped if the loop ran this recently anyway. */
const BACK_ONLINE_GAP_MS = 2_000;

/** A run that has neither finished nor failed after this long (a request that never answers) no longer blocks the next one. */
const STUCK_AFTER_MS = 5 * 60_000;

const pageVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

export function visiblePoll(fn: () => unknown, ms: number, opts: VisiblePollOptions = {}): () => void {
  const pageIsVisible = opts.visible ?? pageVisible;
  const net = opts.net ?? connectivity;
  const random = opts.random ?? Math.random;
  /** Worth running: the page is on screen and the browser isn't offline. */
  const isVisible = () => pageIsVisible() && !net.hardOffline();
  const resumeAfter = opts.resumeAfterMs ?? ms;
  let backTimer: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastRun = Date.now();
  let running = false;
  let stopped = false;
  /** Which run is under way: a late answer from an abandoned one must not clear the flag of the current one. */
  let generation = 0;

  const run = () => {
    if (stopped || !isVisible()) return;
    if (running && Date.now() - lastRun < Math.max(STUCK_AFTER_MS, ms * 5)) return;
    lastRun = Date.now();
    running = true;
    const mine = ++generation;
    try {
      const out = fn();
      if (out && typeof (out as PromiseLike<unknown>).then === 'function') {
        void Promise.resolve(out)
          .catch(() => {})
          .finally(() => {
            if (mine === generation) running = false;
          });
        return;
      }
    } catch {
      /* the next tick tries again */
    }
    if (mine === generation) running = false;
  };

  const arm = () => {
    if (timer === undefined && !stopped) timer = setInterval(run, ms);
  };
  const disarm = () => {
    clearInterval(timer);
    timer = undefined;
  };

  const onChange = () => {
    if (isVisible()) {
      arm();
      if (Date.now() - lastRun >= resumeAfter) run();
    } else {
      disarm();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onChange);
    window.addEventListener('focus', onChange);
    window.addEventListener('pageshow', onChange);
  }
  // The browser went offline: stop the timer. Back online: start it again and catch up once, a moment later. (A server that can't be
  // reached while the browser says "online" does not stop the loop: its requests fail at once, and the next one that gets through ends that.)
  let wasOffline = net.hardOffline();
  const offNet = net.subscribe(() => {
    clearTimeout(backTimer);
    backTimer = undefined;
    if (net.hardOffline()) {
      wasOffline = true;
      disarm();
      return;
    }
    if (!wasOffline || !pageIsVisible()) return;
    wasOffline = false;
    arm();
    if (Date.now() - lastRun >= BACK_ONLINE_GAP_MS) backTimer = setTimeout(run, BACK_ONLINE_PAUSE_MS * (1 + random()));
  });
  if (isVisible()) {
    arm();
    if (opts.immediate) run();
  }

  return () => {
    stopped = true;
    offNet();
    clearTimeout(backTimer);
    disarm();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onChange);
      window.removeEventListener('focus', onChange);
      window.removeEventListener('pageshow', onChange);
    }
  };
}
