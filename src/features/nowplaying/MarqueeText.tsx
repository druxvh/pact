import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { useMotionOff } from '@/features/camera/useMotionOff';
import { cn } from '@/lib/cn';
import './nowplaying.css';

/**
 * One line of text (a song title) that never wraps: at rest it is cut with an ellipsis; when it doesn't fit, hovering or focusing the row it
 * sits in (an ancestor with the `np-hover` class) slides it to its end and back. Plain text only; it reads in its own direction (a Hebrew or
 * Arabic title starts at the right and slides the other way). With animations off (Settings → Animations, or the OS setting) it just stays cut,
 * and the full text is the (native) tooltip — with the slide on, the slide is how the rest is read, and a second bubble on top would only be noise.
 */
export function MarqueeText({ text, className }: { text: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  const [rtl, setRtl] = useState(false);
  const motionOff = useMotionOff();

  // biome-ignore lint/correctness/useExhaustiveDependencies: another title is another width — measure again when the text changes
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      setShift(Math.max(0, Math.ceil(el.scrollWidth - el.clientWidth)));
      try {
        setRtl(getComputedStyle(el).direction === 'rtl');
      } catch {
        setRtl(false);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  return (
    <span
      ref={box}
      dir="auto"
      className={cn('np-marquee', className)}
      data-overflow={shift > 0 ? '' : undefined}
      data-motion={motionOff ? 'off' : 'on'}
      title={shift > 0 && motionOff ? text : undefined}
      style={{ '--np-shift': `${shift}px`, '--np-dir': rtl ? 1 : -1, '--np-marquee-s': `${Math.min(16, 2.5 + shift / 26)}s` } as CSSProperties}
    >
      <span className="np-marquee-text">{text}</span>
    </span>
  );
}
