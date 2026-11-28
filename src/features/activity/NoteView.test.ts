import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileHover } from '@/components/ProfileCard';
import { HoverCard, useSuspendHoverCard } from '@/components/ui/HoverCard';
import { resetHoverGroups } from '@/components/ui/hoverIntent';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { setNowPlayingApiForTesting } from '@/features/nowplaying/hooks';
import { MemoryNowPlayingServer } from '@/features/nowplaying/memoryApi';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import type { Track } from '@/features/nowplaying/track';
import { useAuthStore } from '@/store/useAuthStore';
import { click, mount, run } from '@/test/render';
import { setActivityApiForTesting, useActivityStore } from './hooks';
import { MemoryActivityServer } from './memoryApi';
import { NoteBubble, NoteContent, NotePopover, noteWhen } from './NoteView';
import { usePeopleStore } from './people';
import type { Note } from './types';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const cp = (...codes: number[]) => String.fromCodePoint(...codes);
const song = (over: Partial<Track> = {}): Track => ({
  title: 'Night Drive',
  artist: 'The Tests',
  album: '',
  artworkUrl: null,
  trackUrl: 'https://open.spotify.com/track/abc',
  source: 'spotify',
  ...over,
});
const note = (over: Partial<Note> = {}): Note => ({
  id: 'n1',
  ownerId: OTHER,
  text: 'Shipping the new onboarding today',
  track: null,
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  expiresAt: new Date(Date.now() + 23 * 3_600_000).toISOString(),
  ...over,
});

let unmount: (() => Promise<void>) | null = null;
/** Take down what `show` put up, so another can go up in the same test. */
const drop = async () => {
  await unmount?.();
  unmount = null;
};
const show = async (node: Parameters<typeof mount>[0]) => {
  const m = await mount(node);
  unmount = m.unmount;
  vi.useFakeTimers();
  return m.container;
};

beforeEach(() => {
  setActivityApiForTesting(new MemoryActivityServer().api(ME));
  setCommunityApiForTesting(new MemoryServer().api(ME));
  setNowPlayingApiForTesting(new MemoryNowPlayingServer().api(ME));
  useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: null, name: null } });
  useActivityStore.getState().reset();
  usePeopleStore.setState({ people: { [OTHER]: { name: 'Maya' } } });
  document.documentElement.removeAttribute('data-motion');
  resetHoverGroups();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  useActivityStore.getState().reset();
  setActivityApiForTesting(null);
  setCommunityApiForTesting(null);
  setNowPlayingApiForTesting(null);
  useAuthStore.setState({ status: 'guest', user: null });
  document.documentElement.removeAttribute('data-motion');
});

