import { MotionConfig } from 'motion/react';
import { createElement, type ReactNode, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { setNowPlayingApiForTesting } from '@/features/nowplaying/hooks';
import { MemoryNowPlayingServer } from '@/features/nowplaying/memoryApi';
import { useAuthStore } from '@/store/useAuthStore';
import { click, mount, press, run } from '@/test/render';
import { ActivityDock } from './ActivityDock';
import { tabStops, trapTab } from './ActivitySheet';
import { NOTHING_SEEN } from './entries';
import { setActivityApiForTesting, useActivityStore } from './hooks';
import { MemoryActivityServer } from './memoryApi';
import { usePeopleStore } from './people';
import { ACTIVITY_SEEN_KEY, useActivitySeen } from './seen';

/*
 * Nothing in here waits for a fixed time. The sheet arrives at once (the render helper turns Motion's animations off, and the sheet's
 * controller honours that), the wheel's "new gesture" is a later `timeStamp` on the event rather than a pause, and the one thing that does
 * take a while — the feed coming in from the (in-memory) server — is waited for by `until`: it polls, passes the moment its condition holds,
 * and only fails if that never happens, however busy the machine is.
 */

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

/** Poll (in real time, in small steps) until `check()` holds, then let React finish what the last change started. */
const until = async (check: () => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('gave up waiting: the page never settled');
    await run(() => new Promise<void>((r) => setTimeout(r, 5)));
  }
  await run(async () => {});
};
const feedIn = () => ['ready', 'unavailable', 'error'].includes(useActivityStore.getState().feedStatus);

/** Home's frame, as far as the dock cares: the element that scrolls (with a search box in it) and the dock beside it. */
function Frame({ calm }: { calm?: boolean }): ReactNode {
  const scroller = useRef<HTMLDivElement>(null);
  const frame = createElement(
    'div',
    { 'data-frame': '' },
    createElement('div', { ref: scroller, 'data-scroller': '' }, createElement('input', { 'aria-label': 'Search', id: 'search' })),
    createElement(ActivityDock, { scroller }),
  );
  return calm ? createElement(MotionConfig, { reducedMotion: 'always' }, frame) : frame;
}

let server: MemoryActivityServer;
let unmount: (() => Promise<void>) | null = null;
/** Mount Home's frame and wait for the feed the dock asks for. */
const show = async (calm = false) => {
  const m = await mount(createElement(Frame, { calm }));
  unmount = m.unmount;
  await until(feedIn);
  return m.container;
};
const handle = (c: HTMLElement) => c.querySelector('[data-activity-handle]') as HTMLButtonElement;
const sheet = () => document.querySelector('[data-activity-sheet]') as HTMLElement | null;
const scroller = (c: HTMLElement) => c.querySelector('[data-scroller]') as HTMLElement;
const nameOf = (c: HTMLElement) => handle(c).getAttribute('aria-label');
/** A wheel event that happened at `t` ms (a later `t` is a later gesture; no waiting involved). */
const wheelAt = (page: Element, deltaY: number, t: number) =>
  run(() => {
    const e = new WheelEvent('wheel', { deltaY, bubbles: true });
    Object.defineProperty(e, 'timeStamp', { value: t });
    page.dispatchEvent(e);
  });

beforeEach(() => {
  server = new MemoryActivityServer();
  setActivityApiForTesting(server.api(ME));
  setCommunityApiForTesting(new MemoryServer().api(ME));
  setNowPlayingApiForTesting(new MemoryNowPlayingServer().api(ME));
  useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: null, name: null } });
  useActivityStore.getState().reset();
  useActivitySeen.setState({ seen: NOTHING_SEEN });
  usePeopleStore.setState({ people: { [OTHER]: { name: 'Maya' } } });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  useActivityStore.getState().reset();
  setActivityApiForTesting(null);
  setCommunityApiForTesting(null);
  setNowPlayingApiForTesting(null);
  useAuthStore.setState({ status: 'guest', user: null });
});

