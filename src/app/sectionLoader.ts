import type { ComponentType } from 'react';

type Loaders<Id extends string> = Record<Id, () => Promise<{ default: ComponentType }>>;

/**
 * Fetches each page's chunk at most once and remembers the view it exported, so a page that has arrived (from a prefetch while the browser was
 * idle, or from a visit) is on screen the moment it is asked for. `peek` answers synchronously; `load` is the fetch.
 *
 * A failed fetch is forgotten, so asking again tries again (a chunk that could not be fetched because the extension was updating usually can
 * a moment later); `React.lazy` would have kept the failure for the life of the page.
 */
export function createSectionLoader<Id extends string>(loaders: Loaders<Id>) {
  const views: Partial<Record<Id, ComponentType>> = {};
  const loading: Partial<Record<Id, Promise<void>>> = {};

  return {
    load(id: Id): Promise<void> {
      loading[id] ??= loaders[id]().then(
        (m) => {
          views[id] = m.default;
        },
        (err: unknown) => {
          delete loading[id];
          throw err;
        },
      );
      return loading[id] as Promise<void>;
    },
    /** The page's view if it has arrived, otherwise null. */
    peek(id: Id): ComponentType | null {
      return views[id] ?? null;
    },
  };
}
