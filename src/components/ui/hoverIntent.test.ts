import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDismissStack, createHoverIntent, HOVER_TIMING, type HoverIntentOptions, resetHoverGroups } from './hoverIntent';

beforeEach(() => {
  vi.useFakeTimers();
  resetHoverGroups();
});
afterEach(() => {
  vi.useRealTimers();
});

/** An intent plus the log of what it announced. */
function make(over: Partial<HoverIntentOptions> = {}) {
  const log: Array<[boolean, string]> = [];
  const intent = createHoverIntent({ openDelay: 400, closeDelay: 180, blurDelay: 100, onChange: (open, reason) => log.push([open, reason]), ...over });
  return { intent, log };
}
const wait = (ms: number) => vi.advanceTimersByTime(ms);

describe('opening', () => {
  it('waits for the pointer to rest: nothing opens before the delay, then it opens as "hover"', () => {
    const { intent, log } = make();
    intent.enter();
    wait(399);
    expect(intent.isOpen).toBe(false);
    wait(1);
    expect(intent.isOpen).toBe(true);
    expect(log).toEqual([[true, 'hover']]);
  });

  it('a pointer that merely passes through never opens it', () => {
    const { intent, log } = make();
    intent.enter();
    wait(150);
    intent.leave();
    wait(5000);
    expect(log).toEqual([]);
    expect(intent.isOpen).toBe(false);
  });

  it('sweeping across several triggers opens none of them', () => {
    const a = make({ group: 'cards' });
    const b = make({ group: 'cards' });
    const c = make({ group: 'cards' });
    for (const t of [a, b, c]) {
      t.intent.enter();
      wait(120);
      t.intent.leave();
    }
    wait(2000);
    expect([a.log, b.log, c.log]).toEqual([[], [], []]);
  });

  it('keyboard focus opens it at once, with no rest time', () => {
    const { intent, log } = make();
    intent.focus();
    expect(intent.isOpen).toBe(true);
    expect(log).toEqual([[true, 'focus']]);
  });

  it('a tap or click opens it at once', () => {
    const { intent, log } = make();
    intent.toggle();
    expect(intent.isOpen).toBe(true);
    expect(log).toEqual([[true, 'press']]);
  });

  it('entering again while a rest is pending does not restart the wait', () => {
    const { intent } = make();
    intent.enter('pointer');
    wait(300);
    intent.enter('content');
    wait(100);
    expect(intent.isOpen).toBe(true);
  });

  it('does nothing twice: entering an open one announces nothing more', () => {
    const { intent, log } = make();
    intent.enter();
    wait(400);
    intent.enter('content');
    wait(1000);
    expect(log).toHaveLength(1);
  });
});

