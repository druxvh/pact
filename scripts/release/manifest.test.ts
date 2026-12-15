// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CHROMIUM_PERMISSIONS,
  DATA_COLLECTION,
  FIREFOX_PERMISSIONS,
  GECKO_ANDROID_STRICT_MIN_VERSION,
  GECKO_ID_PLACEHOLDER,
  GECKO_STRICT_MIN_VERSION,
  geckoSettings,
  homepageUrl,
  isPlaceholderGeckoId,
  permissionsFor,
  placeholderWarning,
} from './manifest';

describe('permissionsFor', () => {
  it('Chromium keeps the full audited list', () => {
    expect(permissionsFor('chrome')).toEqual([...CHROMIUM_PERMISSIONS]);
    expect(permissionsFor('edge')).toEqual([...CHROMIUM_PERMISSIONS]);
  });

  it('Firefox drops what it does not have: favicon, offscreen, scripting', () => {
    const ff = permissionsFor('firefox');
    expect(ff).toEqual([...FIREFOX_PERMISSIONS]);
    for (const p of ['favicon', 'offscreen', 'scripting']) expect(ff).not.toContain(p);
    for (const p of ['storage', 'topSites', 'search', 'alarms', 'notifications', 'identity']) expect(ff).toContain(p);
  });
});

describe('geckoSettings', () => {
  it('uses the placeholder (valid for web-ext lint, obviously unfinished) until WXT_GECKO_ID is set', () => {
    expect(geckoSettings(undefined).gecko.id).toBe(GECKO_ID_PLACEHOLDER);
    expect(geckoSettings('  ').gecko.id).toBe(GECKO_ID_PLACEHOLDER);
    expect(GECKO_ID_PLACEHOLDER).toMatch(/^[a-zA-Z0-9-._]*@[a-zA-Z0-9-._]+$/); // AMO's email-like id grammar
    expect(GECKO_ID_PLACEHOLDER.length).toBeLessThanOrEqual(80);
  });

  it('takes the real id from the environment', () => {
    expect(geckoSettings(' pact@pact-newtab.dev ').gecko.id).toBe('pact@pact-newtab.dev');
    expect(isPlaceholderGeckoId('pact@pact-newtab.dev')).toBe(false);
    // a throwaway id from a test build must not reach the store either (it is permanent once listed)
    for (const id of ['pact-test@example.com', 'x@EXAMPLE.org', 'x@example.net']) expect(isPlaceholderGeckoId(id), id).toBe(true);
  });

  it('recognises every placeholder shape, and a missing id', () => {
    expect(isPlaceholderGeckoId(GECKO_ID_PLACEHOLDER)).toBe(true);
    expect(isPlaceholderGeckoId('anything@thing.invalid')).toBe(true);
    expect(isPlaceholderGeckoId(undefined)).toBe(true);
    expect(isPlaceholderGeckoId('')).toBe(true);
  });

  it('declares nothing required and every outgoing kind of data optional, at the Firefox versions that have the consent system', () => {
    const s = geckoSettings('pact@pact-newtab.dev');
    expect(s.gecko.data_collection_permissions.required).toEqual(['none']);
    expect(s.gecko.data_collection_permissions.optional).toEqual([...DATA_COLLECTION.optional]);
    expect(s.gecko.data_collection_permissions.optional).toContain('technicalAndInteraction');
    expect(s.gecko.strict_min_version).toBe(GECKO_STRICT_MIN_VERSION);
    expect(Number.parseFloat(GECKO_STRICT_MIN_VERSION)).toBeGreaterThanOrEqual(140);
    expect(Number.parseFloat(GECKO_ANDROID_STRICT_MIN_VERSION)).toBeGreaterThanOrEqual(142);
  });

  it('never lists "none" next to a real category', () => {
    expect(DATA_COLLECTION.optional).not.toContain('none' as never);
  });
});

describe('homepageUrl', () => {
  it('is absent unless the owner sets an https URL — never invented', () => {
    expect(homepageUrl(undefined)).toBeUndefined();
    expect(homepageUrl('')).toBeUndefined();
    expect(homepageUrl('not a url')).toBeUndefined();
    expect(homepageUrl('http://example.com')).toBeUndefined();
    expect(homepageUrl('https://example.com/pact')).toBe('https://example.com/pact');
  });
});

describe('placeholderWarning', () => {
  it('is loud and says what to do', () => {
    const w = placeholderWarning();
    expect(w).toContain('PLACEHOLDER');
    expect(w).toContain('WXT_GECKO_ID');
  });
});