const advance = (ms: number) => run(() => void vi.advanceTimersByTime(ms));
const pointerOver = (el: Element, pointerType = 'mouse') => run(() => void el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType })));
const pointerOut = (el: Element) => run(() => void el.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' })));
const chipOf = (c: ParentNode) => c.querySelector('.act-bubble') as HTMLElement;
/** The whole note, once it has opened out of the chip (portalled to the body). */
const layer = () => document.body.querySelector('.note-peek') as HTMLElement | null;

describe('the chip opens out into the whole note when it is pointed at for a moment', () => {
  it('nothing happens at once, and after 350 ms of rest the note opens — with its whole text, its song, and how long it has left', async () => {
    const c = await show(createElement(NoteBubble, { note: note({ track: song() }) }));
    await pointerOver(chipOf(c));
    await advance(349);
    expect(layer()).toBeNull();
    await advance(1);
    expect(layer()).not.toBeNull();
    expect(layer()?.getAttribute('data-state')).toBe('open');
    expect(layer()?.textContent).toContain('Shipping the new onboarding today');
    expect(layer()?.textContent).toContain('Night Drive');
    expect(layer()?.textContent).toContain('The Tests');
    expect(layer()?.textContent).toMatch(/1h ago · 2[23]h left/);
    expect(layer()?.querySelector('a')?.getAttribute('href')).toBe('https://open.spotify.com/track/abc');
  });

  it('a pointer that only passes through opens nothing', async () => {
    const c = await show(createElement(NoteBubble, { note: note() }));
    await pointerOver(chipOf(c));
    await advance(250);
    await pointerOut(chipOf(c));
    await advance(5000);
    expect(layer()).toBeNull();
  });

  it('the layer grows out of the chip: it is the card of its own kind (no outline), with the chip’s own place as where it starts', async () => {
    const c = await show(createElement(NoteBubble, { note: note() }));
    // a chip with room above it: the layer sits on it, bottom edges level, and opens out of the chip's rectangle
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.classList.contains('act-bubble')
        ? ({ left: 100, top: 400, width: 88, height: 16, right: 188, bottom: 416, x: 100, y: 400, toJSON: () => ({}) } as DOMRect)
        : ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.className.includes('fixed') ? 80 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.className.includes('fixed') ? 200 : 0;
    });
    await pointerOver(chipOf(c));
    await advance(350);
    const l = layer() as HTMLElement;
    expect(l.getAttribute('data-side')).toBe('top');
    expect(l.hasAttribute('data-grow')).toBe(true);
    // starts as the chip's rectangle inside the layer (the bottom-left 88 × 16 of a 200 × 80 box)
    expect(l.style.getPropertyValue('--hm-from')).toBe('inset(64px 112px 0px 0px round 6px)');
    expect(l.className).not.toMatch(/(^|\s)border(\s|$)/);
    // …and the wrapper that carries it is level with the chip's bottom: 416 - 80
    expect((l.parentElement as HTMLElement).style.transform).toBe('translate(100px, 336px)');
  });

  it('with no room above the chip it opens beside it instead, never over the avatar, and fades in like any card', async () => {
    const c = await show(createElement(NoteBubble, { note: note() }));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.classList.contains('act-bubble')
        ? ({ left: 100, top: 20, width: 88, height: 16, right: 188, bottom: 36, x: 100, y: 20, toJSON: () => ({}) } as DOMRect)
        : ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.className.includes('fixed') ? 80 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.className.includes('fixed') ? 200 : 0;
    });
    await pointerOver(chipOf(c));
    await advance(350);
    expect(layer()?.getAttribute('data-side')).toBe('right');
    expect(layer()?.hasAttribute('data-grow')).toBe(false);
  });

  it('stays while the pointer is on the chip or on the layer, goes a moment after it leaves, with an exit animation first', async () => {
    const c = await show(createElement(NoteBubble, { note: note() }));
    await pointerOver(chipOf(c));
    await advance(350);
    // across from the chip onto the layer that opened on it: no flicker
    await pointerOut(chipOf(c));
    await advance(60);
    await pointerOver(layer() as HTMLElement);
    await advance(5000);
    expect(layer()?.getAttribute('data-state')).toBe('open');
    // off the layer: still there inside the grace, then it fades, then it is gone
    await pointerOut(layer() as HTMLElement);
    await advance(170);
    expect(layer()?.getAttribute('data-state')).toBe('open');
    await advance(20);
    expect(layer()?.getAttribute('data-state')).toBe('closed');
    await advance(200);
    expect(layer()).toBeNull();
  });

  it('with animations reduced it opens and goes without an exit phase', async () => {
    document.documentElement.dataset.motion = 'reduced';
    const c = await show(createElement(NoteBubble, { note: note() }));
    await pointerOver(chipOf(c));
    await advance(350);
    expect(layer()).not.toBeNull();
    await pointerOut(chipOf(c));
    await advance(180);
    expect(layer()).toBeNull();
  });

  it('the note chip answers at once (its fill deepens — CSS), but opens nothing for a touch', async () => {
    const c = await show(createElement(NoteBubble, { note: note() }));
    await pointerOver(chipOf(c), 'touch');
    await advance(2000);
    expect(layer()).toBeNull();
  });

  it('a note with only a song opens as that song; a note with nothing shows no chip at all', async () => {
    const c = await show(createElement(NoteBubble, { note: note({ text: '', track: song({ title: 'Only A Song' }) }) }));
    await pointerOver(chipOf(c));
    await advance(350);
    expect(chipOf(c).textContent).toContain('Only A Song');
    expect(layer()?.textContent).toContain('Only A Song');
    expect(layer()?.querySelectorAll('p')).toHaveLength(1); // (just the line about when — the title is the song row, not a second copy)
    await unmount?.();
    unmount = null;
    const empty = await show(createElement(NoteBubble, { note: note({ text: '   ' }) }));
    expect(empty.innerHTML).toBe('');
  });

  it('shows another person’s text as text, with a long or foreign one kept whole in the layer and cut only on the chip', async () => {
    const long = 'W'.repeat(60);
    const c = await show(createElement(NoteBubble, { note: note({ text: long }) }));
    expect(chipOf(c).querySelector('[data-clip]')?.className).toContain('truncate');
    await pointerOver(chipOf(c));
    await advance(350);
    expect(layer()?.textContent).toContain(long);
    expect(layer()?.querySelector('p')?.className).toContain('break-words');
    await unmount?.();
    unmount = null;

    const rtl = cp(0x5e9, 0x5dc, 0x5d5, 0x5dd, 0x20, 0x5e2, 0x5d5, 0x5dc, 0x5dd);
    const r = await show(createElement(NoteBubble, { note: note({ text: `${rtl} 👩‍💻 <b>x</b>` }) }));
    expect(chipOf(r).querySelector('[data-clip]')?.getAttribute('dir')).toBe('auto'); // starts at the right, with the ellipsis at the left end
    expect(chipOf(r).querySelector('b')).toBeNull();
    expect(chipOf(r).textContent).toContain('<b>x</b>');
  });

  it('with a note that is no longer than a day the time left is shown; the demo friends’ never-expiring notes show only how old they are', () => {
    const now = Date.now();
    expect(noteWhen({ createdAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 23 * 3_600_000).toISOString() }, now)).toMatch(
      /1m ago · 23h left/,
    );
    const demo = noteWhen({ createdAt: new Date(now - 7_200_000).toISOString(), expiresAt: new Date(now + 365 * 86_400_000).toISOString() }, now);
    expect(demo).not.toMatch(/left/);
    expect(demo).toMatch(/2h ago/);
  });
});

