import type { ReactNode } from 'react';
import type { TabId } from '~/lib/tabs';

const DOTS = [3, 8, 13].flatMap((x) => [3, 8, 13].map((y) => ({ x, y, r: x === 8 && y === 8 ? 2.1 : 1.45 })));

/** Each tab's little icon: the full stop of "pact." in eight costumes. */
const DRAWINGS: Record<TabId, ReactNode> = {
  top: <circle cx="8" cy="8" r="5" fill="#ff6b12" />,
  ask: DOTS.map((d) => <circle key={`${d.x}-${d.y}`} cx={d.x} cy={d.y} r={d.r} />),
  focus: (
    <>
      <path d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2z" />
      <path d="M9.75 9.75h3.5v3.5h-3.5z" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
  tools: <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.6" />,
  people: <path d="M8 14S1.8 10.4 1.8 6.2A3.3 3.3 0 0 1 8 4.6a3.3 3.3 0 0 1 6.2 1.6C14.2 10.4 8 14 8 14z" />,
  watch: <path d="M3.5 2.6v10.8L13.6 8z" />,
  style: (
    <>
      <circle cx="8" cy="8" r="2.6" />
      <circle cx="8" cy="8" r="5.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </>
  ),
  install: (
    <path d="M8 2.5v8M4.5 7.2 8 10.7l3.5-3.5M3 13.6h10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  ),
};

export function Glyph({ id }: { id: TabId }) {
  return (
    <svg viewBox="0 0 16 16" className="glyph" fill="currentColor" aria-hidden="true">
      {DRAWINGS[id]}
    </svg>
  );
}
