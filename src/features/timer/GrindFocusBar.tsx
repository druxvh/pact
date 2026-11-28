import { useCountdown } from '@/features/timer/useCountdown';
import { useAppearanceStore } from '@/store/useAppearanceStore';

/** The most cells the bar draws: a longer timer gets one cell per few minutes, so a two-hour block is still a bar and not a barcode. */
export const MAX_CELLS = 60;
/** The last minute of a timer is the "running low" zone: the cells still ahead turn to hazard tape. */
export const LOW_MS = 60_000;

export type FocusBarCell = { state: 'done' | 'now' | 'ahead'; fill: number };

/** How many minutes one cell stands for, and the cells themselves for a timer of `totalMs` with `elapsedMs` gone. */
export function focusCells(totalMs: number, elapsedMs: number): { step: number; cells: FocusBarCell[] } {
  const totalMin = Math.max(1, Math.ceil(totalMs / 60_000));
  const step = Math.max(1, Math.ceil(totalMin / MAX_CELLS));
  const count = Math.ceil(totalMin / step);
  const elapsedCells = Math.min(count, Math.max(0, elapsedMs / (step * 60_000)));
  const cells = Array.from({ length: count }, (_, i): FocusBarCell => {
    const fill = Math.min(1, Math.max(0, elapsedCells - i));
    return { state: fill >= 1 ? 'done' : fill > 0 ? 'now' : 'ahead', fill };
  });
  return { step, cells };
}

function Bar() {
  const { status, remainingMs, totalMs } = useCountdown();
  const elapsedMs = Math.max(0, totalMs - remainingMs);
  const { step, cells } = focusCells(totalMs, elapsedMs);
  const low = status !== 'idle' && remainingMs > 0 && remainingMs <= LOW_MS && totalMs > LOW_MS;
  const elapsedMin = Math.floor(elapsedMs / 60_000);
  const totalMin = Math.ceil(totalMs / 60_000);
  return (
    <div data-focus-bar data-low={low ? '' : undefined} role="img" aria-label={`${elapsedMin} of ${totalMin} minutes done${low ? ', last minute' : ''}`}>
      <div data-focus-cells aria-hidden="true" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
        {cells.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: positional by design — one cell per minute, in order
          <span key={i} data-state={c.state}>
            <span style={{ width: `${Math.round(c.fill * 100)}%` }} />
          </span>
        ))}
      </div>
      <p data-focus-meta aria-hidden="true">
        <span>{elapsedMin}</span> / {totalMin} min{step > 1 ? ` · 1 cell = ${step} min` : ''}
      </p>
    </div>
  );
}

/** Grind's focus bar under the countdown digits: one cell per minute, filled as the minutes pass, hazard tape in the last one. Nothing in any other style. */
export function GrindFocusBar() {
  const grind = useAppearanceStore((s) => s.style === 'grind');
  return grind ? <Bar /> : null;
}
