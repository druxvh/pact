import { FLAG_DEFAULTS, FLAG_KEYS, type FlagKey, type Flags, isFlagKey } from './keys';

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Is this the shape of an answer at all (a JSON object)? Anything else is "no answer": the last good one stays. */
export const isFlagsPayload = (raw: unknown): boolean => isPlainObject(raw);

/**
 * What the server (or a stored copy of it) says, made safe. Only the known keys are read, and only a real `false` switches anything off:
 * a missing key, `"false"`, `0`, `null`, an array, `__proto__`… all mean "enabled". Never throws.
 */
export function parseFlags(raw: unknown): Flags {
  const out: Flags = { ...FLAG_DEFAULTS };
  try {
    if (!isPlainObject(raw)) return out;
    for (const key of FLAG_KEYS) {
      if (Object.hasOwn(raw, key) && raw[key] === false) out[key] = false;
    }
    return out;
  } catch {
    return { ...FLAG_DEFAULTS }; // an object that throws when read (never JSON from a server) is no answer
  }
}

export const flagsEqual = (a: Flags, b: Flags): boolean => FLAG_KEYS.every((k) => a[k] === b[k]);

const OFF = new Set(['off', 'false', '0', 'no']);
const ON = new Set(['on', 'true', '1', 'yes']);

/** `?flags=party:off,gifs:off` → `{ party: false, gifs: false }` (dev builds only use this: see store.ts). Unknown keys and words are ignored. */
export function parseFlagsQuery(search: string): Partial<Record<FlagKey, boolean>> {
  const out: Partial<Record<FlagKey, boolean>> = {};
  let value: string | null = null;
  try {
    value = new URLSearchParams(search).get('flags');
  } catch {
    return out;
  }
  if (!value) return out;
  for (const part of value.split(',').slice(0, 32)) {
    const [key, word = 'off'] = part.split(':').map((s) => s.trim());
    if (!isFlagKey(key)) continue;
    const w = word.toLowerCase();
    if (OFF.has(w)) out[key] = false;
    else if (ON.has(w)) out[key] = true;
  }
  return out;
}
