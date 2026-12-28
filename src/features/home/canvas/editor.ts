/** The state of the Home editor: a working copy of the canvas, its history, and what is being pointed at. Nothing is saved until "Done". */
import { create } from 'zustand';
import { persistenceFrozen } from '@/lib/persist';
import { notify } from '@/lib/toast';
import { copyWidgetData, forgetWidgetData } from './data';
import { type Canvas, type Config, type Guide, type Item, MAX_ITEMS, type Place, type Places, type SizeClass } from './model';
import { patchItem } from './ops';
import { type HomeMode, newItemId, useHomeCanvasStore } from './store';

export type EditorPanel = 'widgets' | 'layouts' | 'options';
export type Drag = {
  /** The item, or null for a new one coming from the gallery. */
  id: string | null;
  /** What the new one is. */
  type?: string;
  /** Everybody's places if it were let go now. */
  places: Places;
  /** Where the item would land. */
  place: Place;
  /** Where the pointer has it, px on the canvas. */
  at: { left: number; top: number; width: number; height: number };
  guides: Guide[];
};

const HISTORY = 80;
/** How long what new widgets hold is kept after "Cancel", in case it is undone. */
const REGRET = 60_000;

type EditorState = {
  open: boolean;
  draft: Canvas | null;
  past: Canvas[];
  future: Canvas[];
  /** What the last change was, so a slider or a typed title is one step of undo. */
  mark: string | null;
  selected: string | null;
  /** The settings popover of the selected item is open. */
  settings: boolean;
  /** Arranging another window class than the one on screen. */
  device: SizeClass | null;
  panel: EditorPanel | null;
  drag: Drag | null;
  /** Mode to go back to on cancel. */
  before: HomeMode;
  /** Items made during this session (their data is thrown away if they don't stay). */
  made: string[];
  start: (opts?: { panel?: EditorPanel; select?: string }) => void;
  /** Returns the way back: call it to go on where it was called off. */
  cancel: () => () => void;
  done: () => void;
  /** One step of editing. Steps with the same `mark` in a row are undone together. */
  change: (fn: (c: Canvas) => Canvas, mark?: string) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null, settings?: boolean) => void;
  setPanel: (panel: EditorPanel | null) => void;
  setDevice: (device: SizeClass | null) => void;
  setDrag: (drag: Drag | null) => void;
  /** A copy of an item with a new id, its data copied too. */
  copyOf: (item: Item) => Item;
  noteMade: (ids: readonly string[]) => void;
};

const CLOSED = { open: false, draft: null, past: [], future: [], mark: null, selected: null, settings: false, device: null, panel: null, drag: null, made: [] };
const has = (c: Canvas | null, id: string | null) => Boolean(id && c?.items.some((i) => i.id === id));

