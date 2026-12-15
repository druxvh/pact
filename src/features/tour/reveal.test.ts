import { describe, expect, it } from 'vitest';
import { type TourKind, tourSteps } from '@/features/tour/logic';
import { chromeForTarget, selectTourChrome } from '@/features/tour/reveal';

const ctx = { mod: '⌘', captureKeys: ['Alt', 'Shift', 'N'] };

describe('chromeForTarget', () => {
  it('knows which auto-hiding chrome a target lives in', () => {
    expect(chromeForTarget('sections')).toBe('sidebar');
    expect(chromeForTarget('nav-timer')).toBe('sidebar');
    expect(chromeForTarget('nav-settings')).toBe('sidebar');
    expect(chromeForTarget('palette')).toBe('topBar');
    expect(chromeForTarget('sign-in')).toBe('topBar');
  });

  it('has nothing to reveal for a centred card or something on the page itself', () => {
    expect(chromeForTarget(null)).toBeNull();
    expect(chromeForTarget(undefined)).toBeNull();
    expect(chromeForTarget('')).toBeNull();
    expect(chromeForTarget('main-focus')).toBeNull();
  });

  it('covers every target the real tours use, so a step added later is noticed here', () => {
    const KNOWN = new Set(['sections', 'palette', 'sign-in', 'nav-timer', 'nav-settings']);
    for (const kind of ['full', 'guest'] as const) {
      for (const step of tourSteps(kind, ctx)) {
        if (!step.target) continue;
        expect(KNOWN.has(step.target), `${kind}/${step.id} → ${step.target}`).toBe(true);
        expect(chromeForTarget(step.target), `${kind}/${step.id}`).not.toBeNull();
      }
    }
  });
});

describe('selectTourChrome', () => {
  const at = (kind: TourKind, index: number, active = true) => selectTourChrome({ active, kind, index });

  it('is null while no tour is running', () => {
    expect(at('full', 0, false)).toBeNull();
    expect(at('guest', 2, false)).toBeNull();
  });

  it('follows the steps of the signed-in tour: rail, bar, nothing (capture), rail, rail', () => {
    const steps = tourSteps('full', ctx).map((s) => s.id);
    expect(steps).toEqual(['sections', 'palette', 'capture', 'focus', 'settings']);
    expect(steps.map((_, i) => at('full', i))).toEqual(['sidebar', 'topBar', null, 'sidebar', 'sidebar']);
  });

  it('follows the steps of the guest tour: bar, nothing (capture), rail, bar', () => {
    const steps = tourSteps('guest', ctx).map((s) => s.id);
    expect(steps).toEqual(['palette', 'capture', 'sections', 'sign-in']);
    expect(steps.map((_, i) => at('guest', i))).toEqual(['topBar', null, 'sidebar', 'topBar']);
  });

  it('clamps an index outside the tour the way the overlay does', () => {
    expect(at('full', 99)).toBe('sidebar'); // the last step
    expect(at('full', -3)).toBe('sidebar'); // the first step
  });
});
