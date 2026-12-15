import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHoverGroups } from '@/components/ui/hoverIntent';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { setNowPlayingApiForTesting } from '@/features/nowplaying/hooks';
import { MemoryNowPlayingServer } from '@/features/nowplaying/memoryApi';
import { useAuthStore } from '@/store/useAuthStore';
import { click, mount, run } from '@/test/render';
import { ActivityCard } from './ActivityCard';
import { setActivityApiForTesting, useActivityStore } from './hooks';
import { MemoryActivityServer } from './memoryApi';
import { usePeopleStore } from './people';
import { refKey, type SubjectRef } from './types';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

let server: MemoryActivityServer;
let unmount: (() => Promise<void>) | null = null;
/** Take down what `card` put up, so another can go up in the same test. */
const drop = async () => {
  await unmount?.();
  unmount = null;
};

beforeEach(() => {
  server = new MemoryActivityServer();
  setActivityApiForTesting(server.api(ME));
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
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  useActivityStore.getState().reset();
  setActivityApiForTesting(null);
  setCommunityApiForTesting(null);
  setNowPlayingApiForTesting(null);
  useAuthStore.setState({ status: 'guest', user: null });
});

const note = (ownerId: string): SubjectRef => ({ ownerId, kind: 'note', key: 'n1' });
const song = (ownerId: string): SubjectRef => ({ ownerId, kind: 'listening', key: 'spotify|night drive|the tests' });

