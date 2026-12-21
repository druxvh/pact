import { useEffect, useLayoutEffect, useRef } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { cn } from '@/lib/cn';

/** The typewriter's rhythm (ms): hold a finished phrase, pause before typing the next, type (45–85 per letter), rub out (22 per letter). */
export const TYPING = { hold: 1800, gap: 350, first: 2600, rubOut: 22, typeMin: 45, typeSpread: 40 } as const;

/**
 * Typewriter placeholder for the Home search box. It writes into its own text node instead of going through React state: the old version
 * re-rendered a component ~12 times a second for as long as the tab was open, which kept style, layout and paint busy on a page that
 * is otherwise still (measured ≈1.2 % of a core, idle). It also stands still while the tab is hidden (no timer left running in a
 * background tab) and picks up again when the tab comes back. With animations reduced (Settings → Animations, or the OS asked for it) it
 * does not type at all: the first phrase stands still and the caret does not blink, and it follows the setting live.
 */
export function TypingPlaceholder({ phrases }: { phrases: readonly string[] }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const motionOff = useMotionOff();

  // The first phrase is there before the first paint (no empty box for a frame), whatever happens to the timers.
  useLayoutEffect(() => {
    if (textRef.current) textRef.current.textContent = phrases[0] ?? '';
  }, [phrases]);

  useEffect(() => {
    const found = textRef.current;
    if (!found) return;
    const node: HTMLSpanElement = found;
    if (motionOff) {
      node.textContent = phrases[0] ?? ''; // (it may have been mid-phrase when the setting changed)
      return;
    }
    let phrase = 0;
    let i = (phrases[0] ?? '').length;
    node.textContent = phrases[0] ?? '';
    let deleting = true;
    let timer: number | undefined;
    const schedule = (ms: number) => {
      window.clearTimeout(timer);
      timer = document.hidden ? undefined : window.setTimeout(step, ms);
    };
    function step() {
      const full = phrases[phrase] ?? '';
      if (!deleting) {
        i++;
        node.textContent = full.slice(0, i);
        if (i >= full.length) {
          deleting = true;
          schedule(TYPING.hold);
          return;
        }
        schedule(TYPING.typeMin + Math.random() * TYPING.typeSpread);
      } else {
        i--;
        node.textContent = full.slice(0, i);
        if (i <= 0) {
          deleting = false;
          phrase = (phrase + 1) % phrases.length;
          schedule(TYPING.gap);
          return;
        }
        schedule(TYPING.rubOut);
      }
    }
    // A hidden tab keeps no timer; coming back, the box carries on from where the text is (a short beat first).
    const onVisibility = () => schedule(document.hidden ? 0 : TYPING.gap);
    document.addEventListener('visibilitychange', onVisibility);
    schedule(TYPING.first);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearTimeout(timer);
    };
  }, [phrases, motionOff]);

  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center truncate text-(length:--search-text) text-subtle-foreground">
      <span ref={textRef} className="truncate" />
      <span
        className={cn('ml-0.5 inline-block h-(--search-caret) w-px shrink-0 bg-subtle-foreground', !motionOff && 'animate-pulse [animation-duration:1s]')}
      />
    </span>
  );
}
