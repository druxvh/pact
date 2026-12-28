import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { padOf, useWidgetPlace, type WidgetPlace } from '../frame';

/** These can be as low as two rows, where the usual padding would leave nothing for what is inside. */
const plainPad = (place: WidgetPlace): number => Math.min(padOf(place), Math.floor(place.h / 8));
/** The room inside a `PlainFrame`, px (its border is up to 2px a side). */
export function plainRoom(place: WidgetPlace): { w: number; h: number } {
  const edge = place.frame === 'bare' ? 0 : plainPad(place) * 2 + 4;
  return { w: Math.max(1, place.w - edge), h: Math.max(1, place.h - edge) };
}

/** A frame with no title row, for the clock, the search box and the shortcuts: nothing round them unless the person asks for a card. */
export function PlainFrame({ label, children, clip = true }: { label: string; children: ReactNode; clip?: boolean }) {
  const place = useWidgetPlace();
  const { frame } = place;
  return (
    <section
      aria-label={label}
      data-widget-frame={frame}
      style={{ padding: plainPad(place) }}
      className={cn(
        'flex h-full min-h-0 flex-col',
        clip && frame !== 'bare' && 'overflow-hidden',
        frame !== 'bare' && 'rounded-lg border shadow-xs',
        frame === 'card' && 'bg-card',
        frame === 'glass' && 'bg-card/45 backdrop-blur-xl backdrop-saturate-150',
      )}
    >
      {children}
    </section>
  );
}
