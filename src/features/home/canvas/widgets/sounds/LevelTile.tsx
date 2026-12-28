import type { LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { cn } from '@/lib/cn';

/** A tap switches it, a sideways drag sets how much. Underneath is an ordinary range input for keys and screen readers. */
export function LevelTile({
  label,
  icon: Icon,
  value,
  w,
  h,
  onLevel,
  onToggle,
}: {
  label: string;
  icon: LucideIcon;
  value: number;
  w: number;
  h: number;
  onLevel: (v: number) => void;
  onToggle: () => void;
}) {
  const from = useRef<{ x: number; value: number; moved: boolean } | null>(null);
  const [held, setHeld] = useState(false);
  const on = value > 0;
  const stacked = h >= 38 && w < 112;
  const bare = !stacked && w < 84;
  const end = () => {
    from.current = null;
    setHeld(false);
  };
  return (
    <label
      data-level={label}
      data-on={on || undefined}
      className={cn(
        'relative isolate flex cursor-pointer touch-pan-y select-none items-center overflow-hidden rounded-md bg-muted transition-colors',
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring has-[:focus-visible]:-outline-offset-2',
        stacked ? 'flex-col justify-center gap-0.5' : bare ? 'justify-center' : 'gap-2 px-2.5',
        on ? 'text-card-foreground' : 'text-muted-foreground hover:text-foreground',
      )}
      style={{ width: w, height: h }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        from.current = { x: e.clientX, value, moved: false };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const f = from.current;
        if (!f) return;
        const dx = e.clientX - f.x;
        if (!f.moved && Math.abs(dx) < 5) return;
        f.moved = true;
        setHeld(true);
        onLevel(Math.min(100, Math.max(0, Math.round(f.value + (dx / e.currentTarget.getBoundingClientRect().width) * 100))));
      }}
      onPointerUp={() => {
        const tapped = from.current && !from.current.moved;
        end();
        if (tapped) onToggle();
      }}
      onPointerCancel={end}
    >
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        aria-label={label}
        aria-valuetext={on ? `${value}%` : 'Off'}
        onChange={(e) => onLevel(Number(e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          e.preventDefault();
          onToggle();
        }}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 left-0 -z-10 bg-[color-mix(in_oklab,var(--brand)_20%,transparent)]',
          !held && 'transition-[width] duration-200 ease-out-quart',
        )}
        style={{ width: `${value}%` }}
      >
        <span className="absolute inset-x-0 bottom-0 h-[3px] bg-brand" />
      </span>
      <Icon className={cn('size-4 shrink-0', on && 'text-brand-text')} aria-hidden="true" />
      {!bare && (
        <span className={cn('max-w-full truncate font-medium leading-none', stacked ? 'px-0.5 text-[11px] leading-[14px]' : 'text-xs leading-4')}>
          {held ? `${value}%` : label}
        </span>
      )}
    </label>
  );
}
