/** What each widget on the canvas remembers (a habit's days, a checklist's lines), by instance. */
import { useCallback, useContext, useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { deleteAssets, WIDGET_ASSETS } from '@/lib/assets';
import { uid } from '@/lib/format';
import { syncAcrossTabs } from '@/lib/persist';
import { safeJSONStorage, storageIsFull } from '@/lib/storageFull';
import { WidgetFrame } from './frame';
import { cleanJson, type Json } from './model';

type DataState = { data: Record<string, Json>; put: (id: string, value: Json) => void; drop: (id: string) => void };

/** One widget may keep this much (characters of JSON); localStorage holds about 5 MB for all of pact. */
export const MAX_DATA = 200_000;

export function cleanData(raw: unknown): Record<string, Json> {
  const out: Record<string, Json> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw).slice(0, 200)) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || id === '__proto__') continue;
    const c = cleanJson(v, 8);
    if (c !== undefined && JSON.stringify(c).length <= MAX_DATA) out[id] = c;
  }
  return out;
}

export const useWidgetDataStore = create<DataState>()(
  persist(
    (set) => ({
      data: {},
      put: (id, value) => set((s) => (JSON.stringify(value).length > MAX_DATA ? s : { data: { ...s.data, [id]: value } })),
      drop: (id) => set((s) => (Object.hasOwn(s.data, id) ? { data: Object.fromEntries(Object.entries(s.data).filter(([k]) => k !== id)) } : s)),
    }),
    {
      name: 'pact-widget-data',
      version: 1,
      storage: safeJSONStorage(),
      partialize: (s) => ({ data: s.data }),
      merge: (persisted, current) => ({ ...current, data: cleanData((persisted as { data?: unknown } | null)?.data) }),
    },
  ),
);
syncAcrossTabs('pact-widget-data', useWidgetDataStore);

/** Pictures a widget keeps in IndexedDB (lib/assets) are named in its data as `{ assets: [...] }`, with ids from `newAssetId`. */
export const newAssetId = (): string => `${WIDGET_ASSETS}${uid('a')}`;
export function assetsOf(v: Json | undefined): string[] {
  const list = v && typeof v === 'object' && !Array.isArray(v) ? v.assets : undefined;
  return Array.isArray(list) ? list.filter((a): a is string => typeof a === 'string' && a.startsWith(WIDGET_ASSETS)) : [];
}
/** Deletes those of `ids` that no widget names any more (a duplicated photo frame shares its pictures with the original). */
export function dropUnusedAssets(ids: readonly string[]): void {
  const used = new Set(Object.values(useWidgetDataStore.getState().data).flatMap(assetsOf));
  const gone = ids.filter((a) => !used.has(a));
  if (gone.length) void deleteAssets(gone).catch(() => {});
}

/** A widget is gone for good: its data goes, and its pictures. */
export function forgetWidgetData(id: string): void {
  const { data, drop } = useWidgetDataStore.getState();
  const assets = assetsOf(data[id]);
  drop(id);
  dropUnusedAssets(assets);
}
export function copyWidgetData(from: string, to: string): void {
  const { data, put } = useWidgetDataStore.getState();
  const v = data[from];
  if (v !== undefined) put(to, v);
}

/**
 * A widget's own saved state. `clean` turns whatever is stored (nothing, an old version, a hand edit) into a valid value and must be a module-level function;
 * in the gallery the widget gets `demo` instead and saves nothing. The setter takes a value or a function of the latest one (another tab may have changed it).
 */
export function useWidgetData<T extends Json>(id: string, clean: (raw: unknown) => T, demo: T): [T, (next: T | ((now: T) => T)) => void] {
  const { preview } = useContext(WidgetFrame);
  const raw = useWidgetDataStore((s) => (preview ? undefined : s.data[id]));
  const value = useMemo(() => (preview ? demo : clean(raw)), [preview, demo, clean, raw]);
  const set = useCallback(
    (next: T | ((now: T) => T)) => {
      if (preview) return;
      // Another tab may have written to another widget a moment ago, and its notice not have arrived: start from the disk, or that would be undone.
      // (Unless the disk is full: then this page's memory is newer than the disk.)
      if (!storageIsFull()) void useWidgetDataStore.persist.rehydrate();
      const { data, put } = useWidgetDataStore.getState();
      put(id, typeof next === 'function' ? (next as (now: T) => T)(clean(data[id])) : next);
    },
    [id, preview, clean],
  );
  return [value, set];
}
