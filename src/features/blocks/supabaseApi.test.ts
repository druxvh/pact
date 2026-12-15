import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Supabase data layer for mute / block, against a fake client: what it asks the database for, how it cleans what comes back (rows are
 * input from a server we don't fully trust), how refusals become `BlocksError` codes, and what happens when the migration isn't applied.
 * The rules themselves are tested against a real database in supabase/tests/blocks.mjs.
 */

type Result = { data: unknown; error: unknown };
type Op = [string, unknown[]];
type Call = { table?: string; fn?: string; args?: unknown; ops: Op[] };

const calls: Call[] = [];
let respond: (call: Call) => Result = () => ({ data: null, error: null });

const builder = (call: Call): object => {
  const b: object = new Proxy(
    {},
    {
      get: (_t, prop: string) => {
        if (prop === 'then') return (res: (v: Result) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(respond(call)).then(res, rej);
        return (...args: unknown[]) => {
          call.ops.push([prop, args]);
          return b;
        };
      },
    },
  );
  return b;
};

const fake = {
  from: (table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    return builder(call);
  },
  rpc: (fn: string, args: unknown) => {
    const call: Call = { fn, args, ops: [] };
    calls.push(call);
    return builder(call);
  },
};
vi.mock('@/lib/supabase/client', () => ({ supabase: fake }));

const ME = '11111111-1111-4111-8111-111111111111';
const ALICE = '22222222-2222-4222-8222-222222222222';
const BOB = '33333333-3333-4333-8333-333333333333';

const ok = (data: unknown): Result => ({ data, error: null });
const err = (code: string, message: string, extra: Record<string, unknown> = {}): Result => ({ data: null, error: { code, message, ...extra } });
const load = async () => {
  vi.resetModules();
  const { createSupabaseBlocksApi } = await import('./supabaseApi');
  return createSupabaseBlocksApi(ME);
};
const code = async (p: Promise<unknown>) => ((await p.then(() => null).catch((e) => e)) as { code?: string } | null)?.code ?? null;
const opsOf = (call: Call | undefined) => Object.fromEntries((call?.ops ?? []).map(([name, args]) => [name, args]));

beforeEach(() => {
  calls.length = 0;
  respond = () => ok(null);
});

describe('reading my list', () => {
  it('asks for my rows only, newest first, never more than 500, and nothing but the four columns', async () => {
    respond = () => ok([]);
    const api = await load();
    expect(await api.list()).toEqual([]);
    const call = calls[0];
    expect(call?.table).toBe('activity_blocks');
    const ops = opsOf(call);
    expect(ops.select).toEqual(['blocked_id, kind, label, created_at']);
    expect(ops.order).toEqual(['created_at', { ascending: false }]);
    expect(ops.limit).toEqual([500]);
    // (no filter on who: the database's policy returns only the caller's own rows)
    expect(ops.eq).toBeUndefined();
  });

  it('turns rows into entries: clean names, the server’s own timestamp, one entry per person', async () => {
    respond = () =>
      ok([
        { blocked_id: ALICE, kind: 'mute', label: '  Alice‮  Smith ', created_at: '2026-11-23T10:00:00.123456+00:00' },
        { blocked_id: BOB, kind: 'block', label: '', created_at: '2026-11-22T09:00:00Z' },
        { blocked_id: BOB, kind: 'mute', label: 'dup', created_at: '2026-11-21T09:00:00Z' },
      ]);
    const list = await (await load()).list();
    expect(list.map((e) => [e.userId, e.kind, e.label])).toEqual([
      [ALICE, 'mute', 'Alice Smith'],
      [BOB, 'block', ''],
    ]);
    expect(list[0]?.since).toBe('2026-11-23T10:00:00.123456+00:00');
  });

  it('drops what is not a usable row: a bad id, an unknown kind, myself, something that is not an object', async () => {
    respond = () =>
      ok([
        { blocked_id: 'alex', kind: 'mute', label: 'Alex', created_at: '2026-11-23T10:00:00Z' },
        { blocked_id: ALICE, kind: 'ban', label: 'x', created_at: '2026-11-23T10:00:00Z' },
        { blocked_id: ME, kind: 'mute', label: 'me', created_at: '2026-11-23T10:00:00Z' },
        { blocked_id: ALICE, kind: 'mute', label: 'ok', created_at: 'yesterday' },
        null,
        7,
        'x',
        [],
      ]);
    const list = await (await load()).list();
    expect(list.map((e) => e.userId)).toEqual([ALICE]);
    expect(list[0]?.since).toBe(new Date(0).toISOString()); // an unreadable date is not shown as "now"
  });

  it('an answer that is not a list is an empty list', async () => {
    respond = () => ok({ nope: true });
    expect(await (await load()).list()).toEqual([]);
  });
});

describe('changing it', () => {
  it('mute and block go through set_relationship with the clean name; unmute through clear_relationship', async () => {
    const api = await load();
    await api.set(ALICE, 'mute', '  Alice‮  Smith ');
    await api.set(BOB, 'block', 'x'.repeat(500));
    await api.clear(ALICE);
    expect(calls.map((c) => c.fn)).toEqual(['set_relationship', 'set_relationship', 'clear_relationship']);
    expect(calls[0]?.args).toEqual({ p_user: ALICE, p_kind: 'mute', p_label: 'Alice Smith' });
    expect((calls[1]?.args as { p_label?: string } | undefined)?.p_label).toHaveLength(60);
    expect(calls[2]?.args).toEqual({ p_user: ALICE });
  });

  it('refuses before asking: not an account, myself, a made-up kind', async () => {
    const api = await load();
    expect(await code(api.set('alex', 'mute', 'Alex'))).toBe('invalid');
    expect(await code(api.set(ME, 'block', 'me'))).toBe('invalid');
    expect(await code(api.set(ALICE, 'ban' as never, 'x'))).toBe('invalid');
    expect(await code(api.clear('alex'))).toBe('invalid');
    expect(calls).toHaveLength(0);
  });

  it('reads a refusal in plain terms', async () => {
    const api = await load();
    const cases: Array<[Result, string]> = [
      [err('P0001', 'too_many', { details: null }), 'limit'],
      [err('P0001', 'rate_limited'), 'rate_limited'],
      [err('', 'x', { status: 429 }), 'rate_limited'],
      [err('42883', 'function public.set_relationship(uuid, text, text) does not exist'), 'unavailable'],
      [err('PGRST202', 'Could not find the function public.set_relationship in the schema cache'), 'unavailable'],
      [err('42P01', 'relation "public.activity_blocks" does not exist'), 'unavailable'],
      [err('PGRST301', 'JWT expired'), 'not_signed_in'],
      [err('42501', 'not_signed_in'), 'not_signed_in'],
      [err('22023', 'invalid_target'), 'invalid'],
      [err('22023', 'invalid_kind'), 'invalid'],
      [err('42501', 'permission denied for function set_relationship'), 'not_allowed'],
      [err('', 'TypeError: Failed to fetch'), 'network'],
      [err('XX000', 'something odd'), 'unavailable'],
    ];
    for (const [result, expected] of cases) {
      respond = () => result;
      expect(await code(api.set(ALICE, 'mute', 'A')), JSON.stringify(result)).toBe(expected);
    }
  });

  it('a missing migration answers unavailable for the list too', async () => {
    respond = () => err('42P01', 'relation "public.activity_blocks" does not exist');
    expect(await code((await load()).list())).toBe('unavailable');
  });
});

describe('one API object per account', () => {
  it('is reused for the same account and replaced for another', async () => {
    vi.resetModules();
    const { blocksApiFor } = await import('./supabaseApi');
    const a = blocksApiFor(ME);
    expect(blocksApiFor(ME)).toBe(a);
    const b = blocksApiFor(ALICE);
    expect(b).not.toBe(a);
    expect(b.me).toBe(ALICE);
  });
});
