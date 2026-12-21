import { describe, expect, it } from 'vitest';
import { activeSection, SETTINGS_SECTIONS, settingsSectionFor } from './nav';

const tops = (...t: number[]) => ['profile', 'appearance', 'home', 'about'].slice(0, t.length).map((id, i) => ({ id, top: t[i] as number }));

describe('activeSection', () => {
  it('is the last section whose top has passed the reading line', () => {
    expect(activeSection(tops(10, 400, 900, 1400), 120, false)).toBe('profile');
    expect(activeSection(tops(-300, 100, 600, 1100), 120, false)).toBe('appearance');
    expect(activeSection(tops(-900, -500, 90, 700), 120, false)).toBe('home');
  });

  it('falls back to the first section when none has reached the line yet', () => {
    expect(activeSection(tops(300, 700, 1000, 1500), 120, false)).toBe('profile');
  });

  it('highlights the last section at the very bottom, even when it is too short to reach the line', () => {
    expect(activeSection(tops(-1500, -1000, -400, 480), 120, true)).toBe('about');
    expect(activeSection(tops(-1500, -1000, -400, 480), 120, false)).toBe('home');
  });

  it('has no answer without sections', () => {
    expect(activeSection([], 100, false)).toBe('');
  });
});

describe('settingsSectionFor (#/settings/<section> deep links)', () => {
  it('knows every section of the page, by the id its <section> has', () => {
    for (const id of SETTINGS_SECTIONS) expect(settingsSectionFor(id)).toBe(id);
    expect([...SETTINGS_SECTIONS]).toEqual(['profile', 'appearance', 'home', 'commands', 'data', 'about']);
  });

  it('forgives case and stray spaces', () => {
    expect(settingsSectionFor('Appearance')).toBe('appearance');
    expect(settingsSectionFor(' DATA ')).toBe('data');
  });

  it('has no answer for a plain #/settings, an empty name or something that is not a section — the page then opens at the top', () => {
    for (const bad of [null, undefined, '', ' ', 'privacy', 'appearance/theme', 'constructor', '__proto__', 'toString'])
      expect(settingsSectionFor(bad)).toBeNull();
  });
});
