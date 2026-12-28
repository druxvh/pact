import { useCallback, useMemo, useState } from 'react';
import { Clock } from '@/features/home/Clock';
import { type ClockLook, ClockLookContext } from '@/features/home/clockLook';
import { GrindDayBar } from '@/features/home/GrindDayBar';
import type { ClockStyle } from '@/features/home/layout';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { FitBox } from '../FitBox';
import { useWidgetPlace } from '../frame';
import type { WidgetProps } from '../types';
import { PlainFrame, plainRoom } from './PlainFrame';

type Config = { face: ClockStyle; align: ClockLook['align']; seconds: boolean; date: boolean; greeting: boolean };

/** The smallest the greeting and date (15px at their natural size) and the day bar's labels (10px) are drawn, as a scale. */
const LINE_FLOOR = 11.5 / 15;
const BAR_FLOOR = 1;

/**
 * The Home clock, whichever the style draws, as large as its box. In a small box the small print goes before it gets unreadable, which leaves more room for
 * the time: first Grind's day bar, then the greeting, then the date.
 */
export function ClockBlock({ config: { face, align, seconds, date, greeting } }: WidgetProps<Config>) {
  const place = useWidgetPlace();
  const { w, h, frame } = place;
  const style = useAppearanceStore((s) => s.style);
  // Steps only ever go up, and start again when something about the box or the clock changes: otherwise dropping a line (bigger clock) and bringing it back
  // (smaller clock) could take turns for ever.
  const about = [w, h, frame, style, face, seconds, date, greeting].join();
  const [drop, setDrop] = useState({ about, step: 0 });
  const step = drop.about === about ? drop.step : 0;
  const bar = style === 'grind' && face !== 'none' && step < 1;
  const greets = greeting && (face === 'none' || step < 2);
  // "just the date" with the date and greeting both off would be an invisible item
  const dates = face === 'none' ? date || !greeting : date && step < 3;
  const look = useMemo<ClockLook>(
    () => ({ clockStyle: face, showSeconds: seconds, showDate: dates, showGreeting: greets, align }),
    [face, seconds, dates, greets, align],
  );
  const onScale = useCallback(
    (scale: number) => {
      if (face === 'none') return;
      if (bar && scale < BAR_FLOOR) setDrop({ about, step: 1 });
      else if (scale < LINE_FLOOR && (greets || dates)) setDrop({ about, step: greets ? 2 : 3 });
    },
    [about, face, bar, greets, dates],
  );
  const room = plainRoom(place);
  return (
    <PlainFrame label="Clock">
      <ClockLookContext.Provider value={look}>
        <FitBox w={room.w} h={room.h} align={align} onScale={onScale}>
          <Clock />
          {bar && <GrindDayBar />}
        </FitBox>
      </ClockLookContext.Provider>
    </PlainFrame>
  );
}
