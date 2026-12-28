/** Everything that can stand on the custom Home: its description (loaded with the canvas) and its code (each widget is its own chunk, loaded when it is used). */
import { AlarmClock, CalendarClock, Clock, LayoutGrid, ListTodo, Music2, NotebookPen, Pin, Quote, Search, Target } from 'lucide-react';
import type { ComponentType } from 'react';
import { WIDGET_INFO, type WidgetId } from '@/features/home/layout';
import type { Config, Item, Json, Limits, LimitsOf } from './model';
import type { Field, WidgetMeta, WidgetModule } from './types';
import { meta as breathe } from './widgets/breathe/meta';
import { meta as calculator } from './widgets/calculator/meta';
import { meta as calendar } from './widgets/calendar/meta';
import { meta as checklist } from './widgets/checklist/meta';
import { meta as crypto } from './widgets/crypto/meta';
import { meta as currency } from './widgets/currency/meta';
import { meta as decide } from './widgets/decide/meta';
import { meta as flow } from './widgets/flow/meta';
import { meta as github } from './widgets/github/meta';
import { meta as habits } from './widgets/habits/meta';
import { meta as hackernews } from './widgets/hackernews/meta';
import { meta as heatmap } from './widgets/heatmap/meta';
import { meta as launches } from './widgets/launches/meta';
import { meta as links } from './widgets/links/meta';
import { meta as mood } from './widgets/mood/meta';
import { meta as movies } from './widgets/movies/meta';
import { meta as onthisday } from './widgets/onthisday/meta';
import { meta as pet } from './widgets/pet/meta';
import { meta as photo } from './widgets/photo/meta';
import { meta as progress } from './widgets/progress/meta';
import { meta as sky } from './widgets/sky/meta';
import { meta as sounds } from './widgets/sounds/meta';
import { meta as sticky } from './widgets/sticky/meta';
import { meta as stocks } from './widgets/stocks/meta';
import { meta as stopwatch } from './widgets/stopwatch/meta';
import { meta as todoist } from './widgets/todoist/meta';
import { meta as water } from './widgets/water/meta';
import { meta as weather } from './widgets/weather/meta';
import { meta as worldclock } from './widgets/worldclock/meta';

const TOGGLE = (key: string, label: string, on = true): Field => ({ key, label, type: 'toggle', default: on });
const pick = (key: string, label: string, options: Record<string, string>, def: string): Field => ({
  key,
  label,
  type: 'select',
  options: Object.entries(options).map(([value, l]) => ({ value, label: l })),
  default: def,
});

/** The parts of the simple Home. */
const BLOCKS: readonly WidgetMeta[] = [
  {
    id: 'clock',
    label: 'Clock',
    description: 'The time, as large as you like, in your style’s own digits.',
    category: 'essentials',
    icon: Clock,
    keywords: 'time date greeting analog digital',
    size: { w: 20, h: 6 },
    limits: { minW: 4, minH: 2 },
    frame: 'bare',
    title: false,
    fields: [
      pick('face', 'Face', { digital: 'Digital', compact: 'Compact', analog: 'Analog', none: 'Just the date' }, 'digital'),
      pick('align', 'Position', { start: 'Left', center: 'Centre', end: 'Right' }, 'center'),
      TOGGLE('seconds', 'Seconds', false),
      TOGGLE('date', 'Date'),
      TOGGLE('greeting', 'Greeting'),
    ],
  },
  {
    id: 'search',
    label: 'Search',
    description: 'The search box, with answers, shortcuts and your effect round it.',
    category: 'essentials',
    icon: Search,
    keywords: 'omnibox web',
    size: { w: 24, h: 2 },
    limits: { minW: 8, minH: 2, maxH: 4 },
    frame: 'bare',
    title: false,
    single: true,
    fields: [],
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    description: 'Your pinned and most visited sites.',
    category: 'essentials',
    icon: LayoutGrid,
    keywords: 'sites bookmarks top',
    size: { w: 28, h: 7 },
    limits: { minW: 4, minH: 4 },
    frame: 'bare',
    title: false,
    single: true,
    fields: [],
  },
];

const old = (id: WidgetId, category: WidgetMeta['category'], icon: WidgetMeta['icon'], w = 12, h = 8, minW = 7): WidgetMeta => ({
  id,
  ...WIDGET_INFO[id],
  category,
  icon,
  size: { w, h },
  limits: { minW, minH: 5 },
  single: true,
  fields: [],
});
const CLASSIC: readonly WidgetMeta[] = [
  old('mainFocus', 'plan', Target),
  old('today', 'plan', ListTodo, 12, 9),
  old('focus', 'plan', AlarmClock),
  old('pinned', 'plan', Pin, 13, 9),
  old('quickNote', 'plan', NotebookPen),
  old('nowPlaying', 'fun', Music2, 13, 8),
  old('quote', 'fun', Quote, 14, 7, 8),
  old('countdown', 'time', CalendarClock, 11, 8),
];

