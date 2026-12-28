export type Tiles = {
  /** `row`: name, a small line, the price. `card`: the price large over its line. */
  kind: 'row' | 'card';
  cols: number;
  /** One tile, px. */
  w: number;
  h: number;
  gap: number;
  /** More than fits: the list scrolls. */
  scrolls: boolean;
};

const CARD = { minW: 148, minH: 104, gap: 20 };
const ROW = { minW: 185, minH: 30, maxH: 92, gap: 28 };

/** How `n` prices share a box: cards when each can be one, otherwise rows (in two or more columns when there is width for it). */
export function arrange(n: number, w: number, h: number): Tiles {
  const count = Math.max(1, n);
  let best: Tiles | null = null;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const tw = (w - CARD.gap * (cols - 1)) / cols;
    const th = (h - CARD.gap * (rows - 1)) / rows;
    if (tw < CARD.minW || th < CARD.minH) continue;
    const t: Tiles = { kind: 'card', cols, w: tw, h: th, gap: CARD.gap, scrolls: false };
    // nearest to a comfortable shape, and no holes in the last row if it can be helped
    const cost = (x: Tiles) => Math.abs(Math.log(x.w / x.h / 1.6)) + (count % x.cols ? 1.6 : 0);
    if (!best || cost(t) < cost(best)) best = t;
  }
  if (best) return best;
  const wide = (cols: number) => (w - ROW.gap * (cols - 1)) / cols;
  const fits = (cols: number) => h / Math.ceil(count / cols);
  let cols = 1;
  if (fits(1) < ROW.minH) {
    const choices = Array.from({ length: count - 1 }, (_, i) => i + 2).filter((c) => wide(c) >= ROW.minW);
    // the fewest columns that show everything, full rows before ragged ones; failing that, as many as there is width for
    const all = choices.filter((c) => fits(c) >= ROW.minH);
    cols = all.find((c) => count % c === 0) ?? all[0] ?? choices.at(-1) ?? 1;
  }
  const scrolls = fits(cols) < ROW.minH;
  // while scrolling, whole rows fill the box
  const th = scrolls ? h / Math.max(1, Math.floor(h / ROW.minH)) : Math.min(ROW.maxH, fits(cols));
  return { kind: 'row', cols, w: wide(cols), h: th, gap: ROW.gap, scrolls };
}
