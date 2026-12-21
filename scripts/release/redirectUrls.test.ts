// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GECKO_ID_PLACEHOLDER, PINNED_EXTENSION_KEY } from './manifest';
import {
  allowListEntry,
  chromiumExtensionId,
  chromiumRedirectUrl,
  FIREFOX_REDIRECT_DOMAIN,
  firefoxRedirectUrl,
  formatRedirectUrls,
  redirectUrlLines,
} from './redirectUrls';

describe('Chromium extension id from the pinned key', () => {
  it('is the id the docs and Supabase were given', () => {
    expect(chromiumExtensionId(PINNED_EXTENSION_KEY)).toBe('kkjbfallganmejcadkcdhppaokcnkefp');
    expect(chromiumRedirectUrl('kkjbfallganmejcadkcdhppaokcnkefp')).toBe('https://kkjbfallganmejcadkcdhppaokcnkefp.chromiumapp.org/');
  });

  it('is 32 letters a-p, and different keys give different ids', () => {
    const id = chromiumExtensionId(PINNED_EXTENSION_KEY);
    expect(id).toMatch(/^[a-p]{32}$/);
    expect(chromiumExtensionId(PINNED_EXTENSION_KEY.replace(/A/g, 'B'))).not.toBe(id);
    expect(chromiumExtensionId(` ${PINNED_EXTENSION_KEY}\n`)).toBe(id); // whitespace in a pasted key does not matter
  });
});

describe('Firefox redirect URL', () => {
  it('is the lowercase SHA-1 hex of the add-on id under extensions.allizom.org', () => {
    // `printf 'pact@pact-newtab.dev' | shasum -a 1`
    expect(firefoxRedirectUrl('pact@pact-newtab.dev')).toBe(`https://7754d69aee028bff6d275b4420db6996e5d1eb03.${FIREFOX_REDIRECT_DOMAIN}/`);
    expect(firefoxRedirectUrl('a@b.c')).toMatch(/^https:\/\/[0-9a-f]{40}\.extensions\.allizom\.org\/$/);
    expect(firefoxRedirectUrl('a@b.c')).not.toBe(firefoxRedirectUrl('a@b.d'));
  });
});

describe('the list the release check prints', () => {
  it('always has the manual-beta Chrome URL, and says the store ids are not derivable', () => {
    const lines = redirectUrlLines();
    expect(lines[0]?.url).toBe('https://kkjbfallganmejcadkcdhppaokcnkefp.chromiumapp.org/');
    expect(lines.filter((l) => l.url === null).map((l) => l.target)).toEqual(
      expect.arrayContaining(['Chrome Web Store build', 'Microsoft Edge Add-ons build', 'Firefox']),
    );
    // Edge is its own store with its own id — never claimed to equal Chrome's
    expect(lines.find((l) => l.target.startsWith('Microsoft Edge'))?.how).toMatch(/NOT necessarily the Chrome one/);
  });

  it('gives the Firefox URL once a real add-on id is set, and not for the placeholder or a throwaway id', () => {
    const firefox = (geckoId?: string) => redirectUrlLines({ geckoId }).find((l) => l.target.startsWith('Firefox'));
    expect(firefox('pact@pact-newtab.dev')?.url).toBe(firefoxRedirectUrl('pact@pact-newtab.dev'));
    expect(firefox(GECKO_ID_PLACEHOLDER)?.url).toBeNull();
    expect(firefox('pact-test@example.com')?.url).toBeNull();
    expect(firefox(undefined)?.url).toBeNull();
  });

  it('prints each URL as the Supabase allow-list entry (with the trailing *)', () => {
    expect(allowListEntry('https://x.chromiumapp.org/')).toBe('https://x.chromiumapp.org/*');
    const text = formatRedirectUrls(redirectUrlLines({ geckoId: 'pact@pact-newtab.dev' }));
    expect(text).toContain('add:  https://kkjbfallganmejcadkcdhppaokcnkefp.chromiumapp.org/*');
    expect(text).toContain('.extensions.allizom.org/*');
    expect(text).toContain('Authentication → URL Configuration');
  });
});
