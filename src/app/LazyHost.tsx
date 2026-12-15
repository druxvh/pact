import { type ComponentType, useRef } from 'react';
import { lazyComponent } from '@/lib/lazyComponent';

/**
 * A dialog host that is closed until someone opens it (⌘K palette, shortcuts, quick capture, the command forms) is a lazy chunk: it is not
 * in the first paint's download at all, loads in the idle time after it (`preloadHosts`), and is mounted the first time its `open` is true.
 * After that it stays mounted (closed), so the dialog can still animate out.
 *
 * Made with `lazyComponent`, not `React.lazy`: a lazy host would suspend on its first open and React would hold the dialog back for 300 ms
 * even though the chunk had been fetched in the idle time (measured: the first ⌘K took ~700 ms longer than the second).
 */
export function lazyHost(load: () => Promise<{ default: ComponentType }>): ComponentType & { preload: () => void } {
  const host = lazyComponent<object>(load);
  const fetchChunk = host.preload;
  return Object.assign(host, { preload: () => void fetchChunk().catch(() => {}) });
}

export function LazyHost({ open, component: Component }: { open: boolean; component: ReturnType<typeof lazyHost> }) {
  const everOpened = useRef(false);
  if (open) everOpened.current = true;
  if (!everOpened.current) return null;
  return <Component />;
}
