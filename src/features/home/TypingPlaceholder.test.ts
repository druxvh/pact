import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TYPING, TypingPlaceholder } from '@/features/home/TypingPlaceholder';
import { type Mounted, mount, run } from '@/test/render';

let view: Mounted | null = null;
const text = () => view?.container.querySelector('span span')?.textContent;
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};

afterEach(async () => {
  setHidden(false);
  await view?.unmount();
  view = null;
  vi.useRealTimers();
});

const phrases = ['alpha', 'beta'] as const;

describe('TypingPlaceholder', () => {
  it('shows the first phrase at once, then rubs it out and types the next', async () => {
    vi.useFakeTimers();
    view = await mount(createElement(TypingPlaceholder, { phrases }));
    expect(text()).toBe('alpha');
    await run(() => void vi.advanceTimersByTime(TYPING.first + TYPING.rubOut * 2));
    expect(text()).toBe('al'); // one letter at the first step, one every rubOut ms after
    await run(() => void vi.advanceTimersByTime(TYPING.rubOut * 10 + TYPING.gap + 1000));
    expect(text()?.startsWith('b')).toBe(true);
  });

  it('keeps no timer while the tab is hidden, and carries on when it comes back', async () => {
    vi.useFakeTimers();
    view = await mount(createElement(TypingPlaceholder, { phrases }));
    expect(vi.getTimerCount()).toBe(1);
    await run(() => setHidden(true));
    expect(vi.getTimerCount()).toBe(0);
    const frozen = text();
    await run(() => void vi.advanceTimersByTime(60_000));
    expect(text()).toBe(frozen);
    await run(() => setHidden(false));
    expect(vi.getTimerCount()).toBe(1);
  });

  it('leaves no timer and no listener behind when it unmounts', async () => {
    vi.useFakeTimers();
    const remove = vi.spyOn(document, 'removeEventListener');
    view = await mount(createElement(TypingPlaceholder, { phrases }));
    await view.unmount();
    view = null;
    expect(vi.getTimerCount()).toBe(0);
    expect(remove.mock.calls.some(([type]) => type === 'visibilitychange')).toBe(true);
  });
});
