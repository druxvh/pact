import { describe, expect, it } from 'vitest';
import { MemoryBlocksServer } from './memoryApi';
import { BLOCKS_MAX, BlocksError } from './types';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const code = async (p: Promise<unknown>) => ((await p.then(() => null).catch((e) => e)) as { code?: string } | null)?.code ?? null;

describe('the in-memory mute / block list follows the database’s rules', () => {
  it('lists my people newest first, and only mine', async () => {
    const s = new MemoryBlocksServer();
    let t = 1_000;
    s.now = () => (t += 1_000);
    await s.api(A).set(B, 'mute', 'Bee');
    await s.api(A).set(C, 'block', 'Sea');
    await s.api(B).set(C, 'mute', 'Sea');
    expect((await s.api(A).list()).map((e) => e.userId)).toEqual([C, B]);
    expect((await s.api(B).list()).map((e) => e.userId)).toEqual([C]);
    expect(await s.api(C).list()).toEqual([]);
  });

  it('refuses myself and a made-up kind, cleans and caps the name, and keeps the name when a change brings none', async () => {
    const s = new MemoryBlocksServer();
    const api = s.api(A);
    expect(await code(api.set(A, 'mute', 'me'))).toBe('invalid');
    expect(await code(api.set(B, 'ban' as never, 'x'))).toBe('invalid');
    await api.set(B, 'mute', `  Bo‮b ${'x'.repeat(100)}`);
    const first = (await api.list())[0];
    expect(first?.label.length).toBeLessThanOrEqual(60);
    expect(first?.label.startsWith('Bo b')).toBe(true);
    await api.set(B, 'block', '');
    expect((await api.list())[0]?.label).toBe(first?.label);
    expect((await api.list())[0]?.since).toBe(first?.since);
  });

  it('holds at most 500 people; changing someone on the list is not one more; a freed place can be used', async () => {
    const s = new MemoryBlocksServer();
    const api = s.api(A);
    for (let i = 0; i < BLOCKS_MAX; i++) s.seed(A, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, 'mute');
    expect(await code(api.set(B, 'mute', 'B'))).toBe('limit');
    await api.set('00000000-0000-4000-8000-000000000001', 'block', '');
    await api.clear('00000000-0000-4000-8000-000000000002');
    await api.set(B, 'mute', 'B');
    expect((await api.list()).length).toBe(BLOCKS_MAX);
  });

  it('hides: a mute only for the one who made it, a block for both, never for yourself', () => {
    const s = new MemoryBlocksServer();
    s.seed(A, B, 'mute');
    expect(s.hides(A, B)).toBe(true);
    expect(s.hides(B, A)).toBe(false);
    s.seed(A, B, 'block');
    expect(s.hides(B, A)).toBe(true);
    expect(s.hides(A, A)).toBe(false);
    expect(s.hides(A, C)).toBe(false);
  });

  it('a block tells the in-memory Activity to cut the ties; a mute does not', async () => {
    const s = new MemoryBlocksServer();
    const cut: Array<[string, string]> = [];
    s.onBlock = (a, b) => void cut.push([a, b]);
    await s.api(A).set(B, 'mute', 'B');
    expect(cut).toEqual([]);
    await s.api(A).set(B, 'block', 'B');
    expect(cut).toEqual([[A, B]]);
  });

  it('a project without the migration says unavailable; a scripted failure rejects once', async () => {
    const s = new MemoryBlocksServer();
    s.available = false;
    expect(await code(s.api(A).list())).toBe('unavailable');
    s.available = true;
    s.failNext = new BlocksError('rate_limited');
    expect(await code(s.api(A).set(B, 'mute', 'B'))).toBe('rate_limited');
    await s.api(A).set(B, 'mute', 'B');
  });
});
