import { useBody } from '@/features/home/canvas/frame';

/** `useBody()` with 2px to spare: Grind draws its cards with a border of 2px, where the body reckons with 1px. */
export function useRoom(): { w: number; h: number } {
  const { w, h } = useBody();
  return { w: Math.max(0, w - 2), h: Math.max(0, h - 2) };
}
