import { describe, expect, it } from 'vitest';
import { capabilitiesFor } from './browserSupport';

describe('capabilitiesFor', () => {
  it('Chromium MV3: offscreen host, favicon endpoint, scripting API, no Firefox consent', () => {
    expect(capabilitiesFor({ FIREFOX: false, MANIFEST_VERSION: 3 })).toEqual({
      isFirefox: false,
      hasOffscreen: true,
      hasFaviconApi: true,
      hasScriptingApi: true,
      hostsInBackgroundPage: false,
      needsDataConsent: false,
    });
  });

  it('Firefox MV2: host in the background page, no offscreen / favicon / scripting, consent system on', () => {
    expect(capabilitiesFor({ FIREFOX: true, MANIFEST_VERSION: 2 })).toEqual({
      isFirefox: true,
      hasOffscreen: false,
      hasFaviconApi: false,
      hasScriptingApi: false,
      hostsInBackgroundPage: true,
      needsDataConsent: true,
    });
  });

  it('Firefox MV3 (not shipped, but must not pick the Chromium paths): still background page, no offscreen', () => {
    const c = capabilitiesFor({ FIREFOX: true, MANIFEST_VERSION: 3 });
    expect(c.hasOffscreen).toBe(false);
    expect(c.hasScriptingApi).toBe(false);
    expect(c.hostsInBackgroundPage).toBe(true);
  });

  it('unknown flags (a unit test, a plain web page) behave like Chromium MV3', () => {
    expect(capabilitiesFor({}).hasOffscreen).toBe(true);
    expect(capabilitiesFor({}).needsDataConsent).toBe(false);
  });
});
