import { useBody } from '../../frame';

/** `useBody`, less two pixels each way: Grind's cards have a border twice as thick as the one it reckons with. */
export function useRoom(): { w: number; h: number } {
  const { w, h } = useBody();
  return { w: Math.max(0, w - 2), h: Math.max(0, h - 2) };
}
