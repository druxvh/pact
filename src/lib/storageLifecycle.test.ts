/**
 * Every key pact writes to localStorage, and what happens to it:
 *   backup   — is it in a backup file? ('area') or deliberately left out ('no', with a reason in NOT_BACKED_UP)
 *   switch   — another account signs in on this device: 'wiped' (per-person data) or 'kept' (a preference of the browser)
 *   erase    — Settings → Your data → "Erase everything": 'wiped', or 'kept' with the reason below
 *
 * A key that appears in the source but not in this table fails the first test, so a new store can't silently skip the
 * account-switch wipe, the erase button or the backup decision. The other tests run the real wipe functions against the table.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMAGE_ASSET_ID, VIDEO_ASSET_IDS } from '@/lib/appearance/wallpaper';
import { putAssets } from '@/lib/assets';
import { AREA_KEYS, NOT_BACKED_UP } from '@/lib/backup/areas';
import { OWNER_KEY, wipePersonalData } from '@/lib/supabase/owner';
import { resetAllData, STORAGE_KEYS } from '@/store/demoServer';
import { assetIds, installMemoryIdb, type MemoryIdb } from '@/test/memoryIdb';

type Fate = { backup: 'area' | 'no'; switch: 'wiped' | 'kept'; erase: 'wiped' | 'kept' | 'analytics'; why?: string };

const LIFECYCLE: Record<string, Fate> = {
  // per-person data
  'pact-user': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-notes': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-kanban': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-timer': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-chat': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-home-layout': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-home-canvas': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-widget-data': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-widget-keys': { backup: 'no', switch: 'wiped', erase: 'wiped', why: 'API keys: secrets' },
  'pact-widget-cache': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  'pact-main-focus': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-capture': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-commands': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-discover': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-notifications': { backup: 'area', switch: 'wiped', erase: 'wiped' },
  'pact-party': { backup: 'area', switch: 'wiped', erase: 'wiped', why: 'recent rooms: room codes are bearer passwords' },
  'pact-nowplaying': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  'pact-activity-seen': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  'pact-sync-notes': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  'pact-discover-cache': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  'pact-camera': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  'pact-community-last': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  'pact-community-prefs': { backup: 'no', switch: 'wiped', erase: 'wiped' },
  // preferences of the browser (survive an account switch)
  'pact-home': { backup: 'area', switch: 'kept', erase: 'wiped' },
  'pact-settings': { backup: 'area', switch: 'kept', erase: 'wiped' },
  'pact-appearance': { backup: 'area', switch: 'kept', erase: 'wiped' },
  'pact-theme': { backup: 'area', switch: 'kept', erase: 'wiped' },
  'pact-tour': { backup: 'area', switch: 'kept', erase: 'wiped' },
  'pact-omnibox': { backup: 'area', switch: 'kept', erase: 'wiped', why: 'ranking keys are ids; nothing readable' },
  'pact-appearance-boot': { backup: 'no', switch: 'kept', erase: 'wiped' },
  'pact-chat-tab': { backup: 'no', switch: 'kept', erase: 'wiped' },
  'pact-party-client': { backup: 'no', switch: 'kept', erase: 'wiped', why: 'this browser’s presence id' },
  // not touched by these two on purpose
  'pact-auth': { backup: 'no', switch: 'kept', erase: 'kept', why: 'the sign-in session: sign-out removes it; erasing data does not sign you out' },
  'pact-local-owner': { backup: 'no', switch: 'kept', erase: 'kept', why: 'who owns this device’s data; rewritten by the switch itself' },
  'pact-device-wiped': {
    backup: 'no',
    switch: 'kept',
    erase: 'kept',
    why: 'a signal to other tabs, set and removed in the same moment: it never holds anything',
  },
  'pact-admin': { backup: 'no', switch: 'kept', erase: 'kept', why: 'keyed by account id, expires daily, reset on sign-out' },
  'pact-party-identity': {
    backup: 'no',
    switch: 'kept',
    erase: 'kept',
    why: 'mirror of the signed-in account, republished on every load and checked against the session',
  },
  'pact-party-host': { backup: 'no', switch: 'kept', erase: 'kept', why: 'live room state of the VibeParty host page' },
  'pact-flags': {
    backup: 'no',
    switch: 'kept',
    erase: 'kept',
    why: 'the owner’s remote feature switches: server configuration, not personal data. Kept by an erase on purpose — wiping it would switch a paused feature back on until the next read',
  },
  'pact-api-missing': { backup: 'no', switch: 'kept', erase: 'kept', why: 'a ~1 minute memory of what the server lacks; says nothing about the person' },
  // anonymous usage counts: reset by resetAnalyticsAfterErase (tested in lib/analytics)
  'pact-analytics-id': { backup: 'no', switch: 'kept', erase: 'analytics', why: 'per install, carries no account' },
  'pact-analytics-session': { backup: 'no', switch: 'kept', erase: 'analytics' },
  'pact-analytics-queue': { backup: 'no', switch: 'kept', erase: 'analytics' },
  'pact-analytics-ext': { backup: 'no', switch: 'kept', erase: 'analytics' },
  'pact-analytics-notice': { backup: 'no', switch: 'kept', erase: 'analytics', why: 'whether THIS browser has been shown the first-run usage notice' },
};

/** `pact-…` strings in the source that are not localStorage keys: IndexedDB names, locks, DOM ids, notification prefixes. */
const NOT_A_STORAGE_KEY = new Set([
  'pact-watch-together',
  'pact-vibeparty-root',
  'pact-timer-complete',
  'pact-timer-',
  'pact-notes-sync',
  'pact-backups',
  'pact-auto-snapshot',
  'pact-assets',
  'pact-sounds', // a BroadcastChannel
  'pact-logo-gloss',
  'pact-logo-bg',
  'pact-account-deleted', // a one-shot note in sessionStorage (not localStorage): read and removed by the page that follows an account deletion
]);
// Names that are both a localStorage key and something else (an IndexedDB database, a <style> id…) are listed in LIFECYCLE already.

