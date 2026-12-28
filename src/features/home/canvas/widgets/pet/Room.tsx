import { cn } from '@/lib/cn';

/** Furniture on its own little grids: `l` line, `f` faint fill, `a` accent, `g` leaf, `o` pot. */
const DAY = [
  'lllllllllllll',
  'lffffflfffffl',
  'lffffflfaaafl',
  'lffffflfaaafl',
  'lffffflfaaafl',
  'lffffflfffffl',
  'lllllllllllll',
  'lffffflfffffl',
  'lffffflfffffl',
  'lffffflfffffl',
  'lllllllllllll',
];
const NIGHT = [
  'lllllllllllll',
  'lffffflfaaafl',
  'lfaffflffaaal',
  'lffffflfffaal',
  'lffffflfffaal',
  'lfffaflffaaal',
  'lllllllllllll',
  'lffffflfffffl',
  'lffafflfffffl',
  'lffffflffaffl',
  'lllllllllllll',
];
const PLANT = [
  '...gg....',
  '..ggg.gg.',
  'gg.gg.ggg',
  'gggg.ggg.',
  '.ggggg...',
  '...ggg.gg',
  '....g.gg.',
  '....gg...',
  '..ooooo..',
  '..ooooo..',
  '...ooo...',
  '...ooo...',
];

function Pixels({ grid, px, className }: { grid: readonly string[]; px: number; className?: string }) {
  const cols = grid[0]?.length ?? 0;
  return (
    <svg
      width={cols * px}
      height={grid.length * px}
      viewBox={`0 0 ${cols} ${grid.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={cn('absolute', className)}
    >
      {grid.flatMap((row, y) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: a pixel is its place
        [...row].map((c, x) => (c === '.' ? null : <rect key={`${x},${y}`} x={x} y={y} width={1.02} height={1.02} className={`room-${c}`} />)),
      )}
    </svg>
  );
}

/** What stands behind the pet when there is room for it: a floor, then a window with the real time of day, then a plant. */
export function Room({ w, h, px, night }: { w: number; h: number; px: number; night: boolean }) {
  const free = (w - 20 * px) / 2;
  const above = h - 17 * px - 40; // over its head, past the speech bubble
  const beside = Math.min(7, Math.round(px * 0.72), Math.floor((free - 10) / 13), Math.floor(h / 13));
  const over = Math.min(7, Math.floor((w - 20) / 13), Math.floor((above - 16) / 11));
  const pane = beside >= 2 ? beside : over;
  const leaf = Math.min(7, Math.round(px * 0.72), Math.floor((free - 8) / 9), Math.floor(h / 14));
  const floor = Math.max(6, Math.round(px * 1.6));
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <div className="absolute inset-x-0 border-t border-dashed" style={{ bottom: floor }} />
      {pane >= 2 && (
        <div
          className="absolute"
          style={
            pane === beside
              ? { right: Math.max(4, free / 2 - 6.5 * pane), top: Math.max(2, (h - floor) * 0.42 - 5.5 * pane), width: 13 * pane, height: 11 * pane }
              : { left: (w - 13 * pane) / 2, top: Math.max(4, (above - 11 * pane) / 2), width: 13 * pane, height: 11 * pane }
          }
        >
          <Pixels grid={night ? NIGHT : DAY} px={pane} />
        </div>
      )}
      {leaf >= 2 && (
        <div className="absolute" style={{ left: Math.max(4, free / 2 - 4.5 * leaf), bottom: floor - leaf, width: 9 * leaf, height: 12 * leaf }}>
          <Pixels grid={PLANT} px={leaf} />
        </div>
      )}
    </div>
  );
}
