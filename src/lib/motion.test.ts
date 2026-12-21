import { readFileSync } from 'node:fs';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it } from 'vitest';
import { applyMotionPreference, isMotionOff, motionConfigValue } from '@/lib/motion';

afterEach(() => {
  MotionGlobalConfig.skipAnimations = true; // the test harness's own setting (see test/render.ts)
  delete document.documentElement.dataset.motion;
});

describe('isMotionOff', () => {
  it('Reduced is always off, Full is never, System follows the OS', () => {
    expect(isMotionOff('reduced', false)).toBe(true);
    expect(isMotionOff('reduced', true)).toBe(true);
    expect(isMotionOff('full', true)).toBe(false); // the person chose it, over the OS
    expect(isMotionOff('full', false)).toBe(false);
    expect(isMotionOff('system', true)).toBe(true);
    expect(isMotionOff('system', false)).toBe(false);
  });
});

describe('motionConfigValue', () => {
  it('maps the setting to Motion’s reducedMotion', () => {
    expect(motionConfigValue('system')).toBe('user');
    expect(motionConfigValue('reduced')).toBe('always');
    expect(motionConfigValue('full')).toBe('never');
  });
});

describe('applyMotionPreference', () => {
  it('writes the setting to <html data-motion> and skips every Motion animation while motion is off', () => {
    expect(applyMotionPreference('reduced', false)).toBe(true);
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(MotionGlobalConfig.skipAnimations).toBe(true);

    expect(applyMotionPreference('full', true)).toBe(false);
    expect(document.documentElement.dataset.motion).toBe('full');
    expect(MotionGlobalConfig.skipAnimations).toBe(false);

    expect(applyMotionPreference('system', true)).toBe(true);
    expect(MotionGlobalConfig.skipAnimations).toBe(true);
    expect(applyMotionPreference('system', false)).toBe(false);
    expect(MotionGlobalConfig.skipAnimations).toBe(false);
    expect(document.documentElement.dataset.motion).toBe('system');
  });
});

describe('the stylesheet', () => {
  const css = readFileSync('src/styles/globals.css', 'utf8');

  it('stops keyframes and transitions when the setting is Reduced — not only when the OS asks', () => {
    const rule = /html\[data-motion='reduced'\] \*,[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('animation-duration: 0.01ms !important');
    expect(rule).toContain('animation-iteration-count: 1 !important');
    expect(rule).toContain('transition-duration: 0.01ms !important');
    expect(rule).toContain('animation-delay: 0s !important'); // a staggered fade must not hold its element invisible
  });

  it('follows the OS preference too, unless the setting is Full', () => {
    const media = /@media \(prefers-reduced-motion: reduce\) \{\s*html:not\(\[data-motion='full'\]\) \*,[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(media).toContain('animation-iteration-count: 1 !important');
    expect(media).toContain('transition-duration: 0.01ms !important');
  });
});
