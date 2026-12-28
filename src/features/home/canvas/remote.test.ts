import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetFrame } from './frame';
import { RemoteView } from './RemoteView';
import { askWith, problemOf, type Remote, RemoteError, type RemoteSpec, resetRemote, retryAll, useRemote, writeCache } from './remote';

const consent = vi.hoisted(() => ({ ok: true }));
vi.mock('@/lib/dataConsent', async (real) => ({ ...(await real<typeof import('@/lib/dataConsent')>()), hasDataConsent: async () => consent.ok }));

type V = { n: number };
const check = (v: unknown): v is V => typeof (v as V | null)?.n === 'number';
let root: Root | null = null;
let last: Remote<V> | null = null;

function Probe({ spec }: { spec: RemoteSpec<V> }) {
  last = useRemote(spec);
  return null;
}

const Shown = ({ spec }: { spec: RemoteSpec<V> }) => RemoteView<V>({ remote: useRemote(spec), id: 'x', staleAfter: 1, children: () => null });

async function show(spec: Partial<RemoteSpec<V>> & Pick<RemoteSpec<V>, 'load'>, preview = false) {
  const full: RemoteSpec<V> = { key: 'k', ttl: 60_000, check, demo: { n: -1 }, ...spec };
  root ??= createRoot(document.createElement('div'));
  await act(async () => {
    root?.render(
      createElement(WidgetFrame.Provider, { value: { canvas: true, frame: 'card', title: true, preview, w: 1, h: 1 } }, createElement(Probe, { spec: full })),
    );
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  localStorage.clear();
  resetRemote();
  consent.ok = true;
  last = null;
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  vi.useRealTimers();
});

describe('useRemote', () => {
  it('loads once, keeps the answer, and asks again when it is old', async () => {
    const load = vi.fn(async () => ({ n: load.mock.calls.length }));
    await show({ load });
    expect(last).toMatchObject({ data: { n: 1 }, problem: null, loading: false });
    await act(async () => root?.unmount());
    root = null;
    await show({ load });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(last?.data).toEqual({ n: 2 });
  });

  it('the gallery asks nobody', async () => {
    const load = vi.fn(async () => ({ n: 1 }));
    await show({ load }, true);
    expect(last?.data).toEqual({ n: -1 });
    expect(load).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it('asks nothing without a key, or without consent', async () => {
    const load = vi.fn(async () => ({ n: 1 }));
    await show({ load, key: null });
    expect(last).toMatchObject({ data: null, loading: false });
    consent.ok = false;
    await show({ load, consent: ['locationInfo'] });
    expect(last?.problem).toBe('consent');
    expect(load).not.toHaveBeenCalled();
    consent.ok = true;
    await act(async () => {
      retryAll();
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(last?.data).toEqual({ n: 1 });
  });

  it('keeps showing the old answer when a new one can’t be had, and leaves the service alone for a while', async () => {
    writeCache('k', { n: 7 }, Date.now() - 3_600_000);
    const load = vi.fn(async (): Promise<V> => {
      throw new RemoteError('limited', 600_000);
    });
    await show({ load });
    expect(last).toMatchObject({ data: { n: 7 }, problem: 'limited' });
    await act(async () => {
      last?.refresh();
      await vi.advanceTimersByTimeAsync(300_000);
    });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400_000);
    });
    expect(load.mock.calls.length).toBeGreaterThan(1);
  });

  it('does not trust the cache or the service', async () => {
    writeCache('k', { junk: true });
    await show({ load: async () => ({ nope: 1 }) as unknown as V });
    expect(last).toMatchObject({ data: null, problem: 'failed' });
  });

  it('never shows one place’s answer under another', async () => {
    await show({ load: async () => ({ n: 1 }) });
    let finish: (v: V) => void = () => {};
    await show({
      key: 'other',
      load: () =>
        new Promise<V>((r) => {
          finish = r;
        }),
    });
    expect(last).toMatchObject({ data: null, loading: true });
    await act(async () => finish({ n: 2 }));
    expect(last?.data).toEqual({ n: 2 });
  });
});

describe('when things go badly', () => {
  /** A disk without room, until the returned function is called. */
  const full = () => {
    const real = window.localStorage;
    const setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: (k: string) => real.getItem(k), setItem } });
    return () => Object.defineProperty(window, 'localStorage', { configurable: true, value: real });
  };
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it('an answer that can’t be stored is still only asked for once', async () => {
    const mend = full();
    try {
      const load = vi.fn(async () => {
        if (load.mock.calls.length > 20) throw new RemoteError('failed'); // (it used to ask again at once, for ever)
        return { n: load.mock.calls.length };
      });
      await show({ load, ttl: 600_000 });
      await pass(180_000);
      expect(load).toHaveBeenCalledTimes(1);
      expect(last).toMatchObject({ data: { n: 1 }, problem: null, loading: false });
    } finally {
      mend();
    }
  });

  it('says what is wrong, not “loading”, when it is drawn again before it may ask again', async () => {
    const load = vi.fn(async (): Promise<V> => {
      throw new RemoteError('refused');
    });
    await show({ load });
    await act(async () => root?.unmount());
    root = null;
    await show({ load });
    expect(load).toHaveBeenCalledTimes(1);
    expect(last).toMatchObject({ data: null, problem: 'refused', loading: false });
  });

  it('keeps saying that an old answer is old while it waits', async () => {
    writeCache('k', { n: 7 }, Date.now() - 3_600_000);
    await show({
      load: async () => {
        throw new RemoteError('limited', 600_000);
      },
    });
    await pass(61_000);
    expect(last).toMatchObject({ data: { n: 7 }, problem: 'limited' });
  });

  it('a late answer for the old settings doesn’t take the place of the new one', async () => {
    let late: (v: V) => void = () => {};
    await show({
      load: () =>
        new Promise<V>((r) => {
          late = r;
        }),
    });
    await show({ key: 'other', load: async () => ({ n: 2 }) });
    await act(async () => late({ n: 1 }));
    expect(last).toMatchObject({ data: { n: 2 }, loading: false });
  });

  it('survives junk in the stored cache, and one huge answer doesn’t push out the rest', async () => {
    localStorage.setItem('pact-widget-cache', JSON.stringify({ junk: null, text: 'x', old: { at: 'never', v: 1 } }));
    await show({ load: async () => ({ n: 1 }) });
    expect(last).toMatchObject({ data: { n: 1 }, problem: null });
    writeCache('huge', 'x'.repeat(500_000));
    expect(localStorage.getItem('pact-widget-cache')).toContain('"k"');
  });

  it('“Try again” asks once', async () => {
    const load = vi.fn(async (): Promise<V> => {
      throw new RemoteError('failed');
    });
    const spec: RemoteSpec<V> = { key: 'k', ttl: 60_000, check, demo: { n: -1 }, load };
    const box = document.createElement('div');
    root = createRoot(box);
    await act(async () => root?.render(createElement(Shown, { spec })));
    await pass(1);
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent === 'Try again')?.click());
    await pass(1);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('asking', () => {
  const ask = (r: Response) => askWith(new AbortController().signal, (async () => r) as unknown as typeof fetch)('https://x.test/');
  it('names what went wrong', async () => {
    expect([401, 403, 404, 429, 500].map(problemOf)).toEqual(['refused', 'forbidden', 'missing', 'limited', 'failed']);
    await expect(ask(new Response('', { status: 429, headers: { 'retry-after': '120' } }))).rejects.toMatchObject({ problem: 'limited', wait: 120_000 });
    await expect(ask(new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }))).rejects.toMatchObject({ problem: 'limited' });
    await expect(ask(new Response('{"a":1}'))).resolves.toEqual({ a: 1 });
  });

  it('the cache stays small', () => {
    for (let i = 0; i < 60; i++) writeCache(`c${i}`, 'x'.repeat(20_000), 1000 + i);
    const kept = localStorage.getItem('pact-widget-cache') ?? '';
    expect(kept.length).toBeLessThan(420_000);
    expect(kept).toContain('"c59"');
    expect(kept).not.toContain('"c0"');
  });
});
