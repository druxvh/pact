import { useCallback, useEffect, useRef, useState } from 'react';
import { getAdminApi } from './api';
import { useAdminStore } from './store';
import { AdminError, type AdminErrorCode, type Overview } from './types';

export type OverviewState = {
  data: Overview | null;
  /** First load (nothing to show yet), or a refetch (the previous numbers stay on screen). */
  phase: 'loading' | 'refreshing' | 'ready' | 'error';
  error: AdminErrorCode | null;
  reload: () => void;
};

/** A long backlog is rolled up ten days per call: ask again, a moment apart, until the server says it is current (at most this many times). */
const MAX_CATCH_UP = 12;
const CATCH_UP_GAP_MS = 400;

/** The overview for the last `days` days. Keeps showing the previous answer while a new one loads, and follows the server's catch-up until it is done. */
export function useOverview(days: number): OverviewState {
  const [data, setData] = useState<Overview | null>(null);
  const [phase, setPhase] = useState<OverviewState['phase']>('loading');
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const run = useRef(0);
  const [tick, setTick] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` is the "reload" trigger
  useEffect(() => {
    const id = ++run.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => run.current === id;

    const load = async (round: number): Promise<void> => {
      try {
        const next = await (await getAdminApi()).overview(days);
        if (!alive()) return;
        setData(next);
        setError(null);
        if (next.totals.rollupPending > 0 && round < MAX_CATCH_UP) {
          setPhase('refreshing');
          timer = setTimeout(() => void load(round + 1), CATCH_UP_GAP_MS);
          return;
        }
        setPhase('ready');
      } catch (e) {
        if (!alive()) return;
        const code: AdminErrorCode = e instanceof AdminError ? e.code : 'network';
        // the server no longer knows this account as an admin: what was remembered is out of date (the page then leaves)
        if (code === 'not_admin') useAdminStore.getState().deny();
        setError(code);
        setPhase('error');
      }
    };

    setPhase((p) => (p === 'ready' || p === 'refreshing' ? 'refreshing' : 'loading'));
    void load(0);
    return () => {
      run.current++;
      clearTimeout(timer);
    };
  }, [days, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, phase, error, reload };
}
