import { CirclePause } from 'lucide-react';
import { EmptyState, IconButton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { FLAG_INFO, type FlagKey } from './keys';

/** A whole page (or tab) in place of a feature that is switched off: said plainly, with no error and nothing to retry. */
export function FeatureOff({ flag, title, className }: { flag: FlagKey; title?: string; className?: string }) {
  return (
    <EmptyState icon={CirclePause} title={title ?? FLAG_INFO[flag].label} description={FLAG_INFO[flag].off} className={cn('mx-auto max-w-md', className)} />
  );
}

/** One quiet line in place of a settings row or a card. */
export function FeatureOffNote({ flag, className }: { flag: FlagKey; className?: string }) {
  return (
    <p role="status" data-feature-off={flag} className={cn('text-[13px] text-muted-foreground', className)}>
      {FLAG_INFO[flag].off}
    </p>
  );
}

/**
 * The GIF button while GIFs are off. Deliberately not `disabled` (a disabled button never shows its tooltip): it explains itself on hover and
 * focus and does nothing when pressed.
 */
export function GifOffButton({ className }: { className?: string }) {
  return (
    <IconButton
      label={FLAG_INFO.gifs.off}
      size="icon"
      aria-disabled="true"
      data-feature-off="gifs"
      className={cn('shrink-0 opacity-50', className)}
      onClick={(e) => e.preventDefault()}
    >
      <span className="text-[11px] font-bold leading-none tracking-tight">GIF</span>
    </IconButton>
  );
}