describe('the handle at the foot of Home', () => {
  it('is a button named Activity that opens a dialog; closed, the sheet is not in the page at all', async () => {
    const c = await show();
    const h = handle(c);
    expect(h.getAttribute('aria-label')).toBe('Activity');
    expect(h.getAttribute('aria-haspopup')).toBe('dialog');
    expect(h.getAttribute('aria-expanded')).toBe('false');
    expect(sheet()).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull(); // (a closed sheet must not look like an open dialog to the omnibox’s focus rules)
    expect(scroller(c).hasAttribute('inert')).toBe(false);
  });

  it('says how much is new in its name', async () => {
    server.seedNote(OTHER, 'hello', null, 60_000, 'everyone');
    const c = await show();
    expect(nameOf(c)).toBe('Activity, 1 new');
    expect(handle(c).textContent).toContain('1');
  });

  it('is not there when notes are not available on this server (the feature quietly shows nothing)', async () => {
    server.available = false;
    const c = await show();
    expect(useActivityStore.getState().feedStatus).toBe('unavailable');
    expect(handle(c)).toBeNull();
  });
});

describe('opening', () => {
  it('a click opens it: a modal dialog named by its title, with focus on the title, the page behind inert and hidden, the handle out of reach', async () => {
    const c = await show();
    await click(handle(c));
    const s = sheet() as HTMLElement;
    expect(s.getAttribute('role')).toBe('dialog');
    expect(s.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(s.getAttribute('aria-labelledby') ?? '') as HTMLElement;
    expect(title.textContent).toBe('Activity');
    expect(document.activeElement).toBe(title);
    expect(scroller(c).hasAttribute('inert')).toBe(true);
    expect(scroller(c).getAttribute('aria-hidden')).toBe('true');
    expect(handle(c).getAttribute('aria-expanded')).toBe('true');
    expect(handle(c).closest('[inert]')).not.toBeNull();
  });

  it('the arrow up on the handle opens it (Enter and Space are a button’s own click)', async () => {
    const c = await show();
    await press(handle(c), 'ArrowUp');
    expect(sheet()).not.toBeNull();
  });

  it('the A key opens and closes it — but not while typing, and not behind another dialog', async () => {
    const c = await show();
    const key = (target: Element = document.body) => press(target, 'a');
    await key(c.querySelector('#search') as HTMLElement); // typing in the search box
    expect(sheet()).toBeNull();
    await key();
    expect(sheet()).not.toBeNull();
    await key();
    expect(sheet()).toBeNull();
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    document.body.append(modal);
    await key();
    expect(sheet()).toBeNull();
  });

  it('a push of the wheel at the end of the page opens it; away from the end it does not', async () => {
    const c = await show();
    const page = scroller(c);
    // a page with more to scroll
    Object.defineProperty(page, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(page, 'clientHeight', { value: 400, configurable: true });
    page.scrollTop = 0;
    await wheelAt(page, 120, 1000);
    expect(sheet()).toBeNull();
    // …and once it is at its end, in a gesture of its own
    page.scrollTop = 600;
    await wheelAt(page, 120, 2000);
    expect(sheet()).not.toBeNull();
  });
});

describe('the wheel leaves the page alone while something on it is open', () => {
  it('a push with the search suggestions showing does not open the sheet', async () => {
    const c = await show();
    const page = scroller(c);
    const open = document.createElement('input');
    open.setAttribute('role', 'combobox');
    open.setAttribute('aria-expanded', 'true');
    page.append(open);
    await wheelAt(page, 300, 1000);
    expect(sheet()).toBeNull();
    open.setAttribute('aria-expanded', 'false');
    await wheelAt(page, 300, 2000); // a new gesture
    expect(sheet()).not.toBeNull();
  });
});

describe('closing', () => {
  const opened = async (calm = false) => {
    const c = await show(calm);
    await click(handle(c));
    return c;
  };

  it('Escape closes it: the sheet goes, the page is back, focus returns to the handle', async () => {
    const c = await opened();
    await press(document.activeElement as Element, 'Escape');
    expect(sheet()).toBeNull();
    expect(scroller(c).hasAttribute('inert')).toBe(false);
    expect(scroller(c).hasAttribute('aria-hidden')).toBe(false);
    expect(document.activeElement).toBe(handle(c));
    expect(handle(c).getAttribute('aria-expanded')).toBe('false');
  });

  it('the chevron in the header closes it, and focus returns to the handle', async () => {
    const c = await opened();
    await click(sheet()?.querySelector('button[aria-label="Close"]') as HTMLElement);
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(handle(c));
  });

  it('a tap on the grabber at the top of the sheet closes it too (the pointer’s way out, beside the chevron)', async () => {
    const c = await opened();
    await click(sheet()?.querySelector('[data-grabber]') as HTMLElement);
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(handle(c));
  });

  it('Escape works even when focus has been lost (the control that had it went away)', async () => {
    const c = await opened();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    await run(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(sheet()).toBeNull();
    expect(handle(c)).not.toBeNull();
  });

  it('Tab with focus lost brings it back into the sheet instead of on to the page behind', async () => {
    await opened();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    await press(document.body, 'Tab');
    expect(sheet()?.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('Escape in another dialog is that dialog’s: it does not close the sheet', async () => {
    await opened();
    const other = document.createElement('div');
    other.setAttribute('role', 'dialog');
    other.tabIndex = -1;
    document.body.append(other);
    other.focus();
    await run(() => void other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(sheet()).not.toBeNull();
  });

  it('focus stays in the sheet: Tab from the last control goes to the first, Shift+Tab from the title to the last', async () => {
    await opened();
    const s = sheet() as HTMLElement;
    const stops = tabStops(s);
    const first = stops[0] as HTMLElement;
    const last = stops.at(-1) as HTMLElement;
    last.focus();
    await press(last, 'Tab');
    expect(document.activeElement).toBe(first);
    await press(document.getElementById(s.getAttribute('aria-labelledby') ?? '') as HTMLElement, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('with reduced motion it is the same, only without the travel: still opens and closes, and the handle says so', async () => {
    const c = await opened(true);
    expect(handle(c).getAttribute('data-motion')).toBe('off');
    expect(sheet()?.getAttribute('role')).toBe('dialog');
    await press(document.activeElement as Element, 'Escape');
    expect(sheet()).toBeNull();
  });
});

/** Home's frame, with the dock switched on and off the way a Settings change (made in another tab) or a sign-out does it. */
let setDock: (on: boolean) => void = () => {};
function Switchable(): ReactNode {
  const [on, set] = useState(true);
  setDock = set;
  const page = useRef<HTMLDivElement>(null);
  return createElement(
    'div',
    null,
    createElement('div', { ref: page, 'data-scroller': '' }, createElement('input', { 'aria-label': 'Search', id: 'search' })),
    on ? createElement(ActivityDock, { scroller: page }) : null,
  );
}

describe('Home keeps its page when the dock goes while the sheet is open', () => {
  const showSwitchable = async () => {
    const m = await mount(createElement(Switchable));
    unmount = m.unmount;
    await until(feedIn);
    return m.container;
  };

  it('Activity switched off with the sheet open: the sheet goes and the page is as it was — not inert, not hidden from assistive technology, drawn', async () => {
    const c = await showSwitchable();
    await click(handle(c));
    const page = scroller(c);
    expect(page.hasAttribute('inert')).toBe(true);
    await run(() => setDock(false));
    expect(sheet()).toBeNull();
    expect(page.hasAttribute('inert')).toBe(false);
    expect(page.hasAttribute('aria-hidden')).toBe(false);
    expect(page.style.visibility).toBe('');
    expect(document.querySelector('[inert]')).toBeNull();
    // and nothing it asked for is still asked for: its keys are gone with it
    await press(document.body, 'a');
    expect(sheet()).toBeNull();
    await run(() => setDock(true));
    expect(handle(c)).not.toBeNull(); // (switched back on: a fresh, closed handle)
    expect(sheet()).toBeNull();
  });

  it('closed or open, leaving takes its listeners with it (the keys, the wheel, the touch handlers)', async () => {
    const added: string[] = [];
    const removed: string[] = [];
    const targets = [window, document] as EventTarget[];
    const spies = targets.flatMap((t) => {
      const add = t.addEventListener.bind(t);
      const remove = t.removeEventListener.bind(t);
      return [
        vi.spyOn(t, 'addEventListener').mockImplementation(((type: string, l: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
          added.push(type);
          add(type, l, o);
        }) as typeof t.addEventListener),
        vi.spyOn(t, 'removeEventListener').mockImplementation(((type: string, l: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
          removed.push(type);
          remove(type, l, o);
        }) as typeof t.removeEventListener),
      ];
    });
    try {
      const c = await showSwitchable();
      await click(handle(c)); // open: the Escape / Tab fallback on the document comes too
      expect(sheet()).not.toBeNull();
      await run(() => setDock(false));
      const left = (type: string) => added.filter((t) => t === type).length - removed.filter((t) => t === type).length;
      expect(left('keydown'), 'keydown listeners left behind').toBeLessThanOrEqual(0);
      expect(left('resize'), 'resize listeners left behind').toBeLessThanOrEqual(0);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});

describe('what is new', () => {
  it('opening the sheet marks what was shown as seen, for the next visit as well', async () => {
    server.seedNote(OTHER, 'hello', null, 60_000, 'everyone');
    const c = await show();
    expect(nameOf(c)).toBe('Activity, 1 new');
    await click(handle(c));
    const stored = JSON.parse(localStorage.getItem(ACTIVITY_SEEN_KEY) ?? '{}');
    expect(stored.notesAt).toBeGreaterThan(0);
    await press(document.activeElement as Element, 'Escape');
    expect(nameOf(c)).toBe('Activity');
    // another visit: the page starts from what was remembered
    await unmount?.();
    unmount = null;
    useActivitySeen.getState().reload();
    useActivityStore.getState().reset();
    const again = await show();
    expect(useActivityStore.getState().feed).toHaveLength(1); // (the note is there, and it is not counted as new)
    expect(nameOf(again)).toBe('Activity');
  });

  it('nothing is written until something has been looked at', () => {
    expect(localStorage.getItem(ACTIVITY_SEEN_KEY)).toBeNull();
  });

  it('a note that arrives later is new again', async () => {
    const c = await show();
    await click(handle(c));
    await press(document.activeElement as Element, 'Escape');
    expect(nameOf(c)).toBe('Activity');
    server.seedNote(OTHER, 'later', null, 1000, 'everyone');
    await run(() => useActivityStore.getState().refreshFeed());
    await until(() => nameOf(c) === 'Activity, 1 new');
  });
});

describe('trapTab', () => {
  const panel = () => {
    const p = document.createElement('div');
    p.tabIndex = -1;
    p.innerHTML = '<h2 tabindex="-1">T</h2><button id="a">a</button><button id="b" disabled>b</button><button id="c">c</button>';
    document.body.append(p);
    return p;
  };
  const key = (shiftKey = false) => {
    const calls: number[] = [];
    return { event: { key: 'Tab', shiftKey, preventDefault: () => calls.push(1) }, prevented: () => calls.length > 0 };
  };
  const at = (p: HTMLElement, id: string) => p.querySelector(`#${id}`) as HTMLElement;

  it('wraps at the ends and leaves the middle to the browser', () => {
    const p = panel();
    const fwd = key();
    trapTab(fwd.event, p, at(p, 'c'));
    expect(fwd.prevented()).toBe(true);
    expect(document.activeElement).toBe(at(p, 'a'));
    const mid = key();
    trapTab(mid.event, p, at(p, 'a'));
    expect(mid.prevented()).toBe(false);
    const back = key(true);
    trapTab(back.event, p, at(p, 'a'));
    expect(back.prevented()).toBe(true);
    expect(document.activeElement).toBe(at(p, 'c'));
    const fromTitle = key(true);
    trapTab(fromTitle.event, p, p.querySelector('h2'));
    expect(fromTitle.prevented()).toBe(true);
    expect(document.activeElement).toBe(at(p, 'c'));
  });

  it('brings focus back from outside, and ignores other keys', () => {
    const p = panel();
    const outside = key();
    trapTab(outside.event, p, document.body);
    expect(outside.prevented()).toBe(true);
    expect(document.activeElement).toBe(at(p, 'a'));
    const other = { key: 'Enter', shiftKey: false, preventDefault: () => expect.unreachable() };
    trapTab(other, p, at(p, 'c'));
  });
});
