import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useBody } from '../../frame';

/** `useBody`, less what a style draws there itself: Grind's cards have a 2px edge, and its keys (`keys`) throw a hard shadow right and down. */
export function useRoom(keys = false): { w: number; h: number } {
  const { w, h } = useBody();
  const edge = useAppearanceStore((s) => s.style) === 'grind' ? (keys ? 6 : 2) : 0;
  return { w: w - edge, h: h - edge };
}
