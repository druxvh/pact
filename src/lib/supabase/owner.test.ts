import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// What the device's snapshot list says (the real one is IndexedDB, which the test DOM does not have).
const snapshots = vi.hoisted(() => ({ metas: [] as Array<{ kind: 'auto' | 'manual' | 'safety' }> }));
vi.mock('@/lib/backup/db', async (orig) => {
  const real = await orig<typeof import('@/lib/backup/db')>();
  return { ...real, idbSnapshotDb: () => ({ ...real.idbSnapshotDb(), list: async () => snapshots.metas }) };
});

import { needsAccount } from '@/app/routes';
import { deviceWipe, handleDeviceWiped, persistenceFrozen, resetPersistenceForTests, resetWipeListeningForTests } from '@/lib/persist';
import { AUTH_STORAGE_KEY } from './client';
import {
  accountGuard,
  bindTab,
  claimLocalData,
  DECLINED,
  deviceOnlyData,
  hasDeviceOnlyData,
  isAccountCurrent,
  localOwner,
  OWNER_KEY,
  resetTabBinding,
  SESSION_GONE_RELOAD_MS,
  startAccountWatch,
  tabOwner,
} from './owner';

describe('claimLocalData', () => {
  beforeEach(() => {
    localStorage.clear();
    resetTabBinding();
    resetPersistenceForTests();
  });

  it('the first account to sign in claims what is already on the device and keeps it', async () => {
    localStorage.setItem('pact-notes', '{"state":{"notes":[1]}}');
    expect(await claimLocalData('user-a')).toBe(true);
    expect(localOwner()).toBe('user-a');
    expect(localStorage.getItem('pact-notes')).not.toBeNull();
  });

  it('the same account signing in again changes nothing', async () => {
    await claimLocalData('user-a');
    localStorage.setItem('pact-kanban', 'x');
    expect(await claimLocalData('user-a')).toBe(true);
    expect(localStorage.getItem('pact-kanban')).toBe('x');
  });

  it('a different account never inherits the previous account’s data', async () => {
    await claimLocalData('user-a');
    for (const k of [
      'pact-user',
      'pact-notes',
      'pact-kanban',
      'pact-timer',
      'pact-chat',
      'pact-home-layout',
      'pact-commands',
      'pact-sync-notes',
      'pact-notifications',
      'pact-nowplaying',
    ])
      localStorage.setItem(k, 'private');
    localStorage.setItem('pact-theme', 'keep'); // browser preferences aren't personal data
    localStorage.setItem('pact-home', 'keep'); // shortcuts are guest features
    expect(await claimLocalData('user-b')).toBe(false); // caller must reload
    for (const k of [
      'pact-user',
      'pact-notes',
      'pact-kanban',
      'pact-timer',
      'pact-chat',
      'pact-home-layout',
      'pact-commands',
      'pact-sync-notes',
      'pact-notifications',
      'pact-nowplaying',
    ])
      expect(localStorage.getItem(k)).toBeNull();
    expect(localStorage.getItem('pact-theme')).toBe('keep');
    expect(localStorage.getItem('pact-home')).toBe('keep');
    expect(localOwner()).toBe('user-b');
  });
});