describe('closing', () => {
  it('closes after the grace, not before', () => {
    const { intent, log } = make();
    intent.enter();
    wait(400);
    intent.leave();
    wait(179);
    expect(intent.isOpen).toBe(true);
    wait(1);
    expect(intent.isOpen).toBe(false);
    expect(log.at(-1)).toEqual([false, 'left']);
  });

  it('moving from the trigger into the card never flickers it shut', () => {
    const { intent, log } = make();
    intent.enter('pointer');
    wait(400);
    intent.leave('pointer'); // out of the trigger…
    wait(100); // …crossing the gap…
    intent.enter('content'); // …onto the card
    wait(5000);
    expect(intent.isOpen).toBe(true);
    expect(log).toEqual([[true, 'hover']]);
    intent.leave('content');
    wait(180);
    expect(intent.isOpen).toBe(false);
  });

  it('coming back to the trigger within the grace keeps it open', () => {
    const { intent } = make();
    intent.enter();
    wait(400);
    intent.leave();
    wait(100);
    intent.enter();
    wait(1000);
    expect(intent.isOpen).toBe(true);
  });

  it('stays open while focus is inside, even with the pointer gone; closes shortly after focus leaves', () => {
    const { intent } = make();
    intent.enter();
    wait(400);
    intent.focus();
    intent.leave();
    wait(5000);
    expect(intent.isOpen).toBe(true);
    intent.blur();
    wait(99);
    expect(intent.isOpen).toBe(true);
    wait(1);
    expect(intent.isOpen).toBe(false);
  });

  it('stays open while the pointer is on the card even if it has left the trigger', () => {
    const { intent } = make();
    intent.enter('pointer');
    wait(400);
    intent.enter('content');
    intent.leave('pointer');
    wait(10_000);
    expect(intent.isOpen).toBe(true);
  });

  it('a leave with no enter before it changes nothing (a touch that never counted as hovering)', () => {
    const { intent } = make();
    intent.toggle(); // opened by a tap
    intent.leave('pointer');
    wait(179);
    expect(intent.isOpen).toBe(true); // still on the tap's own grace
  });

  it('a blur with no focus before it does not cut a longer grace short', () => {
    const { intent } = make({ closeDelay: HOVER_TIMING.menuLinger });
    intent.enter();
    wait(400);
    intent.leave();
    wait(1000);
    intent.blur();
    wait(2999);
    expect(intent.isOpen).toBe(true);
    wait(1);
    expect(intent.isOpen).toBe(false);
  });

  it('close() is immediate whatever holds it, and it only opens again on a fresh enter', () => {
    const { intent, log } = make();
    intent.enter();
    wait(400);
    intent.close('escape');
    expect(intent.isOpen).toBe(false);
    expect(log.at(-1)).toEqual([false, 'escape']);
    wait(5000);
    expect(intent.isOpen).toBe(false); // the pointer never left, and nothing reopened it
    intent.leave();
    intent.enter();
    wait(400);
    expect(intent.isOpen).toBe(true);
  });

  it('close() cancels a rest that is still pending', () => {
    const { intent } = make();
    intent.enter();
    wait(200);
    intent.close('scroll');
    wait(1000);
    expect(intent.isOpen).toBe(false);
  });

  it('a card taken out of the page while the pointer was on it (Escape) does not pin the next opening: its hold goes with it', () => {
    const { intent } = make();
    intent.enter('pointer');
    wait(400);
    intent.enter('content'); // the pointer moves from the trigger onto the card…
    intent.leave('pointer');
    intent.close('escape'); // …Escape takes the card away, and no "pointer left" is ever heard from it
    // later the trigger is pointed at again, and left
    intent.enter('pointer');
    wait(400);
    expect(intent.isOpen).toBe(true);
    intent.leave('pointer');
    wait(180);
    expect(intent.isOpen).toBe(false); // (with the old card's hold still counted it would have stayed open for ever)
  });

  it('a click that closes it while the pointer is still on the trigger keeps the pointer counted (it really is still there)', () => {
    const { intent } = make();
    intent.enter('pointer');
    wait(400);
    intent.toggle(); // closed by a click
    expect(intent.isOpen).toBe(false);
    intent.toggle(); // opened again by another
    wait(10_000);
    expect(intent.isOpen).toBe(true); // the pointer is on it, so nothing starts the grace
  });
});

describe('a tap that opens it with no pointer on it', () => {
  it('goes after the usual grace, or after the one it is given', () => {
    const a = make();
    a.intent.toggle();
    wait(179);
    expect(a.intent.isOpen).toBe(true);
    wait(1);
    expect(a.intent.isOpen).toBe(false);

    const b = make();
    b.intent.toggle(HOVER_TIMING.menuLinger);
    wait(HOVER_TIMING.menuLinger - 1);
    expect(b.intent.isOpen).toBe(true);
    wait(1);
    expect(b.intent.isOpen).toBe(false);
  });
});

