import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetFrame, type WidgetPlace } from '@/features/home/canvas/frame';
import { useAuthStore } from '@/store/useAuthStore';
import { click, type Mounted, mount, run } from '@/test/render';
import { useLocalNowStore } from './localNow';
import { NowPlayingWidget } from './NowPlayingWidget';
import { useNowPlayingPrefs } from './prefs';
import type { Track } from './track';

const ext = vi.hoisted(() => ({ request: vi.fn<() => Promise<boolean>>() }));
vi.mock('./extension', () => ({
  canDetect: true,
  requestMusicAccess: () => ext.request(),
  dropMusicAccess: async () => {},
  writeConfig: async () => {},
  hasMusicAccess: async () => true,
  onPermissionsChanged: () => () => {},
  onConfigChanged: () => () => {},
  readCurrent: async () => null,
  onCurrentChanged: () => () => {},
}));

let view: Mounted | null = null;
const show = async (over: Partial<WidgetPlace> = {}) => {
  const place: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 324, h: 204, ...over };
  view = await mount(createElement(WidgetFrame.Provider, { value: place }, createElement(NowPlayingWidget)));
  return view.container;
};
const SMALL = { w: 184, h: 96 };
const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) as HTMLButtonElement;
const play = (over: Partial<Track> = {}, playing = true) =>
  useLocalNowStore.setState({
    now: {
      track: { title: 'Night Drive', artist: 'The Tests', album: '', artworkUrl: null, trackUrl: null, source: 'spotify', ...over },
      playing,
      shared: false,
    },
    at: Date.now(),
  });

beforeEach(() => {
  ext.request.mockReset().mockResolvedValue(true);
  useNowPlayingPrefs.setState({ detect: false, share: 'off', paused: false, note: null });
  useLocalNowStore.setState({ now: null, at: 0 });
  useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: 'a@b.c', provider: 'github', name: 'A' } });
});
afterEach(async () => {
  await view?.unmount();
  view = null;
});

describe('Now playing on the custom Home', () => {
  it('says what is read before it can be turned on, in the smallest box too', async () => {
    await show(SMALL);
    expect(button(/^Turn on$/)).toBeUndefined();
    await click(button(/Set up/));
    expect(document.body.textContent).toMatch(/Only the track name, artist and cover are read/);
    expect(ext.request).not.toHaveBeenCalled();
    await click(button(/^Turn on$/));
    await run(() => new Promise<void>((r) => setTimeout(r, 0)));
    expect(ext.request).toHaveBeenCalledTimes(1);
    expect(useNowPlayingPrefs.getState().detect).toBe(true);
  });
  it('shows the song, that it plays or not, and says so without room for the words', async () => {
    useNowPlayingPrefs.setState({ detect: true });
    play({}, false);
    const c = await show(SMALL);
    expect(c.textContent).toContain('Night Drive');
    expect(c.textContent).toContain('The Tests');
    expect(c.textContent).toContain('Paused');
  });
  it('the cover opens the song, but only on the player’s own site', async () => {
    useNowPlayingPrefs.setState({ detect: true });
    play({ trackUrl: 'https://open.spotify.com/track/1' });
    const c = await show();
    const a = c.querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://open.spotify.com/track/1');
    expect(a?.getAttribute('rel')).toContain('noopener');
    await run(() => play({ trackUrl: 'https://evil.example/track/1' }));
    expect(c.querySelector('a')).toBeNull();
  });
  it('sharing can be paused from a large one', async () => {
    useNowPlayingPrefs.setState({ detect: true, share: 'communities' });
    play();
    await show({ w: 604, h: 339 });
    await click(button(/Pause sharing/));
    expect(useNowPlayingPrefs.getState().paused).toBe(true);
    expect(button(/Resume sharing/).getAttribute('aria-pressed')).toBe('true');
  });
  it('nothing playing is said calmly', async () => {
    useNowPlayingPrefs.setState({ detect: true });
    expect((await show(SMALL)).textContent).toContain('Nothing playing');
  });
  it('the gallery shows a sample, whatever is set up here, and asks for nothing', async () => {
    const c = await show({ preview: true });
    expect(c.textContent).toContain('Harbour Lights');
    expect(ext.request).not.toHaveBeenCalled();
  });
});
