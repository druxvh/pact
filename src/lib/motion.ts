import { MotionGlobalConfig, type Transition, type Variants } from 'motion/react';
import type { MotionPreference } from '@/store/useSettingsStore';

/** Shared easing curves (mirror the CSS `--ease-*` tokens). */
export const ease = {
  outExpo: [0.16, 1, 0.3, 1],
  outQuart: [0.25, 1, 0.5, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const;

/** Spring presets — tuned so UI feels responsive but never jittery. */
export const spring = {
  /** buttons, toggles, small things */
  snappy: { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 },
  /** panels, cards */
  soft: { type: 'spring', stiffness: 280, damping: 30 },
  /** playful overshoot — badges, emoji, success states */
  bouncy: { type: 'spring', stiffness: 420, damping: 17 },
  /** layout / shared-element moves */
  layout: { type: 'spring', stiffness: 380, damping: 36 },
} satisfies Record<string, Transition>;

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: ease.outExpo } },
};

export const fade: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.25 } },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.94 },
  show: { opacity: 1, scale: 1, transition: spring.soft },
};

/** Parent variant that staggers `fadeUp`-style children. */
export const stagger = (gap = 0.045, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: gap, delayChildren: delay } },
});

/**
 * Page-level transition used by the app shell when switching sections.
 * Opacity + a few pixels of travel only: animating `filter: blur()` over a whole page forces the browser to
 * re-rasterise it every frame, which made heavier pages (Home, Focus, Settings) take well over a second to appear.
 */
export const page = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: ease.outExpo } },
  exit: { opacity: 0, transition: { duration: 0.08, ease: ease.outQuart } },
};

/** Props for a gently-pressable surface (cards, tiles). */
export const pressable = {
  whileHover: { y: -2 },
  whileTap: { scale: 0.985 },
  transition: spring.snappy,
} as const;

/* ───────────── Settings → Animations ───────────── */

/**
 * Is motion off? "Reduced" always; "System" when the OS asks for less motion; "Full" never — the person chose it, over the OS.
 * (The same rule as the stylesheet's: `html[data-motion='reduced']`, and `prefers-reduced-motion` unless `data-motion='full'`.)
 */
export const isMotionOff = (pref: MotionPreference, osReduced: boolean): boolean => pref === 'reduced' || (pref === 'system' && osReduced);

/** The setting as Motion's `<MotionConfig reducedMotion>` takes it. */
export const motionConfigValue = (pref: MotionPreference): 'user' | 'always' | 'never' =>
  pref === 'system' ? 'user' : pref === 'reduced' ? 'always' : 'never';

/**
 * Puts the setting where the parts that are not React state can read it: `<html data-motion>` (the stylesheets stop their keyframes and
 * transitions by it, see globals.css) and Motion's global switch. Motion's own "reduced" mode only drops transforms and layout moves — a
 * spring on opacity or colour would still play — so with motion off every Motion animation is skipped: it jumps to its end state. That
 * keeps state changes (a panel opening, a row leaving) instant rather than animated, and nothing is left looping.
 */
export function applyMotionPreference(pref: MotionPreference, osReduced: boolean, root: HTMLElement = document.documentElement): boolean {
  const off = isMotionOff(pref, osReduced);
  root.dataset.motion = pref;
  MotionGlobalConfig.skipAnimations = off;
  return off;
}
