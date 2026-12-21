import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import '@/test/render'; // (motion's animations are finished instantly — happy-dom rejects the ones cancelled on unmount)
import type { CommunityApi } from './api';
import { CommunitiesView } from './CommunitiesView';
import { MemoryServer } from './memoryApi';
import { CommunityError } from './types';
import { setCommunityApiForTesting, useCommunityStore } from './useCommunityStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tick = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

/** The Communities screen when the first loads fail: it says so and offers "Try again" — never a skeleton (or "Find your people") that waits for ever. */
describe('Communities when a load fails (UI)', () => {
  let server: MemoryServer;
  let alice: string;
  let host: HTMLDivElement;
  let root: Root;
  let failing: Set<string>;

  /** The memory API, except that the named reads fail like a dropped connection while they are in `failing`. */
  const flaky = (api: CommunityApi): CommunityApi =>
    new Proxy(api, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof prop !== 'string' || typeof value !== 'function') return value;
        return (...args: unknown[]) =>
          failing.has(prop) ? Promise.reject(new CommunityError('network')) : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    });

  const mount = async () => {
    await act(async () => {
      root.render(createElement(TooltipProvider, null, createElement(CommunitiesView)));
    });
    await tick(10);
  };
  const text = () => host.textContent ?? '';
  const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
  const press = async (label: string) => {
    const b = button(label);
    expect(b, `a "${label}" button`).toBeDefined();
    await act(async () => b?.click());
    await tick(10);
  };

  beforeEach(async () => {
    localStorage.clear();
    failing = new Set();
    server = new MemoryServer();
    alice = server.addUser('alice', 'Alice A');
    const cid = await server.api(alice).createCommunity({ name: 'Pact Club', description: '', hue: 200 });
    const general = server.channels.find((c) => c.communityId === cid)?.id as string;
    await server.api(alice).sendMessage({ communityId: cid, channelId: general, body: 'hello from the past', attachments: [], replyTo: null });
    setCommunityApiForTesting(flaky(server.api(alice)));
    useCommunityStore.getState().reset();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    useCommunityStore.getState().reset();
    setCommunityApiForTesting(null);
  });

  it('the list of communities could not be read: an error with "Try again" (not the "Find your people" welcome), which loads it', async () => {
    failing.add('listCommunities');
    await mount();
    expect(text()).toContain('Couldn’t load your communities');
    expect(text()).not.toContain('Find your people');
    expect(host.querySelector('[role="alert"]')).not.toBeNull();

    failing.clear();
    await press('Try again');
    expect(text()).not.toContain('Couldn’t load your communities');
    expect(text()).toContain('hello from the past');
    expect(useCommunityStore.getState().loadFailure).toBeNull();
  });

  it('a channel whose messages could not be read: the pane says so, with "Try again" — and no skeleton', async () => {
    failing.add('listMessages');
    await mount();
    expect(text()).toContain('Couldn’t load this channel');
    expect(host.querySelector('[aria-label="Loading messages"]')).toBeNull();

    await press('Try again'); // still down: the same error comes back (not a skeleton, not a crash)
    expect(text()).toContain('Couldn’t load this channel');

    failing.clear();
    await press('Try again');
    expect(text()).toContain('hello from the past');
    expect(text()).not.toContain('Couldn’t load this channel');
  });

  it('a community whose channels could not be read: the channel list says so too, and Try again opens the community', async () => {
    failing.add('listChannels');
    await mount();
    expect(text()).toContain('Couldn’t load channels');
    expect(text()).toContain('Couldn’t load this community');

    failing.clear();
    await press('Try again');
    expect(text()).toContain('hello from the past');
    expect(text()).not.toContain('Couldn’t load channels');
  });
});
