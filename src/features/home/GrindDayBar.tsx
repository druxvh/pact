import { useEffect, useState } from 'react';
import { ClockFrame } from '@/features/home/ClockFrame';
import { useHomeLayoutStore } from '@/features/home/layout';
import { dayState, formatLeft } from '@/lib/dayClock';
import { useAppearanceStore } from '@/store/useAppearanceStore';

/** Re-renders at the top of every minute (aligned to the boundary, resynced when the tab comes back). */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setNow(new Date());
          schedule();
        },
        60_000 - (Date.now() % 60_000) + 20,
      );
    };
    setNow(new Date());
    schedule();
    const onVisible = () => document.visibilityState === 'visible' && setNow(new Date());
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const AXIS = ['00', '06', '12', '18', '24'];

function DayBar() {
  const now = useMinute();
  const { fraction, percent, minutesLeft } = dayState(now);
  const hoursGone = fraction * 24;
  const h = Math.floor(minutesLeft / 60);
  const m = minutesLeft % 60;
  const spoken = `${percent} percent of today is gone, ${h} ${h === 1 ? 'hour' : 'hours'} ${m} ${m === 1 ? 'minute' : 'minutes'} left`;
  return (
    <div data-day-burn role="img" aria-label={`Day burn: ${spoken}`}>
      <div data-burn-head aria-hidden="true">
        <p data-burn-title>
          Day burn <span data-burn-percent>{percent}%</span>
        </p>
        <p data-burn-left>
          <span>{formatLeft(minutesLeft)}</span> left
        </p>
      </div>
      <div data-burn-cells aria-hidden="true">
        {HOURS.map((hour) => {
          const filled = Math.min(1, Math.max(0, hoursGone - hour));
          return (
            <span key={hour} data-burn-cell data-state={filled >= 1 ? 'gone' : filled > 0 ? 'now' : 'ahead'}>
              <span style={{ width: `${Math.round(filled * 100)}%` }} />
            </span>
          );
        })}
      </div>
      <div data-burn-axis aria-hidden="true">
        {AXIS.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </div>
  );
}

/**
 * Grind's strip under the Home clock: how much of today is gone and how long is left, one cell per hour, redrawn every minute. Nothing in any
 * other style. It belongs to the clock, so it is drawn in the clock's frame and takes the clock's size.
 */
export function GrindDayBar() {
  const grind = useAppearanceStore((s) => s.style === 'grind');
  const clock = useHomeLayoutStore((s) => s.layout.clockStyle);
  if (!grind || clock === 'none') return null;
  return (
    // its labels are 10–12px at Medium: the strip shrinks no further than 90%, so Small keeps them readable
    <ClockFrame floor={0.9}>
      <DayBar />
    </ClockFrame>
  );
}
