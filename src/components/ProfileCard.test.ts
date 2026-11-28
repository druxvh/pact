import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileCard, type ProfileCardData, ProfileHover } from './ProfileCard';
import { resetHoverGroups } from './ui/hoverIntent';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const person: ProfileCardData = {
  name: 'Alice Admin',
  username: 'alice',
  role: 'Designer',
  bio: 'Pixels & motion.',
  badge: 'Admin',
  meta: 'Joined Nov 2026',
  links: [
    { kind: 'instagram', url: 'https://instagram.com/alice' },
    { kind: 'github', url: 'https://github.com/alice' },
    { kind: 'website', url: 'javascript:alert(1)' }, // never rendered
    { kind: 'github', url: 'https://evil.example/alice' }, // wrong host
  ],
};

describe('ProfileCard', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    document.documentElement.removeAttribute('data-motion');
    resetHoverGroups();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.documentElement.removeAttribute('data-motion');
  });
  const render = (node: ReturnType<typeof createElement>) => act(async () => root.render(node));
  const hoverCard = (props: { disabled?: boolean; focusable?: boolean } = {}) =>
    // biome-ignore lint/correctness/noChildrenProp: ProfileHover's `children` is a required single element, which createElement's variadic form can't express
    createElement(ProfileHover, { person, ...props, children: createElement('span', { 'data-testid': 'name' }, 'Alice Admin') });
  const trigger = () => host.querySelector('[data-testid="name"]') as HTMLElement;
  /** The pointer arrives on `el` (React hears pointerover) and rests there for `rest` ms. */
  const pointerIn = async (el: Element, pointerType = 'mouse') =>
    act(async () => {
      el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType }));
    });
  const pointerOut = async (el: Element) =>
    act(async () => {
      el.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
    });
  const advance = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
  const mouseIn = async (el: HTMLElement, pointerType = 'mouse') => {
    await pointerIn(el, pointerType);
    await advance(450);
  };
  const card = () => document.body.querySelector('[data-hover-card]') as HTMLElement | null;
  const cardText = () => document.body.querySelector('[data-hover-card]')?.textContent ?? '';

  it('shows everything it has: name, badge, @username, role, bio, meta, and only valid links (new tab, noopener)', async () => {
    await render(createElement(ProfileCard, { person }));
    expect(host.textContent).toContain('Alice Admin');
    expect(host.textContent).toContain('Admin');
    expect(host.textContent).toContain('@alice');
    expect(host.textContent).toContain('Designer');
    expect(host.textContent).toContain('Pixels & motion.');
    expect(host.textContent).toContain('Joined Nov 2026');
    const links = [...host.querySelectorAll('a')] as HTMLAnchorElement[];
    expect(links.map((a) => a.href)).toEqual(['https://instagram.com/alice', 'https://github.com/alice']);
    for (const a of links) {
      expect(a.target).toBe('_blank');
      expect(a.rel).toMatch(/noopener/);
    }
  });

  it('a bare card (just a name) renders no empty sections', async () => {
    await render(createElement(ProfileCard, { person: { name: 'Zed' } }));
    expect(host.querySelector('ul')).toBeNull();
    expect(host.querySelectorAll('p')).toHaveLength(1); // just the name
  });

  it('opens on mouse hover only after the pointer has rested (400 ms), fading in; not for a pointer passing through', async () => {
    await render(hoverCard());
    expect(cardText()).toBe('');
    await pointerIn(trigger());
    await advance(300);
    expect(cardText()).toBe(''); // a pointer passing over doesn't flash cards
    await advance(120);
    expect(cardText()).toContain('Pixels & motion.');
    expect(card()?.getAttribute('data-state')).toBe('open'); // the enter animation is on the card (hover.css), not an instant pop
  });

  it('a pointer that only passes through never opens it', async () => {
    await render(hoverCard());
    await pointerIn(trigger());
    await advance(200);
    await pointerOut(trigger());
    await advance(2000);
    expect(card()).toBeNull();
  });

  it('closes a moment after the pointer leaves, with an exit animation first; moving from the trigger into the card keeps it open', async () => {
    await render(hoverCard());
    await mouseIn(trigger());
    expect(card()).not.toBeNull();

    // out of the trigger, across the gap, onto the card: it never goes
    await pointerOut(trigger());
    await advance(100);
    await pointerIn(card() as HTMLElement);
    await advance(2000);
    expect(card()?.getAttribute('data-state')).toBe('open');

    // off the card: it fades out, then it is gone
    await pointerOut(card() as HTMLElement);
    await advance(120);
    expect(card()?.getAttribute('data-state')).toBe('open'); // still inside the grace
    await advance(80);
    expect(card()?.getAttribute('data-state')).toBe('closed');
    await advance(200);
    expect(card()).toBeNull();
  });

  it('keyboard focus on a focusable trigger opens it at once, and it closes when focus leaves', async () => {
    await render(hoverCard({ focusable: true }));
    await act(async () => void trigger().focus());
    expect(cardText()).toContain('Pixels & motion.');
    await act(async () => void trigger().blur());
    await advance(400);
    expect(card()).toBeNull();
  });

  it('the card is a labelled, non-modal dialog and the trigger points at it while it is open', async () => {
    await render(hoverCard());
    await mouseIn(trigger());
    expect(card()?.getAttribute('role')).toBe('dialog');
    expect(card()?.getAttribute('aria-label')).toBe('Alice Admin’s profile');
    expect(trigger().getAttribute('aria-describedby')).toBe(card()?.id);
  });

  it('a scroll anywhere else takes it away; a scroll inside the card does not', async () => {
    await render(hoverCard());
    await mouseIn(trigger());
    await act(async () => void (card() as HTMLElement).dispatchEvent(new Event('scroll', { bubbles: false })));
    expect(card()?.getAttribute('data-state')).toBe('open');
    await act(async () => void document.body.dispatchEvent(new Event('scroll')));
    expect(card()?.getAttribute('data-state')).toBe('closed');
  });

  it('a press outside takes it away; a press inside does not', async () => {
    await render(hoverCard());
    await mouseIn(trigger());
    await act(async () => void (card() as HTMLElement).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    expect(card()?.getAttribute('data-state')).toBe('open');
    await act(async () => void document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    expect(card()?.getAttribute('data-state')).toBe('closed');
  });

  it('only one card is open at a time', async () => {
    await render(
      createElement(
        'div',
        null,
        // biome-ignore lint/correctness/noChildrenProp: ProfileHover's `children` is a required single element
        createElement(ProfileHover, { person, children: createElement('span', { 'data-testid': 'a' }, 'A') }),
        // biome-ignore lint/correctness/noChildrenProp: ProfileHover's `children` is a required single element
        createElement(ProfileHover, { person: { name: 'Bob Builder' }, children: createElement('span', { 'data-testid': 'b' }, 'B') }),
      ),
    );
    await mouseIn(host.querySelector('[data-testid="a"]') as HTMLElement);
    expect(document.body.querySelectorAll('[data-hover-card]')).toHaveLength(1);
    await mouseIn(host.querySelector('[data-testid="b"]') as HTMLElement);
    const open = [...document.body.querySelectorAll('[data-hover-card]')].filter((c) => c.getAttribute('data-state') === 'open');
    expect(open).toHaveLength(1);
    expect(open[0]?.textContent).toContain('Bob Builder');
  });

  it('with animations reduced it appears and goes without playing anything: no exit phase', async () => {
    document.documentElement.dataset.motion = 'reduced';
    await render(hoverCard());
    await mouseIn(trigger());
    expect(card()).not.toBeNull();
    await act(async () => void trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(card()).toBeNull();
  });

  it('a focusable trigger is a tab stop; an avatar-style one is not', async () => {
    await render(hoverCard({ focusable: true }));
    expect(trigger().getAttribute('tabindex')).toBe('0');
    await render(hoverCard());
    expect(trigger().hasAttribute('tabindex')).toBe(false);
  });

  it('touch never opens it', async () => {
    await render(hoverCard());
    await mouseIn(trigger(), 'touch');
    expect(cardText()).toBe('');
  });

  it('with no hover-capable pointer at all there is no card and no extra tab stop', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
    await render(hoverCard({ focusable: true }));
    expect(trigger().hasAttribute('tabindex')).toBe(false);
    await mouseIn(trigger());
    expect(cardText()).toBe('');
  });

  it('disabled (nothing to show yet) stays quiet, and enabling it later works without remounting the trigger', async () => {
    await render(hoverCard({ disabled: true, focusable: true }));
    const el = trigger();
    expect(el.hasAttribute('tabindex')).toBe(false);
    await mouseIn(el);
    expect(cardText()).toBe('');
    await render(hoverCard({ disabled: false, focusable: true }));
    expect(trigger()).toBe(el); // same element: a list doesn't flicker when a profile arrives
    await pointerOut(el);
    await mouseIn(el);
    expect(cardText()).toContain('Alice Admin');
  });

  it('a click inside the card does not reach what the trigger sits in (a portal passes events to its React parents — a list row must not open)', async () => {
    const row = vi.fn();
    await render(
      createElement(
        'div',
        { onClick: row },
        createElement(ProfileHover, {
          person,
          // biome-ignore lint/correctness/noChildrenProp: ProfileHover's `children` is a required single element
          children: createElement('span', { 'data-testid': 'name' }, 'Alice Admin'),
        }),
      ),
    );
    await mouseIn(trigger());
    await act(async () => void (card() as HTMLElement).querySelector('p')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(row).not.toHaveBeenCalled();
    await act(async () => void trigger().dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(row).toHaveBeenCalledTimes(1); // the trigger itself still behaves as it always did
  });

  it('the trigger keeps its own handlers and ref', async () => {
    const own = vi.fn();
    let seen: Element | null = null;
    await render(
      createElement(ProfileHover, {
        person,
        // biome-ignore lint/correctness/noChildrenProp: ProfileHover's `children` is a required single element
        children: createElement('span', {
          'data-testid': 'name',
          onPointerEnter: own,
          ref: (el: Element | null) => {
            seen = el;
          },
        }),
      }),
    );
    await pointerIn(trigger());
    expect(own).toHaveBeenCalledTimes(1);
    expect(seen).toBe(trigger());
  });

  it('Esc closes the card and is not passed on, so a dialog underneath stays open', async () => {
    const underneath = vi.fn();
    document.addEventListener('keydown', underneath);
    await render(hoverCard());
    await mouseIn(trigger());
    expect(cardText()).toContain('Alice Admin');
    await act(async () => {
      trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(card()?.getAttribute('data-state')).toBe('closed');
    await advance(200);
    expect(cardText()).toBe('');
    expect(underneath).not.toHaveBeenCalled();
    // with no card open, Esc goes where it always went
    await act(async () => {
      trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(underneath).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', underneath);
  });
});
