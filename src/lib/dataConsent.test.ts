import { describe, expect, it, vi } from 'vitest';
import {
  CONSENT,
  CONSENT_DECLINED_MESSAGE,
  consentGatedFetch,
  hasDataConsent,
  isPersonalRequest,
  requestDataConsent,
  watchDataConsent,
  withConsent,
} from './dataConsent';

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

describe('consentGatedFetch — consent is re-asked when something is SENT, not only when it was first requested', () => {
  const ok = () => new Response('{"ok":true}', { status: 200 });
  const signedIn = { headers: { apikey: 'sb_publishable_x', authorization: 'Bearer user.jwt.token' } };
  const guest = { headers: { apikey: 'sb_publishable_x', authorization: 'Bearer sb_publishable_x' } };

  it('outside Firefox it is the very same function: no wrapper, no question, no cost', () => {
    const base = vi.fn(async () => ok());
    expect(consentGatedFetch(base, CONSENT.account, { active: false })).toBe(base);
  });

  it('lets a request through while the categories are granted, and asks the browser with the account categories', async () => {
    const p = api({ contains: async () => true });
    const base = vi.fn(async () => ok());
    const f = consentGatedFetch(base, CONSENT.account, { active: true, permissions: p });
    expect((await f('https://p.supabase.co/rest/v1/notes', signedIn)).status).toBe(200);
    expect(base).toHaveBeenCalledTimes(1);
    expect(p.contains).toHaveBeenCalledWith({ data_collection: [...CONSENT.account] });
  });

  it('withdrawn later in about:addons: the NEXT request is answered (403, with the reason) and nothing is sent', async () => {
    let granted = true;
    let t = 0;
    const base = vi.fn(async () => ok());
    const f = consentGatedFetch(base, CONSENT.account, { active: true, permissions: api({ contains: async () => granted }), now: () => t });
    expect((await f('https://p.supabase.co/rest/v1/notes', signedIn)).status).toBe(200);
    granted = false;
    t += 2000; // the shared answer is 1.5 s old: asked again
    const refused = await f('https://p.supabase.co/rest/v1/notes', { ...signedIn, method: 'POST', body: '{"title":"x"}' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ message: CONSENT_DECLINED_MESSAGE, code: 'consent_withdrawn' });
    expect(base).toHaveBeenCalledTimes(1); // the second request never reached the network
  });

  it('a burst shares one question', async () => {
    const p = api({ contains: async () => true });
    const f = consentGatedFetch(
      vi.fn(async () => ok()),
      CONSENT.account,
      { active: true, permissions: p, now: () => 0 },
    );
    await Promise.all([1, 2, 3, 4, 5].map(() => f('https://p.supabase.co/rest/v1/notes', signedIn)));
    expect(p.contains).toHaveBeenCalledTimes(1);
  });

  it('a guest’s plain requests (the public feature switches, only the publishable key) and ending a session are never held back', async () => {
    const base = vi.fn(async () => ok());
    const f = consentGatedFetch(base, CONSENT.account, { active: true, permissions: api({ contains: async () => false }) });
    expect((await f('https://p.supabase.co/rest/v1/rpc/feature_flags', { ...guest, method: 'POST' })).status).toBe(200);
    expect((await f('https://p.supabase.co/auth/v1/logout', { ...signedIn, method: 'POST' })).status).toBe(200);
    expect((await f('https://p.supabase.co/auth/v1/health')).status).toBe(200);
    expect(base).toHaveBeenCalledTimes(3);
  });

  it('every other Auth call (sign-in, token refresh, the user) and every call made with a user’s token is held back while withdrawn', async () => {
    const f = consentGatedFetch(
      vi.fn(async () => ok()),
      CONSENT.account,
      { active: true, permissions: api({ contains: async () => false }) },
    );
    for (const url of [
      'https://p.supabase.co/auth/v1/token?grant_type=refresh_token',
      'https://p.supabase.co/auth/v1/user',
      'https://p.supabase.co/auth/v1/otp',
    ]) {
      expect((await f(url, guest)).status, url).toBe(403);
    }
    for (const url of [
      'https://p.supabase.co/rest/v1/messages',
      'https://p.supabase.co/storage/v1/object/avatars/a.webp',
      'https://p.supabase.co/functions/v1/feeds',
    ]) {
      expect((await f(url, signedIn)).status, url).toBe(403);
    }
  });

  it('isPersonalRequest reads a Request object and a Headers instance as well as a plain object', () => {
    expect(isPersonalRequest(new Request('https://p.supabase.co/rest/v1/x', { headers: { authorization: 'Bearer u', apikey: 'k' } }))).toBe(true);
    expect(isPersonalRequest(new Request('https://p.supabase.co/rest/v1/x', { headers: { authorization: 'Bearer k', apikey: 'k' } }))).toBe(false);
    expect(isPersonalRequest('https://p.supabase.co/rest/v1/x', { headers: new Headers({ authorization: 'Bearer u', apikey: 'k' }) })).toBe(true);
    expect(isPersonalRequest('https://p.supabase.co/rest/v1/x')).toBe(false);
    expect(isPersonalRequest(new URL('https://p.supabase.co/auth/v1/user'))).toBe(true);
  });
});
