import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Requests whose size or reach depends on how much there is: names asked for by id (the ids travel in the address), and the files that go
 * with a deleted channel (a picture's path comes from its content, so two channels can share one file).
 */

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const removed: string[] = [];
const asked: string[][] = [];

/** Just enough of a PostgREST query: equality and inequality filters, `in`, `range`. */
function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  const at = (r: Row, col: string): unknown => col.split('.').reduce<unknown>((v, k) => (v as Row | undefined)?.[k], r);
  const q = {
    select: () => q,
    order: () => q,
    delete: () => q,
    eq: (col: string, v: unknown) => {
      rows = rows.filter((r) => at(r, col) === v);
      return q;
    },
    neq: (col: string, v: unknown) => {
      rows = rows.filter((r) => (v === '[]' ? (r.attachments as unknown[]).length > 0 : at(r, col) !== v));
      return q;
    },
    in: (col: string, ids: string[]) => {
      asked.push(ids);
      rows = rows.filter((r) => ids.includes(at(r, col) as string));
      return q;
    },
    range: (a: number, b: number) => {
      rows = rows.slice(a, b + 1);
      return q;
    },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    // biome-ignore lint/suspicious/noThenProperty: a PostgREST query is awaited
    then: (done: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(done),
  };
  return q;
}
vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    from: query,
    storage: {
      from: () => ({ remove: async (paths: string[]) => ({ error: null, data: removed.push(...paths) }), getPublicUrl: () => ({ data: { publicUrl: '' } }) }),
    },
  },
}));

const load = async () => (await import('./supabaseApi')).createSupabaseApi('me');

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  removed.length = 0;
  asked.length = 0;
});

describe('the Supabase data layer, at size', () => {
  it('asks for many profiles a part at a time (hundreds of ids do not fit in one address)', async () => {
    const ids = Array.from({ length: 450 }, () => crypto.randomUUID());
    tables.profiles = ids.map((id) => ({ id, username: id.slice(0, 8) }));
    const got = await (await load()).getProfiles(ids);
    expect(got.map((p) => p.id)).toEqual(ids);
    expect(Math.max(...asked.map((a) => a.length))).toBeLessThanOrEqual(100);
  });

  it('deleting a channel keeps the files another channel still shows (or could restore)', async () => {
    const file = (path: string) => ({ path });
    tables.channels = [{ id: 'gone', community_id: 'c' }];
    tables.community_members = [{ community_id: 'c', user_id: 'me', role: 'admin' }];
    tables.messages = [
      { community_id: 'c', channel_id: 'gone', attachments: [file('c/u/only.webp'), file('c/u/shared.webp'), file('c/u/hidden.webp')] },
      { community_id: 'c', channel_id: 'stays', attachments: [file('c/u/shared.webp')] },
    ];
    tables.message_originals = [
      { community_id: 'c', messages: { channel_id: 'gone' }, attachments: [file('c/u/original.webp')] },
      { community_id: 'c', messages: { channel_id: 'stays' }, attachments: [file('c/u/hidden.webp')] },
    ];
    await (await load()).deleteChannel('gone');
    expect(removed.sort()).toEqual(['c/u/only.webp', 'c/u/original.webp']);
  });
});
