import './rocket.css';
import type { Shape } from './logic';

/** A drawing in the ink of the style: the rocket at its tower; once its moment has come it stands on a flame above it. */
export function RocketArt({ shape, w, h, flying }: { shape: Shape; w: number; h: number; flying: boolean }) {
  // the drawing is 60 wide and as tall as the box asks, within what a rocket looks like
  const tall = Math.max(74, Math.min(150, (h / w) * 60));
  const ground = tall - 6;
  const top = 10;
  const half = shape === 'stout' ? 7.5 : 4.5;
  const body = `M${30 - half} ${ground - 5}V${top + 15}C${30 - half} ${top + 7} ${30 - half * 0.45} ${top + 2} 30 ${top}C${30 + half * 0.45} ${top + 2} ${30 + half} ${top + 7} ${30 + half} ${top + 15}V${ground - 5}Z`;
  const booster = (x: number) =>
    `M${x - 2.6} ${ground - 5}V${ground - tall * 0.34}Q${x} ${ground - tall * 0.34 - 7} ${x + 2.6} ${ground - tall * 0.34}V${ground - 5}Z`;
  const rungs = Array.from({ length: Math.floor((ground - top - 22) / 9) }, (_, i) => ground - 9 * (i + 1));
  return (
    <svg
      width={w}
      height={Math.min(h, (tall / 60) * w)}
      viewBox={`0 0 60 ${tall}`}
      className="rocket-art shrink-0 self-end"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
      strokeWidth="1"
      aria-hidden="true"
    >
      <g opacity=".5">
        {[
          [9, 16, 0.7],
          [21, 34, 0.5],
          [6, 48, 0.5],
          [41, 9, 0.6],
          [56, 7, 0.5],
        ].map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r} fill="currentColor" stroke="none" />
        ))}
      </g>
      <g opacity=".42">
        <path d={`M46 ${ground}V${top + 12}M53 ${ground}V${top + 12}M46 ${top + 12}H53M49.5 ${top + 12}V${top + 5}`} />
        {rungs.map((y, i) => (
          <path key={y} d={i % 2 ? `M46 ${y + 9}L53 ${y}H46` : `M53 ${y + 9}L46 ${y}H53`} />
        ))}
        {!flying && <path d={`M46 ${top + 24}H${31 + half}M46 ${ground - 20}H${31 + half}`} />}
      </g>
      <path d={`M2 ${ground}H58`} opacity=".6" />
      <g className={flying ? 'rocket-flying' : undefined}>
        {flying && (
          <g stroke="none">
            <path className="rocket-flame" d={`M${30 - half * 0.8} ${ground - 5}Q30 ${ground + 26} ${30 + half * 0.8} ${ground - 5}Z`} fill="var(--brand)" />
          </g>
        )}
        {shape === 'boosters' && <path d={booster(22.4) + booster(37.6)} fill="var(--card)" />}
        <path d={body} fill="var(--card)" />
        {/* the payload under its fairing, and the seam between the stages */}
        <path
          d={`M30 ${top}C${30 + half * 0.45} ${top + 2} ${30 + half} ${top + 7} ${30 + half} ${top + 15}V${top + 22}H${30 - half}V${top + 15}C${30 - half} ${top + 7} ${30 - half * 0.45} ${top + 2} 30 ${top}Z`}
          fill="var(--brand)"
          stroke="none"
        />
        <path d={`M${30 - half} ${top + 22}H${30 + half}M${30 - half} ${top + (ground - top) * 0.46}H${30 + half}`} />
        <path d={body} />
        <path
          d={`M${30 - half} ${ground - 15}L${30 - half - 4} ${ground - 4}L${30 - half} ${ground - 5}M${30 + half} ${ground - 15}L${30 + half + 4} ${ground - 4}L${30 + half} ${ground - 5}`}
        />
      </g>
    </svg>
  );
}
