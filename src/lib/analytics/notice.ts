/**
 * The first-run notice for the anonymous usage counts — what makes "on by default" honest.
 *
 * Rules (tested in notice.test.ts):
 *   • It is shown to EVERYONE who would be counted — guests too — once per browser. Until it has been put in front of the person
 *     (`markSeen`), `enabled()` in index.ts is false: nothing is queued, nothing is sent.
 *   • It is NON-BLOCKING: a toast in the corner, no dialog, nothing waits on it. It stays until it is dismissed (a counting notice that
 *     vanishes by itself while you are looking elsewhere would not be a notice), and has a one-click "Turn off".
 *   • It counts as seen only when the page is VISIBLE (a tab the browser restored in the background was not seen by anyone), and only
 *     where counting could really happen (the setting is on, a backend is configured, Firefox's own consent is granted, not a dev build).
 *   • "Turn off" is the same switch as Settings → Your data, the sign-in card and ⌘K → "statistics".
 *
 * Everything the outside world provides comes in through `NoticeDeps`; the toast itself is in useAnalytics.ts, which this file does not import,
 * so the quick-capture popup (which loads index.ts) never pulls in the toast library.
 */

export type NoticeActions = {
  /** The one-click opt-out: switches counting off. */
  turnOff: () => void;
  /** "OK": just closes the notice. Counting stays on. */
  dismiss: () => void;
};

export type NoticeDeps = {
  /** Would counting happen if the person had been told? (Setting on, backend configured, consent granted, not a dev build.) */
  applicable: () => boolean;
  seen: () => boolean;
  markSeen: () => void;
  setCountingOff: () => void;
  /** Put the notice on screen. */
  show: (actions: NoticeActions) => void;
  visible: () => boolean;
  /** Calls `cb` the next time the page becomes visible; returns the stop function. */
  onVisible: (cb: () => void) => () => void;
  /** Let the page settle first (the first paint, the tour) before adding something to it. Default 1500 ms. */
  delayMs?: number;
  setTimer?: (cb: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
};

/** Start the notice for this page. Returns the function that cancels it (a notice that was already shown stays shown). */
export function startUsageNotice(deps: NoticeDeps): () => void {
  const setTimer = deps.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  let timer: unknown;
  let stopWaiting: (() => void) | undefined;
  let done = false;

  const attempt = () => {
    stopWaiting?.();
    stopWaiting = undefined;
    if (done || deps.seen() || !deps.applicable()) return; // already told, or nothing would be counted: nothing to say
    if (!deps.visible()) {
      stopWaiting = deps.onVisible(attempt); // not in front of anyone yet
      return;
    }
    done = true;
    deps.markSeen(); // counting begins now that the notice is on screen — not before
    deps.show({ turnOff: () => deps.setCountingOff(), dismiss: () => {} });
  };

  timer = setTimer(attempt, deps.delayMs ?? 1500);
  return () => {
    done = true;
    clearTimer(timer);
    stopWaiting?.();
  };
}

/** The words of the notice, in one place (the toast, and a test that holds them to the privacy policy). */
export const NOTICE_COPY = {
  title: 'pact counts anonymous usage',
  body: 'Which features get used — never what you write, search or open, and no IP address is stored. It’s on by default; you can turn it off now or any time in Settings → Your data.',
  turnOff: 'Turn off',
  ok: 'OK',
} as const;
