import { FLAG_DEFAULTS, type FlagKey, type Flags } from './keys';

/** Where the answer comes from. `read` resolves with the raw JSON (the store makes it safe) and rejects when there is no answer. */
export interface FlagsApi {
  read(): Promise<unknown>;
}

/** The real thing: `rpc('feature_flags')` through the one shared client (so the request breaker and the offline gate apply). */
export const supabaseFlagsApi: FlagsApi = {
  async read() {
    // loaded when first needed: the toolbar popup reads the stored answer but never starts a client of its own
    const { supabase } = await import('@/lib/supabase/client');
    if (!supabase) throw new Error('flags: no backend configured');
    const { data, error } = await supabase.rpc('feature_flags');
    if (error) throw error;
    return data;
  },
};

/** Tests and the dev harness: a switchboard in memory. */
export type MemoryFlagsApi = FlagsApi & {
  /** How many times `read` was called. */
  reads: number;
  set(key: FlagKey, enabled: boolean): void;
  /** What the next `read` does instead of answering (a failure), or null to answer again. */
  failWith: Error | null;
  /** The raw answer to give (overrides the switchboard; for hostile-input tests). */
  raw: unknown;
};

export function memoryFlagsApi(initial: Partial<Flags> = {}): MemoryFlagsApi {
  const state: Flags = { ...FLAG_DEFAULTS, ...initial };
  const api: MemoryFlagsApi = {
    reads: 0,
    failWith: null,
    raw: undefined,
    set(key, enabled) {
      state[key] = enabled;
    },
    async read() {
      api.reads++;
      if (api.failWith) throw api.failWith;
      return api.raw !== undefined ? api.raw : { ...state };
    },
  };
  return api;
}

// ── which one is in use ──

let override: FlagsApi | null = null;
/** Test / dev-harness override. Production never sets this. */
export const setFlagsApiForTesting = (api: FlagsApi | null) => {
  override = api;
};
export const getFlagsApi = async (): Promise<FlagsApi> => override ?? supabaseFlagsApi;
