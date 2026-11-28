import { Tooltip as T } from '@base-ui/react/tooltip';
import * as React from 'react';
import { Kbd } from '@/components/ui/Kbd';
import './hover.css';
import { HOVER_TIMING } from './hoverIntent';

/**
 * Mount once near the root. Tooltips open after the shared rest time (`HOVER_TIMING.tooltipOpen`), instantly for a neighbour while one is
 * still warm (a toolbar), and never close with a grace: a tooltip is not something you move onto.
 */
export function TooltipProvider({ children }: { children: React.ReactNode }) {
  return (
    <T.Provider delay={HOVER_TIMING.tooltipOpen} closeDelay={0} timeout={400}>
      {children}
    </T.Provider>
  );
}

type Props = {
  content: React.ReactNode;
  shortcut?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  disabled?: boolean;
  /** The single element that triggers the tooltip. */
  children: React.ReactElement<Record<string, unknown>>;
};

function TooltipBase({ content, shortcut, side = 'top', align = 'center', disabled, children }: Props) {
  const [open, setOpen] = React.useState(false);
  // a scroll takes it away (what it pointed at has moved), like every other hover thing
  React.useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', close, true);
  }, [open]);
  return (
    <T.Root open={open} onOpenChange={setOpen} disabled={disabled}>
      <T.Trigger render={children} />
      <T.Portal>
        <T.Positioner side={side} align={align} sideOffset={8} className="z-[100]">
          {/* `popup-motion` stays: the styles' tooltip rules (Grind, Ultramarine) select on it. `hover-motion` is the shared enter/exit. */}
          <T.Popup className="popup-motion hover-motion flex items-center gap-2 rounded-md border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-md">
            {content}
            {shortcut && <Kbd className="h-4 min-w-4 px-0.5">{shortcut}</Kbd>}
          </T.Popup>
        </T.Positioner>
      </T.Portal>
    </T.Root>
  );
}

export function Tooltip(props: Props) {
  if (!props.content) return props.children;
  return <TooltipBase {...props} />;
}
