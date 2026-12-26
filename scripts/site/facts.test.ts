/** The landing page (site/) makes promises about pact. These hold them against the extension's own code, so neither can change without the other. */
import { describe, expect, it } from 'vitest';
import { GUEST_SECTIONS } from '@/app/routes';
import { TOOLS as PACT_TOOLS } from '@/features/tools/registry';
import { OMNI_EFFECTS } from '@/lib/appearance/omniEffect';
import { THEME_STYLES } from '@/lib/appearance/themeStyle';
import { computeAnswer } from '@/lib/omnibox/answers';
import { detect } from '../../site/lib/browser';
import { ASKS, EFFECTS, STYLES, TOOLS, WITHOUT_ACCOUNT } from '../../site/lib/facts';
import { STORES } from '../../site/lib/site';
import { GECKO_STRICT_MIN_VERSION, MIN_CHROME_VERSION } from '../release/manifest';

const ids = (list: ReadonlyArray<{ id: string }>) => list.map((x) => x.id).sort();

describe('what the landing page says about pact', () => {
  it('lists every tool, and only tools that exist', () => {
    expect(ids(TOOLS)).toEqual(ids(PACT_TOOLS));
  });

  it('hangs every style on the rail, under its own name (the headline says "Seven")', () => {
    expect(STYLES).toHaveLength(7);
    expect(ids(STYLES)).toEqual(ids(THEME_STYLES));
    for (const s of STYLES) expect(s.name).toBe(THEME_STYLES.find((t) => t.id === s.id)?.label);
  });

  it('offers every search-bar effect', () => {
    expect(ids(EFFECTS)).toEqual(ids(OMNI_EFFECTS.filter((e) => e.id !== 'none')));
  });

  it('only asks questions pact answers on the spot', () => {
    for (const q of [...ASKS.board, ...ASKS.tries, ASKS.hint]) expect(computeAnswer(q, { locale: 'en-US' }), q).not.toBeNull();
  });

  it('says truthfully what works without an account (hero, "Search and tools need no account", FAQ)', () => {
    expect([...GUEST_SECTIONS].sort()).toEqual([...WITHOUT_ACCOUNT].sort());
  });

  it('names the browser versions the builds ask for', () => {
    expect(STORES.chrome.note).toContain(MIN_CHROME_VERSION);
    expect(STORES.edge.note).toContain(MIN_CHROME_VERSION);
    expect(STORES.firefox.note).toContain(GECKO_STRICT_MIN_VERSION.replace('.0', ''));
  });
});

describe('which button a visitor gets', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)';
  it('names their own browser', () => {
    expect(detect(`${mac} Chrome/150.0.0.0 Safari/537.36`, ['Chromium', 'Google Chrome'], false)).toMatchObject({
      store: 'chrome',
      name: 'Chrome',
      canInstall: true,
    });
    expect(detect(`${mac} Chrome/150.0.0.0 Safari/537.36`, ['Chromium', 'Brave'], false)).toMatchObject({ store: 'chrome', name: 'Brave', canInstall: true });
    expect(detect(`${mac} Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0`, ['Chromium', 'Microsoft Edge'], false)).toMatchObject({
      store: 'edge',
      canInstall: true,
    });
    expect(detect('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0', [], false)).toMatchObject({
      store: 'firefox',
      canInstall: true,
    });
  });
  it('sends Safari to the list of stores, and phones and tablets to a computer', () => {
    const safari = `${mac.replace('537.36', '605.1.15').replace('537.36', '605.1.15')} Version/19.0 Safari/605.1.15`;
    expect(detect(safari, [], false)).toMatchObject({ canInstall: false, phone: false });
    expect(detect(safari, [], true)).toMatchObject({ canInstall: false, phone: true }); // an iPad says it is a Mac
    expect(
      detect('Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36', ['Chromium'], false),
    ).toMatchObject({
      canInstall: false,
      phone: true,
    });
  });
});
