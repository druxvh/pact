/** GIFs in Direct messages: the button, how a GIF-only message is drawn, and how it reads in lists, replies and notices. */
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noticeFor, previewOf } from '@/features/activity/describe';
import type { ActivityMessage } from '@/features/activity/types';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { ME_ID } from '@/store/useUserStore';
import { click, mount, run } from '@/test/render';
import { botReply } from './bots';
import { ComposerFrame } from './ComposerFrame';
import { GifImage } from './GifImage';
import { gifUrl, snippet } from './gif';
import { MessageBubble } from './MessageBubble';
import type { Message } from './types';

const GIF = 'https://static.klipy.com/ii/demo/g3.webp';
const person = { id: 'alex', displayName: 'Alex Rivera', username: 'alex', designation: '', isOnline: true };
const msg = (body: string, over: Partial<Message> = {}): Message => ({
  id: 'm1',
  conversationId: 'c1',
  senderId: 'alex',
  body,
  createdAt: new Date().toISOString(),
  ...over,
});
const bubble = (m: Message, extra: Record<string, unknown> = {}) =>
  createElement(MessageBubble, {
    message: m,
    sender: person,
    position: 'single',
    showName: false,
    onReply: () => {},
    onReact: () => {},
    onDelete: () => {},
    onJump: () => {},
    onJoinParty: () => {},
    ...extra,
  });

let unmount: (() => Promise<void>) | null = null;
beforeEach(() => setCommunityApiForTesting(new MemoryServer().api(ME_ID)));
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
});

describe('what counts as a GIF message', () => {
  it('is nothing but a link to the provider’s own file; every other message stays a message', () => {
    expect(gifUrl(GIF)).toBe(GIF);
    expect(gifUrl(`  ${GIF}  `)).toBe(GIF);
    expect(gifUrl(`look ${GIF}`)).toBeNull();
    expect(gifUrl('https://example.com/cat.gif')).toBeNull();
    expect(gifUrl('http://static.klipy.com/a.gif')).toBeNull();
    expect(gifUrl('https://static.klipy.com/a.mp4')).toBeNull();
    expect(snippet(GIF)).toBe('GIF');
    expect(snippet('hello')).toBe('hello');
  });
});

describe('GifImage', () => {
  it('is the provider’s picture, loaded lazily with no referrer — and a quiet tile instead of a broken icon when it fails', async () => {
    const m = await mount(createElement(GifImage, { url: GIF }));
    unmount = m.unmount;
    const img = m.container.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(GIF);
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
    // a GIF keeps its colours in every style (the grey-photo rules of Grind / Stark / Ultramarine key on `object-cover`)
    expect(img.className).not.toContain('object-cover');
    await run(() => {
      img.dispatchEvent(new Event('error'));
    });
    expect(m.container.querySelector('img')).toBeNull();
    expect(m.container.textContent).toContain('GIF unavailable');
  });
});

describe('a GIF in a simulated friend’s chat', () => {
  it('is drawn as the picture, with no text and no “Copy text”; a quote of it reads “GIF”', async () => {
    const m = await mount(bubble(msg('look at this'), { replyTarget: msg(GIF, { id: 'g1' }), replyAuthor: 'Alex' }));
    unmount = m.unmount;
    expect(m.container.textContent).toContain('look at this');
    expect(m.container.textContent).toContain('GIF'); // the quote
    expect(m.container.textContent).not.toContain('static.klipy.com');
    await m.unmount();

    const g = await mount(bubble(msg(GIF)));
    unmount = g.unmount;
    expect(g.container.querySelector('img')?.getAttribute('src')).toBe(GIF);
    expect(g.container.textContent).not.toContain('static.klipy.com');
    expect(g.container.querySelector('[aria-label="Copy text"]')).toBeNull();
    expect(g.container.querySelector('[aria-label="Reply"]')).not.toBeNull();
  });

  it('an ordinary link, or a GIF with words around it, is still just text', async () => {
    const m = await mount(bubble(msg(`haha ${GIF}`)));
    unmount = m.unmount;
    expect(m.container.querySelector('img')).toBeNull();
    expect(m.container.textContent).toContain('haha');
  });
});

describe('the GIF button', () => {
  const frame = (props: Record<string, unknown>) =>
    createElement(ComposerFrame, {
      value: '',
      onValueChange: () => {},
      onSend: () => {},
      canSend: false,
      textareaRef: { current: null },
      limit: 100,
      warnWithin: 10,
      hint: 'hint',
      ...props,
    });

  it('is there only when the message box can send one', async () => {
    const without = await mount(frame({}));
    expect(without.container.querySelector('[aria-label="Add a GIF"]')).toBeNull();
    await without.unmount();
    const withGif = await mount(frame({ onGif: () => {} }));
    unmount = withGif.unmount;
    expect(withGif.container.querySelector('[aria-label="Add a GIF"]')).not.toBeNull();
  });

  it('opens the picker, and the picked GIF is handed over as its link', async () => {
    const picked = vi.fn();
    const m = await mount(frame({ onGif: picked }));
    unmount = m.unmount;
    await click(m.container.querySelector('[aria-label="Add a GIF"]') as Element);
    for (let i = 0; i < 40 && !document.querySelector('ul[aria-label="GIF results"] button'); i++) await run(() => new Promise<void>((r) => setTimeout(r, 25)));
    const first = document.querySelector('ul[aria-label="GIF results"] button') as HTMLElement;
    expect(first).not.toBeNull();
    await click(first);
    expect(picked).toHaveBeenCalledTimes(1);
    expect(gifUrl(picked.mock.calls[0]?.[0] as string)).not.toBeNull();
  });
});

describe('a GIF in lists, notices and bot replies', () => {
  const am = (body: string, over: Partial<ActivityMessage> = {}): ActivityMessage => ({
    id: 'a1',
    senderId: 'u2',
    recipientId: 'u1',
    kind: 'reply',
    body,
    context: null,
    createdAt: new Date().toISOString(),
    readAt: null,
    ...over,
  });

  it('reads “GIF” in a conversation row and in the bell, never as a long link', () => {
    expect(previewOf(am(GIF), 'u1')).toBe('GIF');
    expect(previewOf(am(GIF, { senderId: 'u1', recipientId: 'u2' }), 'u1')).toBe('You: GIF');
    expect(noticeFor({ kind: 'reply', body: GIF, context: null }, 'Maya').title).toBe('Maya replied: a GIF');
    expect(previewOf(am('thanks!'), 'u1')).toBe('thanks!');
  });

  it('a simulated friend answers a GIF the way it answers a picture', () => {
    const pool = new Set(['love that 📸', 'oh that’s clean', 'nice shot!']);
    expect(pool.has(botReply('alex', GIF, { hasAttachment: gifUrl(GIF) !== null, rng: () => 0 }))).toBe(true);
  });
});
