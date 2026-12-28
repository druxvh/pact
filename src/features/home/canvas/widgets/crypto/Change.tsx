import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-react';
import { cn } from '@/lib/cn';
import { percent } from '../currency/logic';
import { type Way, wayOf } from './logic';

export const WAY_CLASS: Record<Way, string> = { up: 'text-success-text', down: 'text-destructive-text', flat: 'text-muted-foreground' };
const ICON = { up: ArrowUp, down: ArrowDown, flat: ArrowRight };

/** A change in percent: an arrow, a sign and a colour, so it never hangs on the colour. */
export function Change({ value, size = 12, className }: { value: number | null; size?: number; className?: string }) {
  if (value === null) return null;
  const way = wayOf(value);
  const Icon = ICON[way];
  return (
    <span className={cn('tabular inline-flex shrink-0 items-center gap-0.5 font-medium leading-none', WAY_CLASS[way], className)} style={{ fontSize: size }}>
      <Icon aria-hidden="true" style={{ width: size, height: size }} strokeWidth={2.5} />
      {percent(value)}
    </span>
  );
}
