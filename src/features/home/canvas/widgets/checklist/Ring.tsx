import { Check } from 'lucide-react';
import type { ReactNode } from 'react';

/** How much is done, as a ring; a tick once everything is. Its words are the caller's. */
export function Ring({ share, all, size, children }: { share: number; all: boolean; size: number; children?: ReactNode }) {
  const stroke = Math.max(2.5, size * 0.085);
  const r = (size - stroke) / 2;
  const round = 2 * Math.PI * r;
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-foreground/12" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={round}
          strokeDashoffset={round * (1 - share)}
          className="stroke-brand transition-[stroke-dashoffset,opacity] duration-500 ease-out-expo"
          opacity={share > 0 ? 1 : 0}
        />
      </svg>
      {all ? (
        <Check className="animate-pop-in text-brand-text" style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2.5} aria-hidden="true" />
      ) : (
        children
      )}
    </span>
  );
}
