import { useEffect, useState } from 'react';

/** The time, on the beat of `step` ms (0 = stand still). Silent while the page is hidden, right again the moment it is back. */
export function useNow(step: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!step) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'hidden') return;
      const t = Date.now();
      setNow(t);
      timer = setTimeout(tick, step - (t % step) + 5);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [step]);
  return now;
}
