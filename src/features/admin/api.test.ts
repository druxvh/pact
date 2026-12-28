import { describe, expect, it, vi } from 'vitest';
import { createAdminApi, type RpcClient, toAdminError } from './api';
import { AdminError } from './types';

const client = (
  impl: (fn: string, args?: Record<string, unknown>) => { data: unknown; error: { code?: string; message?: string; status?: number } | null },
): RpcClient & { rpc: ReturnType<typeof vi.fn> } => ({
  rpc: vi.fn(async (fn: string, args?: Record<string, unknown>) => impl(fn, args)),
});

describe('what a refusal from the database means', () => {
  it('not_admin is "not an admin" however it arrives (the message, the privilege code, a 403)', () => {
    for (const e of [
      { message: 'not_admin', code: '42501' },
      { code: '42501', message: 'permission denied for function is_admin' },
      { status: 403, message: 'x' },
      { message: 'not_admin' },
    ]) {
      expect(toAdminError(e).code).toBe('not_admin');
    }
  });
  it('a missing function means the SQL is not applied; an expired token means sign in again; a dead connection is a network problem', () => {
    expect(toAdminError({ code: 'PGRST202', message: 'Could not find the function public.admin_metrics_overview' }).code).toBe('unavailable');
    expect(toAdminError({ code: '42883', message: 'function does not exist' }).code).toBe('unavailable');
    expect(toAdminError({ code: 'PGRST301', message: 'JWT expired' }).code).toBe('not_signed_in');
    expect(toAdminError({ status: 401, message: 'x' }).code).toBe('not_signed_in');
    expect(toAdminError({ message: 'TypeError: Failed to fetch' }).code).toBe('network');
    expect(toAdminError({ message: 'something else' }).code).toBe('unavailable');
  });
});

describe('the API over RPC', () => {
  it('asks is_admin(): true only for a real true', async () => {
    expect(await createAdminApi(() => client(() => ({ data: true, error: null }))).isAdmin()).toBe(true);
    expect(await createAdminApi(() => client(() => ({ data: false, error: null }))).isAdmin()).toBe(false);
    expect(await createAdminApi(() => client(() => ({ data: 'true', error: null }))).isAdmin()).toBe(false);
    expect(await createAdminApi(() => client(() => ({ data: { x: 1 }, error: null }))).isAdmin()).toBe(false);
  });

  it('is a no — not an error — when the database refuses or the SQL is not applied, but a dropped connection is not an answer', async () => {
    expect(await createAdminApi(() => client(() => ({ data: null, error: { code: '42501', message: 'permission denied' } }))).isAdmin()).toBe(false);
    expect(await createAdminApi(() => client(() => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }))).isAdmin()).toBe(
      false,
    );
    await expect(createAdminApi(() => client(() => ({ data: null, error: { message: 'Failed to fetch' } }))).isAdmin()).rejects.toMatchObject({
      code: 'network',
    });
  });

  it('with no client (no backend configured) is not an admin', async () => {
    expect(await createAdminApi(() => null).isAdmin()).toBe(false);
    await expect(createAdminApi(() => null).overview(30)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('asks for the overview with the range kept within 1–90, and parses the answer', async () => {
    const c = client(() => ({ data: { totals: { dau: 3 } }, error: null }));
    const api = createAdminApi(() => c);
    expect((await api.overview(30)).totals.dau).toBe(3);
    await api.overview(0);
    await api.overview(9999);
    await api.overview(Number.NaN);
    expect(c.rpc.mock.calls.map((x) => x[1])).toEqual([{ p_days: 30 }, { p_days: 30 }, { p_days: 90 }, { p_days: 30 }]);
    expect(c.rpc.mock.calls[0]?.[0]).toBe('admin_metrics_overview');
  });

  it('asks for the per-day rows with null for what is not given', async () => {
    const c = client(() => ({ data: [{ day: '2026-11-19', name: 'app_open', key: '', events: 1, installs: 1, users: 1 }], error: null }));
    const rows = await createAdminApi(() => c).events({ from: '2026-11-01', name: 'app_open' });
    expect(rows).toHaveLength(1);
    expect(c.rpc).toHaveBeenCalledWith('admin_metrics_events', { p_from: '2026-11-01', p_to: null, p_name: 'app_open' });
  });

  it('turns a refusal into an AdminError the page can read', async () => {
    const api = createAdminApi(() => client(() => ({ data: null, error: { code: '42501', message: 'not_admin' } })));
    await expect(api.overview(30)).rejects.toBeInstanceOf(AdminError);
    await expect(api.overview(30)).rejects.toMatchObject({ code: 'not_admin' });
  });
});

describe('a server that is having trouble', () => {
  // supabase-js puts the HTTP status beside the error, not in it
  const down = (status: number, error: { code?: string; message?: string }) =>
    createAdminApi(() => ({ rpc: async () => ({ data: null, error, status }) }) as unknown as RpcClient);

  it('is not a “no”: an owner is not turned away (and the “no” remembered for an hour) because of a 503, a timeout or an expired token', async () => {
    await expect(down(503, { message: 'upstream connect error' }).isAdmin()).rejects.toMatchObject({ code: 'network' });
    await expect(down(500, { code: '57014', message: 'canceling statement due to statement timeout' }).isAdmin()).rejects.toMatchObject({ code: 'network' });
    await expect(down(429, { message: 'Too many requests' }).isAdmin()).rejects.toMatchObject({ code: 'network' });
    await expect(down(401, { code: 'PGRST301', message: 'JWT expired' }).isAdmin()).rejects.toMatchObject({ code: 'not_signed_in' });
  });

  it('is not “the SQL isn’t set up” either', async () => {
    await expect(down(503, { message: '<html>Service Unavailable</html>' }).overview(30)).rejects.toMatchObject({ code: 'network' });
    await expect(down(404, { code: 'PGRST202', message: 'Could not find the function' }).overview(30)).rejects.toMatchObject({ code: 'unavailable' });
  });
});
