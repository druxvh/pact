/** A video wallpaper never goes into a backup: it can be 40 MB, it is a device preference, and it is never uploaded. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VIDEO_ASSET_ID, VIDEO_META_ASSET_ID, VIDEO_POSTER_ASSET_ID } from '@/lib/appearance/wallpaper';
import { putAssets } from '@/lib/assets';
import { installMemoryIdb, type MemoryIdb } from '@/test/memoryIdb';
import { collectBundle, contentBytes, localVideoWallpaper, usesImageWallpaper, usesVideoWallpaper } from './collect';
import { serializeBundle } from './format';
import { exportNote } from './index';

const env = (state: unknown, version: number) => JSON.stringify({ state, version });
const appearance = (wallpaper: unknown) => localStorage.setItem('pact-appearance', env({ wallpaper, dim: { light: 40, dark: 40 }, blur: 0 }, 4));
const VIDEO = { kind: 'video', name: 'beach.mp4', v: 3, luminance: 0.4 };

let idb: MemoryIdb;
beforeEach(() => {
  localStorage.clear();
  idb = installMemoryIdb();
});
afterEach(() => idb.uninstall());

describe('exporting with a video wallpaper', () => {
  it('leaves the video out of the file entirely: the bundle has no media, and the text is a few KB, not the size of the video', async () => {
    appearance(VIDEO);
    // 6 MB of a repeating byte pattern whose base64 is easy to recognise: if any of it reached the file, the needle would be in it
    const video = new Blob([new Uint8Array(6 * 1024 * 1024).fill(0xab)], { type: 'video/mp4' });
    await putAssets([
      [VIDEO_ASSET_ID, video],
      [VIDEO_POSTER_ASSET_ID, new Blob(['poster'], { type: 'image/webp' })],
      [VIDEO_META_ASSET_ID, new Blob(['{}'], { type: 'application/json' })],
    ]);

    const { bundle, wallpaperSkipped, videoLeftOut } = await collectBundle();
    expect(bundle.wallpaper).toBeNull();
    expect(wallpaperSkipped).toBe(false);
    expect(videoLeftOut).toBe(true);
    expect(contentBytes(bundle.data, bundle.wallpaper)).toBeLessThan(10_000);

    const file = await serializeBundle(bundle);
    expect(file.length).toBeLessThan(20_000);
    expect(file).not.toContain('q6urq6urq6ur'); // 0xab 0xab 0xab in base64
    // only the description of the wallpaper is in there, so a restore knows a video was set
    expect(JSON.parse(JSON.parse(file).data['pact-appearance']).state.wallpaper).toEqual(VIDEO);
  });

  it('says so in the toast, and only when there is a video', () => {
    expect(exportNote({ wallpaperSkipped: false, videoLeftOut: true })).toMatch(/video wallpaper stays on this device.*never part of a backup/);
    expect(exportNote({ wallpaperSkipped: false, videoLeftOut: false })).toBe('Chat attachments (images and video) aren’t included.');
    expect(exportNote({ wallpaperSkipped: true, videoLeftOut: false })).toMatch(/picture was too large/);
  });

  it('a picture wallpaper is unaffected, and is not mistaken for a video', async () => {
    appearance({ kind: 'image', id: 'wallpaper-image', name: 'x' });
    const { videoLeftOut } = await collectBundle();
    expect(videoLeftOut).toBe(false);
  });
});

describe('telling a video wallpaper from the rest', () => {
  it('reads it from the Appearance data, nothing else', () => {
    appearance(VIDEO);
    const data = { 'pact-appearance': localStorage.getItem('pact-appearance') as string };
    expect(usesVideoWallpaper(data)).toBe(true);
    expect(usesImageWallpaper(data)).toBe(false);
    expect(localVideoWallpaper(data)).toEqual(VIDEO);
    expect(usesVideoWallpaper({})).toBe(false);
    expect(usesVideoWallpaper({ 'pact-appearance': 'not json' })).toBe(false);
    appearance({ kind: 'solid', color: '#112233' });
    expect(usesVideoWallpaper({ 'pact-appearance': localStorage.getItem('pact-appearance') as string })).toBe(false);
  });
});
