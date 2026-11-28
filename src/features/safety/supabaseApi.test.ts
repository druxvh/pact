import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Supabase data layer for safety against a fake client: what it asks for, how database refusals become `SafetyError` codes, and how
 * everything that comes back (reports, file lists, the "hand over admin" list) is cleaned — it is another person's text.
 */

type Result = { data: unknown; error: unknown };
const calls: Array<{ fn: string; args: unknown }> = [];
const removed: Array<{ bucket: string; paths: string[] }> = [];
let respond: (fn: string, args: unknown) => Result = () => ({ data: null, error: null });
let storageError: unknown = null;

const fake = {
  rpc: (fn: string, args: unknown) => {
    calls.push({ fn, args });
    return Promise.resolve(respond(fn, args));
  },
  storage: {
    from: (bucket: string) => ({
      remove: (paths: string[]) => {
        removed.push({ bucket, paths });
        return Promise.resolve({ error: storageError });
      },
    }),
  },
};
vi.mock('@/lib/supabase/client', () => ({ supabase: fake }));

const { createSupabaseSafetyApi, parseReport, parseStoragePaths, parseTransferList, snapshotText, toSafetyError } = await import('./supabaseApi');

const ME = '11111111-1111-4111-8111-111111111111';
const COMM = '22222222-2222-4222-8222-222222222222';
const MSG = '33333333-3333-4333-8333-333333333333';
const err = (message: string, extra: Record<string, unknown> = {}) => ({ error: { message, ...extra }, data: null });

beforeEach(() => {
  calls.length = 0;
  removed.length = 0;
  storageError = null;
  respond = () => ({ data: null, error: null });
});

describe('what a database refusal means', () => {
  it.each([
    ['confirm_mismatch', 'confirm_mismatch'],
    ['rate_limited', 'rate_limited'],
    ['not_allowed', 'not_allowed'],
    ['not_admin', 'not_admin'],
    ['invalid_kind', 'invalid'],
    ['invalid_reason', 'invalid'],
    ['invalid_details', 'invalid'],
    ['invalid_action', 'invalid'],
    ['not_found', 'not_found'],
    ['already_resolved', 'already_resolved'],
    ['not_signed_in', 'not_signed_in'],
    ['Failed to fetch', 'network'],
    ['something nobody planned for', 'unavailable'],
  ])('%s → %s', (message, code) => {
    expect(toSafetyError({ message }).code).toBe(code);
  });

  it('a missing function is "unavailable" (the migration is not applied)', () => {
    expect(toSafetyError({ code: 'PGRST202', message: 'Could not find the function public.report_content' }).code).toBe('unavailable');
  });

  it('must_transfer carries the communities from the error DETAIL, cleaned', () => {
    const e = toSafetyError({
      message: 'must_transfer',
      details: JSON.stringify([
        { id: COMM, name: '  Pact​ Club  ' },
        { id: 'not-an-id', name: 'dropped' },
        { id: MSG, name: 42 },
      ]),
    });
    expect(e.code).toBe('must_transfer');
    expect(e.communities).toEqual([
      { id: COMM, name: 'Pact Club' },
      { id: MSG, name: 'A community' },
    ]);
  });

  it('unreadable DETAIL gives an empty list, never a throw', () => {
    expect(parseTransferList('{{{')).toEqual([]);
    expect(parseTransferList({ not: 'a list' })).toEqual([]);
    expect(parseTransferList(null)).toEqual([]);
  });
});

