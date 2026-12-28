import { createContext, useContext } from 'react';
import type { Frame } from './model';

/** What a widget can know about where it is drawn. Outside the canvas (the simple Home) `canvas` is false and the rest means nothing. */
export type WidgetPlace = {
  canvas: boolean;
  frame: Frame;
  /** The title row is wanted. */
  title: boolean;
  /** Drawn in the gallery with made-up content: no network, no saving, no sound, nothing focusable. */
  preview: boolean;
  /** The room inside, in the widget's own px (already divided by its zoom). */
  w: number;
  h: number;
};
export const WidgetFrame = createContext<WidgetPlace>({ canvas: false, frame: 'card', title: true, preview: false, w: 320, h: 180 });
export const useWidgetPlace = (): WidgetPlace => useContext(WidgetFrame);

/** Padding inside the frame: none without one, tighter in a small box. */
export const padOf = ({ frame, w, h }: Pick<WidgetPlace, 'frame' | 'w' | 'h'>): number => (frame === 'bare' ? 0 : w < 220 || h < 130 ? 12 : 16);

/** Height of the title row with its margin, 0 without one. A box so low that the title would leave no room for the widget itself goes without. */
export function headOf(place: WidgetPlace): number {
  if (!place.title) return 0;
  const head = place.w < 220 || place.h < 130 ? 24 : 32;
  return place.h - padOf(place) * 2 - head < 36 ? 0 : head;
}

/** The room for a widget's content inside `WidgetCard`, px: what is left after the border, the padding and the title row. Lay out by this, not by the window. */
export function useBody(): { w: number; h: number } {
  const place = useWidgetPlace();
  if (!place.canvas) return { w: place.w - 34, h: place.h - 70 };
  const border = place.frame === 'bare' ? 0 : 4; // up to 2px a side (Grind)
  const pad = padOf(place) * 2 + border;
  return { w: Math.max(0, place.w - pad), h: Math.max(0, place.h - pad - headOf(place)) };
}