export const useEditor = create<EditorState>((set, get) => ({
  ...CLOSED,
  before: 'simple',
  start: ({ panel, select } = {}) => {
    if (get().open) {
      // the simple Home may have been switched on in the meantime (Settings, another tab)
      if (useHomeCanvasStore.getState().mode !== 'custom') useHomeCanvasStore.getState().setMode('custom');
      if (panel) set({ panel });
      if (select) set({ selected: select, settings: true, panel: null });
      return;
    }
    const before = useHomeCanvasStore.getState().mode;
    useHomeCanvasStore.getState().setMode('custom');
    const { canvas } = useHomeCanvasStore.getState();
    set({
      ...CLOSED,
      open: true,
      draft: canvas,
      before,
      panel: panel ?? null,
      selected: has(canvas, select ?? null) ? (select ?? null) : null,
      settings: Boolean(select),
    });
  },
  cancel: () => {
    const { before, made, draft, past } = get();
    if (before === 'simple') useHomeCanvasStore.getState().setMode('simple');
    set({ ...CLOSED });
    let timer = 0;
    const settle = () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', forget);
    };
    const forget = () => {
      settle();
      const { canvas } = useHomeCanvasStore.getState();
      for (const id of made) if (!has(canvas, id) && !has(get().draft, id)) forgetWidgetData(id);
    };
    if (past.length === 0) forget();
    else {
      timer = window.setTimeout(forget, REGRET);
      window.addEventListener('pagehide', forget);
    }
    return () => {
      settle();
      get().start();
      get().noteMade(made);
      if (draft) get().change(() => draft);
    };
  },
  done: () => {
    const { draft, made } = get();
    const store = useHomeCanvasStore.getState();
    if (draft) {
      const was = store.canvas;
      store.setCanvas(draft);
      for (const it of draft.items) store.takeRemoved(it.id);
      for (const it of was.items) if (!has(draft, it.id)) store.keepRemoved(it);
      const removed = useHomeCanvasStore.getState().removed;
      for (const id of made) if (!has(draft, id) && !removed.some((r) => r.id === id)) forgetWidgetData(id);
    }
    set({ ...CLOSED });
  },
  change: (fn, mark) =>
    set((s) => {
      if (!s.draft) return s;
      const next = fn(s.draft);
      if (next === s.draft) return s;
      const same = mark !== undefined && mark === s.mark;
      return {
        draft: next,
        past: same ? s.past : [...s.past, s.draft].slice(-HISTORY),
        future: [],
        mark: mark ?? null,
        selected: has(next, s.selected) ? s.selected : null,
        settings: has(next, s.selected) && s.settings,
      };
    }),
  undo: () =>
    set((s) => {
      const prev = s.past.at(-1);
      if (!prev || !s.draft || s.drag) return s; // (what is being dragged was worked out from the canvas as it is)
      return {
        draft: prev,
        past: s.past.slice(0, -1),
        future: [s.draft, ...s.future],
        mark: null,
        drag: null,
        selected: has(prev, s.selected) ? s.selected : null,
        settings: false,
      };
    }),
  redo: () =>
    set((s) => {
      const next = s.future[0];
      if (!next || !s.draft || s.drag) return s;
      return {
        draft: next,
        past: [...s.past, s.draft],
        future: s.future.slice(1),
        mark: null,
        drag: null,
        selected: has(next, s.selected) ? s.selected : null,
        settings: false,
      };
    }),
  select: (selected, settings = false) => set({ selected, settings }),
  setPanel: (panel) => set({ panel }),
  setDevice: (device) => set({ device, drag: null }),
  setDrag: (drag) => set((s) => (s.open || !drag ? { drag } : s)),
  copyOf: (item) => {
    const id = newItemId();
    copyWidgetData(item.id, id);
    get().noteMade([id]);
    return { ...item, id };
  },
  noteMade: (ids) => set((s) => ({ made: [...s.made, ...ids] })),
}));

/** Leaving the page would lose the work without a word, on whichever page of pact it is: the browser asks first. (Not when an account signed out: that reload must happen.) */
const warn = (e: BeforeUnloadEvent) => {
  if (!persistenceFrozen()) e.preventDefault();
};
useEditor.subscribe((s, was) => {
  if (typeof window === 'undefined' || s.past.length > 0 === was.past.length > 0) return;
  if (s.past.length > 0) window.addEventListener('beforeunload', warn);
  else window.removeEventListener('beforeunload', warn);
});

/** Is there room for one more item? If not, says so. */
export function hasRoom(): boolean {
  if ((useEditor.getState().draft?.items.length ?? 0) < MAX_ITEMS) return true;
  notify.info('This page is full', `It holds ${MAX_ITEMS} widgets. Remove one to add another.`);
  return false;
}

/** Saves a widget's own setting: into the working copy while editing, else straight to the store. */
export function setItemConfig(id: string, patch: Config): void {
  const { open, change } = useEditor.getState();
  if (!open) {
    useHomeCanvasStore.getState().setConfig(id, patch);
    return;
  }
  change(
    (c) => {
      const it = c.items.find((i) => i.id === id);
      return it ? patchItem(c, id, { config: { ...it.config, ...patch } }) : c;
    },
    `config:${id}:${Object.keys(patch).join()}`,
  );
}

/** For a widget that needs something from the person before it can work ("Choose a place"): opens the editor on its settings. */
export const openItemSettings = (id: string): void => useEditor.getState().start({ select: id });
