import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { AUTH_STORAGE_KEY } from '@/lib/supabase/client';
import { OWNER_KEY } from '@/lib/supabase/owner';
import { useUserStore } from '@/store/useUserStore';
import { AUTH_KEY, LOCAL_OWNER_KEY, publishedIdentity, publishIdentity, repairIdentity, storedUserId } from './identityStore';
import type { StoredIdentity } from './vibeparty/identity';
import { VIBEPARTY_IDENTITY_KEY, VIBEPARTY_IDENTITY_MIRROR_KEY, VIBEPARTY_LEGACY_NAME_KEY } from './vibeparty/protocol';

const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const OTHER = '11111111-2222-4333-8444-555555555555';
const PATH = `${UID}/ab12cd34ef56ab12.webp`;
const alex: StoredIdentity = { v: 1, userId: UID, name: 'Alex Rivera', username: 'alex', avatar: PATH };

const signIn = (id = UID) => localStorage.setItem(AUTH_KEY, JSON.stringify({ access_token: 'x', refresh_token: 'y', user: { id } }));
const area = () => browser.storage.local.get([VIBEPARTY_IDENTITY_KEY, VIBEPARTY_LEGACY_NAME_KEY]);

beforeEach(async () => {
  localStorage.clear();
  await browser.storage.local.clear();
  useUserStore.setState((s) => ({ currentUser: { ...s.currentUser, displayName: 'You', username: 'you', avatarPath: undefined } }));
});

describe('the keys this module reads without importing the Supabase client', () => {
  it('are the real ones (the popup must not load supabase-js, so it can’t import them — this keeps the copies honest)', () => {
    expect(AUTH_KEY).toBe(AUTH_STORAGE_KEY);
    expect(LOCAL_OWNER_KEY).toBe(OWNER_KEY);
  });
});

describe('which account is signed in on this device', () => {
  it('reads the user id from the stored session, and nothing else', () => {
    expect(storedUserId()).toBeNull();
    signIn();
    expect(storedUserId()).toBe(UID);
    localStorage.setItem(AUTH_KEY, '{"user":{"id":"x"}}');
    expect(storedUserId()).toBeNull(); // not a plausible id
    localStorage.setItem(AUTH_KEY, 'not json');
    expect(storedUserId()).toBeNull();
    localStorage.setItem(AUTH_KEY, JSON.stringify({ user: {} }));
    expect(storedUserId()).toBeNull();
  });
});

describe('publishing the identity', () => {
  it('writes it where the host (localStorage) and the YouTube panel (chrome.storage.local) can read it', async () => {
    await publishIdentity(alex);
    expect(JSON.parse(localStorage.getItem(VIBEPARTY_IDENTITY_MIRROR_KEY) ?? 'null')).toStrictEqual(alex);
    expect((await area())[VIBEPARTY_IDENTITY_KEY]).toStrictEqual(alex);
  });

  it('removes the old name field VibeParty used to keep', async () => {
    await browser.storage.local.set({ [VIBEPARTY_LEGACY_NAME_KEY]: 'OldGuest' });
    await publishIdentity(alex);
    expect((await area())[VIBEPARTY_LEGACY_NAME_KEY]).toBeUndefined();
  });

  it('writes nothing when nothing changed — unless asked to repair', async () => {
    await publishIdentity(alex);
    const set = vi.spyOn(browser.storage.local, 'set');
    await publishIdentity(alex);
    expect(set).not.toHaveBeenCalled();
    await publishIdentity(alex, { force: true });
    expect(set).toHaveBeenCalledTimes(1);
    await publishIdentity({ ...alex, name: 'Alexandra Rivera' });
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('removes both copies on sign-out', async () => {
    await publishIdentity(alex);
    await publishIdentity(null);
    expect(localStorage.getItem(VIBEPARTY_IDENTITY_MIRROR_KEY)).toBeNull();
    expect((await area())[VIBEPARTY_IDENTITY_KEY]).toBeUndefined();
  });

  it('never throws when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(browser.storage.local, 'set').mockRejectedValue(new Error('blocked'));
    await expect(publishIdentity(alex)).resolves.toBeUndefined();
    vi.restoreAllMocks();
  });
});

describe('the identity of the account that is signed in', () => {
  it('is only the published one that belongs to the stored session', async () => {
    await publishIdentity(alex);
    expect(publishedIdentity()).toBeNull(); // nobody is signed in on this device
    signIn(OTHER);
    expect(publishedIdentity()).toBeNull(); // somebody else is
    signIn();
    expect(publishedIdentity()).toStrictEqual(alex);
  });
});

describe('repairing it from the popup (which has no live profile sync)', () => {
  const profile = (displayName: string, username: string) =>
    useUserStore.setState((s) => ({ currentUser: { ...s.currentUser, displayName, username, avatarPath: PATH } }));

  it('signed out: removes whatever was left behind, and says nobody', async () => {
    await publishIdentity(alex);
    expect(await repairIdentity()).toBeNull();
    expect(localStorage.getItem(VIBEPARTY_IDENTITY_MIRROR_KEY)).toBeNull();
    expect((await area())[VIBEPARTY_IDENTITY_KEY]).toBeUndefined();
  });

  it('already published for this account: returns it untouched', async () => {
    signIn();
    await publishIdentity(alex);
    const set = vi.spyOn(browser.storage.local, 'set');
    expect(await repairIdentity()).toStrictEqual(alex);
    expect(set).not.toHaveBeenCalled();
  });

  it('missing (the app hasn’t run since the update), but the profile on this device is this account’s: publishes it from there', async () => {
    signIn();
    localStorage.setItem(LOCAL_OWNER_KEY, UID);
    profile('Alex Rivera', 'alex');
    expect(await repairIdentity()).toStrictEqual(alex);
    expect(publishedIdentity()).toStrictEqual(alex);
    expect((await area())[VIBEPARTY_IDENTITY_KEY]).toStrictEqual(alex);
  });

  it('stale (a previous account’s): replaced from this account’s profile, never reused', async () => {
    signIn();
    localStorage.setItem(LOCAL_OWNER_KEY, UID);
    await publishIdentity({ ...alex, userId: OTHER, name: 'Someone Else' });
    profile('Alex Rivera', 'alex');
    expect((await repairIdentity())?.userId).toBe(UID);
    expect(publishedIdentity()?.name).toBe('Alex Rivera');
  });

  it('refuses to publish a profile that belongs to someone else, or one nobody has filled in', async () => {
    signIn();
    profile('Alex Rivera', 'alex');
    expect(await repairIdentity()).toBeNull(); // the device's data has no owner / another owner
    localStorage.setItem(LOCAL_OWNER_KEY, OTHER);
    expect(await repairIdentity()).toBeNull();
    localStorage.setItem(LOCAL_OWNER_KEY, UID);
    profile('You', 'you');
    expect(await repairIdentity()).toBeNull(); // the placeholder is not a name
    expect(localStorage.getItem(VIBEPARTY_IDENTITY_MIRROR_KEY)).toBeNull();
  });
});
