import { WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useOffline } from '@/lib/offlineHooks';

/**
 * A small, quiet "Offline" tag while there is no connection (see lib/offline); gone as soon as it is back. It is not part of the top bar —
 * which may be hidden — but floats at the top of the page column: centred on a wide window, at the left on a narrow one (where the bar's
 * buttons sit on the right). It never takes a click or focus, and nothing moves to make room for it.
 */
export function OfflineChip() {
  const offline = useOffline();
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-start px-4 md:justify-center">
      <AnimatePresence>
        {offline && (
          <motion.div
            role="status"
            data-offline-chip=""
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            transition={{ duration: 0.2 }}
            className="surface-glass inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium text-muted-foreground shadow-xs"
          >
            <WifiOff aria-hidden="true" className="size-3" />
            Offline
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
