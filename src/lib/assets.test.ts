import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assetIds, installMemoryIdb, type MemoryIdb } from '@/test/memoryIdb';
import { clearAssets, deleteAsset, deleteAssets, getAsset, hasAsset, isQuotaError, putAsset, putAssets } from './assets';

const blob = (text: string, type = 'application/octet-stream') => new Blob([text], { type });
const quota = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');

let idb: MemoryIdb;
beforeEach(() => {
  idb = installMemoryIdb();
});
afterEach(() => idb.uninstall());

describe('the asset store', () => {
  it('stores, reads, checks for and deletes a blob', async () => {
    expect(await hasAsset('a')).toBe(false);
    expect(await getAsset('a')).toBeUndefined();
    await putAsset('a', blob('hello'));
    expect(await hasAsset('a')).toBe(true);
    expect(await (await getAsset('a'))?.text()).toBe('hello');
    await deleteAsset('a');
    expect(await hasAsset('a')).toBe(false);
  });

  it('putAssets stores several at once, and deleteAssets removes them together', async () => {
    await putAsset('keep', blob('k'));
    await putAssets([
      ['wallpaper-video', blob('video')],
      ['wallpaper-video-poster', blob('poster')],
    ]);
    expect(assetIds(idb)).toEqual(['keep', 'wallpaper-video', 'wallpaper-video-poster']);
    await deleteAssets(['wallpaper-video', 'wallpaper-video-poster']);
    expect(assetIds(idb)).toEqual(['keep']);
  });

  it('clearAssets empties the store', async () => {
    await putAssets([
      ['a', blob('1')],
      ['b', blob('2')],
    ]);
    await clearAssets();
    expect(assetIds(idb)).toEqual([]);
  });
});

describe('a full disk', () => {
  it('is reported when the transaction commits, not when the put succeeded: nothing is claimed saved, nothing is half saved', async () => {
    await putAsset('old', blob('old'));
    idb.failNextCommit(quota());
    const err = await putAssets([
      ['wallpaper-video', blob('a very big video')],
      ['wallpaper-video-poster', blob('poster')],
    ]).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isQuotaError(err)).toBe(true);
    expect(assetIds(idb)).toEqual(['old']); // neither the video nor its poster
  });

  it('a single putAsset reports it too', async () => {
    idb.failNextCommit(quota());
    await expect(putAsset('wallpaper-image', blob('x'))).rejects.toSatisfy(isQuotaError);
    expect(assetIds(idb)).toEqual([]);
  });

  it('recognises the quota error under its different names, and nothing else', () => {
    expect(isQuotaError(new DOMException('x', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaError({ code: 22 })).toBe(true);
    expect(isQuotaError(new DOMException('x', 'AbortError'))).toBe(false);
    expect(isQuotaError(new Error('boom'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
    expect(isQuotaError('QuotaExceededError')).toBe(false);
  });
});