describe('the note chip', () => {
  const chip = () => make({ openDelay: HOVER_TIMING.chipOpen, closeDelay: HOVER_TIMING.close, group: 'note-chip' });

  it('opens after 350 ms of rest — a pointer passing through opens nothing — and closes after the usual grace', () => {
    expect(HOVER_TIMING.chipOpen).toBe(350);
    const { intent, log } = chip();
    intent.enter();
    wait(349);
    expect(intent.isOpen).toBe(false);
    wait(1);
    expect(intent.isOpen).toBe(true);
    intent.leave();
    wait(HOVER_TIMING.close - 1);
    expect(intent.isOpen).toBe(true);
    wait(1);
    expect(intent.isOpen).toBe(false);
    expect(log).toEqual([
      [true, 'hover'],
      [false, 'left'],
    ]);

    const passing = chip();
    passing.intent.enter();
    wait(200);
    passing.intent.leave();
    wait(5000);
    expect(passing.log).toEqual([]);
  });

  it('moving from the chip onto the note that grew out of it never flickers it shut', () => {
    const { intent, log } = chip();
    intent.enter('pointer');
    wait(350);
    intent.leave('pointer'); // the note appeared on top of the chip: the pointer is on it now
    wait(60);
    intent.enter('content');
    wait(5000);
    expect(intent.isOpen).toBe(true);
    expect(log).toEqual([[true, 'hover']]);
  });

  it('is its own group: an open profile card and an open chip do not close each other', () => {
    const card = make({ group: 'hover-card' });
    const c = chip();
    card.intent.focus();
    c.intent.focus();
    expect(card.intent.isOpen && c.intent.isOpen).toBe(true);
  });

  it('only one chip is open at a time', () => {
    const a = chip();
    const b = chip();
    a.intent.focus();
    b.intent.focus();
    expect(a.intent.isOpen).toBe(false);
    expect(b.intent.isOpen).toBe(true);
  });
});

describe('the long-lived pill (reply / comment)', () => {
  const pill = () => make({ openDelay: HOVER_TIMING.menuOpen, closeDelay: HOVER_TIMING.menuLinger });

  it('opens after a short rest, and stays 4 seconds after the pointer leaves', () => {
    const { intent } = pill();
    intent.enter();
    wait(HOVER_TIMING.menuOpen);
    expect(intent.isOpen).toBe(true);
    intent.leave();
    wait(HOVER_TIMING.menuLinger - 1);
    expect(intent.isOpen).toBe(true);
    wait(1);
    expect(intent.isOpen).toBe(false);
  });

  it('stays open as long as the pointer is on it, however long', () => {
    const { intent } = pill();
    intent.enter();
    wait(HOVER_TIMING.menuOpen);
    wait(60_000);
    expect(intent.isOpen).toBe(true);
  });

  it('poke() starts the 4 seconds again when nothing holds it', () => {
    const { intent } = pill();
    intent.toggle(); // a tap: nothing holds it
    wait(3000);
    intent.poke();
    wait(3999);
    expect(intent.isOpen).toBe(true);
    wait(1);
    expect(intent.isOpen).toBe(false);
  });

  it('a tap toggles: open, then closed; and a tap-opened one goes by itself after the grace', () => {
    const { intent, log } = pill();
    intent.toggle();
    expect(intent.isOpen).toBe(true);
    intent.toggle();
    expect(intent.isOpen).toBe(false);
    expect(log.map((l) => l[1])).toEqual(['press', 'press']);
    intent.toggle();
    wait(HOVER_TIMING.menuLinger);
    expect(intent.isOpen).toBe(false);
    expect(log.at(-1)).toEqual([false, 'left']);
  });

  it('a click with the mouse on it stays open (the pointer holds it) instead of leaving by itself', () => {
    const { intent } = pill();
    intent.enter();
    wait(HOVER_TIMING.menuOpen);
    intent.toggle();
    intent.toggle();
    wait(HOVER_TIMING.menuLinger * 3);
    expect(intent.isOpen).toBe(true);
  });
});

