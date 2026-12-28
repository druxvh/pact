import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/useAuthStore';
import { type AdminApi, setAdminApiForTesting } from './api';
import { ADMIN_CACHE_KEY, ADMIN_CACHE_MS, ADMIN_NO_CACHE_MS, selectIsAdmin, stopWatchingAdminStatus, useAdminStore, watchAdminStatus } from './store';
import { AdminError } from './types';

const signIn = (id = 'u1') => useAuthStore.setState({ status: 'signedIn', user: { id, email: null, provider: 'github', name: null } });
const fakeApi = (isAdmin: () => Promise<boolean>): AdminApi & { isAdmin: ReturnType<typeof vi.fn> } =>
  ({ isAdmin: vi.fn(isAdmin), overview: vi.fn(), events: vi.fn() }) as never;

beforeEach(() => {
  stopWatchingAdminStatus(); // (these tests call check() themselves; one test starts the watching again)
  useAdminStore.setState({ status: 'unknown', failed: false, fresh: false });
  useAuthStore.setState({ status: 'guest', user: null });
  setAdminApiForTesting(null);
  localStorage.clear();
});

describe('does this account have the dashboard?', () => {
  it('asks the server once, remembers the answer, and says yes only for a yes', async () => {
    const api = fakeApi(async () => true);
    setAdminApiForTesting(api);
    signIn();
    await useAdminStore.getState().check();
    expect(useAdminStore.getState().status).toBe('yes');
    expect(selectIsAdmin(useAdminStore.getState())).toBe(true);
    expect(JSON.parse(localStorage.getItem(ADMIN_CACHE_KEY) ?? '{}')).toMatchObject({ uid: 'u1', admin: true });
    await useAdminStore.getState().check();
    expect(api.isAdmin).toHaveBeenCalledTimes(1);
  });

  it('remembers a "no" as well, so an ordinary user never costs the server a request on every new tab', async () => {
    const api = fakeApi(async () => false);
    setAdminApiForTesting(api);
    signIn();
    await useAdminStore.getState().check();
    useAdminStore.setState({ status: 'unknown' });
    await useAdminStore.getState().check();
    expect(useAdminStore.getState().status).toBe('no');
    expect(api.isAdmin).toHaveBeenCalledTimes(1);
  });

  it('remembers a "no" for an hour and a "yes" for a day — a new admin shows up within the hour', async () => {
    const api = fakeApi(async () => true);
    setAdminApiForTesting(api);
    signIn();
    const remember = (admin: boolean, ageMs: number) => localStorage.setItem(ADMIN_CACHE_KEY, JSON.stringify({ uid: 'u1', admin, at: Date.now() - ageMs }));
    const status = async () => {
      useAdminStore.setState({ status: 'unknown' });
      await useAdminStore.getState().check();
      return useAdminStore.getState().status;
    };
    remember(false, ADMIN_NO_CACHE_MS - 60_000);
    expect(await status()).toBe('no');
    expect(api.isAdmin).not.toHaveBeenCalled();
    remember(false, ADMIN_NO_CACHE_MS + 1_000);
    expect(await status()).toBe('yes'); // asked again, and the server now says yes
    expect(api.isAdmin).toHaveBeenCalledTimes(1);
    remember(true, ADMIN_NO_CACHE_MS + 60_000);
    expect(await status()).toBe('yes');
    expect(api.isAdmin).toHaveBeenCalledTimes(1); // a yes of that age is still good
  });

  it('knows whether the answer came from the server just now or only from what this browser remembered', async () => {
    setAdminApiForTesting(fakeApi(async () => true));
    signIn();
    await useAdminStore.getState().check();
    expect(useAdminStore.getState()).toMatchObject({ status: 'yes', fresh: true });
    useAdminStore.setState({ status: 'unknown', fresh: false });
    await useAdminStore.getState().check(); // answered from the memory of it
    expect(useAdminStore.getState()).toMatchObject({ status: 'yes', fresh: false });
    useAdminStore.getState().reset();
    expect(useAdminStore.getState()).toMatchObject({ status: 'unknown', fresh: false, failed: false });
  });

  it('deny() is what a refused data call does: the answer becomes a remembered no, however the account was remembered before', async () => {
    signIn();
    localStorage.setItem(ADMIN_CACHE_KEY, JSON.stringify({ uid: 'u1', admin: true, at: Date.now() }));
    useAdminStore.setState({ status: 'yes' });
    useAdminStore.getState().deny();
    expect(useAdminStore.getState()).toMatchObject({ status: 'no', fresh: true, failed: false });
    expect(JSON.parse(localStorage.getItem(ADMIN_CACHE_KEY) ?? '{}')).toMatchObject({ uid: 'u1', admin: false });
    expect(selectIsAdmin(useAdminStore.getState())).toBe(false);
  });

  it('asks again after a day, when forced, and for a different account', async () => {
    const api = fakeApi(async () => true);
    setAdminApiForTesting(api);
    signIn();
    await useAdminStore.getState().check();
    const cached = JSON.parse(localStorage.getItem(ADMIN_CACHE_KEY) ?? '{}');
    localStorage.setItem(ADMIN_CACHE_KEY, JSON.stringify({ ...cached, at: Date.now() - ADMIN_CACHE_MS - 1000 }));
    await useAdminStore.getState().check();
    expect(api.isAdmin).toHaveBeenCalledTimes(2);
    await useAdminStore.getState().check(true);
    expect(api.isAdmin).toHaveBeenCalledTimes(3);
    signIn('u2');
    await useAdminStore.getState().check();
    expect(api.isAdmin).toHaveBeenCalledTimes(4);
  });

  it('does not trust what it cannot read, or a cache from the future', async () => {
    const api = fakeApi(async () => false);
    setAdminApiForTesting(api);
    signIn();
    for (const raw of [
      '{',
      '[]',
      JSON.stringify({ uid: 'u1', admin: 'yes', at: Date.now() }),
      JSON.stringify({ uid: 'u1', admin: true, at: Date.now() + 10 * 86_400_000 }),
      JSON.stringify({ uid: 'someone-else', admin: true, at: Date.now() }),
    ]) {
      localStorage.setItem(ADMIN_CACHE_KEY, raw);
      useAdminStore.setState({ status: 'unknown' });
      await useAdminStore.getState().check();
      expect(useAdminStore.getState().status, raw).toBe('no');
    }
    expect(api.isAdmin).toHaveBeenCalledTimes(5);
  });

  it('a guest is a no without asking anyone', async () => {
    const api = fakeApi(async () => true);
    setAdminApiForTesting(api);
    await useAdminStore.getState().check();
    expect(useAdminStore.getState().status).toBe('no');
    expect(api.isAdmin).not.toHaveBeenCalled();
  });

  it('with no connection it gives no answer yet (the menu stays as it is) and asks again next time', async () => {
    const api = fakeApi(async () => {
      throw new AdminError('network');
    });
    setAdminApiForTesting(api);
    signIn();
    await useAdminStore.getState().check();
    expect(useAdminStore.getState()).toMatchObject({ status: 'unknown', failed: true });
    expect(localStorage.getItem(ADMIN_CACHE_KEY)).toBeNull();
  });

  it('a failed re-ask leaves what was known as it was (a yes stays a yes, a no stays a no) and says it failed', async () => {
    setAdminApiForTesting(
      fakeApi(async () => {
        throw new AdminError('network');
      }),
    );
    signIn();
    for (const known of ['yes', 'no'] as const) {
      useAdminStore.setState({ status: known, failed: false, fresh: false });
      await useAdminStore.getState().check(true);
      expect(useAdminStore.getState(), known).toMatchObject({ status: known, failed: true, fresh: false });
    }
  });

  it('forgets everything on sign-out, including the cached answer; and follows sign-in / sign-out by itself', async () => {
    const api = fakeApi(async () => true);
    setAdminApiForTesting(api);
    watchAdminStatus();
    signIn();
    await vi.waitFor(() => expect(useAdminStore.getState().status).toBe('yes'));
    useAuthStore.setState({ status: 'guest', user: null });
    expect(useAdminStore.getState().status).toBe('unknown');
    expect(localStorage.getItem(ADMIN_CACHE_KEY)).toBeNull();
  });

  it('an answer that arrives after the account changed is thrown away', async () => {
    let release: (v: boolean) => void = () => {};
    const api = fakeApi(() => new Promise<boolean>((r) => (release = r)));
    setAdminApiForTesting(api);
    signIn('u1');
    const pending = useAdminStore.getState().check(true);
    await vi.waitFor(() => expect(api.isAdmin).toHaveBeenCalled());
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u2', email: null, provider: null, name: null } });
    release(true);
    await pending;
    expect(useAdminStore.getState().status).not.toBe('yes');
  });
});

