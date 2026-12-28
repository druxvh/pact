import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeContext } from './testUtil';
import type { Scene, SceneFactory } from './types';

const calls: string[] = [];
let readyResolve: () => void = () => {};

const fakeFactory: SceneFactory = () => {
  const scene: Scene = {
    fps: 30,
    stillTime: 7,
    ready: new Promise<void>((r) => {
      readyResolve = r;
    }),
    size: (vw, vh, dpr) => {
      calls.push(`size ${vw}x${vh}@${dpr}`);
      return { w: vw, h: vh, smooth: true };
    },
    resize: (w, h) => {
      calls.push(`resize ${w}x${h}`);
    },
    frame: (t) => {
      calls.push(`frame ${t}`);
    },
    dispose: () => {
      calls.push('dispose');
    },
  };
  return scene;
};

/** The same scene, but one whose still frame shows the time of day. */
const clockFactory: SceneFactory = (init) => ({ ...fakeFactory(init), ready: undefined, stillRefresh: 60_000 });

vi.mock('./registry', () => ({ loadScene: (id: string) => Promise.resolve(id === 'fake' ? fakeFactory : id === 'clock' ? clockFactory : null) }));

beforeEach(() => {
  calls.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fakeContext()) as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/webp;base64,AAAA');
});
afterEach(() => vi.restoreAllMocks());

describe('renderStill', () => {
  it('draws the real scene once, after its assets are ready, at a roomy virtual viewport, then lets go of it', async () => {
    const { renderStill, clearStills } = await import('./still');
    clearStills();
    const p = renderStill({ scene: 'fake', w: 152, h: 104, dark: true });
    await vi.waitFor(() => expect(calls.some((c) => c.startsWith('resize'))).toBe(true));
    expect(calls).toContain('size 480x328@1'); // 152×104 scaled up to ≥ 480 wide, same aspect
    expect(calls.some((c) => c.startsWith('frame'))).toBe(false); // not before `ready`
    readyResolve();
    expect(await p).toBe('data:image/webp;base64,AAAA');
    expect(calls).toContain('frame 7'); // the scene's own stillTime
    expect(calls[calls.length - 1]).toBe('dispose');
  });

  it('caches by scene, size, theme and plate', async () => {
    const { renderStill, clearStills } = await import('./still');
    clearStills();
    const a = renderStill({ scene: 'fake', w: 200, h: 100, dark: false, plate: 'halo' });
    await vi.waitFor(() => expect(calls.some((c) => c.startsWith('resize'))).toBe(true));
    readyResolve();
    await a;
    const n = calls.length;
    expect(renderStill({ scene: 'fake', w: 200, h: 100, dark: false, plate: 'halo' })).toBe(a);
    expect(calls.length).toBe(n);
    expect(renderStill({ scene: 'fake', w: 200, h: 100, dark: true, plate: 'halo' })).not.toBe(a);
  });

  it('a picture of a style in another tone is another picture', async () => {
    const { renderStill, clearStills } = await import('./still');
    clearStills();
    const a = renderStill({ scene: 'fake', w: 200, h: 100, dark: true, plate: 'halo', tone: '' });
    await vi.waitFor(() => expect(calls.some((c) => c.startsWith('resize'))).toBe(true));
    readyResolve();
    await a;
    expect(renderStill({ scene: 'fake', w: 200, h: 100, dark: true, plate: 'halo', tone: '' })).toBe(a);
    expect(renderStill({ scene: 'fake', w: 200, h: 100, dark: true, plate: 'halo' })).toBe(a); // no tone is the style's own look, the same picture as an empty one
    expect(renderStill({ scene: 'fake', w: 200, h: 100, dark: true, plate: 'halo', tone: 'black' })).not.toBe(a);
  });

  it('draws a scene that shows the time of day again once its picture has gone stale, and others never', async () => {
    const { renderStill, clearStills } = await import('./still');
    clearStills();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const first = renderStill({ scene: 'clock', w: 200, h: 100, dark: false });
      await first;
      expect(renderStill({ scene: 'clock', w: 200, h: 100, dark: false })).toBe(first);
      vi.setSystemTime(Date.now() + 61_000);
      const second = renderStill({ scene: 'clock', w: 200, h: 100, dark: false });
      expect(second).not.toBe(first);
      expect(await second).toBe('data:image/webp;base64,AAAA');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives null for an unknown scene', async () => {
    const { renderStill, clearStills } = await import('./still');
    clearStills();
    expect(await renderStill({ scene: 'nope', w: 100, h: 100, dark: true })).toBeNull();
  });

  it('asks again for a picture that did not load, instead of remembering the failure', async () => {
    const { renderStill, clearStills } = await import('./still');
    clearStills();
    const first = renderStill({ scene: 'nope', w: 100, h: 100, dark: true });
    expect(await first).toBeNull();
    expect(renderStill({ scene: 'nope', w: 100, h: 100, dark: true })).not.toBe(first);
  });

  it('does not keep a picture for every colour a colour wheel passed over', async () => {
    const { renderStill, clearStills } = await import('./still');
    clearStills();
    const at = (n: number) => renderStill({ scene: 'clock', w: 100, h: 100, dark: true, accent: `#0000${n.toString(16).padStart(2, '0')}` });
    const oldest = at(0);
    for (let n = 1; n < 100; n++) at(n);
    const newest = at(99);
    expect(at(99)).toBe(newest);
    expect(at(0)).not.toBe(oldest);
  });
});
