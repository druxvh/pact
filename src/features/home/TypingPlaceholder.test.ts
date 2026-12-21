import { MotionConfig } from 'motion/react';
import { createElement, useState } from 'react';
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

/** The shell's MotionConfig, with the setting flippable from the test. */
let setMode: (m: 'always' | 'never') => void = () => {};
function SwitchableHost() {
  const [mode, set] = useState<'always' | 'never'>('never');
  setMode = set;
  return createElement(MotionConfig, { reducedMotion: mode }, createElement(TypingPlaceholder, { phrases }));
}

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

  describe('with animations reduced', () => {
    const inConfig = (reducedMotion: 'always' | 'never') => createElement(MotionConfig, { reducedMotion }, createElement(TypingPlaceholder, { phrases }));
    const caret = () => view?.container.querySelector('span > span:last-child');

    it('shows the first phrase and never types: no timer, no blinking caret', async () => {
      vi.useFakeTimers();
      view = await mount(inConfig('always'));
      expect(text()).toBe('alpha');
      expect(vi.getTimerCount()).toBe(0);
      await run(() => void vi.advanceTimersByTime(TYPING.first + 60_000));
      expect(text()).toBe('alpha');
      expect(caret()?.className).not.toContain('animate-pulse');
    });

    it('is the full typewriter, with a blinking caret, when animations are on', async () => {
      vi.useFakeTimers();
      view = await mount(inConfig('never'));
      expect(vi.getTimerCount()).toBe(1);
      expect(caret()?.className).toContain('animate-pulse');
    });

    it('stops at once, and starts again, when the setting is flipped while it is typing', async () => {
      vi.useFakeTimers();
      view = await mount(createElement(SwitchableHost));
      await run(() => void vi.advanceTimersByTime(TYPING.first + TYPING.rubOut * 3));
      expect(text()).not.toBe('alpha'); // part-way through rubbing it out
      await run(() => setMode('always'));
      expect(text()).toBe('alpha');
      expect(vi.getTimerCount()).toBe(0);
      await run(() => setMode('never'));
      expect(vi.getTimerCount()).toBe(1);
    });
  });
});
