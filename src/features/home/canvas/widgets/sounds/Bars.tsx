import { useEffect, useRef } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { subscribe } from '@/features/stylewall/loop';
import { type Levels, SOUNDS, type Sound } from './logic';
import { bands } from './mixer';

/** Where on the row of bars each sound mostly lives, low notes left: the still picture of a mix. */
const HOME: Record<Sound, number> = { brown: 0.05, fire: 0.16, wind: 0.3, waves: 0.42, stream: 0.56, rain: 0.74, night: 0.92 };
export function stillBands(n: number, l: Levels): number[] {
  return Array.from({ length: n }, (_, i) => {
    const x = (i + 0.5) / n;
    const v = SOUNDS.reduce((sum, s) => sum + (l[s] / 100) * Math.exp(-(((x - HOME[s]) / 0.13) ** 2)), 0);
    return Math.min(1, v * (0.62 + 0.38 * Math.sin(i * 2.4) ** 2));
  });
}

/** The sound as a row of bars: a line of dots while it is quiet, moving with what is really heard, or a still outline of the mix with motion off. */
export function Bars({ w, h, playing, levels }: { w: number; h: number; playing: boolean; levels: Levels }) {
  const still = useMotionOff();
  const svg = useRef<SVGSVGElement>(null);
  const step = h > 70 ? 8 : 6;
  const thick = step * 0.55;
  const n = Math.max(3, Math.floor((w + step - thick) / step));
  useEffect(() => {
    const bars = [...(svg.current?.querySelectorAll('rect') ?? [])];
    const now = bars.map(() => 0);
    const paint = (want: readonly number[], ease: number) => {
      bars.forEach((b, i) => {
        now[i] = (now[i] as number) + ((want[i] ?? 0) - (now[i] as number)) * ease;
        const tall = Math.max(thick, (now[i] as number) * h);
        b.setAttribute('height', tall.toFixed(1));
        b.setAttribute('y', ((h - tall) / 2).toFixed(1));
      });
    };
    if (!playing || still) {
      paint(playing ? stillBands(n, levels) : [], 1);
      return;
    }
    let last = 0;
    return subscribe((t) => {
      if (t - last < 38) return; // 24 a second is plenty for something this small
      last = t;
      // the middle carries the low notes, so the shape is even on both sides
      const half = bands(Math.ceil(n / 2) + 1);
      paint(
        now.map((_, i) => {
          const v = (half[Math.round(Math.abs(i - (n - 1) / 2))] ?? 0) ** 1.5 * 1.5;
          // steady noise has a steady spectrum: a slow shimmer in proportion to it keeps the picture as alive as the sound
          return Math.min(1, v * (0.66 + 0.34 * Math.sin(t / 420 + i * 1.9) * Math.sin(t / 1130 + i * 0.7)));
        }),
        0.4,
      );
    });
  }, [playing, still, n, h, thick, levels]);
  return (
    <svg ref={svg} width={w} height={h} aria-hidden="true" className="block shrink-0" data-bars={playing || undefined}>
      {Array.from({ length: n }, (_, i) => (
        <rect
          // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its place in the row
          key={i}
          x={i * step + (w - (n * step - (step - thick))) / 2}
          y={(h - thick) / 2}
          width={thick}
          height={thick}
          rx={thick / 2}
          fill={playing ? 'var(--brand)' : 'color-mix(in oklab, var(--foreground) 24%, transparent)'}
          className="[transition:fill_0.4s]"
        />
      ))}
    </svg>
  );
}
