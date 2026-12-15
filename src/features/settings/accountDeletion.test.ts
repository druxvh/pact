import { beforeEach, describe, expect, it } from 'vitest';
import { MemorySafetyServer } from '@/features/safety/memoryApi';
import { SafetyError } from '@/features/safety/types';
import { type DeleteDeps, deleteAccount, FILE_ROUNDS_MAX, matchesUsername, removeAllFiles, typedUsername } from './accountDeletion';

const ME = '11111111-1111-4111-8111-111111111111';
const LAB = '22222222-2222-4222-8222-222222222222';

let server: MemorySafetyServer;
let order: string[];
let offline: boolean;
let handOver: Array<{ id: string; name: string }>;

function deps(over: Partial<DeleteDeps> = {}): DeleteDeps {
  const api = server.api(ME);
  return {
    api: {
      storagePaths: async () => {
        order.push('paths');
        return api.storagePaths();
      },
      removeFiles: async (f) => {
        order.push('remove');
        return api.removeFiles(f);
      },
      deleteAccount: async (c) => {
        order.push('delete');
        return api.deleteAccount(c);
      },
    },
    communitiesToHandOver: async () => {
      order.push('check');
      return handOver;
    },
    wipeDevice: async () => void order.push('wipe'),
    signOut: async () => void order.push('signOut'),
    isOffline: () => offline,
    ...over,
  };
}

beforeEach(() => {
  server = new MemorySafetyServer();
  server.usernames.set(ME, 'maya');
  server.files.set(ME, [
    { bucket: 'avatars', path: `${ME}/me.png` },
    { bucket: 'community-media', path: `c/${ME}/a.png` },
  ]);
  order = [];
  offline = false;
  handOver = [];
});

describe('typing the username', () => {
  it('accepts it with or without @, in any case, with spaces around it', () => {
    expect(typedUsername('  @Maya ')).toBe('Maya');
    expect(matchesUsername('@MAYA', 'maya')).toBe(true);
    expect(matchesUsername('maya', '@maya')).toBe(true);
    expect(matchesUsername('may', 'maya')).toBe(false);
    expect(matchesUsername('', '')).toBe(false);
    expect(matchesUsername('@', 'maya')).toBe(false);
  });
});

