import { browser } from 'wxt/browser';
import { isExtension } from '@/lib/ext';
import { FLAGS_EXT_KEY, type StoredFlags } from './extension';
import type { Flags } from './keys';
import { flagsEqual } from './parse';
import { useFlagsStore } from './store';

/** The new-tab page: keep the extension's copy in step with the page's answer. Returns the stop function. */
export function mirrorFlagsToExtension(): () => void {
  if (!isExtension) return () => {};
  let last: { flags: Flags; at: number } | null = null;
  const write = (flags: Flags, known: boolean, at: number) => {
    // (the time is the answer's own: a copy of an old stored answer must not look new, or "a week old is not believed" would never come true)
    if (!known || at <= 0 || (last && last.at === at && flagsEqual(last.flags, flags))) return;
    last = { flags, at };
    void browser.storage.local.set({ [FLAGS_EXT_KEY]: { flags, at } satisfies StoredFlags }).catch(() => {});
  };
  const s = useFlagsStore.getState();
  write(s.flags, s.known, s.at);
  return useFlagsStore.subscribe((next) => write(next.flags, next.known, next.at));
}
