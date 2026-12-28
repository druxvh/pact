import { useMemo } from 'react';
import { type GlassShape, glassShape, levelOf } from './logic';

const CREST = 6;
/** Two wavelengths side by side: moved by half its width the picture is the same again. */
const wave = (w: number, flip: boolean): string => {
  const q = w / 2;
  const s = flip ? -1 : 1;
  const mid = CREST;
  const half = (x: number, dir: number) => `Q${x + q / 2} ${mid + dir * s * CREST * 0.9} ${x + q} ${mid}`;
  return `M0 ${mid}${half(0, -1)}${half(q, 1)}${half(2 * q, -1)}${half(3 * q, 1)}V${CREST * 2 + 1}H0Z`;
};

/**
 * The glass. The water is a tall block pushed up from below (so a new level is only a `transform`), with a wave on top of it; the glass is the hole it is
 * seen through. `pour` changes with every glass added in this tab: a new number drops a drop and rocks the water.
 */
export function Glass({ width, height, count, goal, pour }: { width: number; height: number; count: number; goal: number; pour: number }) {
  const g: GlassShape = useMemo(() => glassShape(width, height), [width, height]);
  const level = levelOf(count, goal);
  const deep = g.floor - g.rim;
  const top = count > 0 ? g.floor - deep * level : g.floor + CREST * 2;
  const full = count >= goal;
  // marks on the wall for each glass, thinned out when they would touch
  const every = Math.max(1, Math.ceil(goal / Math.max(1, Math.floor(deep / 9))));
  return (
    <span aria-hidden="true" data-water="" className="relative block shrink-0" style={{ width, height }}>
      <span data-water-body="" className="absolute inset-0 overflow-hidden" style={{ clipPath: `path('${g.inside}')` }}>
        <span data-water-level="" className="absolute inset-x-0 top-0 block" style={{ height, transform: `translateY(${top - CREST}px)` }}>
          {(['back', 'front'] as const).map((side) => (
            <span key={side} className="absolute inset-0">
              <span key={pour} data-water-slosh={pour > 0 ? '' : undefined} className="absolute inset-x-0 top-0 block" style={{ height: CREST * 2 }}>
                <svg data-water-wave={side} width={width * 2} height={CREST * 2} className="absolute top-0 left-0 block max-w-none" aria-hidden="true">
                  <path d={wave(width, side === 'back')} fill={`var(--water-${side})`} />
                </svg>
              </span>
              <span className="absolute inset-x-0 bottom-0 block" style={{ top: CREST * 2, background: `var(--water-${side})` }} />
            </span>
          ))}
        </span>
        {full && pour > 0 && (
          <span key={pour}>
            {[0.24, 0.4, 0.55, 0.68, 0.8].map((x, i) => (
              <span
                key={x}
                data-water-bubble=""
                className="absolute block rounded-full border"
                style={
                  {
                    left: width * x,
                    top: g.floor - 6,
                    width: 4 + (i % 3) * 2,
                    height: 4 + (i % 3) * 2,
                    borderColor: 'var(--water-line)',
                    '--rise': `${-deep * 0.85}px`,
                    '--wait': `${0.5 + i * 0.28}s`,
                  } as React.CSSProperties
                }
              />
            ))}
          </span>
        )}
      </span>
      {pour > 0 && (
        <svg
          key={pour}
          data-water-drop=""
          width={10}
          height={14}
          viewBox="0 0 10 14"
          className="absolute"
          style={{ left: width / 2 - 5, top: -6, '--fall': `${Math.max(10, top)}px` } as React.CSSProperties}
          aria-hidden="true"
        >
          <path d="M5 0C6 4 9.5 6.5 9.5 9.5a4.5 4.5 0 0 1-9 0C.5 6.5 4 4 5 0Z" fill="var(--water)" />
        </svg>
      )}
      <svg width={width} height={height} className="absolute inset-0 block" aria-hidden="true">
        <path d={g.outline} fill="none" stroke="var(--water-line)" strokeWidth={width > 90 ? 2 : 1.5} strokeLinecap="round" strokeLinejoin="round" />
        {width >= 60 && (
          <line
            x1={width * 0.1 + 6}
            y1={height * 0.16}
            x2={width * 0.1 + 6 + width * 0.025}
            y2={height * 0.38}
            stroke="var(--water-line)"
            strokeOpacity={0.3}
            strokeWidth={Math.max(2, width * 0.025)}
            strokeLinecap="round"
          />
        )}
        {width >= 60 &&
          Array.from({ length: goal }, (_, i) => i + 1)
            .filter((i) => i % every === 0 && i <= goal)
            .map((i) => {
              const y = g.floor - (deep * i) / goal;
              const x = width - 1 - (width * 0.1 * y) / height;
              return (
                <line
                  key={i}
                  x1={x - 4}
                  x2={x - (i === goal ? 16 : 10)}
                  y1={y}
                  y2={y}
                  stroke="var(--water-line)"
                  strokeOpacity={i === goal ? 0.9 : 0.45}
                  strokeLinecap="round"
                />
              );
            })}
      </svg>
    </span>
  );
}