describe('report', () => {
  it('sends the contract names and cleans the details', async () => {
    await createSupabaseSafetyApi(ME).report({ kind: 'message', target: MSG, reason: 'spam', details: `  line one\n\nline   two ${'x'.repeat(600)}` });
    const args = calls[0]?.args as Record<string, string>;
    expect(calls[0]?.fn).toBe('report_content');
    expect(args.p_kind).toBe('message');
    expect(args.p_target).toBe(MSG);
    expect(args.p_reason).toBe('spam');
    expect((args.p_details ?? '').length).toBeLessThanOrEqual(500);
    expect((args.p_details ?? '').startsWith('line one line two')).toBe(true);
  });

  it('refuses a made-up kind or reason before asking the server', async () => {
    const api = createSupabaseSafetyApi(ME);
    await expect(api.report({ kind: 'nope' as never, target: MSG, reason: 'spam', details: '' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(api.report({ kind: 'note', target: MSG, reason: 'nope' as never, details: '' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(api.report({ kind: 'note', target: '   ', reason: 'spam', details: '' })).rejects.toMatchObject({ code: 'invalid' });
    expect(calls).toHaveLength(0);
  });

  it('turns a refusal into a code', async () => {
    respond = () => err('rate_limited');
    await expect(createSupabaseSafetyApi(ME).report({ kind: 'note', target: MSG, reason: 'spam', details: '' })).rejects.toMatchObject({
      code: 'rate_limited',
    });
  });
});

describe('reports for moderators', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'r1',
    kind: 'message',
    target: MSG,
    reason: 'harassment',
    details: 'details',
    snapshot: { text: '<img src=x onerror=alert(1)>', name: 'Maya' },
    reporter_id: ME,
    target_owner_id: COMM,
    status: 'open',
    created_at: '2026-11-25T10:00:00Z',
    ...over,
  });

  it('open asks for open; resolved asks for dismissed and actioned and merges them newest first', async () => {
    respond = (_fn, args) => {
      const s = (args as { p_status: string }).p_status;
      if (s === 'dismissed') return { error: null, data: [row({ id: 'a', status: 'dismissed', created_at: '2026-11-20T00:00:00Z' })] };
      if (s === 'actioned') return { error: null, data: [row({ id: 'b', status: 'actioned', created_at: '2026-11-24T00:00:00Z' })] };
      return { error: null, data: [row()] };
    };
    const api = createSupabaseSafetyApi(ME);
    expect((await api.reports('open')).map((r) => r.id)).toEqual(['r1']);
    expect(calls[0]?.args).toEqual({ p_status: 'open', p_limit: 100 });
    calls.length = 0;
    expect((await api.reports('resolved')).map((r) => r.id)).toEqual(['b', 'a']);
    expect(calls.map((c) => (c.args as { p_status: string }).p_status)).toEqual(['dismissed', 'actioned']);
  });

  it('treats every field as hostile text: ids cleaned, markup kept as plain text, junk rows dropped', () => {
    const r = parseReport(row({ snapshot: 'a​‮bad   text', reporter_id: 12345, reason: 'wat', kind: 'wat', status: 'weird' }));
    expect(r).toMatchObject({ snapshot: expect.not.stringContaining('‮'), reporterId: '', reason: 'other', kind: 'other', status: 'dismissed' });
    expect(parseReport(null)).toBeNull();
    expect(parseReport({ id: '' })).toBeNull();
    expect(parseReport({ id: 'x'.repeat(200) })).toBeNull();
    expect(parseReport(row({ snapshot: { text: '<b>hi</b>' } }))?.snapshot).toBe('<b>hi</b>');
  });

  it('snapshotText reads strings and the readable fields of an object, capped', () => {
    expect(snapshotText({ text: 'one', name: 'two', secret: 'no' })).toBe('one · two');
    expect(snapshotText('x'.repeat(900)).length).toBeLessThanOrEqual(400);
    expect(snapshotText(42)).toBe('');
  });

  it('resolve sends the action; a made-up action never leaves', async () => {
    const api = createSupabaseSafetyApi(ME);
    await api.resolveReport('r1', 'dismiss');
    expect(calls[0]).toEqual({ fn: 'admin_resolve_report', args: { p_id: 'r1', p_action: 'dismiss' } });
    await expect(api.resolveReport('r1', 'burn' as never)).rejects.toMatchObject({ code: 'invalid' });
    respond = () => err('already_resolved');
    await expect(api.resolveReport('r1', 'actioned')).rejects.toMatchObject({ code: 'already_resolved' });
  });
});

describe('my files', () => {
  it('lists pictures (in avatars) and uploads, only the two known buckets and sane paths', () => {
    expect(
      parseStoragePaths({
        avatars: [`${ME}/me.png`, `${ME}/me.png`, '../escape', '/abs'],
        attachments: [
          { bucket: 'community-media', path: `${COMM}/${ME}/a.png` },
          { bucket: 'secrets', path: 'x' },
          { bucket: 'community-media', path: '' },
          'junk',
        ],
      }),
    ).toEqual([
      { bucket: 'avatars', path: `${ME}/me.png` },
      { bucket: 'community-media', path: `${COMM}/${ME}/a.png` },
    ]);
    expect(parseStoragePaths(null)).toEqual([]);
  });

  it('removes per bucket and counts the files that could not be removed', async () => {
    const api = createSupabaseSafetyApi(ME);
    const files = [
      { bucket: 'avatars', path: 'a' },
      { bucket: 'community-media', path: 'b' },
      { bucket: 'elsewhere', path: 'c' },
    ];
    expect(await api.removeFiles(files)).toBe(1);
    expect(removed).toEqual([
      { bucket: 'avatars', paths: ['a'] },
      { bucket: 'community-media', paths: ['b'] },
    ]);
    storageError = { message: 'nope' };
    expect(await api.removeFiles(files.slice(0, 2))).toBe(2);
  });

  it('delete_my_account sends the typed username', async () => {
    await createSupabaseSafetyApi(ME).deleteAccount('maya');
    expect(calls[0]).toEqual({ fn: 'delete_my_account', args: { p_confirm: 'maya' } });
    respond = () => err('confirm_mismatch');
    await expect(createSupabaseSafetyApi(ME).deleteAccount('x')).rejects.toMatchObject({ code: 'confirm_mismatch' });
  });
});
