/** A video wallpaper in the page: what the first paint is told (apply.ts + the boot cache), and that it beats a style's own wallpaper. */
import { beforeEach, describe, expect, it } from 'vitest';
import { describeWallpaper } from '@/features/settings/WallpaperPicker';
import { APPEARANCE_DEFAULTS } from '@/store/useAppearanceStore';
import { appearanceCss, applyAppearance, BOOT_KEY, wallpaperMode, wallpaperVarsCss } from './apply';
import { activeStyleWallpaper } from './themeStyle';
import { NO_WALLPAPER, uniformDim, type Wallpaper } from './wallpaper';

const TINT = `data:image/jpeg;base64,${'/9j/4AAQSkZJRgABAQAAAQABAAD'.repeat(4)}`;
const video = (over: Record<string, unknown> = {}) => ({ kind: 'video' as const, name: 'clip.mp4', v: 5, luminance: 0.3, tint: TINT, ...over });

describe('what the page is told for a video wallpaper', () => {
  beforeEach(() => {
    localStorage.clear();
    document.getElementById('pact-appearance')?.remove();
    delete document.documentElement.dataset.wallpaper;
    delete document.documentElement.dataset.style;
  });

  it('it is painted like a colour first (body, from the cached tint), so theme-init.js needs no change and nothing flashes', () => {
    expect(wallpaperMode(video())).toBe('color');
    expect(wallpaperMode(video(), true)).toBe('color');
  });

  it('the dim is emitted per theme and the tint becomes --wp-bg; without a tint there is only the dim', () => {
    const css = wallpaperVarsCss(video(), { light: 40, dark: 55 });
    expect(css).toContain('--wp-dim:0.40');
    expect(css).toContain('html.dark{--wp-dim:0.55}');
    expect(css).toContain(`--wp-bg:url("${TINT}") center / cover no-repeat`);
    const plain = wallpaperVarsCss(video({ tint: undefined }), uniformDim(30));
    expect(plain).toContain('--wp-dim:0.30');
    expect(plain).not.toContain('--wp-bg');
  });

  it('a tint that is anything but a small base64 JPEG never reaches the stylesheet (it could come from a hand-edited file)', () => {
    const css = appearanceCss({ ...APPEARANCE_DEFAULTS, wallpaper: video({ tint: 'red;}body{display:none' }) as Wallpaper });
    expect(css).not.toContain('display:none');
    expect(css).not.toContain('--wp-bg');
  });

  it('applyAppearance puts data-wallpaper on <html> and caches the tint in the boot payload that theme-init.js applies before first paint', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, wallpaper: video() as Wallpaper, dim: { light: 40, dark: 40 } });
    expect(document.documentElement.dataset.wallpaper).toBe('color');
    const boot = JSON.parse(localStorage.getItem(BOOT_KEY) ?? '{}');
    expect(boot.mode).toBe('color');
    expect(boot.css).toContain(TINT);
    expect(boot.css).toContain('--wp-dim:0.40');
    expect(JSON.stringify(boot).length).toBeLessThan(20_000); // a few hundred bytes of picture, never the video
  });

  it('leaving the video for nothing clears it all again', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, wallpaper: video() as Wallpaper });
    applyAppearance({ ...APPEARANCE_DEFAULTS, wallpaper: NO_WALLPAPER, styleWallpaper: false });
    expect(document.documentElement.dataset.wallpaper).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(BOOT_KEY) ?? '{}').css).not.toContain(TINT);
  });
});

describe('a chosen video beats a style’s animated wallpaper, as a colour, gradient or picture does', () => {
  it('the style wallpaper paints only while the wallpaper is none', () => {
    expect(activeStyleWallpaper('ultramarine', NO_WALLPAPER, true)).not.toBeNull();
    expect(activeStyleWallpaper('ultramarine', video() as Wallpaper, true)).toBeNull();
    expect(activeStyleWallpaper('dusk', video() as Wallpaper, true)).toBeNull();
  });

  it('so the page is told "color", not "style", when both are on', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, style: 'ultramarine', styleWallpaper: true, wallpaper: video() as Wallpaper });
    expect(document.documentElement.dataset.wallpaper).toBe('color');
  });
});

describe('how Settings names it', () => {
  it('"Video · name" in the Wallpaper row', () => {
    expect(describeWallpaper(video({ name: 'beach.mp4' }) as Wallpaper)).toBe('Video · beach.mp4');
  });
});
