import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeCount, subscribe } from './scheduler';

let queue: FrameRequestCallback[] = [];
const flush = () => {
  const run = queue;
  queue = [];
  for (const cb of run) cb(performance.now());
};

beforeEach(() => {
  queue = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => queue.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {
    queue = [];
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('the shared effects loop', () => {
  it('keeps every other effect running when one of them throws, and drops the one that threw', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    const offBad = subscribe(bad);
    const offGood = subscribe(good);
    flush();
    flush();
    flush();
    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(3);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(activeCount()).toBe(1);
    offBad();
    offGood();
    expect(activeCount()).toBe(0);
    errors.mockRestore();
  });
});
