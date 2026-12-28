import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmHost } from '@/components/ui';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { click, type Mounted, mount, press, run } from '@/test/render';
import { BlockedPeopleRow } from './BlockedPeople';
import { setBlocksApiForTesting, useBlocksStore } from './hooks';
import { MemoryBlocksServer } from './memoryApi';
import { PersonSafetyMenu, useSafetyMenuOpen } from './PersonSafetyMenu';

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ALEX = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MAYA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let server: MemoryBlocksServer;
let mounted: Mounted | null = null;
const signIn = () => useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: 'github', name: null } });

beforeEach(() => {
  server = new MemoryBlocksServer();
  setBlocksApiForTesting(server.api(ME));
  useBlocksStore.getState().reset();
  signIn();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  setBlocksApiForTesting(null);
  useBlocksStore.getState().reset();
  useAuthStore.setState({ status: 'guest', user: null });
  document.body.innerHTML = '';
});

const trigger = () => document.querySelector<HTMLButtonElement>('button[aria-label^="More options for"]');
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((e) => e.textContent?.trim());
const settle = () => run(async () => void (await new Promise((r) => setTimeout(r, 20))));
let menuOpen: boolean | null = null;
const OpenProbe = () => {
  menuOpen = useSafetyMenuOpen();
  return null;
};

describe('the person safety menu', () => {
  it('renders nothing for yourself, for a simulated friend (not an account) and for a guest', async () => {
    for (const [userId, setup] of [
      [ME, () => {}],
      ['alex', () => {}],
      [ALEX, () => useAuthStore.setState({ status: 'guest', user: null })],
    ] as Array<[string, () => void]>) {
      useBlocksStore.getState().reset();
      server.available = true;
      signIn();
      setup();
      await useBlocksStore.getState().load();
      mounted = await mount(createElement(PersonSafetyMenu, { userId, name: 'Alex' }));
      await settle();
      expect(trigger(), `${userId}`).toBeNull();
      await mounted.unmount();
      mounted = null;
    }
  });

  it('is a button named for the person, and opens Mute and Block', async () => {
    mounted = await mount(createElement(PersonSafetyMenu, { userId: ALEX, name: 'Alex' }));
    await settle();
    expect(trigger()?.getAttribute('aria-label')).toBe('More options for Alex');
    await click(trigger() as HTMLElement);
    await settle();
    expect(items()).toEqual(['Mute', 'Block', 'Report profile']);
  });

  it('when the server lacks mute and block, the menu is just Report', async () => {
    server.available = false;
    await useBlocksStore.getState().load();
    mounted = await mount(createElement(PersonSafetyMenu, { userId: ALEX, name: 'Alex' }));
    await settle();
    await click(trigger() as HTMLElement);
    await settle();
    expect(items()).toEqual(['Report profile']);
  });

  it('shows how I stand with them: Unmute and Block for someone muted, only Unblock for someone blocked', async () => {
    server.seed(ME, ALEX, 'mute', 'Alex');
    server.seed(ME, MAYA, 'block', 'Maya');
    await useBlocksStore.getState().load();
    mounted = await mount(createElement(PersonSafetyMenu, { userId: ALEX, name: 'Alex' }));
    await settle();
    expect(trigger()?.getAttribute('aria-label')).toBe('More options for Alex (muted)');
    await click(trigger() as HTMLElement);
    await settle();
    expect(items()).toEqual(['Unmute', 'Block', 'Report profile']);
    await mounted.unmount();
    mounted = await mount(createElement(PersonSafetyMenu, { userId: MAYA, name: 'Maya' }));
    await settle();
    await click(trigger() as HTMLElement);
    await settle();
    expect(items()).toEqual(['Unblock', 'Report profile']);
  });

  it('Mute adds them to the list at once; the click and the Enter on the menu never reach the card around it', async () => {
    const outer = vi.fn();
    const outerKey = vi.fn();
    mounted = await mount(createElement('div', { onClick: outer, onKeyDown: outerKey }, createElement(PersonSafetyMenu, { userId: ALEX, name: 'Alex' })));
    await settle();
    await click(trigger() as HTMLElement);
    await press(trigger() as HTMLElement, 'Enter');
    await settle();
    const mute = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) => e.textContent?.trim() === 'Mute');
    expect(mute).toBeTruthy();
    await click(mute as HTMLElement);
    await settle();
    expect(useBlocksStore.getState().entries[ALEX]?.kind).toBe('mute');
    expect((await server.api(ME).list()).map((e) => e.userId)).toEqual([ALEX]);
    expect(outer).not.toHaveBeenCalled();
    expect(outerKey).not.toHaveBeenCalled();
  });

  it('tells a hover card a menu is open while it is, and not after', async () => {
    menuOpen = null;
    mounted = await mount(createElement('div', null, createElement(OpenProbe), createElement(PersonSafetyMenu, { userId: ALEX, name: 'Alex' })));
    await settle();
    expect(menuOpen).toBe(false);
    await click(trigger() as HTMLElement);
    await settle();
    expect(menuOpen).toBe(true);
    await mounted.unmount(); // a card that goes away with its menu open must not leave it "open" for good
    mounted = await mount(createElement(OpenProbe));
    expect(menuOpen).toBe(false);
  });
});

