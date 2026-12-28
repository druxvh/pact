import type { KeyboardEvent, PointerEvent } from 'react';
import { type Entry, LINE_H, nearest, placeOf, yearText } from './logic';

/** Every entry as a mark on one line of years. Drag along it, or use the arrow keys. */
export function Timeline({ list, at, w, onPick }: { list: Entry[]; at: number; w: number; onPick: (i: number, dragging: boolean) => void }) {
  const first = list[0]?.y ?? 0;
  const last = list.at(-1)?.y ?? 0;
  const from = yearText(first);
  const to = yearText(last);
  // the two ends are written beside the line, in 11px figures
  const [l, r] = [from.length * 7 + 9, to.length * 7 + 9];
  const span = Math.max(40, w - l - r);
  const places = list.map((e) => placeOf(e.y, first, last));
  const x = (i: number) => 4 + (places[i] ?? 0) * (span - 8);
  const now = list[at];

  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    // the box may be drawn zoomed, so measure in shares of it
    const share = box.width ? (e.clientX - box.left) / box.width : 0;
    onPick(nearest(places, (share * span - 4) / (span - 8)), true);
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowUp: at + 1, ArrowLeft: at - 1, ArrowDown: at - 1, PageUp: at + 5, PageDown: at - 5, Home: 0, End: list.length - 1 }[
      e.key
    ];
    if (to === undefined) return;
    e.preventDefault();
    onPick(Math.min(list.length - 1, Math.max(0, to)), false);
  };
  return (
    <div className="tabular flex shrink-0 items-center text-[11px] text-muted-foreground" style={{ height: LINE_H }}>
      <span style={{ width: l }}>{from}</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Year"
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={now?.y}
        aria-valuetext={now && `${yearText(now.y)}: ${now.title}`}
        className="h-7 shrink-0 cursor-ew-resize touch-none rounded-sm focus-visible:-outline-offset-2"
        style={{ width: span }}
        onKeyDown={key}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          point(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1) point(e);
        }}
      >
        <svg width={span} height={28} aria-hidden="true" className="block overflow-visible">
          <line x1={0} x2={span} y1={14} y2={14} stroke="var(--foreground)" strokeOpacity={0.18} />
          {list.map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a mark is its place in the list
            <line key={i} x1={x(i)} x2={x(i)} y1={9.5} y2={18.5} stroke="var(--foreground)" strokeOpacity={0.45} strokeWidth={1.5} strokeLinecap="round" />
          ))}
          <g className="transition-transform duration-200 ease-out-quart" style={{ transform: `translateX(${x(at)}px)` }}>
            <line y1={4} y2={24} stroke="var(--brand)" strokeWidth={3} strokeLinecap="round" />
          </g>
        </svg>
      </div>
      <span className="text-right" style={{ width: r }}>
        {to}
      </span>
    </div>
  );
}
