import { Component, type ComponentType, createElement, type ReactNode, useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, run } from '@/test/render';
import { lazyComponent } from './lazyComponent';

const Hello: ComponentType<{ name: string }> = ({ name }) => createElement('p', { 'data-testid': 'hello' }, `Hello ${name}`);

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    return this.state.error ? createElement('div', { role: 'alert' }, this.state.error.message) : this.props.children;
  }
}

let unmount: (() => Promise<void>) | null = null;
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.restoreAllMocks();
});

describe('lazyComponent', () => {
  it('shows the fallback while the chunk is on its way, then the component with its props', async () => {
    const chunk = deferred<{ default: typeof Hello }>();
    const Lazy = lazyComponent(() => chunk.promise, createElement('span', { 'data-testid': 'wait' }, 'loading'));
    const m = await mount(createElement(Lazy, { name: 'Ada' }));
    unmount = m.unmount;
    expect(m.container.querySelector('[data-testid="wait"]')).not.toBeNull();
    expect(m.container.querySelector('[data-testid="hello"]')).toBeNull();

    await run(() => chunk.resolve({ default: Hello }));
    // one flush after the chunk arrives is enough: the arrival is a state update, not a Suspense retry that React would hold back
    expect(m.container.querySelector('[data-testid="wait"]')).toBeNull();
    expect(m.container.querySelector('[data-testid="hello"]')?.textContent).toBe('Hello Ada');
  });

  it('is on screen in the very first render once the chunk has been preloaded', async () => {
    const Lazy = lazyComponent(() => Promise.resolve({ default: Hello }), createElement('span', { 'data-testid': 'wait' }, 'loading'));
    await Lazy.preload();
    const m = await mount(createElement(Lazy, { name: 'Grace' }));
    unmount = m.unmount;
    expect(m.container.querySelector('[data-testid="wait"]')).toBeNull();
    expect(m.container.querySelector('[data-testid="hello"]')?.textContent).toBe('Hello Grace');
  });

  it('fetches the chunk once, however many times it is used or preloaded', async () => {
    const load = vi.fn(() => Promise.resolve({ default: Hello }));
    const Lazy = lazyComponent(load);
    await Promise.all([Lazy.preload(), Lazy.preload()]);
    const m = await mount(createElement('div', null, createElement(Lazy, { name: 'a' }), createElement(Lazy, { name: 'b' })));
    unmount = m.unmount;
    expect([...m.container.querySelectorAll('[data-testid="hello"]')].map((n) => n.textContent)).toEqual(['Hello a', 'Hello b']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('throws a failed fetch into the nearest error boundary, and fetches again the next time it is rendered', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // React logs the error the boundary catches
    const load = vi
      .fn<() => Promise<{ default: typeof Hello }>>()
      .mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'))
      .mockResolvedValue({ default: Hello });
    const Lazy = lazyComponent(load);

    const first = await mount(createElement(Boundary, null, createElement(Lazy, { name: 'x' })));
    await run(() => Promise.resolve());
    expect(first.container.querySelector('[role="alert"]')?.textContent).toContain('dynamically imported');
    await first.unmount();

    const second = await mount(createElement(Boundary, null, createElement(Lazy, { name: 'y' })));
    unmount = second.unmount;
    await run(() => Promise.resolve());
    expect(second.container.querySelector('[data-testid="hello"]')?.textContent).toBe('Hello y');
    expect(load).toHaveBeenCalledTimes(2);
  });
});

function Landing({ land, children }: { land: () => void; children?: ReactNode }) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, right after the first render
  useLayoutEffect(() => land(), []);
  return children;
}

describe('a chunk that arrives between the first render and its effect', () => {
  it('is still shown (the fallback used to stay for good)', async () => {
    let land = () => {};
    // a stand-in promise the test settles at once, from a layout effect: after the render, before the passive effect
    const chunk = {
      // biome-ignore lint/suspicious/noThenProperty: a hand-settled thenable is the point
      then: (ok: (m: { default: typeof Hello }) => void) =>
        new Promise<void>((done) => {
          land = () => {
            ok({ default: Hello });
            done();
          };
        }),
    } as unknown as Promise<{ default: typeof Hello }>;
    const Lazy = lazyComponent(() => chunk, createElement('span', null, 'loading'));
    void Lazy.preload();
    const m = await mount(createElement(Landing, { land: () => land() }, createElement(Lazy, { name: 'Ada' })));
    unmount = m.unmount;
    expect(m.container.textContent).toBe('Hello Ada');
  });
});
