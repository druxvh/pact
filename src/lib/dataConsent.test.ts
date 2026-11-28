import { describe, expect, it, vi } from 'vitest';
import { CONSENT, hasDataConsent, requestDataConsent, watchDataConsent, withConsent } from './dataConsent';

function api(overrides: Partial<Record<'contains' | 'request', (p: { data_collection: string[] }) => Promise<boolean>>> = {}) {
  const listeners = { added: new Set<() => void>(), removed: new Set<() => void>() };
  return {
    listeners,
    contains: vi.fn(overrides.contains ?? (async () => true)),
    request: vi.fn(overrides.request ?? (async () => true)),
    onAdded: { addListener: (cb: () => void) => listeners.added.add(cb), removeListener: (cb: () => void) => listeners.added.delete(cb) },
    onRemoved: { addListener: (cb: () => void) => listeners.removed.add(cb), removeListener: (cb: () => void) => listeners.removed.delete(cb) },
  };
}

describe('categories', () => {
  it('only name categories that exist in Mozilla’s schema, and technicalAndInteraction only for usage', () => {
    const known = new Set([
      'personallyIdentifyingInfo',
      'authenticationInfo',
      'personalCommunications',
      'browsingActivity',
      'websiteContent',
      'websiteActivity',
      'technicalAndInteraction',
      'locationInfo',
      'healthInfo',
      'financialAndPaymentInfo',
      'searchTerms',
      'bookmarksInfo',
    ]);
    for (const list of Object.values(CONSENT)) for (const c of list) expect(known.has(c)).toBe(true);
    expect(CONSENT.usage).toEqual(['technicalAndInteraction']);
  });
});

describe('outside Firefox (no consent system)', () => {
  it('everything is granted and nothing is ever asked', async () => {
    const p = api({ contains: async () => false, request: async () => false });
    expect(await hasDataConsent(CONSENT.account, { active: false, permissions: p })).toBe(true);
    expect(await requestDataConsent(CONSENT.account, { active: false, permissions: p })).toBe(true);
    expect(p.contains).not.toHaveBeenCalled();
    expect(p.request).not.toHaveBeenCalled();
  });

  it('withConsent leaves the request untouched', () => {
    expect(withConsent({ origins: ['https://a/*'] }, CONSENT.nowPlaying, false)).toEqual({ origins: ['https://a/*'] });
  });
});

describe('Firefox', () => {
  it('hasDataConsent answers from permissions.contains with the category list', async () => {
    const p = api({ contains: async () => false });
    expect(await hasDataConsent(CONSENT.party, { active: true, permissions: p })).toBe(false);
    expect(p.contains).toHaveBeenCalledWith({ data_collection: [...CONSENT.party] });
  });

  it('requestDataConsent resolves what the browser answered (declined = false)', async () => {
    expect(await requestDataConsent(CONSENT.account, { active: true, permissions: api({ request: async () => false }) })).toBe(false);
    expect(await requestDataConsent(CONSENT.account, { active: true, permissions: api({ request: async () => true }) })).toBe(true);
  });

  it('a request that throws (no user action) is still true when it was granted already, false otherwise', async () => {
    const boom = async () => {
      throw new Error('permissions.request may only be called from a user input handler');
    };
    expect(await requestDataConsent(CONSENT.account, { active: true, permissions: api({ request: boom, contains: async () => true }) })).toBe(true);
    expect(await requestDataConsent(CONSENT.account, { active: true, permissions: api({ request: boom, contains: async () => false }) })).toBe(false);
  });

  it('a browser that does not know the property cannot be asked: granted', async () => {
    const unknown = async () => {
      throw new Error('Invalid permissions: data_collection is not a valid key');
    };
    expect(await hasDataConsent(CONSENT.account, { active: true, permissions: api({ contains: unknown }) })).toBe(true);
    expect(await requestDataConsent(CONSENT.account, { active: true, permissions: api({ request: unknown, contains: unknown }) })).toBe(true);
  });

  it('withConsent adds the categories to one request, so a single prompt covers hosts and data', () => {
    expect(withConsent({ origins: ['https://a/*'] }, CONSENT.nowPlaying, true)).toEqual({ origins: ['https://a/*'], data_collection: ['websiteContent'] });
  });

  it('no permissions API at all (a plain page): granted', async () => {
    expect(await hasDataConsent(CONSENT.usage, { active: true, permissions: undefined })).toBe(true);
  });
});

describe('watchDataConsent', () => {
  it('reports now and on every change in about:addons, and stops when unsubscribed', async () => {
    let granted = true;
    const p = api({ contains: async () => granted });
    const seen: boolean[] = [];
    const stop = watchDataConsent(CONSENT.usage, (g) => seen.push(g), { active: true, permissions: p });
    await vi.waitFor(() => expect(seen).toEqual([true]));
    granted = false;
    for (const cb of p.listeners.removed) cb();
    await vi.waitFor(() => expect(seen).toEqual([true, false]));
    stop();
    expect(p.listeners.added.size + p.listeners.removed.size).toBe(0);
  });

  it('answers true at once where there is no consent system', () => {
    const cb = vi.fn();
    watchDataConsent(CONSENT.usage, cb, { active: false });
    expect(cb).toHaveBeenCalledWith(true);
  });
});
