import './sky.css';
import { memo, useId } from 'react';
import { litPath, litShare, phaseName } from './logic';

/** The seas, roughly where they are on the northern moon. */
const SEAS = [
  [-9, -13, 11, 9],
  [9, -15, 7, 6],
  [16, -6, 8, 7],
  [22, -14, 4, 5],
  [25, 1, 4, 6],
  [-22, 0, 9, 14],
  [-13, 15, 7, 5],
  [13, 6, 5, 6],
] as const;

/** The moon as it stands in the sky. South of the equator it is seen the other way up: seas, shadow and all. */
export const Moon = memo(function Moon({ angle, size, south, plain = false }: { angle: number; size: number; south: boolean; plain?: boolean }) {
  const id = useId();
  const lit = litPath(angle, 40);
  return (
    <svg
      className="sky-moon shrink-0"
      width={size}
      height={size}
      viewBox="-46 -46 92 92"
      role="img"
      aria-label={`${phaseName(angle)}, ${Math.round(litShare(angle) * 100)}% lit`}
      aria-hidden={plain || undefined}
    >
      <defs>
        <radialGradient id={`${id}g`} cx="40%" cy="38%" r="68%">
          <stop offset="0" stopColor="var(--moon-lit)" />
          <stop offset=".62" stopColor="var(--moon-lit)" />
          <stop offset="1" stopColor="var(--moon-edge)" />
        </radialGradient>
        {/* a soft shine round it, gone before the edge of the drawing */}
        <radialGradient id={`${id}s`}>
          <stop offset=".84" stopColor="var(--moon-glow)" />
          <stop offset="1" stopColor="var(--moon-glow)" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}c`}>
          <path d={lit} />
        </clipPath>
      </defs>
      {!plain && <circle r="46" fill={`url(#${id}s)`} opacity={litShare(angle)} />}
      <g transform={south ? 'rotate(180)' : undefined}>
        <circle r="40" fill="var(--moon-dark)" />
        {!plain && (
          <g fill="var(--moon-lit)" opacity=".05">
            {SEAS.map(([x, y, rx, ry]) => (
              <ellipse key={`${x}${y}`} cx={x} cy={y} rx={rx} ry={ry} />
            ))}
          </g>
        )}
        <path d={lit} fill={`url(#${id}g)`} />
        {!plain && (
          <g clipPath={`url(#${id}c)`}>
            <g fill="var(--moon-sea)" opacity=".42">
              {SEAS.map(([x, y, rx, ry]) => (
                <ellipse key={`${x}${y}`} cx={x} cy={y} rx={rx} ry={ry} />
              ))}
            </g>
            <circle cx="-5" cy="29" r="2.4" fill="var(--moon-lit)" />
            <circle cx="-16" cy="-4" r="1.8" fill="var(--moon-lit)" />
          </g>
        )}
        {/* a hairline, so a full moon stands out from a white card and a new one from a black one */}
        <circle r="39.6" fill="none" stroke="var(--foreground)" strokeOpacity=".22" strokeWidth=".8" />
      </g>
    </svg>
  );
});
