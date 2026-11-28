import { beforeEach, describe, expect, it } from 'vitest';
import { useNotificationStore } from './useNotificationStore';

describe('clearAccountEntries', () => {
  beforeEach(() => useNotificationStore.setState({ notifications: [] }));

  it('drops what an account’s activity produced (keyed entries) and keeps the rest', () => {
    const s = useNotificationStore.getState();
    s.upsert('activity:maya:m1', { title: 'Maya replied: a private thing', body: '', kind: 'chat' });
    s.upsert('mention:c1:ch1:m2', { title: 'Sam mentioned you', body: '', kind: 'chat' });
    s.add({ title: 'Welcome to pact', body: '', kind: 'system' });
    useNotificationStore.getState().clearAccountEntries();
    expect(useNotificationStore.getState().notifications.map((n) => n.title)).toEqual(['Welcome to pact']);
  });
});
