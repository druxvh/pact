import { useEffect, useMemo, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { randomInt } from '@/lib/random';
import { easeSpin, indexAt, labels, landing, toneOf, wedge } from './logic';

/** Grind draws everything in ink (`--gr-ink` is its own); the others leave a gap in the card's colour. */
const FILLS = ['var(--brand)', 'color-mix(in oklab, var(--brand) 12%, var(--card))', 'color-mix(in oklab, var(--brand) 34%, var(--card))'] as const;
const INKS = ['var(--brand-foreground)', 'var(--card-foreground)', 'var(--card-foreground)'] as const;

/**
 * The wheel is one big button. The answer is drawn first, fairly, and the spin is only the way there: it can't be stopped early, and closing the tab
 * mid-spin decides nothing.
 */
export function Wheel({
  options,
  size,
  onResult,
  onStart,
  start,
}: {
  options: readonly string[];
  size: number;
  onResult: (option: string) => void;
  onStart: () => void;
  start: number;
}) {
  const n = options.length;
  const still = useMotionOff();
  const disc = useRef<SVGGElement>(null);
  const flap = useRef<SVGGElement>(null);
  const angle = useRef(landing(0, Math.max(0, start), Math.max(1, n), 0));
  const raf = useRef(0);
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState<number | null>(null);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const list = options.join('\n');
  const c = size / 2;
  const r = c - 5.5;
  // a small wheel keeps its room for the words: its hub is only a button cap
  const small = r < 68;
  const hub = small ? 10 : Math.min(42, Math.max(18, r * 0.26));
  // (a spin outlives the render it began in: the box may get another size meanwhile)
  const centre = useRef(c);
  centre.current = c;
  const draw = (deg: number) => disc.current?.setAttribute('transform', `translate(${centre.current} ${centre.current}) rotate(${deg.toFixed(3)})`);
  const bend = (deg: number) => flap.current?.setAttribute('transform', `translate(${centre.current} 1) rotate(${deg.toFixed(1)})`);

  // another list: the old winner means nothing on it, and a spin under way ends where it began
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list is the trigger
  useEffect(() => {
    cancelAnimationFrame(raf.current);
    draw(angle.current);
    bend(0);
    setSpinning(false);
    setWinner(null);
  }, [list]);

  const spin = () => {
    if (spinning || n < 2) return;
    onStart();
    const won = randomInt(n);
    const from = angle.current;
    const to = landing(from, won, n, 5 + randomInt(2), randomInt(1000) / 999);
    const done = () => {
      angle.current = to % 360;
      draw(angle.current);
      setWinner(won);
      setSpinning(false);
      onResult(options[won] as string);
    };
    if (still) return done();
    setSpinning(true);
    setWinner(null);
    const ms = 3900 + randomInt(700);
    let began = 0;
    let over = indexAt(from, n);
    let kick = 0;
    const frame = (now: number) => {
      began ||= now;
      const t = (now - began) / ms;
      const deg = from + (to - from) * easeSpin(t);
      draw(deg);
      const i = indexAt(deg, n);
      // each peg knocks the pointer aside; it springs back
      kick = i !== over ? 1 : kick * 0.86;
      over = i;
      bend(t < 1 ? -20 * kick : 0);
      if (t < 1) raf.current = requestAnimationFrame(frame);
      else done();
    };
    raf.current = requestAnimationFrame(frame);
  };

  const step = 360 / n;
  const rim = small ? 7 : Math.max(11, r * 0.075); // clear of the pointer
  const words = useMemo(() => labels(options, r, r - hub - rim - 3) ?? [], [options, r, hub, rim]);
  const peg = Math.max(1.2, r * 0.016);

  return (
    <button
      type="button"
      onClick={spin}
      aria-label={spinning ? 'The wheel is spinning' : `Spin the wheel: ${options.join(', ')}`}
      aria-disabled={spinning}
      data-wheel
      className="group/wheel relative shrink-0 select-none outline-offset-2"
      style={{ width: size, height: size, borderRadius: '50%' }}
    >
      <svg width={size} height={size} aria-hidden="true" className="block overflow-visible">
        <circle cx={c} cy={c} r={r + 3} fill="var(--card)" stroke="var(--gr-ink, var(--border))" strokeWidth={1.5} />
        <g ref={disc} transform={`translate(${c} ${c}) rotate(${angle.current.toFixed(3)})`}>
          {options.map((_, i) => {
            const tone = toneOf(i, n);
            return (
              <path
                // biome-ignore lint/suspicious/noArrayIndexKey: a wedge is its place on the wheel
                key={i}
                d={wedge(i, n, r)}
                fill={winner === i ? FILLS[0] : FILLS[tone]}
                stroke="var(--gr-ink, var(--card))"
                strokeWidth={n > 1 ? 1.5 : 0}
                strokeLinejoin="round"
                opacity={winner === null || winner === i ? 1 : 0.32}
                className="transition-[opacity,fill] duration-300"
              />
            );
          })}
          {words.map(({ text, size: em }, i) => (
            <text
              // biome-ignore lint/suspicious/noArrayIndexKey: as above
              key={i}
              transform={`rotate(${((i + 0.5) * step - 90).toFixed(3)}) translate(${(r - rim).toFixed(1)} 0)`}
              textAnchor="end"
              dominantBaseline="central"
              fontSize={em}
              fontWeight={600}
              fill={INKS[winner === i ? 0 : toneOf(i, n)]}
              opacity={winner === null || winner === i ? 1 : 0.4}
              className="transition-opacity duration-300"
            >
              {text}
            </text>
          ))}
          {options.map((_, i) => {
            const a = ((i * step - 90) * Math.PI) / 180;
            // biome-ignore lint/suspicious/noArrayIndexKey: as above
            return <circle key={i} cx={Math.cos(a) * (r - peg - 0.8)} cy={Math.sin(a) * (r - peg - 0.8)} r={peg} fill="var(--card-foreground)" />;
          })}
        </g>
        <circle cx={c} cy={c} r={hub} fill="var(--card)" stroke="var(--gr-ink, var(--border))" strokeWidth={1.5} />
        <circle
          cx={c}
          cy={c}
          r={hub - 3.5}
          fill="var(--card-foreground)"
          className="origin-center transition-transform duration-200 [transform-box:fill-box] group-hover/wheel:scale-[1.04] group-active/wheel:scale-95"
        />
        {!small && (
          <text x={c} y={c} textAnchor="middle" dominantBaseline="central" fontSize={Math.max(11, hub * 0.4)} fontWeight={700} fill="var(--card)">
            {spinning ? '…' : 'Spin'}
          </text>
        )}
        <g ref={flap} transform={`translate(${c} 1)`}>
          <path
            d={small ? 'M-5 0H5L0 10Z' : 'M-7 0H7L0 14Z'}
            fill="var(--card-foreground)"
            stroke="var(--card)"
            strokeWidth={2}
            strokeLinejoin="round"
            paintOrder="stroke"
          />
        </g>
      </svg>
    </button>
  );
}
