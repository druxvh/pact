import { type ComponentType, type LazyExoticComponent, lazy, Suspense, useRef } from 'react';

/**
 * A dialog host that is closed until someone opens it (⌘K palette, shortcuts, quick capture, the command forms) is a lazy chunk: it is not
 * in the first paint's download at all, loads in the idle time after it (`preloadHosts`), and is mounted the first time its `open` is true.
 * After that it stays mounted (closed), so the dialog can still animate out.
 */
export function lazyHost(load: () => Promise<{ default: ComponentType }>): LazyExoticComponent<ComponentType> & { preload: () => void } {
  const Component = lazy(load) as LazyExoticComponent<ComponentType> & { preload: () => void };
  Component.preload = () => void load().catch(() => {});
  return Component;
}

export function LazyHost({ open, component: Component }: { open: boolean; component: ReturnType<typeof lazyHost> }) {
  const everOpened = useRef(false);
  if (open) everOpened.current = true;
  if (!everOpened.current) return null;
  return (
    <Suspense fallback={null}>
      <Component />
    </Suspense>
  );
}
