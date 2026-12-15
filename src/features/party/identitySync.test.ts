import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { browser } from 'wxt/browser';
import { useProfileSync } from '@/lib/supabase/profile';
import { useAuthStore } from '@/store/useAuthStore';
import { useUserStore } from '@/store/useUserStore';
import { identityFromStores, useIdentitySync } from './identitySync';
import { VIBEPARTY_IDENTITY_KEY, VIBEPARTY_IDENTITY_MIRROR_KEY } from './vibeparty/protocol';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const PATH = `${UID}/ab12cd34ef56ab12.webp`;
const user = { id: UID, email: 'a@b.c', provider: 'github', name: 'Provider Name' };

const setAuth = (status: 'loading' | 'guest' | 'signedIn') => useAuthStore.setState({ status, user: status === 'signedIn' ? user : null });
const setProfile = (displayName: string, username: string, avatarPath?: string) =>
  useUserStore.setState((s) => ({ currentUser: { ...s.currentUser, displayName, username, avatarPath } }));
const mirror = () => JSON.parse(localStorage.getItem(VIBEPARTY_IDENTITY_MIRROR_KEY) ?? 'null');
const published = async () => (await browser.storage.local.get(VIBEPARTY_IDENTITY_KEY))[VIBEPARTY_IDENTITY_KEY] ?? null;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

let host: HTMLDivElement;
let root: Root;
const Probe = () => {
  useIdentitySync();
  return null;
};

beforeEach(async () => {
  localStorage.clear();
  await browser.storage.local.clear();
  setAuth('guest');
  setProfile('You', 'you');
  useProfileSync.setState({ ready: false });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('what the stores say about who is signed in', () => {
  it('"wait" while a stored session is being checked, or the profile hasn’t been merged — that is not "signed out"', () => {
    setAuth('loading');
    expect(identityFromStores()).toBe('wait');
    setAuth('signedIn');
    expect(identityFromStores()).toBe('wait');
  });

  it('nobody when signed out; the account’s name, @username and picture path when signed in and loaded', () => {
    expect(identityFromStores()).toBeNull();
    setAuth('signedIn');
    useProfileSync.setState({ ready: true });
    setProfile('Alex Rivera', 'alex', PATH);
    expect(identityFromStores()).toStrictEqual({ v: 1, userId: UID, name: 'Alex Rivera', username: 'alex', avatar: PATH });
  });

  it('nobody for a profile nobody has filled in ("You" / @you)', () => {
    setAuth('signedIn');
    useProfileSync.setState({ ready: true });
    expect(identityFromStores()).toBeNull();
  });
});

describe('keeping it published (mounted once in the app)', () => {
  it('publishes when the profile has loaded — not before — and follows a rename and a new picture', async () => {
    setAuth('signedIn');
    await act(async () => root.render(createElement(Probe)));
    await settle();
    expect(mirror()).toBeNull(); // the profile isn't there yet: nothing is guessed from "You"

    setProfile('Alex Rivera', 'alex');
    useProfileSync.setState({ ready: true });
    await settle();
    expect(mirror()).toStrictEqual({ v: 1, userId: UID, name: 'Alex Rivera', username: 'alex' });
    expect(await published()).toStrictEqual(mirror());

    setProfile('Alexandra Rivera', 'alex', PATH);
    await settle();
    expect(mirror()).toMatchObject({ name: 'Alexandra Rivera', avatar: PATH });
    expect(await published()).toMatchObject({ name: 'Alexandra Rivera', avatar: PATH });
  });

  it('removes it on sign-out — and not while a stored session is merely being checked', async () => {
    setAuth('signedIn');
    setProfile('Alex Rivera', 'alex');
    useProfileSync.setState({ ready: true });
    await act(async () => root.render(createElement(Probe)));
    await settle();
    expect(mirror()).not.toBeNull();

    setAuth('loading'); // e.g. another tab started up: not a sign-out
    await settle();
    expect(mirror()).not.toBeNull();

    setAuth('guest');
    await settle();
    expect(mirror()).toBeNull();
    expect(await published()).toBeNull();
  });

  it('a different account signing in replaces it (the host also refuses a record that belongs to the previous one)', async () => {
    setAuth('signedIn');
    setProfile('Alex Rivera', 'alex');
    useProfileSync.setState({ ready: true });
    await act(async () => root.render(createElement(Probe)));
    await settle();
    setAuth('guest');
    await settle();

    useAuthStore.setState({ status: 'signedIn', user: { ...user, id: '11111111-2222-4333-8444-555555555555' } });
    setProfile('Sam Okafor', 'sam');
    await settle();
    expect(mirror()).toMatchObject({ userId: '11111111-2222-4333-8444-555555555555', name: 'Sam Okafor' });
  });

  it('on a page load repairs a copy that fell out of step (the first run always writes), then only writes changes', async () => {
    setAuth('signedIn');
    setProfile('Alex Rivera', 'alex');
    useProfileSync.setState({ ready: true });
    localStorage.setItem(VIBEPARTY_IDENTITY_MIRROR_KEY, JSON.stringify({ v: 1, userId: UID, name: 'Alex Rivera', username: 'alex' })); // already current
    await browser.storage.local.clear(); // …but the other copy was lost
    await act(async () => root.render(createElement(Probe)));
    await settle();
    expect(await published()).toMatchObject({ name: 'Alex Rivera' });
  });
});
