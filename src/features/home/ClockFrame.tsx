import { type ReactNode, useContext } from 'react';
import { ClockLookContext } from '@/features/home/clockLook';
import { sizeScale, sizeVars } from '@/features/home/homeSize';
import { selectClockSize, useHomeLayoutStore } from '@/features/home/layout';
import './homeSize.css';

/**
 * Everything of Home's clock that has a size — the digits or the dial, the greeting and the date line, Grind's day bar — is drawn inside this
 * frame, which scales the whole of it by the size chosen in Settings → Home → Clock size (see homeSize.css for how, and where Large is held
 * back). Medium is exactly 1, so Medium is exactly what the clock was before sizes existed. The clocks themselves know nothing about sizes,
 * and neither does a style: whatever one puts in the frame scales with it.
 */
export function ClockFrame({ children, floor = 0 }: { children: ReactNode; floor?: number }) {
  const size = useHomeLayoutStore(selectClockSize);
  // On the custom Home the item's own box decides the size (canvas/FitBox measures this at its natural one, which a size container has none of).
  if (useContext(ClockLookContext)) return <div data-clock-free="">{children}</div>;
  return (
    // `floor`: something made of small type (Grind's day bar) is not made smaller than this, whatever the size
    <div data-clock-size={size} style={sizeVars('clock', Math.max(floor, sizeScale(size)))} className="home-clock">
      <div className="home-clock-zoom">{children}</div>
    </div>
  );
}
