/** Which Home is on (the simple one or the custom canvas), and the canvas itself. What a widget *holds* (habits, a checklist…) is in ./data. */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useHomeLayoutStore } from '@/features/home/layout';
import { uid } from '@/lib/format';
import { syncAcrossTabs } from '@/lib/persist';
import { safeJSONStorage } from '@/lib/storageFull';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { forgetWidgetData } from './data';
import { type Canvas, type Config, cleanCanvas, cleanItem, fromSeeds, type Item, type Seed, seedsFromSimple } from './model';
import { patchItem } from './ops';

export type HomeMode = 'simple' | 'custom';
/** Widgets taken off lately, newest first, so one removed by mistake comes back with everything in it. */
const REMOVED_MAX = 40;

type HomeCanvasState = {
  mode: HomeMode;
  canvas: Canvas;
  /** The canvas has been set up once (so switching back to it later never starts over). */
  started: boolean;
  removed: Item[];
  setMode: (mode: HomeMode) => void;
  setCanvas: (canvas: Canvas) => void;
  setConfig: (id: string, patch: Config) => void;
  /** Remembers a removed item (its data stays until it drops off this list). */
  keepRemoved: (item: Item) => void;
  takeRemoved: (id: string) => Item | undefined;
};

export const newItemId = (): string =>
  uid('w')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 40);

/** The simple Home as it is set up now, as canvas items. */
export const simpleSeeds = (): Seed[] =>
  seedsFromSimple(useHomeLayoutStore.getState().layout, useSettingsStore.getState().showGreeting, selectSignedIn(useAuthStore.getState()));

const EMPTY: Canvas = cleanCanvas(null);

export const useHomeCanvasStore = create<HomeCanvasState>()(
  persist(
    (set, get) => ({
      mode: 'simple',
      canvas: EMPTY,
      started: false,
      removed: [],
      setMode: (mode) => {
        if (mode === 'simple' || get().started) return set({ mode });
        set({ mode, started: true, canvas: fromSeeds(simpleSeeds(), newItemId) });
      },
      setCanvas: (canvas) => set({ canvas, started: true }),
      setConfig: (id, patch) =>
        set((s) => {
          const it = s.canvas.items.find((i) => i.id === id);
          return it ? { canvas: patchItem(s.canvas, id, { config: { ...it.config, ...patch } }) } : s;
        }),
      keepRemoved: (item) => {
        const all = [item, ...get().removed.filter((i) => i.id !== item.id)];
        for (const old of all.slice(REMOVED_MAX)) forgetWidgetData(old.id);
        set({ removed: all.slice(0, REMOVED_MAX) });
      },
      takeRemoved: (id) => {
        const it = get().removed.find((i) => i.id === id);
        if (it) set((s) => ({ removed: s.removed.filter((i) => i.id !== id) }));
        return it;
      },
    }),
    {
      name: 'pact-home-canvas',
      version: 1,
      storage: safeJSONStorage(),
      partialize: ({ mode, canvas, started, removed }) => ({ mode, canvas, started, removed }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<HomeCanvasState>;
        const canvas = cleanCanvas(p.canvas);
        const here = new Set(canvas.items.map((i) => i.id));
        const started = p.started === true;
        return {
          ...current,
          mode: p.mode === 'custom' && started ? 'custom' : 'simple',
          started,
          canvas,
          removed: (Array.isArray(p.removed) ? p.removed : [])
            .flatMap((i) => cleanItem(i) ?? [])
            .filter((i) => !here.has(i.id))
            .slice(0, REMOVED_MAX),
        };
      },
    },
  ),
);
syncAcrossTabs('pact-home-canvas', useHomeCanvasStore);

/** The custom Home needs an account, like every other way of arranging Home; a guest sees the simple one. */
export const useCustomHome = (): boolean => {
  const custom = useHomeCanvasStore((s) => s.mode === 'custom');
  const signedIn = useAuthStore(selectSignedIn);
  return custom && signedIn;
};
