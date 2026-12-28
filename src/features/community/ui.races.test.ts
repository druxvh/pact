import { MotionGlobalConfig } from 'motion/react';
import { act, type ComponentType, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { useNavStore } from '@/store/useNavStore';
import type { CommunityApi } from './api';
import { CommunitiesView } from './CommunitiesView';
import { Composer } from './Composer';
import { GifPicker } from './GifPicker';
import { MessageItem } from './MessageItem';
import { MemoryServer } from './memoryApi';
import { TypingLine } from './TypingLine';
import { type Channel, CommunityError, type CommunityMessage, type GifPage } from './types';
import { TYPING_TTL_MS } from './typing';
import { setCommunityApiForTesting, useCommunityStore } from './useCommunityStore';

MotionGlobalConfig.skipAnimations = true;
// happy-dom rejects `finished` when an animation is cancelled and nobody waits for it (a browser marks that rejection as handled)
const cancelAnimation = Animation.prototype.cancel;
Animation.prototype.cancel = function (this: Animation) {
  this.finished.catch(() => {});
  cancelAnimation.call(this);
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tick = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

/** `api` with some methods replaced. */
const withMethods = (api: CommunityApi, methods: Partial<Record<keyof CommunityApi, unknown>>): CommunityApi =>
  new Proxy(api, {
    get(target, prop) {
      if (Object.hasOwn(methods, prop)) return methods[prop as keyof CommunityApi];
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent)?.includes(text));
const click = (text: string) =>
  act(async () => {
    const b = button(text);
    if (!b) throw new Error(`no button "${text}"`);
    b.click();
  });

describe('Communities UI, when things take a while', () => {
  let server: MemoryServer;
  let alice: string;
  let carol: string;
  let cid: string;
  let channel: Channel;
  let host: HTMLDivElement;
  let root: Root;
  const errors: string[] = [];

  const as = async (api: CommunityApi) => {
    setCommunityApiForTesting(api);
    useCommunityStore.getState().reset();
    await act(async () => void (await useCommunityStore.getState().init()));
  };
  const mount = async <P extends object>(node: ComponentType<P>, props: P) => {
    await act(async () => root.render(createElement(TooltipProvider, null, createElement(node, props))));
    await tick();
  };

  beforeEach(async () => {
    localStorage.clear();
    errors.length = 0;
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a.map(String).join(' ')));
    server = new MemoryServer();
    alice = server.addUser('alice', 'Alice A');
    carol = server.addUser('carol', 'Carol C');
    cid = await server.api(alice).createCommunity({ name: 'Pact Club', description: '', hue: 200 });
    channel = server.channels[0] as Channel;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
    vi.useRealTimers();
    useCommunityStore.getState().reset();
    setCommunityApiForTesting(null);
    document.body.innerHTML = '';
  });

  it('what is typed (or attached) while a message is on its way stays in the box', async () => {
    let arrive = () => {};
    const base = server.api(alice);
    const slow = withMethods(base, {
      sendMessage: async (input: Parameters<CommunityApi['sendMessage']>[0]) => {
        await new Promise<void>((r) => {
          arrive = r;
        });
        return base.sendMessage(input);
      },
    });
    await as(slow);
    await mount(Composer, { communityId: cid, channel, role: 'admin' });
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => setValue(area, 'first'));
    await click('Send message');
    await act(async () => setValue(area, 'first and more'));
    const file = new File(['x'], 'late.png', { type: 'image/png' });
    const input = host.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await act(async () => arrive());
    await tick();
    expect(server.messages.map((m) => m.body)).toEqual(['first']);
    expect(area.value).toBe('and more');
    expect(host.textContent).toContain('late.png');
  });

  it('leaving a channel with files still in the box lets go of their previews', async () => {
    await as(server.api(alice));
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    await mount(Composer, { communityId: cid, channel, role: 'admin' });
    const input = host.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'a.png', { type: 'image/png' })] });
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
    const src = host.querySelector('img')?.src as string;
    expect(src).toMatch(/^blob:/);
    await act(async () => root.render(null));
    expect(revoke).toHaveBeenCalledWith(src);
  });

  const item = (message: CommunityMessage) => ({
    message,
    previous: null,
    replied: undefined,
    author: undefined,
    repliedAuthor: undefined,
    authorMember: undefined,
    reactions: [],
    me: alice,
    myRole: 'admin' as const,
    onJumpTo: () => {},
  });

  it('the same picture twice in one message (one stored file) is two pictures, not a duplicate key', async () => {
    await as(server.api(alice));
    const a = { path: `${cid}/${alice}/abc.webp`, name: 'a.webp', type: 'image/webp', size: 1 };
    const m = await server.api(alice).sendMessage({ communityId: cid, channelId: channel.id, body: '', attachments: [a, a], replyTo: null });
    await mount(MessageItem, item(m));
    expect(errors.filter((e) => e.includes('same key'))).toEqual([]);
  });

  it('Escape that cancels an input method’s suggestion does not throw the edit away', async () => {
    await as(server.api(alice));
    const m = await server.api(alice).sendMessage({ communityId: cid, channelId: channel.id, body: 'hello', attachments: [], replyTo: null });
    await mount(MessageItem, item(m));
    await click('More actions');
    await tick();
    await act(async () => ([...document.querySelectorAll('[role=menuitem]')].find((x) => x.textContent === 'Edit') as HTMLElement).click());
    const key = (init: KeyboardEventInit) =>
      act(async () => void host.querySelector('textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, ...init })));
    expect(host.querySelector('textarea')).not.toBeNull();
    await key({ isComposing: true });
    expect(host.querySelector('textarea')).not.toBeNull();
    await key({});
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('the typing line stops its clock once nobody is typing', async () => {
    await as(server.api(alice));
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    useCommunityStore.setState({ typing: { [channel.id]: { [carol]: Date.now() + TYPING_TTL_MS } } });
    await act(async () => root.render(createElement(TypingLine, { channelId: channel.id })));
    expect(host.textContent).toContain('is typing');
    const running = vi.getTimerCount();
    await act(async () => void vi.advanceTimersByTime(TYPING_TTL_MS + 2000));
    expect(host.textContent).toBe('');
    expect(vi.getTimerCount()).toBe(running - 1);
  });

  it('“Load more” of a GIF search that has been replaced can’t put its error over the new results', async () => {
    let fail = () => {};
    const page = (id: string, next: string | null): GifPage => ({
      gifs: [{ id, title: id, url: 'https://x/g.gif', preview: 'https://x/p.gif', width: 1, height: 1 }],
      next,
    });
    await as(
      withMethods(server.api(alice), {
        searchGifs: (q: string, o?: { next?: string | null }) =>
          o?.next
            ? new Promise((_, reject) => {
                fail = () => reject(new CommunityError('network'));
              })
            : Promise.resolve(page(q || 'trending', q ? null : 'p2')),
      }),
    );
    await mount(GifPicker, { onPick: () => {} });
    await click('Load more');
    await act(async () => setValue(host.querySelector('input') as HTMLInputElement, 'cats'));
    await tick(400);
    expect(button('cats')).toBeTruthy();
    await act(async () => fail());
    await tick();
    expect(button('cats')).toBeTruthy();
  });

  describe('the dialogs', () => {
    const view = async (api: CommunityApi) => {
      setCommunityApiForTesting(api);
      useCommunityStore.getState().reset();
      await mount(CommunitiesView, {});
      await tick(20);
    };
    const title = () => document.querySelector('[role=dialog] h2')?.textContent;
    const code = () => (document.querySelector('#join-code') as HTMLInputElement | null)?.value;

    it('“Create a community” opens the form that creates one', async () => {
      await view(server.api(carol));
      await click('Create a community');
      await tick();
      expect(title()).toBe('Create a community');
    });

    it('an invite link fills the box once: opening it again by hand starts empty', async () => {
      await view(server.api(carol));
      await act(async () => useNavStore.setState({ section: 'chat', sub: 'join:0123456789abcdef' }));
      await tick();
      expect(code()).toBe('0123456789abcdef');
      await click('Cancel');
      await tick(20);
      await click('Join with an invite');
      await tick();
      expect(code()).toBe('');
    });

    it('invites of one community are never shown under another one’s name', async () => {
      const second = await server.api(alice).createCommunity({ name: 'Other Club', description: '', hue: 10 });
      const inv = await server.api(alice).createInvite(cid, { maxUses: null, expiresInHours: null });
      const base = server.api(alice);
      await view(withMethods(base, { listInvites: (id: string) => (id === second ? new Promise(() => {}) : base.listInvites(id)) }));
      const invite = async (name: string) => {
        await act(async () => void (await useCommunityStore.getState().select(name === 'Pact Club' ? cid : second)));
        const trigger = [...host.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLElement;
        await act(async () => trigger.click());
        await tick();
        await act(async () => ([...document.querySelectorAll('[role=menuitem]')].find((x) => x.textContent === 'Invite people') as HTMLElement).click());
        await tick(20);
      };
      await invite('Pact Club');
      expect(document.body.textContent).toContain(inv.code);
      await act(async () => void document.querySelector('[role=dialog]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      await tick(50);
      await invite('Other Club');
      expect(title()).toBe('Invite people to Other Club');
      expect(document.body.textContent).not.toContain(inv.code);
    });
  });
});
