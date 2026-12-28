import { useCallback, useEffect, useRef, useState } from 'react';

export type Status = 'idle' | 'running' | 'paused' | 'done';

/**
 * One session on the clock. Time is read from timestamps, never counted; leaving the tab pauses it, since nobody breathes along with a page they can't see.
 * `onFrame` draws (every frame, or not at all with animations off); the returned `t` only changes once a second, for the words.
 */
export function useSession(total: number, still: boolean, onFrame: (t: number) => void, onBreathed: (seconds: number) => void) {
  const [status, setStatus] = useState<Status>('idle');
  const [t, setT] = useState(0);
  const base = useRef(0);
  const since = useRef<number | null>(null);
  const counted = useRef(0);
  const calls = useRef({ onFrame, onBreathed });
  calls.current = { onFrame, onBreathed };

  const elapsed = useCallback(() => Math.min(total, base.current + (since.current === null ? 0 : (performance.now() - since.current) / 1000)), [total]);
  /** Books what has been breathed since the last time it was booked. */
  const book = useCallback(() => {
    const now = elapsed();
    if (now - counted.current < 1) return;
    calls.current.onBreathed(now - counted.current);
    counted.current = now;
  }, [elapsed]);
  const halt = useCallback(
    (to: Status) => {
      base.current = elapsed();
      since.current = null;
      book();
      setT(base.current);
      setStatus(to);
    },
    [elapsed, book],
  );
  const resume = useCallback(() => {
    since.current = performance.now();
    setStatus('running');
  }, []);
  const reset = useCallback(
    (to: 'idle' | 'running') => {
      if (since.current !== null) halt('idle');
      base.current = 0;
      counted.current = 0;
      setT(0);
      if (to === 'running') resume();
      else setStatus('idle');
    },
    [halt, resume],
  );

  useEffect(() => {
    if (status !== 'running') return;
    let frame = 0;
    let timer: number | undefined;
    let shown = -1;
    const step = () => {
      const now = elapsed();
      if (now >= total) return halt('done');
      if (Math.floor(now) !== shown) {
        shown = Math.floor(now);
        setT(now);
      }
      if (still) timer = window.setTimeout(step, (1 - (now % 1)) * 1000 + 15);
      else {
        calls.current.onFrame(now);
        frame = requestAnimationFrame(step);
      }
    };
    step();
    const onHide = () => document.visibilityState === 'hidden' && halt('paused');
    const onLeave = () => halt('paused');
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onLeave);
    };
  }, [status, still, total, elapsed, halt]);

  // taken off the canvas in the middle: what was breathed still counts
  useEffect(() => () => void (since.current !== null && book()), [book]);

  return { status, t, start: () => reset('running'), stop: () => reset('idle'), pause: () => halt('paused'), resume };
}