describe('one at a time', () => {
  it('opening one closes the open one of the same group, at once', () => {
    const a = make({ group: 'cards' });
    const b = make({ group: 'cards' });
    a.intent.enter();
    wait(400);
    expect(a.intent.isOpen).toBe(true);
    b.intent.enter();
    wait(400);
    expect(b.intent.isOpen).toBe(true);
    expect(a.intent.isOpen).toBe(false);
    expect(a.log.at(-1)).toEqual([false, 'replaced']);
  });

  it('different groups do not know each other (a pill and a profile card can both be open)', () => {
    const card = make({ group: 'cards' });
    const menu = make({ group: 'menus' });
    card.intent.focus();
    menu.intent.focus();
    expect(card.intent.isOpen && menu.intent.isOpen).toBe(true);
  });

  it('an intent with no group never closes another', () => {
    const a = make();
    const b = make();
    a.intent.focus();
    b.intent.focus();
    expect(a.intent.isOpen && b.intent.isOpen).toBe(true);
  });

  it('after the first one closes by itself, a later one opens normally', () => {
    const a = make({ group: 'cards' });
    const b = make({ group: 'cards' });
    a.intent.enter();
    wait(400);
    a.intent.leave();
    wait(180);
    b.intent.enter();
    wait(400);
    expect(b.intent.isOpen).toBe(true);
    expect(a.log).toEqual([
      [true, 'hover'],
      [false, 'left'],
    ]);
  });
});

describe('housekeeping', () => {
  it('cancel() stops every timer silently and leaves the intent usable', () => {
    const { intent, log } = make({ group: 'cards' });
    intent.enter();
    wait(200);
    intent.cancel();
    wait(5000);
    expect(log).toEqual([]);
    intent.enter();
    wait(400);
    expect(intent.isOpen).toBe(true);
  });

  it('configure() changes the timings for the next hover', () => {
    const { intent } = make();
    intent.configure({ openDelay: 50 });
    intent.enter();
    wait(50);
    expect(intent.isOpen).toBe(true);
  });

  it('the shared timings are the ones the brief names', () => {
    expect(HOVER_TIMING.cardOpen).toBeGreaterThanOrEqual(350);
    expect(HOVER_TIMING.cardOpen).toBeLessThanOrEqual(450);
    expect(HOVER_TIMING.tooltipOpen).toBe(500);
    expect(HOVER_TIMING.close).toBeGreaterThanOrEqual(150);
    expect(HOVER_TIMING.close).toBeLessThanOrEqual(200);
    expect(HOVER_TIMING.menuLinger).toBe(4000);
    expect(HOVER_TIMING.exitMs).toBeLessThan(HOVER_TIMING.enterMs);
    // the chip opens a touch sooner than a card, and what travels (grows out of its anchor) takes longer than a plain fade
    expect(HOVER_TIMING.chipOpen).toBeLessThan(HOVER_TIMING.cardOpen);
    expect(HOVER_TIMING.growMs).toBeGreaterThan(HOVER_TIMING.enterMs);
  });
});

describe('Escape', () => {
  it('goes to the most recently opened thing first, one at a time, and says when there is nothing left', () => {
    const stack = createDismissStack();
    const closed: string[] = [];
    stack.push(() => closed.push('card'));
    stack.push(() => closed.push('pill'));
    expect(stack.dismissTop()).toBe(true);
    expect(closed).toEqual(['pill']);
    expect(stack.dismissTop()).toBe(true);
    expect(closed).toEqual(['pill', 'card']);
    expect(stack.dismissTop()).toBe(false);
  });

  it('something that closed by itself takes itself off the stack', () => {
    const stack = createDismissStack();
    const closed: string[] = [];
    stack.push(() => closed.push('card'));
    const off = stack.push(() => closed.push('pill'));
    off();
    expect(stack.size).toBe(1);
    stack.dismissTop();
    expect(closed).toEqual(['card']);
  });
});