describe('switching accounts asks before removing what exists only on this device', () => {
  const stored = (key: string, state: Record<string, unknown>) => localStorage.setItem(key, JSON.stringify({ state, version: 1 }));
  beforeEach(() => {
    localStorage.clear();
    resetTabBinding();
    resetPersistenceForTests();
    snapshots.metas = [];
  });
  /** A device that user-a used: a few notes (synced, so nothing to lose), and then whatever else `extra` adds. */
  const deviceOfA = async (extra: () => void = () => {}) => {
    await claimLocalData('user-a');
    stored('pact-notes', { notes: [{ id: 'n1' }] });
    extra();
  };

  it('counts what would be lost: tasks, focus sessions, messages and snapshots a person made — not notes, not automatic snapshots', async () => {
    stored('pact-kanban', { tasks: [{}, {}, {}] });
    stored('pact-timer', { sessions: [{}, {}] });
    stored('pact-chat', { messages: [{}] });
    stored('pact-notes', { notes: [{}, {}, {}, {}] });
    snapshots.metas = [{ kind: 'auto' }, { kind: 'auto' }, { kind: 'safety' }, { kind: 'manual' }];
    expect(await deviceOnlyData()).toEqual({ tasks: 3, sessions: 2, messages: 1, snapshots: 2, widgets: 0, commands: 0, articles: 0 });
  });

  it('counts what widgets hold, custom commands and saved articles: they exist only here too, and are wiped the same', async () => {
    stored('pact-widget-data', { data: { habit1: { days: ['2026-12-28'] }, list1: { items: ['milk'] } } });
    stored('pact-commands', { items: [{}] });
    stored('pact-discover', { saved: [{}, {}] });
    const d = await deviceOnlyData();
    expect(d).toMatchObject({ widgets: 2, commands: 1, articles: 2 });
    expect(hasDeviceOnlyData({ ...d, commands: 0, articles: 0 })).toBe(true);
  });

  it('counts nothing from storage that is missing or damaged', async () => {
    localStorage.setItem('pact-kanban', '{not json');
    localStorage.setItem('pact-timer', JSON.stringify({ state: { sessions: 7 } }));
    expect(await deviceOnlyData()).toEqual({ tasks: 0, sessions: 0, messages: 0, snapshots: 0, widgets: 0, commands: 0, articles: 0 });
  });

  it('asks, and when the person agrees the previous account’s data is wiped as before', async () => {
    await deviceOfA(() => stored('pact-kanban', { tasks: [{ id: 't1' }, { id: 't2' }] }));
    const confirmWipe = vi.fn(async () => true);
    expect(await claimLocalData('user-b', tabOwner(), confirmWipe)).toBe(false); // the page reloads
    expect(confirmWipe).toHaveBeenCalledWith(expect.objectContaining({ tasks: 2, sessions: 0, messages: 0, snapshots: 0 }));
    expect(localStorage.getItem('pact-kanban')).toBeNull();
    expect(localStorage.getItem('pact-notes')).toBeNull();
    expect(localOwner()).toBe('user-b');
    expect(persistenceFrozen()).toBe(true);
  });

  it('when the person says no NOTHING is touched, and the caller is told to step back (not to reload)', async () => {
    await deviceOfA(() => {
      stored('pact-kanban', { tasks: [{ id: 't1' }] });
      stored('pact-chat', { messages: [{ id: 'm1' }] });
      snapshots.metas = [{ kind: 'safety' }]; // the "Before sign-out" snapshot
    });
    expect(await claimLocalData('user-b', tabOwner(), async () => false)).toBe(DECLINED);
    expect(JSON.parse(localStorage.getItem('pact-kanban') as string).state.tasks).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('pact-chat') as string).state.messages).toHaveLength(1);
    expect(localStorage.getItem('pact-notes')).not.toBeNull();
    expect(localOwner()).toBe('user-a'); // the device still belongs to the previous account
    expect(persistenceFrozen()).toBe(false); // and this tab carries on writing as before
  });

  it('does not ask when there is nothing that exists only here (notes alone sync back), and wipes as before', async () => {
    await deviceOfA();
    const confirmWipe = vi.fn(async () => false);
    expect(await claimLocalData('user-b', tabOwner(), confirmWipe)).toBe(false);
    expect(confirmWipe).not.toHaveBeenCalled();
    expect(localStorage.getItem('pact-notes')).toBeNull();
    expect(localOwner()).toBe('user-b');
  });

  it('does not ask the account that already owns the device, or a first account claiming a new one', async () => {
    const confirmWipe = vi.fn(async () => false);
    stored('pact-kanban', { tasks: [{ id: 't1' }] });
    expect(await claimLocalData('user-a', null, confirmWipe)).toBe(true); // first claim: keeps what is there
    expect(await claimLocalData('user-a', 'user-a', confirmWipe)).toBe(true);
    expect(confirmWipe).not.toHaveBeenCalled();
    expect(localStorage.getItem('pact-kanban')).not.toBeNull();
  });

  it('leaves the wipe alone when another tab settled the question while it was open (it only reloads)', async () => {
    await deviceOfA(() => stored('pact-kanban', { tasks: [{ id: 't1' }] }));
    const answer = async () => {
      // the other tab answered "remove it" first: it wiped the disk and became the owner, and the new account's data is already being written
      localStorage.removeItem('pact-kanban');
      localStorage.setItem(OWNER_KEY, 'user-b');
      stored('pact-kanban', { tasks: [{ id: 'new-account-task' }] });
      return true;
    };
    expect(await claimLocalData('user-b', tabOwner(), answer)).toBe(false);
    expect(JSON.parse(localStorage.getItem('pact-kanban') as string).state.tasks[0].id).toBe('new-account-task'); // not destroyed again
  });

  it('without a question to ask (the old call shape) it behaves as it always did', async () => {
    await deviceOfA(() => stored('pact-kanban', { tasks: [{ id: 't1' }] }));
    expect(await claimLocalData('user-b')).toBe(false);
    expect(localStorage.getItem('pact-kanban')).toBeNull();
  });
});

