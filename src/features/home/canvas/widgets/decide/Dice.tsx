import { useEffect, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { randomInt } from '@/lib/random';
import { PIPS, pack, type Sides } from './logic';

/** Outline, the edges seen inside it, and where the number sits, on a 100 × 100 board. */
const SHAPES: Record<Exclude<Sides, 6>, { outline: string; edges: string; y: number; size: number }> = {
  4: { outline: 'M50 6 96 88H4Z', edges: 'M50 6 50 6', y: 64, size: 36 },
  8: { outline: 'M50 3 93 50 50 97 7 50Z', edges: 'M7 50 50 70 93 50M50 70V97', y: 41, size: 34 },
  10: { outline: 'M50 4 95 44V58L50 96 5 58V44Z', edges: 'M50 4 25 58 50 72 75 58ZM25 58 5 58M75 58 95 58M50 72V96', y: 46, size: 31 },
  12: {
    outline: 'M50 3 79 12 97 37V64L79 88 50 97 21 88 3 64V37L21 12Z',
    edges: 'M50 22 77 42 67 74H33L23 42ZM50 3V22M97 37 77 42M79 88 67 74M21 88 33 74M3 37 23 42',
    y: 51,
    size: 32,
  },
  20: {
    outline: 'M50 3 92 27V74L50 97 8 74V27Z',
    edges: 'M50 21 77 67H23ZM50 3V21M92 27 50 21 8 27M92 27 77 67 92 74M8 27 23 67 8 74M77 67 50 97 23 67',
    y: 53,
    size: 24,
  },
};

export function Die({ sides, value, size }: { sides: Sides; value: number; size: number }) {
  const s = sides === 6 ? null : SHAPES[sides];
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className="block">
      {s ? (
        <>
          <path d={s.outline} fill="var(--brand)" stroke="var(--brand)" strokeWidth={5} strokeLinejoin="round" />
          <path d={s.edges} fill="none" stroke="var(--brand-foreground)" strokeOpacity={0.3} strokeWidth={1.6} strokeLinejoin="round" />
          <text
            x={50}
            y={s.y}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={Math.max(s.size, 1100 / size)} // never under 11px
            fontWeight={700}
            fill="var(--brand-foreground)"
            className="tabular"
          >
            {value}
          </text>
        </>
      ) : (
        <>
          <rect x={5} y={5} width={90} height={90} rx={Math.min(20, 100 / 6)} fill="var(--brand)" />
          {(PIPS[value] ?? []).map((p) => (
            <circle key={p} cx={27 + (p % 3) * 23} cy={27 + Math.floor(p / 3) * 23} r={8.5} fill="var(--brand-foreground)" />
          ))}
        </>
      )}
    </svg>
  );
}

const throwDice = (count: number, sides: number) => Array.from({ length: count }, () => randomInt(sides) + 1);

/** The tray: tap it to throw. */
export function Dice({
  sides,
  count,
  w,
  h,
  onResult,
  onStart,
}: {
  sides: Sides;
  count: number;
  w: number;
  h: number;
  onResult: (total: number) => void;
  onStart: () => void;
}) {
  const still = useMotionOff();
  const [values, setValues] = useState<number[] | null>(null);
  const [rolling, setRolling] = useState(false);
  const timer = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: other dice, another throw
  useEffect(() => {
    setValues(null);
    setRolling(false);
    return () => window.clearTimeout(timer.current);
  }, [sides, count]);

  const roll = () => {
    if (rolling) return;
    onStart();
    const result = throwDice(count, sides);
    const land = () => {
      setValues(result);
      setRolling(false);
      onResult(result.reduce((a, b) => a + b, 0));
    };
    if (still) return land();
    setRolling(true);
    let i = 0;
    const tumble = () => {
      if (i++ >= 8) return land();
      setValues(throwDice(count, sides));
      timer.current = window.setTimeout(tumble, 45 + i * 11);
    };
    tumble();
  };

  const { cols, size } = pack(count, w - 16, h - 16, 10);
  const px = Math.max(18, Math.min(size, 128));
  const shown = values ?? Array.from({ length: count }, () => sides);
  return (
    <button
      type="button"
      onClick={roll}
      data-tray
      aria-label={`Roll ${count === 1 ? 'a die' : `${count} dice`} with ${sides} sides`}
      className="grid shrink-0 place-content-center rounded-lg transition-colors hover:bg-accent focus-visible:-outline-offset-2"
      style={{ width: w, height: h }}
    >
      <span className="flex flex-wrap justify-center gap-2.5" style={{ width: cols * px + (cols - 1) * 10 }}>
        {shown.map((v, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: dice are positional
            key={i}
            className="decide-die"
            data-rolling={rolling || undefined}
            style={{ animationDelay: `${i * -70}ms`, opacity: values ? 1 : 0.55 }}
          >
            <Die sides={sides} value={v} size={px} />
          </span>
        ))}
      </span>
    </button>
  );
}
