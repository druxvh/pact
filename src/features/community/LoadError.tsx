import { CloudOff, TriangleAlert } from 'lucide-react';
import { Button, EmptyState } from '@/components/ui';
import { cn } from '@/lib/cn';

/**
 * A load that failed, in words, with the one thing that helps: try again. (The store also retries by itself when the connection or the
 * tab comes back — this is for the person who would rather not wait for that.)
 */
export function LoadError({
  title,
  message,
  onRetry,
  offline = false,
  className,
}: {
  title: string;
  message: string;
  onRetry: () => void;
  /** The browser has no connection: say so, and that it will load by itself. */
  offline?: boolean;
  className?: string;
}) {
  return (
    <div role="alert" className={cn('grid place-items-center p-6', className)}>
      <EmptyState
        icon={offline ? CloudOff : TriangleAlert}
        title={offline ? 'You’re offline' : title}
        description={offline ? 'This loads again as soon as you’re back online.' : message}
        action={
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
        }
        className="max-w-md border-0"
      />
    </div>
  );
}

/** The same failure when there is already something on screen to keep: one line above it, not a replacement for it. */
export function LoadErrorLine({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="mx-3 mb-2 flex items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-xs text-muted-foreground">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{message}</span>
      <Button variant="ghost" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