/** The keys of `chrome.storage` (extension storage, not localStorage), and where each is cleaned up. */
const EXTENSION_STORAGE: Record<string, string> = {
  'vibeparty:identity': 'removed on sign-out (publishIdentity(null))',
  'vibeparty:name': 'legacy: removed whenever the identity is published',
  'vibeparty:handoff': 'a room code; removed once used, ignored after two minutes',
  'vibeparty:prefs': 'panel preferences (device)',
  'vibeparty:host-wanted': 'storage.session: dies with the browser session',
  'flags:cache':
    'the owner’s feature switches: a copy of the new tab’s pact-flags for the YouTube content script, rewritten whenever the answer changes; a week-old copy is ignored',
  'nowplaying:config': 'rewritten from the page on every load (share forced off when signed out)',
  'nowplaying:current': 'storage.session: dies with the browser session',
  'nowplaying:state': 'storage.session: dies with the browser session',
};

const seedAll = () => {
  for (const key of Object.keys(LIFECYCLE)) localStorage.setItem(key, '{"state":{},"version":0}');
};
const remaining = () => Object.keys(LIFECYCLE).filter((k) => localStorage.getItem(k) !== null);

describe('every persisted key has a decided lifecycle', () => {
  it('no key in the source is missing from the table (or from the backup decision)', () => {
    const files = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const found = new Set<string>();
    for (const [path, text] of Object.entries(files)) {
      if (/\.test\.|\/src\/dev\//.test(path)) continue;
      for (const m of text.matchAll(/['"`](pact-[a-z0-9-]+)['"`]/g)) found.add(m[1] as string);
    }
    const unknown = [...found].filter((k) => !(k in LIFECYCLE) && !NOT_A_STORAGE_KEY.has(k));
    expect(unknown, 'add each new key to LIFECYCLE (and PERSONAL_KEYS / ERASE_EXTRA_KEYS / NOT_BACKED_UP as it needs)').toEqual([]);
    const stale = Object.keys(LIFECYCLE).filter((k) => !found.has(k));
    expect(stale, 'a key in the table that nothing writes any more').toEqual([]);
  });

  it('every chrome.storage key in the source is accounted for', () => {
    const files = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const found = new Set<string>();
    for (const [path, text] of Object.entries(files)) {
      if (/\.test\.|\/src\/dev\//.test(path)) continue;
      for (const m of text.matchAll(/(?:_KEY|KEY)\s*=\s*'((?:vibeparty|nowplaying):[a-z-]+)'/g)) found.add(m[1] as string);
    }
    expect([...found].filter((k) => !(k in EXTENSION_STORAGE))).toEqual([]);
  });

  it('the table agrees with the backup list', () => {
    for (const [key, fate] of Object.entries(LIFECYCLE)) {
      if (fate.backup === 'area') expect(AREA_KEYS, key).toContain(key);
      else expect(NOT_BACKED_UP, key).toHaveProperty([key]);
    }
    for (const key of AREA_KEYS) expect(LIFECYCLE[key]?.backup, key).toBe('area');
    for (const key of STORAGE_KEYS) expect(LIFECYCLE[key], key).toBeDefined();
  });
});

describe('what an account switch removes', () => {
  beforeEach(seedAll);

  it('wipes exactly the per-person keys and keeps the browser’s preferences', async () => {
    localStorage.setItem(OWNER_KEY, 'someone');
    await wipePersonalData();
    const kept = remaining();
    const expectKept = Object.entries(LIFECYCLE)
      .filter(([, f]) => f.switch === 'kept')
      .map(([k]) => k);
    expect(kept.sort()).toEqual(expectKept.sort());
  });
});

describe('what "Erase everything" removes', () => {
  beforeEach(seedAll);

  it('removes every key of this device except the sign-in, the owner mark and what the analytics reset owns', async () => {
    await resetAllData();
    const kept = remaining().sort();
    const expectKept = Object.entries(LIFECYCLE)
      .filter(([, f]) => f.erase !== 'wiped')
      .map(([k]) => k)
      .sort();
    expect(kept).toEqual(expectKept);
  });
});

/**
 * The wallpaper picture and the wallpaper video are not localStorage: they live in the `pact-assets` IndexedDB (a video can be 40 MB). They follow
 * the appearance settings they belong to: kept when another account signs in (a device preference), gone with "Erase everything".
 * Neither is in a backup (the picture is, shrunk; the video never is: see lib/backup/videoWallpaper.test.ts).
 */
describe('the wallpaper files in IndexedDB', () => {
  let idb: MemoryIdb;
  const everything = [IMAGE_ASSET_ID, ...VIDEO_ASSET_IDS].sort();

  beforeEach(async () => {
    idb = installMemoryIdb();
    seedAll();
    await putAssets(everything.map((id) => [id, new Blob([id])] as const));
  });
  afterEach(() => idb.uninstall());

  it('an account switch keeps the picture and the video, like the colour and the dim', async () => {
    localStorage.setItem(OWNER_KEY, 'someone');
    await wipePersonalData();
    expect(assetIds(idb)).toEqual(everything);
  });

  it('"Erase everything" removes the picture, the video, its poster and its description', async () => {
    expect(assetIds(idb)).toEqual(everything);
    await resetAllData();
    expect(assetIds(idb)).toEqual([]);
  });
});
