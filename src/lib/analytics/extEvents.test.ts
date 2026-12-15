import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { consumeExtensionNote, EXT_NOTE_KEY, registerExtensionEvents } from './extEvents';
import type { ExtStore } from './identity';

const memoryExt = (): ExtStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v), remove: async (k) => void data.delete(k) };
};

describe('the service worker’s half', () => {
  it('leaves a one-word note for an install or an update — and nothing for anything else', async () => {
    fakeBrowser.reset();
    registerExtensionEvents();
    await fakeBrowser.runtime.onInstalled.trigger({ reason: 'install' } as never);
    await Promise.resolve();
    expect((await fakeBrowser.storage.local.get(EXT_NOTE_KEY))[EXT_NOTE_KEY]).toBe('install');
    await fakeBrowser.storage.local.clear();
    await fakeBrowser.runtime.onInstalled.trigger({ reason: 'update', previousVersion: '0.0.9' } as never);
    await Promise.resolve();
    expect((await fakeBrowser.storage.local.get(EXT_NOTE_KEY))[EXT_NOTE_KEY]).toBe('update');
    await fakeBrowser.storage.local.clear();
    for (const reason of ['chrome_update', 'shared_module_update']) await fakeBrowser.runtime.onInstalled.trigger({ reason } as never);
    await fakeBrowser.runtime.onInstalled.trigger({} as never);
    await Promise.resolve();
    expect(await fakeBrowser.storage.local.get(EXT_NOTE_KEY)).toEqual({});
  });

  it('records no version, no id, no time — only the word', async () => {
    fakeBrowser.reset();
    registerExtensionEvents();
    await fakeBrowser.runtime.onInstalled.trigger({ reason: 'update', previousVersion: '0.0.9', id: 'x' } as never);
    await Promise.resolve();
    expect(await fakeBrowser.storage.local.get(null as never)).toEqual({ [EXT_NOTE_KEY]: 'update' });
  });

  it('does not throw without a runtime (a plain web page)', () => {
    expect(() => registerExtensionEvents(undefined)).not.toThrow();
    expect(() => registerExtensionEvents({} as never)).not.toThrow();
  });
});

describe('the page’s half', () => {
  it('counts the note once and deletes it', async () => {
    const ext = memoryExt();
    ext.data.set(EXT_NOTE_KEY, 'install');
    const count = vi.fn();
    await consumeExtensionNote(count, ext);
    await consumeExtensionNote(count, ext);
    expect(count.mock.calls).toEqual([['ext_install']]);
    expect(ext.data.has(EXT_NOTE_KEY)).toBe(false);
  });

  it('counts an update; deletes (and counts nothing for) anything else', async () => {
    const ext = memoryExt();
    const count = vi.fn();
    ext.data.set(EXT_NOTE_KEY, 'update');
    await consumeExtensionNote(count, ext);
    ext.data.set(EXT_NOTE_KEY, '<script>alert(1)</script>');
    await consumeExtensionNote(count, ext);
    expect(count.mock.calls).toEqual([['ext_update']]);
    expect(ext.data.has(EXT_NOTE_KEY)).toBe(false);
  });

  it('does nothing when there is no note, and never throws when the store does', async () => {
    const count = vi.fn();
    await consumeExtensionNote(count, memoryExt());
    expect(count).not.toHaveBeenCalled();
    await expect(
      consumeExtensionNote(count, {
        get: async () => {
          throw new Error('storage');
        },
        set: async () => {},
        remove: async () => {},
      }),
    ).resolves.toBeUndefined();
  });
});
