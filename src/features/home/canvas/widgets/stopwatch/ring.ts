import { playChime } from '@/lib/sound';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useWidgetDataStore } from '../../data';
import { clean, shouldRing } from './logic';

/** A browser only lets a page that was clicked make a sound, so such a tab gets to the bell first. */
const HEAD_START = 400;

async function ring(id: string): Promise<void> {
  // another tab may have rung a moment ago, and its note of it not have reached this one yet
  await useWidgetDataStore.persist.rehydrate();
  const { data, put } = useWidgetDataStore.getState();
  if (data[id] === undefined) return;
  const d = clean(data[id]);
  if (!shouldRing(d.timer, Date.now())) return;
  put(id, { ...d, timer: { ...d.timer, rang: d.timer.ends ?? 0 } });
  if (useSettingsStore.getState().sounds) playChime('up');
}

/** Calls every open tab to the bell when `ends` comes; the lock lets one in at a time and the first to come in rings. Returns what cancels it. */
export function ringAt(id: string, ends: number): () => void {
  let timer: number | undefined;
  const go = () => {
    window.clearTimeout(timer);
    const wait = ends - Date.now();
    // (a timeout longer than 24.8 days fires at once; a day is the most a countdown takes, but the clock may have been changed)
    if (wait > 0) {
      timer = window.setTimeout(go, Math.min(wait + 5, 3_600_000));
      return;
    }
    const run = () => ring(id);
    const enter = () => void (navigator.locks ? navigator.locks.request(`pact-stopwatch-${id}`, run) : run()).catch(() => {});
    if (navigator.userActivation?.hasBeenActive === false) timer = window.setTimeout(enter, HEAD_START);
    else enter();
  };
  go();
  return () => window.clearTimeout(timer);
}