describe('what guests can use', () => {
  it('only Home and the Tools (they run on the device: no account, no upload) are open without an account', () => {
    expect(needsAccount('home')).toBe(false);
    expect(needsAccount('tools')).toBe(false);
    for (const s of ['notes', 'kanban', 'timer', 'chat', 'party', 'settings'] as const) expect(needsAccount(s)).toBe(true);
  });
});

import { isCode, isEmail, normalizeCode, normalizeEmail } from './auth';

describe('email sign-in input checks', () => {
  it('accepts normal emails and normalises case and spaces', () => {
    expect(isEmail('  Dev@Example.com ')).toBe(true);
    expect(normalizeEmail('  Dev@Example.com ')).toBe('dev@example.com');
  });
  it('rejects things that are not emails', () => {
    for (const bad of ['', 'plain', 'a@b', 'a b@c.com', '@c.com', 'a@@c.com', `${'x'.repeat(250)}@c.com`]) expect(isEmail(bad)).toBe(false);
  });
  it('accepts 6–10 digit codes, tolerating pasted spaces', () => {
    expect(isCode('123456')).toBe(true);
    expect(isCode('123 456')).toBe(true);
    expect(normalizeCode(' 123 456 ')).toBe('123456');
    for (const bad of ['', '12345', '12345a', '12345678901', 'abcdef']) expect(isCode(bad)).toBe(false);
  });
});

const sessionOf = (id: string) => JSON.stringify({ access_token: 'a', refresh_token: 'r', user: { id } });

describe('a second tab cannot slip another account past the guard', () => {
  beforeEach(() => {
    localStorage.clear();
    resetTabBinding();
    resetPersistenceForTests();
  });

  it('tab A holds account A’s data in memory; tab B already switched the device to account B → A must reload, not adopt B', async () => {
    localStorage.setItem(OWNER_KEY, 'user-a');
    bindTab(); // this tab started with A's data
    // tab B (another page) signs in as B: it wipes A's data and claims the device
    localStorage.removeItem('pact-notes');
    localStorage.setItem(OWNER_KEY, 'user-b');
    localStorage.setItem('pact-notes', 'B-new-data');
    // …now the sign-in event reaches tab A. The disk says "owner = B", which used to look fine.
    expect(await claimLocalData('user-b')).toBe(false);
    expect(persistenceFrozen()).toBe(true); // A's stale memory must never be written back
    expect(localStorage.getItem('pact-notes')).toBe('B-new-data'); // and B's fresh data is not wiped by the late tab
    expect(localOwner()).toBe('user-b');
  });

  it('the first tab to notice a change of account wipes the old data and claims the device', async () => {
    localStorage.setItem(OWNER_KEY, 'user-a');
    localStorage.setItem('pact-notes', 'A-data');
    bindTab();
    expect(await claimLocalData('user-b')).toBe(false);
    expect(localStorage.getItem('pact-notes')).toBeNull();
    expect(localOwner()).toBe('user-b');
  });

  it('a tab that started as a guest simply joins the account that claimed the device', async () => {
    bindTab(); // nobody had claimed anything
    localStorage.setItem(OWNER_KEY, 'user-a'); // another tab claimed it
    expect(await claimLocalData('user-a')).toBe(true);
    expect(tabOwner()).toBe('user-a');
  });

  it('the tab’s own account signing in again is fine', async () => {
    localStorage.setItem(OWNER_KEY, 'user-a');
    bindTab();
    expect(await claimLocalData('user-a')).toBe(true);
    expect(persistenceFrozen()).toBe(false);
  });
});

