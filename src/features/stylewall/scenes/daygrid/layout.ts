/**
 * Where the Day Grid's 1,440 squares go. Pure geometry, no canvas: the scene paints what this says.
 *
 * Every grid is `cols × rows = 1440` squares read like text (left to right, top to bottom, the first square is midnight). Which of the
 * factor pairs is used depends on the window: the one whose squares come out biggest, so a 16:10 screen gets 48 × 30 and fills edge to
 * edge, an ultrawide gets 60 × 24 (one row an hour) and a phone gets 24 × 60. The grid is centred; the page colour shows in the margin.
 */
import { DAY_SQUARES } from '@/lib/dayClock';

/** Columns to try, most readable first (60 is one row per hour): ties go to the earlier one. */
export const COLUMN_CHOICES = [60, 48, 40, 36, 32, 30, 24, 72, 45, 20, 80, 90] as const;

export type DayGridLayout = {
  cols: number;
  rows: number;
  /** Side of one square's slot in canvas pixels (the square itself is `cell - gap`). */
  cell: number;
  /** Space between squares, in canvas pixels: 1, or 0 when the squares are too small to afford it. */
  gap: number;
  /** Top-left corner of the grid. */
  x: number;
  y: number;
};

export function pickLayout(width: number, height: number): DayGridLayout {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  let best = { cols: 60, cell: 0 };
  for (const cols of COLUMN_CHOICES) {
    const rows = DAY_SQUARES / cols;
    const cell = Math.floor(Math.min(w / cols, h / rows));
    if (cell > best.cell) best = { cols, cell };
  }
  const cell = Math.max(1, best.cell);
  const cols = best.cols;
  const rows = DAY_SQUARES / cols;
  return {
    cols,
    rows,
    cell,
    gap: cell >= 5 ? 1 : 0,
    x: Math.floor((w - cols * cell) / 2),
    y: Math.floor((h - rows * cell) / 2),
  };
}

/** The top-left pixel of square `i` (0 … 1439). */
export function squareOrigin(layout: DayGridLayout, i: number): { x: number; y: number } {
  return { x: layout.x + (i % layout.cols) * layout.cell, y: layout.y + Math.floor(i / layout.cols) * layout.cell };
}

/** The first square of each hour on an ordinary day: every 60th. */
export const isHourStart = (i: number): boolean => i % 60 === 0;

/** The squares of the hour the current one is in: from that hour's first square up to (not including) the current one. */
export const hourStart = (square: number): number => square - (square % 60);
