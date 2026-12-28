import { memo } from 'react';
import { cn } from '@/lib/cn';
import { type Ink, runs } from './sprites';

/** Pixels as SVG. Runs of one colour are single rectangles; the Dot Matrix style draws each pixel as a dot instead (a mask in pet.css). */
export const Sprite = memo(function Sprite({ grid, px, className }: { grid: readonly string[]; px: number; className?: string }) {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  return (
    <svg
      width={cols * px}
      height={rows * px}
      viewBox={`0 0 ${cols} ${rows}`}
      aria-hidden="true"
      data-fine={px < 4 || undefined}
      className={cn('pet-sprite', className)}
      style={{ '--px': `${px}px` } as React.CSSProperties}
      shapeRendering="crispEdges"
    >
      {runs(grid).map((r) => (
        <rect key={`${r.x},${r.y}`} x={r.x} y={r.y} width={r.w} height={1} className={`pet-${r.ink satisfies Ink}`} />
      ))}
    </svg>
  );
});
