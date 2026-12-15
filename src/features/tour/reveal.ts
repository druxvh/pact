/**
 * The first-run tour spotlights the rail and the top bar. When either one is set to auto-hide it is not on screen, so the shell
 * asks this module which one the current step points at and holds it open until the step moves on (app/autoHide).
 */
import { type TourKind, tourSteps } from '@/features/tour/logic';
import { useTourStore } from '@/features/tour/store';

/** The auto-hiding pieces of the shell a tour step can point at. */
export type TourChrome = 'sidebar' | 'topBar';

/**
 * Which piece of chrome a step's `data-tour` target lives in: the page links (`sections`, `nav-timer`…) are in the rail (and the
 * bottom bar on a phone, which never hides), the search button and the sign-in button are in the top bar. `null` for a centred
 * card and for targets on the page itself.
 */
export function chromeForTarget(target: string | null | undefined): TourChrome | null {
  if (!target) return null;
  if (target === 'sections' || target.startsWith('nav-')) return 'sidebar';
  if (target === 'palette' || target === 'sign-in') return 'topBar';
  return null;
}

// The targets don't depend on the labels (⌘ vs Ctrl, the capture shortcut), so any context will do.
const targets = new Map<TourKind, ReadonlyArray<string | null>>();
function targetsOf(kind: TourKind): ReadonlyArray<string | null> {
  let list = targets.get(kind);
  if (!list) {
    list = tourSteps(kind, { mod: '', captureKeys: [] }).map((s) => s.target);
    targets.set(kind, list);
  }
  return list;
}

/** The chrome the tour is pointing at right now, or null (no tour running, or the step points elsewhere). */
export function selectTourChrome(s: { active: boolean; kind: TourKind; index: number }): TourChrome | null {
  if (!s.active) return null;
  const list = targetsOf(s.kind);
  // (the overlay clamps the index the same way)
  return chromeForTarget(list[Math.min(Math.max(0, s.index), list.length - 1)]);
}

/** The chrome the running tour is spotlighting — a string or null, so a component re-renders only when the answer changes. */
export const useTourChrome = (): TourChrome | null => useTourStore(selectTourChrome);
