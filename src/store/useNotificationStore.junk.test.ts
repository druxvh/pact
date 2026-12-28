import { describe, expect, it } from 'vitest';
import { useNotificationStore } from './useNotificationStore';

describe('damaged notifications in storage', () => {
  it('keeps what the bell can draw and drops the rest', async () => {
    const good = { id: 'a', title: 'T', body: 'B', createdAt: '2026-01-01T00:00:00.000Z', read: false, kind: 'chat' };
    const notifications = [good, null, 7, { id: 'x' }, { ...good, id: 'b', kind: 'from-the-future', link: 3, read: 'yes' }, { ...good, createdAt: 'never' }];
    localStorage.setItem('pact-notifications', JSON.stringify({ state: { notifications }, version: 2 }));
    await useNotificationStore.persist.rehydrate();
    const got = useNotificationStore.getState().notifications;
    expect(got.map((n) => [n.id, n.kind, n.read, n.link])).toEqual([
      ['a', 'chat', false, undefined],
      ['b', 'system', false, undefined],
    ]);
  });
});
