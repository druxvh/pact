'use client';
import type { RefObject } from 'react';
import { gsap, useGSAP } from './gsap';
import { onPrefs } from './prefs';
import { STRIP, staged } from './stage';

type Timing = gsap.TweenVars & { duration: number };

export type Scene = {
  el: HTMLElement;
  /** The `.tab` around the scene. */
  section: HTMLElement;
  q: (selector: string) => HTMLElement[];
  /** Runs from 0 to 1 while the tab is pinned (tied to the scrollbar). When the page isn't staged it is paused, and the scene may put it wherever looks best at rest. */
  tl: gsap.core.Timeline;
  /**
   * Bring something on during the scene: puts it at `from` right away and has the timeline take it to its natural place at `at`. (Used instead of
   * `tl.from(…, { stagger })`, whose later targets show up early whenever ScrollTrigger re-measures the page.)
   */
  arrive: (targets: gsap.TweenTarget, from: gsap.TweenVars, vars: Timing, at: number) => void;
  /** Take something off again. Both fade with `opacity`, never `visibility`: a screen reader and the Tab key must find it at any time (lib/stage.ts scrolls to it). */
  leave: (targets: gsap.TweenTarget, to: gsap.TweenVars, vars: Timing, at: number) => void;
  staged: boolean;
};

/** Where every animated property comes to rest. */
const REST: Record<string, number> = {
  x: 0,
  y: 0,
  xPercent: 0,
  yPercent: 0,
  rotation: 0,
  rotationX: 0,
  rotationY: 0,
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

/**
 * A tab's choreography. `build` fills a timeline that the scrollbar plays over `length` screens; it is thrown away and built again when the page switches
 * between its pinned and its plain version. Whatever `build` returns is called on the way out.
 */
export function useScene(root: RefObject<HTMLElement | null>, length: number, build: (s: Scene) => (() => void) | undefined): void {
  useGSAP(
    () => {
      const el = root.current;
      const section = el?.closest('.tab') as HTMLElement | null;
      if (!el || !section) return;
      let ctx: gsap.Context | null = null;
      let was: boolean | null = null;
      const make = () => {
        const now = staged();
        if (now === was) return;
        was = now;
        ctx?.revert();
        ctx = gsap.context(() => {
          const tl = gsap.timeline({
            defaults: { ease: 'none' },
            paused: !now,
            scrollTrigger: now
              ? { trigger: section, start: `top top+=${STRIP}`, end: () => `+=${window.innerHeight * length}`, scrub: true, invalidateOnRefresh: true }
              : undefined,
          });
          const arrive: Scene['arrive'] = (targets, from, vars, at) => {
            // (nothing that can't be seen yet may catch a click)
            gsap.set(targets, { ...from, pointerEvents: 'none' });
            tl.to(targets, { ...Object.fromEntries(Object.keys(from).map((k) => [k, REST[k] ?? 0])), ...vars }, at);
            tl.set(targets, { pointerEvents: 'auto' }, at + vars.duration * 0.6);
          };
          const leave: Scene['leave'] = (targets, to, vars, at) => {
            tl.to(targets, { ...to, ...vars }, at).set(targets, { pointerEvents: 'none' }, at + vars.duration * 0.3);
          };
          return build({ el, section, q: gsap.utils.selector(el) as unknown as Scene['q'], tl, arrive, leave, staged: now });
        }, el);
      };
      make();
      const off = onPrefs(make);
      return () => {
        off();
        ctx?.revert();
      };
    },
    { scope: root },
  );
}
