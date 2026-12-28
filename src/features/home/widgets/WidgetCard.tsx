import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Card } from '@/components/ui';
import { headOf, padOf, useWidgetPlace } from '@/features/home/canvas/frame';
import { cn } from '@/lib/cn';
import { type Section, useNavStore } from '@/store/useNavStore';

/**
 * The shared frame for every Home widget: icon + title on the left, an optional action on the right. On the custom Home it follows the item: a card, glass
 * (the wallpaper shows through) or nothing at all, with or without its title, and what doesn't fit scrolls inside.
 */
export function WidgetCard({
  icon: Icon,
  title,
  action,
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const place = useWidgetPlace();
  if (place.canvas) {
    const { frame, w, h } = place;
    return (
      <section
        data-widget-frame={frame}
        aria-label={title}
        className={cn(
          'flex h-full min-h-0 flex-col text-card-foreground',
          frame !== 'bare' && 'rounded-lg border shadow-xs',
          frame === 'card' && 'bg-card',
          frame === 'glass' && 'bg-card/45 backdrop-blur-xl backdrop-saturate-150',
          className,
        )}
        style={{ padding: padOf(place) }}
      >
        {headOf(place) > 0 && (
          <header className={cn('flex shrink-0 items-center justify-between gap-2', w < 220 || h < 130 ? 'mb-1 h-5' : 'mb-2 h-6')}>
            <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold tracking-tight">
              <Icon className="size-4 shrink-0 text-brand-text" aria-hidden="true" />
              <span className="truncate">{title}</span>
            </h2>
            {action}
          </header>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden">{children}</div>
      </section>
    );
  }
  return (
    <Card
      className={cn('h-full min-h-40 gap-0 p-4', '[&>header]:min-h-6', className)}
      title={
        <span className="flex items-center gap-2">
          <Icon className="size-4 text-brand-text" aria-hidden="true" />
          {title}
        </span>
      }
      action={action}
    >
      {children}
    </Card>
  );
}

/** A small “Open” button that jumps to the full view of whatever the widget summarises. */
export function OpenLink({ to, label = 'Open' }: { to: Section; label?: string }) {
  const go = useNavStore((s) => s.go);
  return (
    <Button variant="ghost" size="xs" onClick={() => go(to)}>
      {label}
    </Button>
  );
}

/** What a widget shows when it has nothing yet — one calm line plus an optional action. */
export function WidgetEmpty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-start justify-center gap-2 py-2">
      <p className="text-[13px] leading-snug text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}
