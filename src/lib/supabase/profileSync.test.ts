import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const calls = { select: 0 };
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => {
      calls.select++;
      return { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } };
    },
  };
  return { calls, client: { from: () => builder } };
});

vi.mock('@/lib/supabase/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/supabase/client')>()), supabase: fake.client }));

const A = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const B = '9d3f8c9f-2e3b-4d4c-8b52-6e7f809102b3';
const user = (id: string) => ({ id, email: null, provider: 'github', name: null });
const tick = () => new Promise((r) => setTimeout(r, 0));

let active = 0;
let maxActive = 0;
let spy: ReturnType<typeof vi.spyOn>;
// Fresh for every test: `startProfileSync()` starts once per module, and the "back online" listeners and the auth store are shared state, so a test that
// ran first (the order is not guaranteed) would otherwise leave its pulls and its listeners behind for the next one.
let connectivity: typeof import('@/lib/offline').connectivity;
let useAuthStore: typeof import('@/store/useAuthStore').useAuthStore;

beforeEach(async () => {
  vi.resetModules();
  fake.calls.select = 0;
  ({ connectivity } = await import('@/lib/offline'));
  ({ useAuthStore } = await import('@/store/useAuthStore'));
  active = 0;
  maxActive = 0;
  // count the "tell me when the connection is back" subscriptions that are alive at the same time
  const real = connectivity.onBackOnline.bind(connectivity);
  spy = vi.spyOn(connectivity, 'onBackOnline').mockImplementation((fn: () => void) => {
    const off = real(fn);
    active++;
    maxActive = Math.max(maxActive, active);
    let done = false;
    return () => {
      if (!done) active--;
      done = true;
      off();
    };
  });
});
afterEach(() => {
  spy.mockRestore();
  connectivity.reset();
});

describe('the profile pull while offline', () => {
  it('waits for ONE "back online" however many pulls failed, instead of one listener per failure', async () => {
    const { startProfileSync } = await import('./profile');
    useAuthStore.setState({ status: 'signedIn', user: user(A) });
    startProfileSync();
    await tick();
    expect(fake.calls.select).toBe(1);
    expect(active).toBe(1);

    useAuthStore.setState({ user: user(B) }); // another account: another pull, which fails the same way
    await tick();
    useAuthStore.setState({ user: user(A) });
    await tick();
    expect(fake.calls.select).toBe(3);
    expect(maxActive).toBe(1);

    // the connection was lost (the app noticed), then it is back: exactly one retry
    fake.calls.select = 0;
    connectivity.markUnreachable();
    window.dispatchEvent(new Event('online'));
    await tick();
    expect(fake.calls.select).toBe(1);
  });

  it('says nothing about it: a failed read with no connection is not an error toast', async () => {
    const { toast } = await import('sonner');
    const err = vi.spyOn(toast, 'error');
    const { startProfileSync } = await import('./profile');
    useAuthStore.setState({ status: 'signedIn', user: user(B) });
    startProfileSync();
    await tick();
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
});