describe('deleting the account', () => {
  it('runs in order: check → paths → remove → delete → wipe → sign out', async () => {
    const result = await deleteAccount('@maya', deps());
    expect(order).toEqual(['check', 'paths', 'remove', 'paths', 'delete', 'wipe', 'signOut']);
    expect(result).toEqual({ filesFailed: 0, filesRemoved: 2 });
    expect(server.deleted.has(ME)).toBe(true);
    expect(server.files.get(ME)).toEqual([]);
  });

  it('sends the username without the @', async () => {
    let sent = '';
    await deleteAccount(
      ' @Maya ',
      deps({
        api: {
          ...deps().api,
          deleteAccount: async (c) => {
            sent = c;
          },
        },
      }),
    );
    expect(sent).toBe('Maya');
  });

  it('a community with other members stops everything before any file is touched', async () => {
    handOver = [{ id: LAB, name: 'Dev’s Lab' }];
    const e = await deleteAccount('maya', deps()).catch((x) => x);
    expect(e).toBeInstanceOf(SafetyError);
    expect(e.code).toBe('must_transfer');
    expect(e.communities).toEqual(handOver);
    expect(order).toEqual(['check']);
    expect(server.files.get(ME)).toHaveLength(2);
  });

  it('the server saying must_transfer leaves the device alone (and lists the communities)', async () => {
    server.transfers.set(ME, [{ id: LAB, name: 'Dev’s Lab' }]);
    const e = await deleteAccount('maya', deps()).catch((x) => x);
    expect(e.code).toBe('must_transfer');
    expect(e.communities).toEqual([{ id: LAB, name: 'Dev’s Lab' }]);
    expect(order).not.toContain('wipe');
    expect(order).not.toContain('signOut');
    expect(server.deleted.size).toBe(0);
  });

  it('a wrong username on the server leaves the device alone', async () => {
    server.usernames.set(ME, 'someone-else');
    await expect(deleteAccount('maya', deps())).rejects.toMatchObject({ code: 'confirm_mismatch' });
    expect(order).not.toContain('wipe');
    expect(order).not.toContain('signOut');
  });

  it('a failed delete call (the network) leaves the device alone', async () => {
    server.failNext = new SafetyError('network');
    await expect(deleteAccount('maya', deps())).rejects.toMatchObject({ code: 'network' });
    expect(order.at(-1)).toBe('delete');
    expect(order).not.toContain('wipe');
    expect(order).not.toContain('signOut');
    expect(server.deleted.size).toBe(0);
  });

  it('nothing is typed: nothing happens', async () => {
    await expect(deleteAccount('  @ ', deps())).rejects.toMatchObject({ code: 'confirm_mismatch' });
    expect(order).toEqual([]);
  });

  it('offline: refuses at once, touches nothing', async () => {
    offline = true;
    await expect(deleteAccount('maya', deps())).rejects.toMatchObject({ code: 'offline' });
    expect(order).toEqual([]);
  });

  it('files that cannot be removed are counted, and the deletion goes on', async () => {
    server.stuckFiles.add(`${ME}/me.png`);
    const result = await deleteAccount('maya', deps());
    expect(result).toEqual({ filesFailed: 1, filesRemoved: 1 });
    expect(order).toContain('delete');
    expect(order.at(-1)).toBe('signOut');
  });

  it('a removal that throws counts every file as failed and still deletes', async () => {
    const d = deps();
    const result = await deleteAccount('maya', { ...d, api: { ...d.api, removeFiles: async () => Promise.reject(new Error('boom')) } });
    expect(result.filesFailed).toBe(2);
    expect(order).toContain('delete');
  });

  it('a failing wipe or sign-out cannot undo a deletion: both are tried and nothing throws', async () => {
    const result = await deleteAccount(
      'maya',
      deps({
        wipeDevice: async () => Promise.reject(new Error('disk')),
        signOut: async () => Promise.reject(new Error('net')),
      }),
    );
    expect(result.filesFailed).toBe(0);
    expect(server.deleted.has(ME)).toBe(true);
  });

  it('an unanswered communities check does not block the deletion (the server decides)', async () => {
    await deleteAccount('maya', deps({ communitiesToHandOver: async () => Promise.reject(new Error('offline')) }));
    expect(server.deleted.has(ME)).toBe(true);
  });

  it('reports the steps for the progress line', async () => {
    const steps: string[] = [];
    await deleteAccount('maya', deps({ onStep: (s) => void steps.push(s) }));
    expect(steps).toEqual(['checking', 'files', 'account', 'device']);
  });
});

describe('removing every file, in rounds', () => {
  it('asks again until the list is empty (the server answers in pages)', async () => {
    const all = Array.from({ length: 7 }, (_, i) => ({ bucket: 'community-media', path: `f${i}` }));
    let left = [...all];
    const asked: number[] = [];
    const api = {
      storagePaths: async () => left.slice(0, 3),
      removeFiles: async (f: Array<{ path: string }>) => {
        asked.push(f.length);
        left = left.filter((x) => !f.some((y) => y.path === x.path));
        return 0;
      },
    };
    expect(await removeAllFiles(api)).toEqual({ removed: 7, failed: 0 });
    expect(asked).toEqual([3, 3, 1]);
  });

  it('files that stay come back every time but are not tried twice, so it ends', async () => {
    const stuck = [{ bucket: 'avatars', path: 'a' }];
    let removes = 0;
    const result = await removeAllFiles({
      storagePaths: async () => stuck,
      removeFiles: async () => {
        removes++;
        return 1;
      },
    });
    expect(result).toEqual({ removed: 0, failed: 1 });
    expect(removes).toBe(1);
  });

  it('has a cap on rounds even if the server keeps inventing files', async () => {
    let n = 0;
    let rounds = 0;
    const result = await removeAllFiles({
      storagePaths: async () => {
        rounds++;
        return [{ bucket: 'avatars', path: `p${n++}` }];
      },
      removeFiles: async () => 0,
    });
    expect(rounds).toBe(FILE_ROUNDS_MAX);
    expect(result.removed).toBe(FILE_ROUNDS_MAX);
  });

  it('a failure to list in the first round is the caller’s; in a later round it just ends the loop', async () => {
    await expect(
      removeAllFiles({
        storagePaths: async () => Promise.reject(new SafetyError('network')),
        removeFiles: async () => 0,
      }),
    ).rejects.toMatchObject({ code: 'network' });
    let first = true;
    const result = await removeAllFiles({
      storagePaths: async () => {
        if (!first) throw new SafetyError('network');
        first = false;
        return [{ bucket: 'avatars', path: 'a' }];
      },
      removeFiles: async () => 0,
    });
    expect(result).toEqual({ removed: 1, failed: 0 });
  });
});