export const CATALOG: readonly WidgetMeta[] = [
  ...BLOCKS,
  ...CLASSIC,
  worldclock,
  calendar,
  progress,
  stopwatch,
  sky,
  habits,
  water,
  breathe,
  mood,
  checklist,
  sticky,
  photo,
  links,
  sounds,
  pet,
  decide,
  flow,
  heatmap,
  calculator,
  currency,
  onthisday,
  weather,
  launches,
  hackernews,
  crypto,
  stocks,
  github,
  todoist,
  movies,
];
const BY_ID = new Map(CATALOG.map((m) => [m.id, m]));
export const metaOf = (type: string): WidgetMeta | undefined => BY_ID.get(type);

const as = (c: WidgetModule['default'] | ComponentType): WidgetModule => ({ default: c as WidgetModule['default'] });
export const LOADERS: Record<string, () => Promise<WidgetModule>> = {
  clock: () => import('./blocks/ClockBlock').then((m) => as(m.ClockBlock)),
  search: () => import('./blocks/LinkBlocks').then((m) => as(m.SearchBlock)),
  shortcuts: () => import('./blocks/LinkBlocks').then((m) => as(m.ShortcutsBlock)),
  mainFocus: () => import('@/features/home/widgets/MainFocusWidget').then((m) => as(m.MainFocusWidget)),
  today: () => import('@/features/home/widgets/TodayWidget').then((m) => as(m.TodayWidget)),
  focus: () => import('@/features/home/widgets/FocusWidget').then((m) => as(m.FocusWidget)),
  pinned: () => import('@/features/home/widgets/PinnedNotesWidget').then((m) => as(m.PinnedNotesWidget)),
  quickNote: () => import('@/features/home/widgets/QuickNoteWidget').then((m) => as(m.QuickNoteWidget)),
  nowPlaying: () => import('@/features/nowplaying/NowPlayingWidget').then((m) => as(m.NowPlayingWidget)),
  quote: () => import('@/features/home/widgets/QuoteWidget').then((m) => as(m.QuoteWidget)),
  countdown: () => import('@/features/home/widgets/CountdownWidget').then((m) => as(m.CountdownWidget)),
  worldclock: () => import('./widgets/worldclock/Widget'),
  calendar: () => import('./widgets/calendar/Widget'),
  progress: () => import('./widgets/progress/Widget'),
  stopwatch: () => import('./widgets/stopwatch/Widget'),
  sky: () => import('./widgets/sky/Widget'),
  habits: () => import('./widgets/habits/Widget'),
  water: () => import('./widgets/water/Widget'),
  breathe: () => import('./widgets/breathe/Widget'),
  mood: () => import('./widgets/mood/Widget'),
  checklist: () => import('./widgets/checklist/Widget'),
  sticky: () => import('./widgets/sticky/Widget'),
  photo: () => import('./widgets/photo/Widget'),
  links: () => import('./widgets/links/Widget'),
  sounds: () => import('./widgets/sounds/Widget'),
  pet: () => import('./widgets/pet/Widget'),
  decide: () => import('./widgets/decide/Widget'),
  flow: () => import('./widgets/flow/Widget'),
  heatmap: () => import('./widgets/heatmap/Widget'),
  calculator: () => import('./widgets/calculator/Widget'),
  currency: () => import('./widgets/currency/Widget'),
  onthisday: () => import('./widgets/onthisday/Widget'),
  weather: () => import('./widgets/weather/Widget'),
  launches: () => import('./widgets/launches/Widget'),
  hackernews: () => import('./widgets/hackernews/Widget'),
  crypto: () => import('./widgets/crypto/Widget'),
  stocks: () => import('./widgets/stocks/Widget'),
  github: () => import('./widgets/github/Widget'),
  todoist: () => import('./widgets/todoist/Widget'),
  movies: () => import('./widgets/movies/Widget'),
};

const FALLBACK: Limits = { minW: 2, minH: 1 };
/** The limits of each item on a canvas, by instance. One with enlarged text needs a box that much bigger. */
export function limitsFor(items: readonly Item[]): LimitsOf {
  const by = new Map(
    items.map((i): [string, Limits] => {
      const l = metaOf(i.type)?.limits ?? FALLBACK;
      return [i.id, i.zoom > 1 ? { ...l, minW: Math.ceil(l.minW * i.zoom), minH: Math.ceil(l.minH * i.zoom) } : l];
    }),
  );
  return (id) => by.get(id) ?? FALLBACK;
}

function readField(f: Field, v: Json | undefined): Json {
  switch (f.type) {
    case 'toggle':
      return typeof v === 'boolean' ? v : f.default;
    case 'select':
      return f.options.some((o) => o.value === v) ? (v as string) : f.default;
    case 'text':
      return typeof v === 'string' ? v.slice(0, f.max) : f.default;
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) ? Math.min(f.max, Math.max(f.min, v)) : f.default;
    case 'custom':
      return f.parse(v) ?? f.default;
  }
}
/** An item's settings as its widget may rely on them: every field there, every value valid. */
export const configOf = (meta: WidgetMeta, raw: Config): Config =>
  Object.fromEntries(meta.fields.map((f) => [f.key, readField(f, Object.hasOwn(raw, f.key) ? raw[f.key] : undefined)]));
