import { useEffect, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { randomInt } from '@/lib/random';

export type Side = 'heads' | 'tails';
const FLIP_MS = 1150;

function Face({ side, size }: { side: Side; size: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" className="block">
      <circle cx={50} cy={50} r={49} fill="color-mix(in oklab, var(--brand) 72%, var(--brand-foreground))" />
      <circle cx={50} cy={50} r={45} fill="var(--brand)" />
      <circle
        cx={50}
        cy={50}
        r={38}
        fill="none"
        stroke="var(--brand-foreground)"
        strokeOpacity={0.45}
        strokeWidth={1.6}
        strokeDasharray="0.1 5.1"
        strokeLinecap="round"
      />
      {side === 'heads' ? (
        // a crown
        <path
          d="M28 62 24 38 38 48 50 31 62 48 76 38 72 62ZM29 67H71V72H29Z"
          fill="var(--brand-foreground)"
          stroke="var(--brand-foreground)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ) : (
        // a sprig of leaves
        <g fill="var(--brand-foreground)">
          <path d="M50 76V40" stroke="var(--brand-foreground)" strokeWidth={3.4} strokeLinecap="round" />
          <path d="M50 24C60 32 60 42 50 48 40 42 40 32 50 24ZM48 62C36 63 29 57 28 46 40 45 47 51 48 62ZM52 62C64 63 71 57 72 46 60 45 53 51 52 62Z" />
        </g>
      )}
    </svg>
  );
}

/** Tap the coin: it leaves the table, turns over a few times and comes down on the side drawn at the start. */
export function Coin({ size, side, onResult, onStart }: { size: number; side: Side; onResult: (side: Side) => void; onStart: () => void }) {
  const still = useMotionOff();
  const [turn, setTurn] = useState(side === 'tails' ? 180 : 0);
  const [flying, setFlying] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flip = () => {
    if (flying) return;
    onStart();
    const result: Side = randomInt(2) === 0 ? 'heads' : 'tails';
    if (still) {
      setTurn(result === 'tails' ? 180 : 0);
      return onResult(result);
    }
    setTurn((t) => Math.ceil(t / 360) * 360 + 1800 + (result === 'tails' ? 180 : 0));
    setFlying(true);
    timer.current = window.setTimeout(() => {
      setFlying(false);
      onResult(result);
    }, FLIP_MS);
  };
  return (
    <button
      type="button"
      onClick={flip}
      data-coin
      aria-label="Flip the coin"
      className="relative shrink-0 select-none [perspective:700px]"
      style={{ width: size, height: size, borderRadius: '50%' }}
    >
      <span className="decide-toss block size-full" data-flying={flying || undefined}>
        <span
          className="relative block size-full [transform-style:preserve-3d]"
          style={{ transform: `rotateX(${turn}deg)`, transition: still ? 'none' : `transform ${FLIP_MS}ms cubic-bezier(0.3, 0.1, 0.25, 1)` }}
        >
          <span className="absolute inset-0 [backface-visibility:hidden]">
            <Face side="heads" size={size} />
          </span>
          <span className="absolute inset-0 [backface-visibility:hidden] [transform:rotateX(180deg)]">
            <Face side="tails" size={size} />
          </span>
        </span>
      </span>
    </button>
  );
}