describe('a chip inside a button (a chat row): decoration that still opens, and never breaks the row', () => {
  const row = (onRow: () => void, props: Record<string, unknown> = {}) =>
    createElement(
      'button',
      { type: 'button', onClick: onRow, 'data-testid': 'row' },
      createElement('span', { className: 'relative inline-flex' }, createElement(NoteBubble, { note: note(), ...props })),
    );

  it('is a plain span (a button can’t contain a button), named by the note for screen readers, and its layer is for the eyes only', async () => {
    const c = await show(row(() => {}));
    expect(chipOf(c).tagName).toBe('SPAN');
    expect(chipOf(c).querySelector('.sr-only')?.textContent).toBe('Note: ');
    expect(c.querySelector('button button')).toBeNull();
    await pointerOver(chipOf(c));
    await advance(350);
    expect(layer()?.parentElement?.parentElement).not.toBeNull();
    expect((layer() as HTMLElement).getAttribute('aria-hidden')).toBe('true');
    expect((layer() as HTMLElement).hasAttribute('role')).toBe(false);
  });

  it('a click on the chip is a click on the row; a click inside the opened layer is not', async () => {
    const onRow = vi.fn();
    const c = await show(row(onRow));
    await click(chipOf(c));
    expect(onRow).toHaveBeenCalledTimes(1);
    await pointerOver(chipOf(c));
    await advance(350);
    await click(layer()?.querySelector('p') as Element);
    expect(onRow).toHaveBeenCalledTimes(1); // (a portal hands its clicks to its React parents — the row must not open)
  });

  it('hovering the avatar next to it opens nothing: a note is only ever opened by pointing at the chip', async () => {
    const c = await show(createElement('div', null, createElement('span', { 'data-testid': 'avatar' }, 'AR'), createElement(NoteBubble, { note: note() })));
    await pointerOver(c.querySelector('[data-testid="avatar"]') as Element);
    await advance(3000);
    expect(layer()).toBeNull();
  });

  it('peek={false} is a plain chip with nothing to open', async () => {
    const c = await show(createElement(NoteBubble, { note: note(), peek: false }));
    await pointerOver(chipOf(c));
    await advance(3000);
    expect(layer()).toBeNull();
  });
});