describe('isAccountCurrent — the check made right before every upload and merge', () => {
  beforeEach(() => localStorage.clear());

  it('needs the device owner AND the stored session to be the same account', () => {
    expect(isAccountCurrent('user-a')).toBe(false);
    localStorage.setItem(OWNER_KEY, 'user-a');
    expect(isAccountCurrent('user-a')).toBe(false); // no session at all (signed out in another tab)
    localStorage.setItem(AUTH_STORAGE_KEY, sessionOf('user-a'));
    expect(isAccountCurrent('user-a')).toBe(true);
    localStorage.setItem(AUTH_STORAGE_KEY, sessionOf('user-b')); // another tab signed in as someone else
    expect(isAccountCurrent('user-a')).toBe(false);
    expect(isAccountCurrent('user-b')).toBe(false); // …and the device still belongs to A
    localStorage.setItem(OWNER_KEY, 'user-b');
    expect(isAccountCurrent('user-b')).toBe(true);
  });
});

describe('following other tabs (the storage event)', () => {
  const onSessionRemoved = vi.fn();
  beforeAll(() => startAccountWatch({ onSessionRemoved }));
  beforeEach(() => {
    localStorage.clear();
    resetTabBinding();
    resetPersistenceForTests();
    accountGuard.reload = vi.fn();
  });

  const fire = (key: string, newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: window.localStorage }));

  it('another tab claiming the device for a different account freezes this tab and reloads it', () => {
    localStorage.setItem(OWNER_KEY, 'user-a');
    bindTab();
    fire(OWNER_KEY, 'user-b');
    expect(persistenceFrozen()).toBe(true);
    expect(accountGuard.reload).toHaveBeenCalledOnce();
  });

  it('a different account’s session appearing in storage does the same, even before the owner changes', () => {
    localStorage.setItem(OWNER_KEY, 'user-a');
    bindTab();
    fire(AUTH_STORAGE_KEY, sessionOf('user-b'));
    expect(accountGuard.reload).toHaveBeenCalledOnce();
  });

  it('the same account refreshing its token, or claiming the device again, changes nothing', () => {
    localStorage.setItem(OWNER_KEY, 'user-a');
    bindTab();
    fire(AUTH_STORAGE_KEY, sessionOf('user-a'));
    fire(OWNER_KEY, 'user-a');
    expect(accountGuard.reload).not.toHaveBeenCalled();
    expect(persistenceFrozen()).toBe(false);
  });

  it('an unclaimed tab adopts the new owner instead of reloading', () => {
    bindTab();
    fire(OWNER_KEY, 'user-a');
    expect(tabOwner()).toBe('user-a');
    expect(accountGuard.reload).not.toHaveBeenCalled();
  });

  it('the session disappearing (signed out in another tab — even by hand, with no broadcast) is reported', () => {
    fire(AUTH_STORAGE_KEY, null);
    expect(onSessionRemoved).toHaveBeenCalledOnce();
  });

  describe('signing out in ANOTHER tab, while this one holds the account’s notes in memory', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      onSessionRemoved.mockClear();
      resetWipeListeningForTests();
      deviceWipe.reload = vi.fn();
      localStorage.setItem(OWNER_KEY, 'user-a');
      bindTab();
    });
    afterEach(() => vi.useRealTimers());

    it('stops this tab writing at once (so it cannot put the notes back after the other tab removes them), and reloads shortly after', () => {
      fire(AUTH_STORAGE_KEY, null);
      expect(persistenceFrozen()).toBe(true);
      expect(onSessionRemoved).toHaveBeenCalledOnce();
      expect(accountGuard.reload).not.toHaveBeenCalled(); // waits for the wipe to be announced…
      vi.advanceTimersByTime(SESSION_GONE_RELOAD_MS - 1);
      expect(accountGuard.reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(accountGuard.reload).toHaveBeenCalledOnce(); // …but never longer than that
    });

    it('reloads at once when the other tab announces that it has wiped the notes', () => {
      fire(AUTH_STORAGE_KEY, null);
      handleDeviceWiped(); // (what the announcement does)
      expect(deviceWipe.reload).toHaveBeenCalledOnce();
      expect(persistenceFrozen()).toBe(true);
    });

    it('does nothing to a tab on a device nobody has signed in on (there is no account data to protect)', () => {
      localStorage.clear();
      resetTabBinding();
      bindTab();
      fire(AUTH_STORAGE_KEY, null);
      vi.advanceTimersByTime(SESSION_GONE_RELOAD_MS * 2);
      expect(persistenceFrozen()).toBe(false);
      expect(accountGuard.reload).not.toHaveBeenCalled();
    });
  });
});
