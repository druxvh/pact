import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_CACHE_KEY } from '@/features/admin/store';
import { IMAGE_ASSET_ID, VIDEO_ASSET_IDS } from '@/lib/appearance/wallpaper';
import { putAssets } from '@/lib/assets';
import { resetPersistenceForTests } from '@/lib/persist';
import { OWNER_KEY } from '@/lib/supabase/owner';
import { ERASE_EXTRA_KEYS, STORAGE_KEYS } from '@/store/demoServer';
import { assetIds, installMemoryIdb, type MemoryIdb } from '@/test/memoryIdb';
import { wipeDevice } from './accountDeletionDeps';

let idb: MemoryIdb;
beforeEach(() => {
  idb = installMemoryIdb();
});
afterEach(() => {
  idb.uninstall();
  resetPersistenceForTests();
});

describe('wiping this device after the account is gone', () => {
  it('removes every stored slice, the device owner mark, the admin memory, and the wallpaper files', async () => {
    const keys = [...STORAGE_KEYS, ...ERASE_EXTRA_KEYS, 'pact-sync-notes', 'pact-activity-seen', 'pact-community-last', OWNER_KEY, ADMIN_CACHE_KEY];
    for (const k of keys) localStorage.setItem(k, '{"state":{},"version":0}');
    localStorage.setItem('pact-auth', 'session (removed by signing out, not by the wipe)');
    await putAssets([IMAGE_ASSET_ID, ...VIDEO_ASSET_IDS].map((id) => [id, new Blob([id])] as const));

    await wipeDevice();

    expect(keys.filter((k) => localStorage.getItem(k) !== null)).toEqual([]);
    expect(assetIds(idb)).toEqual([]);
  });

  it('keeps a choice to be left out of the anonymous counts', async () => {
    localStorage.setItem('pact-settings', JSON.stringify({ state: { analytics: false }, version: 1 }));
    const { useSettingsStore } = await import('@/store/useSettingsStore');
    useSettingsStore.setState({ analytics: false });
    await wipeDevice();
    expect(JSON.parse(localStorage.getItem('pact-settings') ?? 'null')).toEqual({ state: { analytics: false }, version: 1 });
  });
});