describe('Undo after Block', () => {
  it('goes back to how it was: someone who was muted is muted again, not let back in', async () => {
    const undo = vi.spyOn(notify, 'undo').mockReturnValue('t');
    vi.spyOn(notify, 'error').mockReturnValue('t');
    server.seed(ME, ALEX, 'mute', 'Alex');
    await useBlocksStore.getState().load();
    mounted = await mount(createElement('div', null, createElement(PersonSafetyMenu, { userId: ALEX, name: 'Alex' }), createElement(ConfirmHost)));
    await click(trigger() as HTMLElement);
    await settle();
    await click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) => e.textContent?.trim() === 'Block') as HTMLElement);
    await settle();
    await click([...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')].find((e) => e.textContent?.trim() === 'Block') as HTMLElement);
    await settle();
    expect(server.lists.get(ME)?.get(ALEX)?.kind).toBe('block');
    await run(() => undo.mock.calls[0]?.[1]());
    await settle();
    expect(server.lists.get(ME)?.get(ALEX)?.kind).toBe('mute');
    vi.restoreAllMocks();
  });
});

describe('the Muted and blocked row in Settings', () => {
  const text = () => document.body.textContent ?? '';

  it('says how to start when the list is empty, and counts each kind when it is not', async () => {
    mounted = await mount(createElement(BlockedPeopleRow));
    await settle();
    expect(text()).toContain('Muted and blocked');
    expect(text()).toMatch(/Nobody\./);
    await mounted.unmount();
    server.seed(ME, ALEX, 'mute', 'Alex');
    server.seed(ME, MAYA, 'block', 'Maya');
    await useBlocksStore.getState().load();
    mounted = await mount(createElement(BlockedPeopleRow));
    await settle();
    expect(text()).toContain('1 muted · 1 blocked');
  });

  it('lists the people with the way back, which works', async () => {
    server.seed(ME, ALEX, 'mute', 'Alex');
    server.seed(ME, MAYA, 'block', 'Maya');
    await useBlocksStore.getState().load();
    mounted = await mount(createElement(BlockedPeopleRow));
    await settle();
    await click([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Manage')) as HTMLElement);
    await settle();
    expect([...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')).filter(Boolean)).toEqual(
      expect.arrayContaining(['Unmute Alex', 'Unblock Maya']),
    );
    await click(document.querySelector('button[aria-label="Unmute Alex"]') as HTMLElement);
    await settle();
    expect(useBlocksStore.getState().entries[ALEX]).toBeUndefined();
    expect(useBlocksStore.getState().entries[MAYA]?.kind).toBe('block');
  });

  it('shows an honest empty state in the panel', async () => {
    mounted = await mount(createElement(BlockedPeopleRow));
    await settle();
    await click([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Manage')) as HTMLElement);
    await settle();
    expect(text()).toContain('Nobody muted or blocked.');
  });

  it('says so when the server doesn’t have the update, instead of showing a list that can’t work', async () => {
    server.available = false;
    mounted = await mount(createElement(BlockedPeopleRow));
    await settle();
    expect(text()).toContain('aren’t available on this server yet');
    expect((document.querySelector('button') as HTMLButtonElement | null)?.disabled).toBe(true);
  });

  it('asks guests to sign in', async () => {
    useAuthStore.setState({ status: 'guest', user: null });
    mounted = await mount(createElement(BlockedPeopleRow));
    await settle();
    expect(text()).toContain('Sign in to mute or block people.');
  });
});
