import { type Canvas, fromSeeds, type Item, type Seed } from './model';

export type Template = { id: string; label: string; description: string; seeds: readonly Seed[]; gap?: number };

const clock = (x: number, y: number, w: number, h: number, config: Record<string, string | boolean> = {}): Seed => ({
  type: 'clock',
  frame: 'bare',
  x,
  y,
  w,
  h,
  config: { face: 'digital', align: 'center', seconds: false, date: true, greeting: true, ...config },
});
const bare = (type: string, x: number, y: number, w: number, h: number): Seed => ({ type, frame: 'bare', title: false, x, y, w, h });
const card = (type: string, x: number, y: number, w: number, h: number): Seed => ({ type, x, y, w, h });
const glass = (type: string, x: number, y: number, w: number, h: number): Seed => ({ type, frame: 'glass', x, y, w, h });

/** Whole pages to start from. Each fits one screen (30 rows of the wide grid). */
export const TEMPLATES: readonly Template[] = [
  { id: 'blank', label: 'Blank', description: 'An empty page, all yours.', seeds: [] },
  {
    id: 'poster',
    label: 'Poster',
    description: 'The time, as big as the window allows.',
    seeds: [clock(4, 6, 40, 14, { greeting: false }), bare('search', 14, 22, 20, 2)],
  },
  {
    id: 'bento',
    label: 'Bento',
    description: 'A tidy board of everything at a glance.',
    seeds: [
      card('clock', 1, 1, 16, 9),
      card('weather', 17, 1, 14, 9),
      card('calendar', 31, 1, 16, 12),
      bare('search', 1, 10, 30, 3),
      card('today', 1, 13, 15, 9),
      card('habits', 16, 13, 15, 9),
      card('focus', 31, 13, 16, 9),
      card('quickNote', 1, 22, 15, 7),
      card('progress', 16, 22, 15, 7),
      card('quote', 31, 22, 16, 7),
    ].map((s) => (s.type === 'clock' ? { ...s, title: false, config: { face: 'digital', align: 'center', seconds: false, date: true, greeting: true } } : s)),
  },
  {
    id: 'sides',
    label: 'Two wings',
    description: 'Search in the middle, your day on either side.',
    seeds: [
      clock(14, 5, 20, 7),
      bare('search', 13, 13, 22, 2),
      bare('shortcuts', 14, 16, 20, 9),
      card('today', 1, 2, 11, 10),
      card('checklist', 1, 12, 11, 9),
      card('water', 1, 21, 11, 8),
      card('calendar', 36, 2, 11, 11),
      card('countdown', 36, 13, 11, 7),
      card('sticky', 36, 20, 11, 9),
    ],
  },
  {
    id: 'calm',
    label: 'Calm',
    description: 'Breathing, background sounds and nothing urgent.',
    seeds: [
      clock(12, 3, 24, 7, { face: 'analog' }),
      glass('breathe', 7, 12, 11, 11),
      glass('mainFocus', 18, 12, 12, 11),
      glass('sounds', 30, 12, 11, 11),
      bare('search', 14, 25, 20, 2),
    ],
  },
  {
    id: 'news',
    label: 'Briefing',
    description: 'Weather, headlines, markets and today in history.',
    seeds: [
      clock(1, 1, 15, 5, { align: 'start' }),
      bare('search', 17, 2, 30, 3),
      card('weather', 1, 7, 15, 11),
      card('hackernews', 17, 7, 17, 22),
      card('crypto', 35, 7, 12, 11),
      card('currency', 35, 18, 12, 11),
      card('onthisday', 1, 18, 15, 11),
    ],
  },
  {
    id: 'play',
    label: 'Playful',
    description: 'A pet, a wheel, a lava lamp of a widget and a sticky note.',
    seeds: [
      clock(13, 2, 22, 7),
      bare('search', 14, 10, 20, 2),
      card('pet', 2, 3, 10, 9),
      card('decide', 36, 3, 10, 12),
      card('flow', 13, 14, 22, 11),
      card('sticky', 2, 14, 10, 9),
      card('mood', 36, 17, 10, 8),
    ],
  },
];

/**
 * A template in place of the current canvas. What is already there and also in the template keeps its identity: the same checklist with the same lines, just
 * somewhere else. (What isn't goes to "Recently removed" when the editor closes.)
 */
export function applyTemplate(c: Canvas, seeds: readonly Seed[], newId: () => string): Canvas {
  const next = fromSeeds(seeds, newId, { ...c.options, overlap: false });
  const spare = new Map<string, Item[]>();
  for (const it of c.items) spare.set(it.type, [...(spare.get(it.type) ?? []), it]);
  const rename = new Map<string, string>();
  const items = next.items.map((it) => {
    const old = spare.get(it.type)?.shift();
    if (!old) return it;
    rename.set(it.id, old.id);
    return { ...it, id: old.id, config: it.type === 'clock' ? { ...old.config, ...it.config } : old.config };
  });
  return { ...next, items, wide: Object.fromEntries(Object.entries(next.wide).map(([id, p]) => [rename.get(id) ?? id, p])) };
}
