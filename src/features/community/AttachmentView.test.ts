import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/test/render'; // (motion's animations are finished instantly — happy-dom rejects the ones cancelled on unmount)
import { connectivity } from '@/lib/offline';
import { AttachmentView } from './AttachmentView';
import type { CommunityApi } from './api';
import { MemoryServer } from './memoryApi';
import type { Attachment } from './types';
import { FRESH_URL_GAP_MS } from './useAttachmentUrl';
import { setCommunityApiForTesting } from './useCommunityStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PNG: Attachment = { path: 'c1/u1/pic.png', name: 'pic.png', type: 'image/png', size: 10, width: 100, height: 50 };
const MP4: Attachment = { path: 'c1/u1/clip.mp4', name: 'clip.mp4', type: 'video/mp4', size: 10 };

/** A picture or clip whose address has expired while the tab stayed open: the data layer makes a new one, and the view uses it. */
describe('AttachmentView with an address that expires', () => {
  let host: HTMLDivElement;
  let root: Root;
  let asked: Array<{ path: string; fresh: boolean }>;
  let n: number;
  /** What the data layer answers: a good address, or null. */
  let answer: () => string | null;

  const settle = () => act(async () => void (await Promise.resolve()));
  const mount = async (a: Attachment) => {
    await act(async () => root.render(createElement(AttachmentView, { attachment: a })));
    await settle();
  };
  const media = () => host.querySelector('img, video') as HTMLImageElement | HTMLVideoElement | null;
  const fail = async () => {
    await act(async () => void media()?.dispatchEvent(new Event('error')));
    await settle();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    asked = [];
    n = 0;
    answer = () => `https://files.test/signed?token=${++n}`;
    const base = new MemoryServer().api('u1');
    setCommunityApiForTesting(
      new Proxy(base, {
        get(target, prop) {
          if (prop === 'attachmentUrl') {
            return async (path: string, opts?: { fresh?: boolean }) => {
              asked.push({ path, fresh: opts?.fresh === true });
              return answer();
            };
          }
          return Reflect.get(target, prop);
        },
      }) as CommunityApi,
    );
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    setCommunityApiForTesting(null);
    vi.useRealTimers();
  });

  it('a picture that fails to load is asked for again with a new address — which then shows, with no "couldn’t be loaded"', async () => {
    await mount(PNG);
    expect((media() as HTMLImageElement).src).toBe('https://files.test/signed?token=1');
    await fail();
    expect(asked).toEqual([
      { path: PNG.path, fresh: false },
      { path: PNG.path, fresh: true },
    ]);
    expect((media() as HTMLImageElement).src).toBe('https://files.test/signed?token=2');
    expect(host.textContent).not.toContain('couldn’t be loaded');
  });

  it('a new address that fails straight away is not asked for in a loop: the "couldn’t be loaded" note shows', async () => {
    await mount(PNG);
    await fail();
    await fail(); // the fresh address fails too
    expect(asked.filter((a) => a.fresh)).toHaveLength(1);
    expect(host.textContent).toContain('pic.png couldn’t be loaded');
    expect(host.querySelector('img')).toBeNull();
  });

  it('but an hour later the same picture, failing again, gets another new address', async () => {
    await mount(PNG);
    await fail();
    vi.setSystemTime(Date.now() + FRESH_URL_GAP_MS + 1);
    await fail();
    expect(asked.filter((a) => a.fresh)).toHaveLength(2);
    expect((media() as HTMLImageElement).src).toBe('https://files.test/signed?token=3');
  });

  it('a clip whose address expired mid-play carries on from where it was, with the new address', async () => {
    await mount(MP4);
    const video = media() as HTMLVideoElement;
    expect(video.src).toBe('https://files.test/signed?token=1');
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 42 });
    Object.defineProperty(video, 'paused', { configurable: true, value: false });
    const play = vi.fn(() => Promise.resolve());
    video.play = play;
    await fail();
    const next = media() as HTMLVideoElement; // (the same element, with a new src)
    expect(next.src).toBe('https://files.test/signed?token=2');
    Object.defineProperty(next, 'currentTime', { configurable: true, writable: true, value: 0 });
    next.play = play;
    await act(async () => void next.dispatchEvent(new Event('loadedmetadata')));
    expect(next.currentTime).toBe(42);
    expect(play).toHaveBeenCalled();
  });

  it('a file whose address could not be had shows the note — and is asked for again, with a new address, when the connection is back', async () => {
    answer = () => null;
    await mount(PNG);
    expect(host.textContent).toContain('pic.png couldn’t be loaded');
    answer = () => `https://files.test/signed?token=${++n}`;
    await act(async () => {
      connectivity.markUnreachable();
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(asked.at(-1)).toEqual({ path: PNG.path, fresh: true });
    expect((media() as HTMLImageElement).src).toMatch(/signed\?token=\d+$/);
    expect(host.textContent).not.toContain('couldn’t be loaded');
  });
});