describe('another account signs in without a sign-out in between (from another tab)', () => {
  it('while the first answer is on its way: the second account is asked about too, not left “checking” for ever', async () => {
    let first = (_: boolean) => {};
    const answers = [
      new Promise<boolean>((r) => {
        first = r;
      }),
      Promise.resolve(true),
    ];
    const api = fakeApi(() => answers.shift() as Promise<boolean>);
    setAdminApiForTesting(api);
    watchAdminStatus();
    signIn('u1');
    await vi.waitFor(() => expect(api.isAdmin).toHaveBeenCalledTimes(1));
    signIn('u2');
    first(false);
    await vi.waitFor(() => expect(useAdminStore.getState().status).toBe('yes'));
    expect(JSON.parse(localStorage.getItem(ADMIN_CACHE_KEY) ?? '{}')).toMatchObject({ uid: 'u2', admin: true });
    stopWatchingAdminStatus();
  });

  it('with no connection to ask about the second one, it does not inherit the first one’s “yes”', async () => {
    const answers = [Promise.resolve(true)];
    setAdminApiForTesting(fakeApi(() => answers.shift() ?? Promise.reject(new AdminError('network'))));
    watchAdminStatus();
    signIn('u1');
    await vi.waitFor(() => expect(useAdminStore.getState().status).toBe('yes'));
    signIn('u2');
    await vi.waitFor(() => expect(useAdminStore.getState().failed).toBe(true));
    expect(selectIsAdmin(useAdminStore.getState())).toBe(false);
    stopWatchingAdminStatus();
  });
});
