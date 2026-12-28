import { type ReactNode, useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { cn } from '@/lib/cn';
import { useAppearanceStore } from '@/store/useAppearanceStore';

/**
 * Words as large as their room allows: the biggest size between `min` and `max` px at which they fit in w × h. It measures instead of guessing, because
 * every style has its own face and widths. What doesn't fit even at `min` is cut after the last whole line, with an ellipsis (`title` then has it all).
 */
export function FitText({
  fit,
  w,
  h,
  min = 12,
  max,
  leading = 1.25,
  line = false,
  display = false,
  className,
  children,
}: {
  /** The words (or whatever stands for them): measured again when it changes. */
  fit: string;
  w: number;
  h: number;
  min?: number;
  max: number;
  leading?: number;
  /** One line, as wide as its words. */
  line?: boolean;
  /** The style's display face, for numbers. */
  display?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const style = useAppearanceStore((s) => s.style);
  const [fonts, loaded] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const set = document.fonts;
    if (!set?.addEventListener) return;
    set.addEventListener('loadingdone', loaded);
    return () => set.removeEventListener('loadingdone', loaded);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: other words, another face or a font that has arrived are another width
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.display = 'block';
    el.style.webkitLineClamp = '';
    el.style.overflow = '';
    const fits = (px: number) => {
      el.style.fontSize = `${px}px`;
      return el.offsetHeight <= h + 0.5 && (line ? el.offsetWidth <= w : el.scrollWidth <= el.clientWidth + 1);
    };
    const largest = () => {
      let [lo, hi] = [min, Math.max(min, Math.floor(max))];
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (fits(mid)) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    // whole words first: only one that is too long even at the smallest size is broken
    el.style.overflowWrap = 'normal';
    let lo = largest();
    if (!line && !fits(lo) && el.scrollWidth > el.clientWidth + 1) {
      el.style.overflowWrap = 'anywhere';
      lo = largest();
    }
    if (!fits(lo) && !line) {
      el.style.display = '-webkit-box';
      el.style.overflow = 'hidden';
      el.style.webkitLineClamp = String(Math.max(1, Math.floor(h / (lo * leading))));
    }
  }, [fit, w, h, min, max, leading, line, style, fonts]);
  return (
    <span
      ref={ref}
      dir="auto"
      data-display={display ? '' : undefined}
      // (a face's own line can be taller than the leading; contained, that excess doesn't make the box round it scroll)
      className={cn(
        'contain-layout',
        line ? 'w-max whitespace-nowrap' : '[-webkit-box-orient:vertical]',
        display && 'tabular font-light tracking-tighter',
        className,
      )}
      style={{ lineHeight: leading, ...(line ? null : { width: w }) }}
    >
      {children ?? fit}
    </span>
  );
}
