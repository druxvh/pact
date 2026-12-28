import { type ComponentType, type ReactNode, useEffect, useState } from 'react';

export type LazyComponent<P> = ComponentType<P> & {
  /** Start fetching the chunk now (the first use then finds it here). Rejects when the fetch fails; asking again tries again. */
  preload: () => Promise<void>;
};

type Source<P> = {
  /** The component once its chunk has arrived. */
  view: ComponentType<P> | null;
  fallback: ReactNode;
  preload: () => Promise<void>;
};

function LazyView<P extends object>({ source, props }: { source: Source<P>; props: P }) {
  const [, setArrivals] = useState(0);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const View = source.view;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only what the first render found matters
  useEffect(() => {
    if (View) return; // (what was RENDERED: a chunk that arrived since then still needs its render)
    let alive = true;
    source.preload().then(
      () => alive && setArrivals((n) => n + 1),
      (error: unknown) => alive && setFailure({ error }),
    );
    return () => {
      alive = false;
    };
  }, [source]);
  if (failure) throw failure.error;
  return View ? <View {...props} /> : source.fallback;
}

/**
 * `React.lazy` for a component whose chunk should arrive without a pause.
 *
 * A lazy component that suspends shows its fallback and then — however quickly the chunk arrives, even when it was fetched long before —
 * React holds the real content back until the fallback has been on screen for 300 ms (it throttles Suspense reveals so loading states do not
 * flicker). For a small chunk that makes every first use feel 300 ms slower than the work it does. Here the arrival is an ordinary state
 * update, which renders straight away, and once the chunk is in a component is on screen in the same render that asks for it.
 *
 * `fallback` is shown while the chunk is on its way. A failed fetch is thrown into the nearest error boundary, as a failed lazy import is, and
 * is forgotten, so rendering the component again (a boundary's "try again") fetches again.
 */
export function lazyComponent<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, fallback: ReactNode = null): LazyComponent<P> {
  const source: Source<P> = {
    view: null,
    fallback,
    preload() {
      pending ??= load().then(
        (m) => {
          source.view = m.default;
        },
        (err: unknown) => {
          pending = undefined;
          throw err;
        },
      );
      return pending;
    },
  };
  let pending: Promise<void> | undefined;

  return Object.assign((props: P) => <LazyView source={source} props={props} />, { preload: () => source.preload() });
}
