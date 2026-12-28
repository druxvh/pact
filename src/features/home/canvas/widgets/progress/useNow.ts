import { useEffect, useState } from 'react';

/** The time, renewed on every multiple of `step` ms while the page is visible, and at once when it comes back. */
export function useNow(step = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      setNow(Date.now());
      // a little after the boundary, so a timer that fires early never shows the old minute for another minute
      timer = window.setTimeout(tick, step - (Date.now() % step) + 20);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [step]);
  return now;
}
