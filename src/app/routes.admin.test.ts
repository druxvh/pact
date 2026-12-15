import { describe, expect, it } from 'vitest';
import { parseHash, SECTION_IDS, toHash } from '@/store/useNavStore';
import { baseTitle, needsAccount, SECTION_BY_ID, SECTIONS, SHORTCUTS } from './routes';

describe('the admin route', () => {
  it('is a route (history, titles, go()) but not one of the pages people see: not in the sidebar list, the shortcuts or the g-hotkeys', () => {
    expect(SECTION_IDS).toContain('admin');
    expect(SECTIONS.map((s) => s.id)).not.toContain('admin');
    expect(SECTIONS.map((s) => s.id).sort()).toEqual(SECTION_IDS.filter((s) => s !== 'admin').sort());
    expect(SHORTCUTS.map((s) => s.label).join('|')).not.toMatch(/admin|usage/i);
    expect(SHORTCUTS.some((s) => s.keys[0] === 'G' && s.keys[1] === '')).toBe(false);
  });

  it('every id has its metadata (the page header, the title, the skeleton) — admin included', () => {
    for (const id of SECTION_IDS) expect(SECTION_BY_ID[id], id).toBeDefined();
    expect(baseTitle('admin')).toBe('Usage metrics · pact');
    expect(baseTitle('home')).toBe('pact');
  });

  it('parses and builds its address; an unknown route still falls back to Home', () => {
    expect(parseHash('#/admin')).toEqual({ section: 'admin', sub: null });
    expect(toHash('admin')).toBe('#/admin');
    expect(parseHash('#/adminx').section).toBe('home');
    expect(parseHash('#/nope').section).toBe('home');
  });

  it('is not a page guests can use (it never shows a sign-in gate either — the page itself decides)', () => {
    expect(needsAccount('admin')).toBe(true);
  });
});
