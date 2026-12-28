/**
 * API keys people attach for widgets that need one. They live in this browser only: not in the account, not in a backup or snapshot (lib/backup/areas.ts says
 * so), wiped with the rest when another account signs in or everything is erased, and sent to nobody but the service they are for.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { syncAcrossTabs } from '@/lib/persist';
import { safeJSONStorage } from '@/lib/storageFull';

export type Provider = {
  label: string;
  /** What a key looks like, loosely: enough to catch a pasted web address or a password with spaces. */
  pattern: RegExp;
  /** Where to get one. */
  url: string;
  hint: string;
  /** A cheap request that only works with a good key. */
  test: (key: string) => { url: string; headers?: Record<string, string> };
};

const enc = encodeURIComponent;
export const PROVIDERS = {
  openweather: {
    label: 'OpenWeather',
    pattern: /^[a-f0-9]{32}$/i,
    url: 'https://home.openweathermap.org/api_keys',
    hint: 'Free plan. A new key can take an hour to start working.',
    test: (k) => ({ url: `https://api.openweathermap.org/data/2.5/weather?lat=0&lon=0&appid=${enc(k)}` }),
  },
  finnhub: {
    label: 'Finnhub',
    pattern: /^[A-Za-z0-9_-]{16,64}$/,
    url: 'https://finnhub.io/dashboard',
    hint: 'Free plan, 60 requests a minute. Covers US shares.',
    // (as a parameter: Finnhub's CORS reply doesn't allow its own header)
    test: (k) => ({ url: `https://finnhub.io/api/v1/quote?symbol=AAPL&token=${enc(k)}` }),
  },
  coingecko: {
    label: 'CoinGecko',
    pattern: /^CG-[A-Za-z0-9]{16,40}$/,
    url: 'https://www.coingecko.com/en/developers/dashboard',
    hint: 'Optional. The free Demo key avoids “too many requests”.',
    test: (k) => ({ url: 'https://api.coingecko.com/api/v3/ping', headers: { 'x-cg-demo-api-key': k } }),
  },
  github: {
    label: 'GitHub',
    pattern: /^(?:gh[a-z]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})$/,
    url: 'https://github.com/settings/personal-access-tokens/new',
    hint: 'A fine-grained token with no extra permissions is enough for public activity.',
    test: (k) => ({ url: 'https://api.github.com/user', headers: { Authorization: `Bearer ${k}` } }),
  },
  todoist: {
    label: 'Todoist',
    pattern: /^[a-f0-9]{40}$/i,
    url: 'https://app.todoist.com/app/settings/integrations/developer',
    hint: 'Settings → Integrations → Developer → API token.',
    test: (k) => ({ url: 'https://api.todoist.com/api/v1/projects?limit=1', headers: { Authorization: `Bearer ${k}` } }),
  },
  tmdb: {
    label: 'TMDB',
    pattern: /^(?:[a-f0-9]{32}|eyJ[A-Za-z0-9._-]{60,600})$/i,
    url: 'https://www.themoviedb.org/settings/api',
    hint: 'Free for personal use. The short API key and the long token both work.',
    test: (k) =>
      k.startsWith('eyJ')
        ? { url: 'https://api.themoviedb.org/3/authentication', headers: { Authorization: `Bearer ${k}` } }
        : { url: `https://api.themoviedb.org/3/authentication?api_key=${enc(k)}` },
  },
} as const satisfies Record<string, Provider>;

export type ProviderId = keyof typeof PROVIDERS;
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

type KeysState = {
  keys: Partial<Record<ProviderId, string>>;
  setKey: (id: ProviderId, key: string) => void;
  removeKey: (id: ProviderId) => void;
};

export const looksLikeKey = (id: ProviderId, key: string): boolean => PROVIDERS[id].pattern.test(key.trim());
/** `••••••••3f9a`: enough to tell two keys apart. */
export const maskKey = (key: string): string => `••••••••${key.slice(-4)}`;

function clean(raw: unknown): KeysState['keys'] {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: KeysState['keys'] = {};
  for (const id of PROVIDER_IDS) if (Object.hasOwn(r, id) && typeof r[id] === 'string' && looksLikeKey(id, r[id])) out[id] = r[id];
  return out;
}

export const useKeysStore = create<KeysState>()(
  persist(
    (set) => ({
      keys: {},
      setKey: (id, key) => set((s) => (looksLikeKey(id, key) ? { keys: { ...s.keys, [id]: key.trim() } } : s)),
      removeKey: (id) => set((s) => ({ keys: Object.fromEntries(Object.entries(s.keys).filter(([k]) => k !== id)) })),
    }),
    {
      name: 'pact-widget-keys',
      version: 1,
      storage: safeJSONStorage(),
      partialize: (s) => ({ keys: s.keys }),
      merge: (persisted, current) => ({ ...current, keys: clean((persisted as { keys?: unknown } | null)?.keys) }),
    },
  ),
);
syncAcrossTabs('pact-widget-keys', useKeysStore);

export const useApiKey = (id: ProviderId): string | null => useKeysStore((s) => s.keys[id] ?? null);

export type KeyCheck = 'ok' | 'refused' | 'unreachable';
/** Asks the service whether a key is good. A rate limit means it was recognised. */
export async function checkKey(id: ProviderId, key: string, doFetch: typeof fetch = fetch): Promise<KeyCheck> {
  const { url, headers } = PROVIDERS[id].test(key.trim()) as ReturnType<Provider['test']>;
  try {
    const r = await doFetch(url, { headers, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10_000) });
    if (r.ok || r.status === 429) return 'ok';
    return r.status === 401 || r.status === 403 || r.status === 400 ? 'refused' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}
