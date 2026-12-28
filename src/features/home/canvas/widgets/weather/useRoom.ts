import { useMemo } from 'react';
import { useBody } from '../../frame';

/** `useBody` counts on a card's border of 1px; Grind draws 2px, and drawings sized to the last pixel would then scroll. */
export function useRoom(): { w: number; h: number } {
  const { w, h } = useBody();
  return useMemo(() => ({ w: Math.max(0, w - 2), h: Math.max(0, h - 2) }), [w, h]);
}