describe('a chip that is a button (a profile card, the member list)', () => {
  const button = (c: ParentNode) => c.querySelector('button.act-bubble') as HTMLButtonElement;

  it('is a button named by the note, collapsed, and says so when its layer is open', async () => {
    const c = await show(createElement(NoteBubble, { note: note({ track: song() }), interactive: true }));
    expect(button(c).getAttribute('aria-label')).toBe('Note: Shipping the new onboarding today');
    expect(button(c).getAttribute('aria-expanded')).toBe('false');
    expect(button(c).hasAttribute('aria-controls')).toBe(false);
    await pointerOver(button(c));
    await advance(350);
    expect(button(c).getAttribute('aria-expanded')).toBe('true');
    expect(button(c).getAttribute('aria-controls')).toBe(layer()?.id);
    expect(layer()?.getAttribute('role')).toBe('note');
    expect(layer()?.getAttribute('aria-label')).toBe('Maya’s note');
  });

  it('keyboard focus opens it at once, and it closes shortly after focus leaves', async () => {
    const c = await show(createElement(NoteBubble, { note: note(), interactive: true }));
    await run(() => void button(c).focus());
    expect(layer()).not.toBeNull();
    await run(() => void button(c).blur());
    await advance(130);
    expect(layer()?.getAttribute('data-state')).toBe('closed');
  });

  it('a tap or click opens it at once, and with a finger it stays a while before going by itself', async () => {
    const c = await show(createElement(NoteBubble, { note: note(), interactive: true }));
    await click(button(c));
    expect(layer()).not.toBeNull();
    await advance(3900);
    expect(layer()?.getAttribute('data-state')).toBe('open');
    await advance(200);
    expect(layer()?.getAttribute('data-state')).toBe('closed');
  });

  it('Escape closes it, and is not passed on while it is open (a dialog underneath stays open)', async () => {
    const underneath = vi.fn();
    document.addEventListener('keydown', underneath);
    const c = await show(createElement(NoteBubble, { note: note(), interactive: true }));
    await run(() => void button(c).focus());
    await run(() => void button(c).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(layer()?.getAttribute('data-state')).toBe('closed');
    expect(underneath).not.toHaveBeenCalled();
    document.removeEventListener('keydown', underneath);
  });

  it('a scroll anywhere takes it away, and a press elsewhere does too — but a press inside it does not', async () => {
    const c = await show(createElement(NoteBubble, { note: note(), interactive: true }));
    await click(button(c));
    await run(() => void (layer() as HTMLElement).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    expect(layer()?.getAttribute('data-state')).toBe('open');
    await run(() => void document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    expect(layer()?.getAttribute('data-state')).toBe('closed');
    await advance(200);
    await click(button(c));
    await run(() => void document.body.dispatchEvent(new Event('scroll')));
    expect(layer()?.getAttribute('data-state')).toBe('closed');
  });
});

/** Something small that lives in a hover card's trigger and asks the card to keep still (what the note chip does). */
function Pauser({ onSuspend }: { onSuspend: (release: (() => void) | null) => void }) {
  const suspend = useSuspendHoverCard();
  return createElement(
    'button',
    {
      type: 'button',
      'data-testid': 'pause',
      onClick: () => {
        onSuspend(suspend?.() ?? null);
      },
    },
    'pause',
  );
}

describe('inside a person’s card', () => {
  /** What a chat row does: a hover card on the avatar's wrapper, a chip above the avatar inside it. */
  const avatarWithCard = () =>
    createElement(ProfileHover, {
      person: { name: 'Alex Rivera', username: 'alex', userId: 'alex' },
      // biome-ignore lint/correctness/noChildrenProp: ProfileHover's `children` is a required single element
      children: createElement(
        'span',
        { className: 'inline-flex', 'data-testid': 'trigger' },
        createElement(PersonAvatar, { userId: 'alex', name: 'Alex Rivera', note: 'bubble' }),
      ),
    });
  const wait = (ms: number) => run(() => new Promise<void>((r) => setTimeout(r, ms)));
  const card = () => document.body.querySelector('[role="dialog"][data-hover-card]') as HTMLElement | null;

  it('pointing at the chip opens the note, not the person’s card too; pointing at the avatar still opens the card', async () => {
    const m = await mount(avatarWithCard());
    unmount = m.unmount;
    await wait(200); // the demo friend's note loads
    vi.useFakeTimers();
    const chip = chipOf(m.container);
    expect(chip).not.toBeNull();
    await pointerOver(chip);
    await advance(350);
    expect(layer()).not.toBeNull();
    await advance(3000);
    expect(card()).toBeNull(); // the pointer is on the chip: only the chip's note unfolds
    // off the chip, back on the avatar: the card starts its rest from there
    await pointerOut(chip);
    await advance(300);
    await pointerOver(m.container.querySelector('[data-track-art], .relative.inline-flex.shrink-0 > span') as Element);
    await advance(450);
    expect(card()).not.toBeNull();
  });

  it('a chip inside the open card opens out in place; the card stays, and a press on the note is not a press outside the card', async () => {
    const m = await mount(
      createElement(ProfileHover, {
        person: { name: 'Alex Rivera', username: 'alex', userId: 'alex' },
        // biome-ignore lint/correctness/noChildrenProp: ProfileHover's `children` is a required single element
        children: createElement('span', { 'data-testid': 'name' }, 'Alex'),
      }),
    );
    unmount = m.unmount;
    await wait(100);
    vi.useFakeTimers();
    await pointerOver(m.container.querySelector('[data-testid="name"]') as Element);
    await advance(450);
    expect(card()).not.toBeNull();
    const inCard = chipOf(card() as HTMLElement);
    expect(inCard.tagName).toBe('BUTTON'); // a profile card's chip is a button of its own
    await pointerOver(inCard);
    await advance(350);
    expect(layer()).not.toBeNull();
    expect(card()?.getAttribute('data-state')).toBe('open');
    // it is drawn above the card, as a layer of its own that says whose it is chained to
    const wrapper = layer()?.parentElement;
    expect(wrapper?.getAttribute('data-hover-chain')).toBeTruthy();
    // a press on the note: the card is not "pressed outside"
    await run(() => void (layer() as HTMLElement).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    expect(card()?.getAttribute('data-state')).toBe('open');
    expect(layer()?.getAttribute('data-state')).toBe('open');
    // Escape closes the note first, the card next
    await run(() => void inCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(layer()?.getAttribute('data-state')).toBe('closed');
    expect(card()?.getAttribute('data-state')).toBe('open');
    await run(() => void inCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(card()?.getAttribute('data-state')).toBe('closed');
  });

  it('something small in a hover card’s trigger can ask the card to keep still, and the card comes back when it lets go', async () => {
    let release: (() => void) | null = null;
    const m = await mount(
      createElement(HoverCard, {
        content: createElement('p', null, 'the card'),
        // biome-ignore lint/correctness/noChildrenProp: HoverCard's `children` is a required single element
        children: createElement(
          'span',
          { 'data-testid': 'trigger' },
          createElement(Pauser, {
            onSuspend: (r) => {
              release = r;
            },
          }),
        ),
      }),
    );
    unmount = m.unmount;
    vi.useFakeTimers();
    const trigger = m.container.querySelector('[data-testid="trigger"]') as HTMLElement;
    await click(m.container.querySelector('[data-testid="pause"]') as Element); // paused
    await pointerOver(trigger);
    await advance(2000);
    expect(card()).toBeNull();
    await run(() => void (release as (() => void) | null)?.());
    await pointerOut(trigger);
    await pointerOver(trigger);
    await advance(450);
    expect(card()).not.toBeNull();
  });
});

describe('in a note’s popover (tap mode)', () => {
  it('pointing at the chip gives the quick look; opening the popover takes it away, and closing the popover does not bring it back', async () => {
    const m = await mount(
      createElement(NotePopover, {
        note: note(),
        // biome-ignore lint/correctness/noChildrenProp: NotePopover's `children` is a required single element
        children: createElement(NoteBubble, { note: note(), interactive: true }),
      }),
    );
    unmount = m.unmount;
    vi.useFakeTimers();
    const button = chipOf(m.container) as HTMLButtonElement;
    await pointerOver(button);
    await advance(350);
    expect(layer()).not.toBeNull();
    await click(button); // opens the note's card (heart, comments, reply)
    await advance(200);
    expect(layer()).toBeNull();
    expect(document.body.querySelector('[data-activity="note"]')).not.toBeNull();
    // Escape closes the popover and hands focus back to the chip: that is not someone arriving on it
    await run(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await advance(500);
    await run(() => void button.focus());
    expect(layer()).toBeNull();
  });
});

describe('the words of a note, held to two lines', () => {
  const words = (c: ParentNode) => c.querySelector('p, button[aria-expanded]') as HTMLElement;

  it('are a plain paragraph held to two lines when they fit — nothing to press', async () => {
    const c = await show(createElement(NoteContent, { note: note() }));
    expect(words(c).tagName).toBe('P');
    expect(words(c).className).toContain('line-clamp-2');
    expect(c.querySelector('button')).toBeNull();
  });

  it('become the way to read the rest when they run past the two lines: a tap unfolds them, another folds them again', async () => {
    // a text taller than its two-line box (what a narrow card or an unbroken string does)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(80);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(36);
    const c = await show(createElement(NoteContent, { note: note({ text: 'W'.repeat(60) }) }));
    const b = words(c);
    expect(b.tagName).toBe('BUTTON');
    expect(b.getAttribute('aria-expanded')).toBe('false');
    expect(b.className).toContain('line-clamp-2');
    await click(b);
    expect(words(c).getAttribute('aria-expanded')).toBe('true');
    expect(words(c).className).not.toContain('line-clamp-2');
    expect(words(c).textContent).toBe('W'.repeat(60)); // the whole of it, either way
    await click(words(c));
    expect(words(c).getAttribute('aria-expanded')).toBe('false');
    expect(words(c).className).toContain('line-clamp-2');
  });

  it('can be shown whole from the start (`clamp={false}`), and read in their own direction', async () => {
    const c = await show(createElement(NoteContent, { note: note({ text: cp(0x5e9, 0x5dc, 0x5d5, 0x5dd) }), clamp: false }));
    expect(words(c).className).not.toContain('line-clamp-2');
    expect(words(c).getAttribute('dir')).toBe('auto');
  });
});

describe('PersonAvatar picks the kind of chip', () => {
  const wait = (ms: number) => run(() => new Promise<void>((r) => setTimeout(r, ms)));
  const chipFor = async (note: 'bubble' | 'peek' | 'tap') => {
    const m = await mount(createElement(PersonAvatar, { userId: 'alex', name: 'Alex', note }));
    unmount = m.unmount;
    await wait(200); // the demo friend's note loads
    return chipOf(m.container);
  };

  it('"bubble" is decoration, "peek" a button of its own, "tap" a button that also opens the note’s card', async () => {
    const bubble = await chipFor('bubble');
    expect(bubble.tagName).toBe('SPAN');
    await drop();
    const peek = await chipFor('peek');
    expect(peek.tagName).toBe('BUTTON');
    expect(peek.getAttribute('aria-haspopup')).toBeNull();
    expect(peek.getAttribute('aria-expanded')).toBe('false');
    await drop();
    const tap = await chipFor('tap');
    expect(tap.tagName).toBe('BUTTON');
    expect(tap.getAttribute('aria-haspopup')).not.toBeNull(); // the popover's own trigger props reached the chip
  });

  it('with no note asked for, or none to show, it is the plain avatar it always was', async () => {
    const m = await mount(createElement(PersonAvatar, { userId: 'alex', name: 'Alex' }));
    unmount = m.unmount;
    await wait(200);
    expect(m.container.querySelector('.act-bubble')).toBeNull();
    await drop();
    const none = await mount(createElement(PersonAvatar, { userId: 'sam', name: 'Sam', note: 'peek' }));
    unmount = none.unmount;
    await wait(200);
    expect(none.container.querySelector('.act-bubble')).toBeNull();
  });
});
