import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityEvent } from './types';

/**
 * The open community's live stream rides on the shared Realtime channel, which takes a moment to open (it is rebuilt to carry the new
 * streams) — and the channel's first page of messages is read in that moment. A message written between the two is in neither, so the
 * messages stream must say "open now" as well as "resumed", and the store re-reads once on either.
 */
type Listen = { topic: string; spec: { event: string; table: string; filter?: string }; opts?: { onResume?: () => void; onOpen?: () => void } };
const listens: Listen[] = [];
const removed: string[] = [];

vi.mock('@/lib/supabase/realtimeGate', () => ({
  realtimeHub: {
    listen: (topic: string, spec: Listen['spec'], _handler: unknown, opts?: Listen['opts']) => {
      listens.push({ topic, spec, opts });
      return () => void removed.push(`${spec.table}:${spec.event}`);
    },
  },
  pageGate: { subscribe: () => () => {} },
}));

beforeEach(() => {
  listens.length = 0;
  removed.length = 0;
});

const load = async () => {
  const { createSupabaseApi } = await import('./supabaseApi');
  return createSupabaseApi('me');
};

describe('subscribing to one community', () => {
  it('listens to messages, reactions, members and channels of that community only, and tears them all down', async () => {
    const api = await load();
    const off = api.subscribe('c1', () => {});
    expect(listens.map((l) => `${l.spec.table}:${l.spec.event}`)).toEqual([
      'messages:*',
      'message_reactions:INSERT',
      'message_reactions:DELETE',
      'community_members:*',
      'channels:*',
    ]);
    expect(new Set(listens.map((l) => l.spec.filter))).toEqual(new Set(['community_id=eq.c1']));
    off();
    expect(removed).toHaveLength(5);
  });

  it('the messages stream says "resync" when it opens and when it resumes; every stream says it when it resumes', async () => {
    const api = await load();
    const events: CommunityEvent[] = [];
    api.subscribe('c1', (e) => events.push(e));
    const messages = listens.find((l) => l.spec.table === 'messages');
    expect(messages?.opts?.onOpen).toBeTypeOf('function');
    messages?.opts?.onOpen?.();
    expect(events).toEqual([{ type: 'resync' }]);
    for (const l of listens) expect(l.opts?.onResume, l.spec.table).toBeTypeOf('function');
    for (const l of listens) l.opts?.onResume?.();
    expect(events.filter((e) => e.type === 'resync')).toHaveLength(1 + listens.length);
  });

  it('only the messages stream asks for the open signal (the others would repeat it)', async () => {
    const api = await load();
    api.subscribe('c1', () => {});
    expect(listens.filter((l) => l.opts?.onOpen).map((l) => l.spec.table)).toEqual(['messages']);
  });
});
