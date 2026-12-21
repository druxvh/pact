// @vitest-environment node

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHROMIUM_PERMISSIONS,
  DATA_COLLECTION,
  DESCRIPTION,
  FIREFOX_PERMISSIONS,
  GECKO_ANDROID_STRICT_MIN_VERSION,
  GECKO_ID_PLACEHOLDER,
  GECKO_STRICT_MIN_VERSION,
  geckoSettings,
  homepageUrl,
  isPlaceholderGeckoId,
  MIN_CHROME_VERSION,
  permissionsFor,
  placeholderWarning,
} from './manifest';

const ROOT = resolve(import.meta.dirname, '../..');
const read = (path: string): string => readFileSync(resolve(ROOT, path), 'utf8');

describe('minimum Chrome version', () => {
  it('is at least 120: the bundled pdf.js (legacy build) calls Promise.withResolvers, which Chrome added in 119', () => {
    expect(Number(MIN_CHROME_VERSION)).toBeGreaterThanOrEqual(120);
    const pdf = resolve(ROOT, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs');
    // (no node_modules in some environments: the number above is still held)
    if (existsSync(pdf)) expect(readFileSync(pdf, 'utf8')).toMatch(/Promise\.withResolvers\(\)/);
  });

  it('every place that quotes the minimum agrees with it', () => {
    expect(read('README.md')).toContain(`Chrome ${MIN_CHROME_VERSION}+`);
    expect(read('BUILD.md')).toContain(`\`minimum_chrome_version\` ${MIN_CHROME_VERSION}`);
    expect(read('wxt.config.ts')).toContain('minimum_chrome_version: MIN_CHROME_VERSION');
    expect(read('src/lib/browserSupport.ts')).not.toMatch(/\b11[0-9]\b/); // the capability table holds no version number of its own
  });
});

describe('the manifest description', () => {
  it('fits the Chrome Web Store limit and does not mention chat or overclaim', () => {
    expect(DESCRIPTION.length).toBeGreaterThan(60);
    expect(DESCRIPTION.length).toBeLessThanOrEqual(132);
    expect(DESCRIPTION).not.toMatch(/\bchat\b|friends online|best|#1|fastest|end-to-end/i);
    expect(DESCRIPTION).toMatch(/communities/i);
    expect(DESCRIPTION).toMatch(/optional/i);
  });

  it('is the very sentence docs/STORE_LISTING.md pastes as the summary', () => {
    const listing = read('docs/STORE_LISTING.md');
    const summary = /Summary[^\n]*\n\n```\n([^\n]+)\n```/.exec(listing)?.[1];
    expect(summary).toBe(DESCRIPTION);
  });

  it('wxt.config.ts uses the constant, not a copy of the text', () => {
    const config = read('wxt.config.ts');
    expect(config).toContain('description: DESCRIPTION');
    expect(config).not.toMatch(/description:\s*'A (fun|new) tab/);
  });
});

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
