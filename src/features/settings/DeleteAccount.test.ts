import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemorySafetyServer } from '@/features/safety/memoryApi';
import { useAuthStore } from '@/store/useAuthStore';
import { useUserStore } from '@/store/useUserStore';
import { click, type Mounted, mount, press, run, type as typeInto } from '@/test/render';

let offline = false;
vi.mock('@/lib/offlineHooks', () => ({ useOffline: () => offline, useOnlineEpoch: () => 0 }));
vi.mock('@/lib/toast', () => ({ notify: { success: () => {}, error: () => {}, info: () => {} } }));

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LAB = '22222222-2222-4222-8222-222222222222';
let server: MemorySafetyServer;
const order: string[] = [];
const finished = vi.fn();
let handOver: Array<{ id: string; name: string }> = [];

vi.mock('./accountDeletionDeps', () => ({
  realDeleteDeps: (onStep?: (s: string) => void) => {
    const api = server.api(ME);
    return {
      api,
      communitiesToHandOver: async () => handOver,
      wipeDevice: async () => void order.push('wipe'),
      signOut: async () => void order.push('signOut'),
      isOffline: () => offline,
      onStep,
    };
  },
  finishAfterDeletion: (n: number) => finished(n),
}));
vi.mock('@/lib/backup', () => ({ exportBackupFile: async () => {} }));
const { DeleteAccountSection } = await import('./DeleteAccount');

let mounted: Mounted | null = null;
const settle = () => run(async () => void (await new Promise((r) => setTimeout(r, 30))));
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const byText = (text: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().includes(text)) as HTMLButtonElement;
const field = () => dialog()?.querySelector('input') as HTMLInputElement;
const confirmButton = () => byText('Delete my account', dialog() as HTMLElement);
const open = async () => {
  await click(byText('Delete my account…'));
  await settle();
};

beforeEach(() => {
  server = new MemorySafetyServer();
  server.usernames.set(ME, 'maya');
  server.files.set(ME, [{ bucket: 'avatars', path: `${ME}/me.png` }]);
  useUserStore.setState((s) => ({ currentUser: { ...s.currentUser, username: 'maya' } }));
  useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: 'github', name: null } });
  order.length = 0;
  finished.mockClear();
  offline = false;
  handOver = [];
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  useAuthStore.setState({ status: 'guest', user: null });
  document.body.innerHTML = '';
});

describe('Delete account (Settings → Your data)', () => {
  it('a guest never sees it', async () => {
    useAuthStore.setState({ status: 'guest', user: null });
    mounted = await mount(createElement(DeleteAccountSection));
    expect(document.body.textContent).not.toContain('Delete my account');
  });

  it('is its own section, apart from "Erase everything"', async () => {
    mounted = await mount(createElement(DeleteAccountSection));
    expect(document.getElementById('delete-account')?.textContent).toContain('This can’t be undone');
  });

  it('says what is removed and what stays', async () => {
    mounted = await mount(createElement(DeleteAccountSection));
    await open();
    const text = dialog()?.textContent ?? '';
    for (const part of [
      'Your profile and picture',
      'notes',
      'community memberships and the messages',
      'Files you uploaded',
      'What stays',
      'Nothing is kept on our servers',
      'this device',
    ]) {
      expect(text).toContain(part);
    }
  });

  it('starts with focus on Cancel, and the button waits for the exact @username', async () => {
    mounted = await mount(createElement(DeleteAccountSection));
    await open();
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel');
    expect(confirmButton().disabled).toBe(true);
    await typeInto(field(), '@mayaa');
    expect(confirmButton().disabled).toBe(true);
    await typeInto(field(), '@Maya');
    expect(confirmButton().disabled).toBe(false);
  });

  it('Enter in the field never confirms', async () => {
    mounted = await mount(createElement(DeleteAccountSection));
    await open();
    await typeInto(field(), 'maya');
    await press(field(), 'Enter');
    await settle();
    expect(finished).not.toHaveBeenCalled();
    expect(order).toEqual([]);
    expect(server.deleted.size).toBe(0);
  });

  it('confirming deletes, wipes, signs out and hands over to the page that follows', async () => {
    server.stuckFiles.add(`${ME}/me.png`);
    mounted = await mount(createElement(DeleteAccountSection));
    await open();
    await typeInto(field(), 'maya');
    await click(confirmButton());
    await settle();
    expect(server.deleted.has(ME)).toBe(true);
    expect(order).toEqual(['wipe', 'signOut']);
    expect(finished).toHaveBeenCalledWith(1);
  });

  it('must_transfer lists the communities by name and touches nothing', async () => {
    handOver = [{ id: LAB, name: 'Dev’s Lab' }];
    mounted = await mount(createElement(DeleteAccountSection));
    await open();
    await typeInto(field(), 'maya');
    await click(confirmButton());
    await settle();
    expect(dialog()?.textContent).toContain('Hand over admin of Dev’s Lab first');
    expect(byText('Open', dialog() as HTMLElement)).toBeDefined();
    expect(order).toEqual([]);
    expect(finished).not.toHaveBeenCalled();
    expect(server.files.get(ME)).toHaveLength(1);
  });

  it('a refusal by the server is explained and the dialog stays', async () => {
    server.usernames.set(ME, 'other');
    mounted = await mount(createElement(DeleteAccountSection));
    await open();
    await typeInto(field(), 'maya');
    await click(confirmButton());
    await settle();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('doesn’t match your username');
    expect(order).toEqual([]);
    expect(finished).not.toHaveBeenCalled();
  });

  it('offline: the button in Settings is off, and says it needs a connection', async () => {
    offline = true;
    mounted = await mount(createElement(DeleteAccountSection));
    expect(document.getElementById('delete-account')?.textContent).toContain('Needs a connection');
    expect(byText('Delete my account…').disabled).toBe(true);
  });

  it('Cancel closes without doing anything', async () => {
    mounted = await mount(createElement(DeleteAccountSection));
    await open();
    await click(byText('Cancel', dialog() as HTMLElement));
    await settle();
    expect(order).toEqual([]);
    expect(finished).not.toHaveBeenCalled();
  });
});
