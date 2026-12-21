import { useEffect, useState } from 'react';
import { dayKey, watchDay } from '@/lib/dayClock';

/**
 * Today's date (`YYYY-MM-DD`), kept fresh: the component re-renders when midnight passes under a tab that stayed open (or a laptop that
 * slept) and when the page comes back to the screen. For things that are worked out from the clock on every render — "overdue", "days
 * left", the quote of the day — call it and keep computing from `new Date()` as before; this is only what makes the render happen.
 */
export function useDayKey(): string {
  const [day, setDay] = useState(() => dayKey());
  useEffect(() => {
    setDay(dayKey()); // (a day may have passed between the first render and the effect)
    return watchDay(setDay);
  }, []);
  return day;
}