type Extra = { more?: unknown; as?: 'div' | 'article' | 'section'; density?: 'compact' | 'comfortable'; inline?: boolean; meta?: string; className?: string };
const card = async (subject: SubjectRef, extra: Extra = {}) => {
  const m = await mount(
    createElement(
      ActivityCard,
      {
        subject,
        context: { kind: subject.kind === 'note' ? 'note' : 'listening', text: 'hello' },
        ownerName: 'Maya',
        what: 'Maya’s note',
        label: 'Maya’s note',
        testId: 'card',
        ...extra,
      } as never,
      createElement('p', { id: 'words' }, 'hello there'),
      createElement('a', { id: 'link', href: 'https://example.com' }, 'a link'),
    ),
  );
  unmount = m.unmount;
  vi.useFakeTimers();
  return m.container.querySelector('[data-testid="card"]') as HTMLElement;
};
const advance = (ms: number) => run(() => void vi.advanceTimersByTime(ms));
const pointerOver = (el: Element) => run(() => void el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })));
const pointerOut = (el: Element) => run(() => void el.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' })));
const pill = (c: HTMLElement) => c.querySelector('[data-activity-pill]') as HTMLElement | null;
const trigger = (c: HTMLElement) => c.querySelector('button[data-act-trigger]') as HTMLButtonElement;
const labels = (c: HTMLElement) => [...(pill(c)?.querySelectorAll('button') ?? [])].map((b) => b.textContent);

describe('the card at rest', () => {
  it('is a soft tile with no outline, the heart on it, and neither Reply nor Comment drawn anywhere', async () => {
    const c = await card(note(OTHER));
    expect(c.className).toContain('soft-surface');
    expect(c.className).not.toMatch(/\bborder\b/);
    expect(c.querySelector('button[aria-pressed]')?.getAttribute('aria-label')).toBe('Like Maya’s note');
    expect(pill(c)).toBeNull();
    expect(c.textContent).not.toMatch(/Reply|Comment/);
  });

  it('has one hidden button for the keyboard, named for what it does, collapsed', async () => {
    const c = await card(note(OTHER));
    expect(trigger(c).textContent).toBe('Actions for Maya’s note');
    expect(trigger(c).getAttribute('aria-expanded')).toBe('false');
    expect(trigger(c).className).toContain('sr-only');
    expect(trigger(c).getAttribute('aria-controls')).toBeNull();
  });
});

describe('pointing at it', () => {
  it('shows the pill only after the pointer has rested (300 ms), animated in', async () => {
    const c = await card(note(OTHER));
    await pointerOver(c);
    await advance(299);
    expect(pill(c)).toBeNull();
    await advance(1);
    expect(pill(c)).not.toBeNull();
    expect(pill(c)?.getAttribute('data-state')).toBe('open');
    expect(pill(c)?.className).toContain('hover-layer');
    expect(labels(c)).toEqual(['Reply', 'Comment']);
    expect(trigger(c).getAttribute('aria-expanded')).toBe('true');
    expect(trigger(c).getAttribute('aria-controls')).toBe(pill(c)?.id);
  });

  it('a pointer passing through shows nothing', async () => {
    const c = await card(note(OTHER));
    await pointerOver(c);
    await advance(200);
    await pointerOut(c);
    await advance(10_000);
    expect(pill(c)).toBeNull();
  });

  it('stays for about 4 seconds after the pointer leaves — and as long as it is on it', async () => {
    const c = await card(note(OTHER));
    await pointerOver(c);
    await advance(300);
    await pointerOut(c);
    await advance(3900);
    expect(pill(c)?.getAttribute('data-state')).toBe('open');
    await advance(100);
    expect(pill(c)?.getAttribute('data-state')).toBe('closed'); // fading out…
    await advance(200);
    expect(pill(c)).toBeNull(); // …gone

    await pointerOver(c);
    await advance(300);
    await advance(60_000); // the pointer is on it: it stays
    expect(pill(c)?.getAttribute('data-state')).toBe('open');
  });

  it('with animations reduced it goes without an exit phase', async () => {
    document.documentElement.dataset.motion = 'reduced';
    const c = await card(note(OTHER));
    await pointerOver(c);
    await advance(300);
    await pointerOut(c);
    await advance(4000);
    expect(pill(c)).toBeNull();
  });

  it('only one pill is open at a time', async () => {
    const m = await mount(
      createElement(
        'div',
        null,
        createElement(ActivityCard, { subject: note(OTHER), context: { kind: 'note' }, ownerName: 'Maya', what: 'Maya’s note', testId: 'a' } as never, 'one'),
        createElement(ActivityCard, { subject: note(OTHER), context: { kind: 'note' }, ownerName: 'Maya', what: 'Maya’s note', testId: 'b' } as never, 'two'),
      ),
    );
    unmount = m.unmount;
    vi.useFakeTimers();
    const a = m.container.querySelector('[data-testid="a"]') as HTMLElement;
    const b = m.container.querySelector('[data-testid="b"]') as HTMLElement;
    await pointerOver(a);
    await advance(300);
    expect(pill(a)?.getAttribute('data-state')).toBe('open');
    await pointerOver(b);
    await advance(300);
    expect(pill(b)?.getAttribute('data-state')).toBe('open');
    expect(pill(a)?.getAttribute('data-state')).not.toBe('open');
  });
});

describe('tapping it', () => {
  it('a tap on the card itself shows the pill at once, and another hides it', async () => {
    const c = await card(note(OTHER));
    await click(c.querySelector('#words') as Element);
    expect(pill(c)?.getAttribute('data-state')).toBe('open');
    await click(c.querySelector('#words') as Element);
    expect(pill(c)?.getAttribute('data-state')).toBe('closed');
  });

  it('a tap on a link or on the heart does what it does and does not toggle the pill', async () => {
    const c = await card(note(OTHER));
    await click(c.querySelector('#link') as Element);
    await click(c.querySelector('button[aria-pressed]') as Element);
    expect(pill(c)).toBeNull();
  });

  it('with only a finger on it, it goes by itself after the grace', async () => {
    const c = await card(note(OTHER));
    await click(c.querySelector('#words') as Element);
    await advance(4000);
    await advance(200);
    expect(pill(c)).toBeNull();
  });
});

describe('the keyboard', () => {
  it('arriving on the card shows the pill at once, and leaving hides it', async () => {
    const c = await card(note(OTHER));
    await run(() => void trigger(c).focus());
    expect(pill(c)?.getAttribute('data-state')).toBe('open');
    await run(() => void trigger(c).blur());
    await advance(120);
    expect(pill(c)?.getAttribute('data-state')).toBe('closed');
  });

  it('Enter / Space on the hidden button toggles it (that is a click on a real button)', async () => {
    const c = await card(note(OTHER));
    await click(trigger(c));
    expect(trigger(c).getAttribute('aria-expanded')).toBe('true');
    await click(trigger(c));
    expect(trigger(c).getAttribute('aria-expanded')).toBe('false');
  });

  it('the pill’s buttons are real buttons with names that begin with what they say', async () => {
    const c = await card(note(OTHER));
    await click(trigger(c));
    const buttons = [...(pill(c)?.querySelectorAll('button') ?? [])];
    expect(buttons.map((b) => b.type)).toEqual(['button', 'button']);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Reply privately to Maya’s note', 'Comment on Maya’s note']);
    expect(buttons.every((b) => b.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(pill(c)?.getAttribute('aria-label')).toBe('Actions for Maya’s note');
  });

  it('Escape closes it, and is not passed on while it is open', async () => {
    const underneath = vi.fn();
    document.addEventListener('keydown', underneath);
    const c = await card(note(OTHER));
    await click(trigger(c));
    await run(() => void trigger(c).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(pill(c)?.getAttribute('data-state')).toBe('closed');
    expect(underneath).not.toHaveBeenCalled();
    document.removeEventListener('keydown', underneath);
  });

  it('using an action closes the pill and opens its panel', async () => {
    const c = await card(note(OTHER));
    await click(trigger(c));
    await click(pill(c)?.querySelector('button[aria-label^="Comment on"]') as Element);
    expect(pill(c)?.getAttribute('data-state')).toBe('closed');
    expect(c.querySelector('[data-act-panel="comments"]')).not.toBeNull();
    await advance(200);
    expect(pill(c)).toBeNull();
  });
});

describe('whose it is', () => {
  it('on your own note the pill has Comment only (nobody to reply to)', async () => {
    const c = await card(note(ME));
    await click(trigger(c));
    expect(labels(c)).toEqual(['Comment']);
    expect(c.querySelector('button[aria-pressed]')).toBeNull(); // a number, not a button, on your own things
  });

  it('on a live song the pill has Reply only (no comments on a song)', async () => {
    const c = await card(song(OTHER), { as: 'section' });
    await click(trigger(c));
    expect(labels(c)).toEqual(['Reply']);
  });

  it('your own song has nothing to offer: no hidden button, no pill, a tap does nothing', async () => {
    const c = await card(song(ME));
    expect(trigger(c)).toBeNull();
    await click(c.querySelector('#words') as Element);
    expect(pill(c)).toBeNull();
    expect(c.hasAttribute('data-lift')).toBe(false);
  });

  it('has a slot at the end of the pill for the "more" menu (block, mute) — and with it even your own song has a pill', async () => {
    const more = createElement('button', { type: 'button', 'data-slot': 'more' }, '…');
    const c = await card(note(OTHER), { more });
    await click(trigger(c));
    expect(pill(c)?.lastElementChild?.getAttribute('data-slot')).toBe('more');
    await unmount?.();
    unmount = null;

    const own = await card(song(ME), { more });
    expect(trigger(own)).not.toBeNull();
    await click(trigger(own));
    expect(labels(own)).toEqual(['…']);
  });
});

describe('the element', () => {
  it('is a labelled article / section / group, as the place asks', async () => {
    const a = await card(note(OTHER), { as: 'article' });
    expect(a.tagName).toBe('ARTICLE');
    expect(a.getAttribute('aria-label')).toBe('Maya’s note');
    await unmount?.();
    unmount = null;
    const d = await card(note(OTHER));
    expect(d.getAttribute('role')).toBe('group');
  });
});

describe('density and layout', () => {
  const rowOf = (c: HTMLElement) => c.querySelector('button[aria-pressed], [data-heart-row]')?.closest('div.relative') as HTMLElement | null;

  it('is compact by default — a tight tile — and comfortable asks for more air; padding passed in wins', async () => {
    const c = await card(note(OTHER));
    expect(c.getAttribute('data-density')).toBe('compact');
    expect(c.className).toContain('px-3');
    expect(c.className).toContain('py-2');
    expect(c.className).not.toContain('py-2.5');
    await drop();
    const roomy = await card(note(OTHER), { density: 'comfortable' });
    expect(roomy.getAttribute('data-density')).toBe('comfortable');
    expect(roomy.className).toContain('p-3.5');
    await drop();
    const own = await card(note(OTHER), { className: 'p-4' });
    expect(own.className).toContain('p-4');
    expect(own.className).not.toContain('px-3');
  });

  it('the slim row holds the heart, the comment count and the small print (`meta`) on one line, with the pill at its right end', async () => {
    const c = await card(note(OTHER), { meta: '5m ago · 23h left' });
    const heart = c.querySelector('button[aria-pressed]') as HTMLElement;
    const row = heart.parentElement as HTMLElement;
    expect(row.textContent).toContain('5m ago · 23h left');
    expect(row.children[0]).toBe(heart); // the heart first, then the numbers and the print
    await click(trigger(c));
    expect(pill(c)?.parentElement).toBe(row); // the pill is on the same row, not under it
    expect(rowOf(c)).toBe(row);
  });

  it('an inline card (a song) has its heart at the end of the body, on its row, and the pill floats above its corner instead', async () => {
    const c = await card(song(OTHER), { as: 'section', inline: true });
    const body = c.querySelector('#words') as HTMLElement;
    const heart = c.querySelector('button[aria-pressed]') as HTMLElement;
    // body and heart share one flex row: the heart is after the body, nothing is stacked under it
    expect(body.parentElement?.parentElement).toBe(heart.parentElement?.parentElement);
    expect(heart.parentElement?.className).toContain('shrink-0');
    await click(trigger(c));
    expect(pill(c)).not.toBeNull();
    expect(pill(c)?.parentElement).toBe(c); // floats on the card itself…
    expect(pill(c)?.className).toContain('bottom-[calc(100%-8px)]'); // …just above its corner, in the space between cards
    expect(pill(c)?.className).not.toMatch(/\b(-?translate-|transform)/); // positioned with insets: the layer's own animation owns the transform
  });

  it('a panel opened from an inline card (a private reply) opens under the whole row', async () => {
    const c = await card(song(OTHER), { as: 'section', inline: true });
    await click(trigger(c));
    await click(pill(c)?.querySelector('button[aria-label^="Reply privately"]') as Element);
    const panel = c.querySelector('[data-act-panel="reply"]') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.parentElement).toBe(c);
  });
});

describe('the counts', () => {
  const set = (ref: SubjectRef, e: { likes: number; likedByMe?: boolean; comments?: number }) =>
    run(() => void useActivityStore.setState({ engagement: { [refKey(ref)]: { likedByMe: false, comments: 0, ...e } } }));
  const heart = (c: HTMLElement) => c.querySelector('button[aria-pressed]') as HTMLElement;
  const comments = (c: HTMLElement) => c.querySelector('button[aria-label^="Comments on"]') as HTMLElement | null;

  it('show nothing for none, the number up to 99, and "99+" past it — the accessible name keeps the real number', async () => {
    const ref = note(OTHER);
    const c = await card(ref);
    await set(ref, { likes: 0 });
    expect(heart(c).textContent).toBe('');
    expect(heart(c).getAttribute('aria-label')).toBe('Like Maya’s note');
    await set(ref, { likes: 7 });
    expect(heart(c).textContent).toBe('7');
    expect(heart(c).getAttribute('aria-label')).toBe('Like Maya’s note, 7 hearts');
    await set(ref, { likes: 99 });
    expect(heart(c).textContent).toBe('99');
    await set(ref, { likes: 120 });
    expect(heart(c).textContent).toBe('99+');
    expect(heart(c).getAttribute('aria-label')).toBe('Like Maya’s note, 120 hearts');
  });

  it('the comment count is there only when there are comments, in the same words', async () => {
    const ref = note(OTHER);
    const c = await card(ref);
    await set(ref, { likes: 1, comments: 0 });
    expect(comments(c)).toBeNull();
    await set(ref, { likes: 1, comments: 3 });
    expect(comments(c)?.textContent).toBe('3');
    expect(comments(c)?.getAttribute('aria-label')).toBe('Comments on Maya’s note, 3');
    await set(ref, { likes: 1, comments: 250 });
    expect(comments(c)?.textContent).toBe('99+');
    expect(comments(c)?.getAttribute('aria-label')).toBe('Comments on Maya’s note, 250');
  });

  it('a liked heart says so (aria-pressed) and is drawn filled, in the destructive text colour', async () => {
    const ref = note(OTHER);
    const c = await card(ref);
    await set(ref, { likes: 2, likedByMe: true });
    expect(heart(c).getAttribute('aria-pressed')).toBe('true');
    expect(heart(c).className).toContain('text-destructive-text');
    expect(heart(c).querySelector('.act-heart')?.hasAttribute('data-liked')).toBe(true);
    await set(ref, { likes: 1, likedByMe: false });
    expect(heart(c).querySelector('.act-heart')?.hasAttribute('data-liked')).toBe(false);
  });

  it('on your own things the count is a number to read, not a button (and also 99+ past a hundred)', async () => {
    const ref = note(ME);
    const c = await card(ref);
    await set(ref, { likes: 150 });
    expect(c.querySelector('button[aria-pressed]')).toBeNull();
    expect(c.textContent).toContain('99+');
    expect(c.textContent).toContain('hearts on your note');
  });
});
