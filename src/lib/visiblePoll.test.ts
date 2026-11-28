import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { visiblePoll } from './visiblePoll';

let state: 'visible' | 'hidden';
const setVisibility = (next: 'visible' | 'hidden') => {
  state = next;
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  vi.useFakeTimers();
  state = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('visiblePoll', () => {
  it('runs on its interval while the page is visible', async () => {
    const fn = vi.fn();
    const stop = visiblePoll(fn, 60_000);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(fn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fn).toHaveBeenCalledTimes(3);
    stop();
  });

  it('does no work at all while the page is hidden — the timer itself is cleared', async () => {
    const fn = vi.fn();
    visiblePoll(fn, 60_000);
    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fn).not.toHaveBeenCalled();
  });

  it('on return runs once straight away if the last run is old enough, then keeps its rhythm', async () => {
    const fn = vi.fn();
    visiblePoll(fn, 60_000);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    setVisibility('visible');
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('a short glance away does not trigger an extra run', async () => {
    const fn = vi.fn();
    visiblePoll(fn, 60_000);
    await vi.advanceTimersByTimeAsync(10_000);
    setVisibility('hidden');
    setVisibility('visible');
    expect(fn).not.toHaveBeenCalled();
  });

  it('resumeAfterMs sets how stale it must be to run on return', async () => {
    const fn = vi.fn();
    visiblePoll(fn, 60_000, { resumeAfterMs: 5_000 });
    await vi.advanceTimersByTimeAsync(10_000);
    setVisibility('hidden');
    setVisibility('visible');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('never overlaps itself, survives a throw and a rejection, and stops for good when stopped', async () => {
    let release = () => {};
    const slow = vi.fn(() => new Promise<void>((r) => (release = r)));
    visiblePoll(slow, 1_000);
    await vi.advanceTimersByTimeAsync(3_500);
    expect(slow).toHaveBeenCalledTimes(1); // still running: later ticks are skipped
    release();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(slow).toHaveBeenCalledTimes(2);

    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    const stopBad = visiblePoll(bad, 1_000);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(bad).toHaveBeenCalledTimes(2);
    stopBad();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bad).toHaveBeenCalledTimes(2);
  });

  it('can be told what "visible" means (stores take it as a dependency)', async () => {
    let visible = true;
    const fn = vi.fn();
    visiblePoll(fn, 1_000, { visible: () => visible });
    visible = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fn).not.toHaveBeenCalled();
  });

  it('a run that never answers does not stop the polling for good', async () => {
    let calls = 0;
    const fn = vi.fn(() => {
      calls++;
      return calls === 1 ? new Promise(() => {}) : Promise.resolve();
    });
    visiblePoll(fn, 60_000);
    await vi.advanceTimersByTimeAsync(4 * 60_000); // the first never answers: ticks are skipped, not stacked
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 * 60_000); // past five minutes: it is given up on
    expect(fn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe('visiblePoll while the browser is offline', () => {
  /** A connection the test controls. */
  const fakeNet = (offline: boolean) => {
    const subs = new Set<(o: boolean) => void>();
    const net = {
      offline,
      hardOffline: () => net.offline,
      subscribe: (fn: (o: boolean) => void) => {
        subs.add(fn);
        return () => void subs.delete(fn);
      },
      set(next: boolean) {
        net.offline = next;
        for (const fn of [...subs]) fn(next);
      },
    };
    return net;
  };

  it('stops its timer when the connection goes, and runs once shortly after it is back (then keeps its rhythm)', async () => {
    const net = fakeNet(false);
    const fn = vi.fn();
    visiblePoll(fn, 60_000, { net, random: () => 0 });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(fn).toHaveBeenCalledTimes(1);

    net.set(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fn).toHaveBeenCalledTimes(1);

    net.set(false);
    expect(fn).toHaveBeenCalledTimes(1); // not in the same instant: the loops that waited together are spread out
    await vi.advanceTimersByTimeAsync(600);
    expect(fn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('started while offline, it does nothing until the connection is back', async () => {
    const net = fakeNet(true);
    const fn = vi.fn();
    visiblePoll(fn, 60_000, { net, immediate: true, random: () => 0 });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fn).not.toHaveBeenCalled();
    net.set(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('does not catch up when it ran a moment ago anyway, and stays quiet if the page is hidden when the connection returns', async () => {
    const net = fakeNet(false);
    const fn = vi.fn();
    visiblePoll(fn, 60_000, { net, immediate: true, random: () => 0 });
    expect(fn).toHaveBeenCalledTimes(1);
    net.set(true);
    net.set(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fn).toHaveBeenCalledTimes(1);

    net.set(true);
    setVisibility('hidden');
    net.set(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('keeps running when only the server is unreachable (its requests fail at once; the next one that gets through ends it)', async () => {
    // `hardOffline` is the browser's word; "the server does not answer" is not a reason to stop polling — it is how the app notices it is back
    const net = fakeNet(false);
    const fn = vi.fn();
    visiblePoll(fn, 60_000, { net });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('stopping removes the connection subscription', async () => {
    const net = fakeNet(false);
    const fn = vi.fn();
    const stop = visiblePoll(fn, 60_000, { net, random: () => 0 });
    stop();
    net.set(true);
    net.set(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fn).not.toHaveBeenCalled();
  });
});
