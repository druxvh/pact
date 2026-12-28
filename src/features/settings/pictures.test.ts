// The two places in Settings that show a picture you just chose: the wallpaper and the profile photo.
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { IMAGE_ASSET_ID } from '@/lib/appearance/wallpaper';
import { notify } from '@/lib/toast';
import { APPEARANCE_DEFAULTS, useAppearanceStore } from '@/store/useAppearanceStore';
import { type Mounted, mount, run } from '@/test/render';
import { CropDialog } from './AvatarEditor';
import { WallpaperPicker } from './WallpaperPicker';

let stored = new Blob(['red']);
vi.mock('@/lib/assets', async (orig) => ({ ...(await orig<typeof import('@/lib/assets')>()), getAsset: () => Promise.resolve(stored) }));

const made: Blob[] = [];
let view: Mounted | null = null;
beforeEach(() => {
  made.length = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => `blob:${made.push(b as Blob)}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(async () => {
  await view?.unmount();
  view = null;
  vi.restoreAllMocks();
});

describe('a picture you just chose', () => {
  it('replaces the wallpaper’s thumbnail, though it is stored under the same id', async () => {
    useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
    const set = (name: string) => useAppearanceStore.getState().setWallpaper({ kind: 'image', id: IMAGE_ASSET_ID, name }, 0.5);
    const thumbnail = () => view?.container.querySelector('.border-dashed img')?.getAttribute('src');
    set('red.png');
    view = await mount(createElement(TooltipProvider, null, createElement(WallpaperPicker)));
    await run(async () => {});
    const first = thumbnail();
    expect(first).toMatch(/^blob:/);
    stored = new Blob(['blue']);
    await run(() => set('blue.png'));
    await run(async () => {});
    expect(thumbnail()).not.toBe(first);
    expect(made.at(-1)).toBe(stored);
  });

  it('a profile photo that can’t be opened says so and closes, instead of spinning for ever', async () => {
    const onClose = vi.fn();
    const error = vi.spyOn(notify, 'error').mockImplementation(() => '' as never);
    view = await mount(createElement(TooltipProvider, null, createElement(CropDialog, { file: new File(['junk'], 'x.png', { type: 'image/png' }), onClose })));
    const img = document.querySelector('[role="dialog"] img');
    expect(img?.getAttribute('src')).toMatch(/^blob:/);
    await act(async () => void img?.dispatchEvent(new Event('error')));
    expect(error).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
