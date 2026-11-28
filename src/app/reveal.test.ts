import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReveal, HIDE_DELAY_MS, REVEAL_DELAY_MS } from '@/app/reveal';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const on = () => createReveal({ enabled: true });

describe('auto-hide off', () => {
  it('is always shown, whatever the pointer does', () => {
    const r = createReveal({ enabled: false });
    expect(r.visible()).toBe(true);
    r.hold('zone', true);
    r.hold('zone', false);
    r.hold('chrome', true);
    r.hold('chrome', false);
    vi.advanceTimersByTime(10_000);
    expect(r.visible()).toBe(true);
  });
});

describe('the hot zone', () => {
  it('starts hidden when auto-hide is on (no flash of chrome that is about to leave)', () => {
    expect(on().visible()).toBe(false);
  });

  it('shows the chrome once the pointer has rested there for the reveal delay, not before', () => {
    const r = on();
    r.hold('zone', true);
    vi.advanceTimersByTime(REVEAL_DELAY_MS - 1);
    expect(r.visible()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(r.visible()).toBe(true);
  });

  it('ignores a pointer that only passes through (sweeping up to the browser tabs must not flash the bar)', () => {
    const r = on();
    r.hold('zone', true);
    vi.advanceTimersByTime(REVEAL_DELAY_MS - 20);
    r.hold('zone', false);
    vi.advanceTimersByTime(10_000);
    expect(r.visible()).toBe(false);
  });

  it('hides again HIDE_DELAY_MS after the pointer leaves, not before', () => {
    const r = on();
    r.hold('zone', true);
    vi.advanceTimersByTime(REVEAL_DELAY_MS);
    r.hold('zone', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS - 1);
    expect(r.visible()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(r.visible()).toBe(false);
  });

  it('keeps it shown while the pointer stays in the zone (a shown chrome is not hidden by a second look)', () => {
    const r = on();
    r.hold('zone', true);
    vi.advanceTimersByTime(REVEAL_DELAY_MS);
    vi.advanceTimersByTime(60_000);
    expect(r.visible()).toBe(true);
  });
});

describe('the pointer over the chrome', () => {
  it('holds it open however long it stays, and starts the hide delay when it leaves', () => {
    const r = on();
    r.hold('zone', true);
    vi.advanceTimersByTime(REVEAL_DELAY_MS);
    r.hold('chrome', true); // the chrome slid out under the pointer …
    r.hold('zone', false); // … so the pointer is no longer over the zone
    vi.advanceTimersByTime(60_000);
    expect(r.visible()).toBe(true);
    r.hold('chrome', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
    expect(r.visible()).toBe(false);
  });

  it('does not flicker when the pointer slips off and back inside the hide delay', () => {
    const r = on();
    r.hold('chrome', true);
    r.hold('chrome', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS - 50);
    r.hold('chrome', true);
    vi.advanceTimersByTime(HIDE_DELAY_MS * 4);
    expect(r.visible()).toBe(true);
    r.hold('chrome', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS - 1);
    expect(r.visible()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(r.visible()).toBe(false);
  });

  it('shows at once (there is no reveal delay for something already on screen)', () => {
    const r = on();
    r.hold('chrome', true);
    expect(r.visible()).toBe(true);
  });

  it('crossing from the zone onto the chrome in the same moment never hides it', () => {
    const r = on();
    r.hold('zone', true);
    vi.advanceTimersByTime(REVEAL_DELAY_MS);
    r.hold('zone', false);
    r.hold('chrome', true);
    vi.advanceTimersByTime(HIDE_DELAY_MS * 3);
    expect(r.visible()).toBe(true);
  });
});

describe('keyboard focus, popups and the tour', () => {
  it('focus inside the chrome shows it immediately and keeps it until focus leaves', () => {
    const r = on();
    r.hold('focus', true);
    expect(r.visible()).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(r.visible()).toBe(true);
    r.hold('focus', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
    expect(r.visible()).toBe(false);
  });

  it('an open popup (the bell, the account menu) keeps it even though the pointer is far away', () => {
    const r = on();
    r.hold('chrome', true);
    r.hold('popup', true);
    r.hold('chrome', false); // the pointer went to the popup, which lives outside the chrome
    vi.advanceTimersByTime(60_000);
    expect(r.visible()).toBe(true);
    r.hold('popup', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS - 1);
    expect(r.visible()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(r.visible()).toBe(false);
  });

  it('a tour step that points at it shows it at once, and lets it go when the step moves on', () => {
    const r = on();
    r.hold('tour', true);
    expect(r.visible()).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(r.visible()).toBe(true);
    r.hold('tour', false);
    expect(r.visible()).toBe(true);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
    expect(r.visible()).toBe(false);
  });

  it('only hides once every hold is released', () => {
    const r = on();
    r.hold('chrome', true);
    r.hold('focus', true);
    r.hold('tour', true);
    r.hold('chrome', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS * 2);
    expect(r.visible()).toBe(true);
    r.hold('focus', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS * 2);
    expect(r.visible()).toBe(true);
    r.hold('tour', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
    expect(r.visible()).toBe(false);
  });

  it('a hold taken while the hide delay is running cancels it', () => {
    const r = on();
    r.hold('chrome', true);
    r.hold('chrome', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS - 10);
    r.hold('popup', true);
    vi.advanceTimersByTime(HIDE_DELAY_MS * 3);
    expect(r.visible()).toBe(true);
  });

  it('a pointer resting in the zone while something else lets go keeps it (no hide, no second reveal)', () => {
    const r = on();
    r.hold('focus', true);
    r.hold('zone', true);
    r.hold('focus', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS * 3);
    expect(r.visible()).toBe(true);
  });
});

describe('switching auto-hide on and off', () => {
  it('turning it on hides the chrome at once; turning it off shows it again', () => {
    const r = createReveal({ enabled: false });
    r.setEnabled(true);
    expect(r.visible()).toBe(false);
    r.setEnabled(false);
    expect(r.visible()).toBe(true);
  });

  it('turning it on does not hide chrome something is holding open (the pointer is on it, a popup is open)', () => {
    const r = createReveal({ enabled: false });
    r.hold('popup', true);
    r.setEnabled(true);
    expect(r.visible()).toBe(true);
    r.hold('popup', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
    expect(r.visible()).toBe(false);
  });

  it('forgets a hover on the hot zone across a switch (the zone is removed while it is off)', () => {
    const r = on();
    r.hold('zone', true);
    r.setEnabled(false);
    r.setEnabled(true);
    vi.advanceTimersByTime(REVEAL_DELAY_MS * 10);
    expect(r.visible()).toBe(false);
  });

  it('turning it off cancels a pending hide; setting the same value twice changes nothing', () => {
    const r = on();
    r.hold('chrome', true);
    r.hold('chrome', false);
    r.setEnabled(false);
    r.setEnabled(false);
    vi.advanceTimersByTime(HIDE_DELAY_MS * 3);
    expect(r.visible()).toBe(true);
  });

  it('honours custom delays', () => {
    const r = createReveal({ enabled: true, revealDelay: 10, hideDelay: 20 });
    r.hold('zone', true);
    vi.advanceTimersByTime(10);
    expect(r.visible()).toBe(true);
    r.hold('zone', false);
    vi.advanceTimersByTime(19);
    expect(r.visible()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(r.visible()).toBe(false);
  });
});

describe('subscribers', () => {
  it('are told once per change, never for a no-op, and can unsubscribe', () => {
    const r = on();
    const seen = vi.fn();
    const off = r.subscribe(seen);
    r.hold('chrome', true);
    r.hold('focus', true); // already shown: nothing changes
    expect(seen).toHaveBeenCalledTimes(1);
    r.hold('chrome', false);
    r.hold('focus', false);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
    expect(seen).toHaveBeenCalledTimes(2);
    off();
    r.hold('chrome', true);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('cancel drops a pending reveal or hide, and the controller keeps working afterwards', () => {
    const r = on();
    const seen = vi.fn();
    r.subscribe(seen);
    r.hold('zone', true);
    r.cancel();
    vi.advanceTimersByTime(REVEAL_DELAY_MS * 5);
    expect(r.visible()).toBe(false);
    expect(seen).not.toHaveBeenCalled();
    r.hold('zone', false);
    r.hold('zone', true); // a fresh hover works as usual (React StrictMode unmounts and remounts once in development)
    vi.advanceTimersByTime(REVEAL_DELAY_MS);
    expect(r.visible()).toBe(true);
  });
});
