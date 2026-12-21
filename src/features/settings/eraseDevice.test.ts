import { beforeEach, describe, expect, it, vi } from 'vitest';

const log = vi.hoisted(() => ({
  calls: [] as string[],
  noticeAtAnnounce: undefined as string | null | undefined,
  notesAtAnnounce: undefined as string | null | undefined,
}));

vi.mock('@/features/notes/sync/engine', () => ({ haltNotesSync: () => log.calls.push('halt sync') }));
vi.mock('@/lib/analytics', () => ({
  resetAnalyticsAfterErase: async (keepOff: boolean) => {
    log.calls.push(`analytics(keepOff=${keepOff})`);
  },
}));
vi.mock('@/lib/backup/db', () => ({
  clearSnapshots: async () => {
    log.calls.push('clear snapshots');
  },
}));
vi.mock('@/lib/persist', async (orig) => ({
  ...(await orig<typeof import('@/lib/persist')>()),
  freezePersistence: () => log.calls.push('freeze'),
  announceDeviceWipe: () => {
    log.calls.push('announce');
    log.noticeAtAnnounce = localStorage.getItem('pact-analytics-notice');
    log.notesAtAnnounce = localStorage.getItem('pact-notes');
  },
}));
vi.mock('@/store/demoServer', () => ({
  resetAllData: async () => {
    log.calls.push('reset data');
    localStorage.removeItem('pact-notes');
  },
}));

import { eraseThisDevice } from '@/features/settings/eraseDevice';
import { useSettingsStore } from '@/store/useSettingsStore';

beforeEach(() => {
  log.calls.length = 0;
  log.noticeAtAnnounce = undefined;
  log.notesAtAnnounce = undefined;
  localStorage.setItem('pact-notes', '{"state":{}}');
  localStorage.setItem('pact-analytics-notice', '{"state":{"seenAt":5}}');
});

describe('eraseThisDevice', () => {
  it('stops the sync engine and freezes every store BEFORE anything is removed, and tells the other tabs only AFTER', async () => {
    await eraseThisDevice();
    expect(log.calls).toEqual(['halt sync', 'freeze', 'reset data', 'clear snapshots', 'analytics(keepOff=false)', 'announce']);
    expect(log.notesAtAnnounce).toBeNull(); // the data was gone by the time they were told
  });

  it('forgets that the first-run notice was seen (the store cannot clear it itself once frozen)', async () => {
    await eraseThisDevice();
    expect(log.noticeAtAnnounce).toBeNull();
  });

  it('a choice to be left out of the usage counts is passed on, so the erase does not switch counting back on', async () => {
    useSettingsStore.setState({ analytics: false });
    await eraseThisDevice();
    expect(log.calls).toContain('analytics(keepOff=true)');
    useSettingsStore.setState({ analytics: true });
  });
});
