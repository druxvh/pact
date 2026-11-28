import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoalescer } from './coalesce';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createCoalescer', () => {
  it('a burst of calls becomes one run, after the last call', async () => {
    const run = vi.fn();
    const c = createCoalescer(run, { wait: 2500, maxWait: 15_000 });
    for (let i = 0; i < 10; i++) {
      c.schedule();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1600);
    expect(run).toHaveBeenCalledTimes(1);
    expect(c.pending).toBe(false);
  });

  it('steady activity is still written out, at the latest maxWait after the first call', async () => {
    const run = vi.fn();
    const c = createCoalescer(run, { wait: 2500, maxWait: 15_000 });
    for (let i = 0; i < 40; i++) {
      c.schedule(); // a call every second for 40 s
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(run.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('a shorter wait for one call pulls the run closer, a longer one never pushes past the cap', async () => {
    const run = vi.fn();
    const c = createCoalescer(run, { wait: 2500, maxWait: 5000 });
    c.schedule();
    c.schedule(300);
    await vi.advanceTimersByTimeAsync(350);
    expect(run).toHaveBeenCalledTimes(1);
    c.schedule(60_000);
    await vi.advanceTimersByTimeAsync(5100);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('flush runs a waiting call now; cancel forgets it', async () => {
    const run = vi.fn();
    const c = createCoalescer(run, { wait: 2500, maxWait: 15_000 });
    c.flush();
    expect(run).not.toHaveBeenCalled(); // nothing waiting
    c.schedule();
    c.flush();
    expect(run).toHaveBeenCalledTimes(1);
    c.schedule();
    c.cancel();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
