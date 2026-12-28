/** Encoding helpers. All Unicode-safe. */
import { duplicateWarning, parseJson, printJson } from './json';

/** `warning`: it worked, but something in the input was not as it should be (shown beside the output, never instead of it). */
export type Result = { ok: true; value: string; warning?: string } | { ok: false; error: string };

export function urlEncode(s: string, full = false): Result {
  try {
    return { ok: true, value: full ? encodeURI(s) : encodeURIComponent(s) };
  } catch {
    return { ok: false, error: 'Contains an unpaired surrogate and cannot be encoded' };
  }
}

const hexByte = (b: number) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`;

/** How many bytes the UTF-8 sequence starting with `lead` takes (0 = not a lead byte). */
const utf8Length = (lead: number): number =>
  lead < 0x80 ? 1 : lead >= 0xc2 && lead <= 0xdf ? 2 : lead >= 0xe0 && lead <= 0xef ? 3 : lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;

/** Bytes → text, but a byte that is not part of valid UTF-8 stays as its `%XX` instead of failing the whole string. */
function decodeBytes(bytes: Uint8Array): { text: string; bad: number } {
  const strict = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let bad = 0;
  for (let i = 0; i < bytes.length; ) {
    const n = utf8Length(bytes[i] ?? 0);
    if (n > 0 && i + n <= bytes.length) {
      try {
        text += strict.decode(bytes.subarray(i, i + n));
        i += n;
        continue;
      } catch {
        /* an overlong form, a surrogate, a missing continuation byte: fall through */
      }
    }
    text += hexByte(bytes[i] ?? 0);
    bad++;
    i++;
  }
  return { text, bad };
}

/**
 * Percent-decoding that does not give up on the first problem. `decodeURIComponent` throws on a stray `%` (“50% off”) or on bytes that are
 * not UTF-8 (`%E4%F6`), which used to turn the whole input into an error. Here every valid `%XX` run is decoded, anything that is not
 * valid stays exactly as typed, and the result says how many places were left alone. (`+` is a space, as in a query string.)
 */
export function urlDecode(s: string): Result {
  let left = 0;
  const value = s.replace(/\+/g, ' ').replace(/(?:%[0-9a-fA-F]{2})+/g, (run) => {
    const bytes = Uint8Array.from({ length: run.length / 3 }, (_, k) => Number.parseInt(run.slice(k * 3 + 1, k * 3 + 3), 16));
    const { text, bad } = decodeBytes(bytes);
    left += bad;
    return text;
  });
  // a "%" that is not followed by two hex digits is not an escape at all
  left += (s.match(/%(?![0-9a-fA-F]{2})/g) ?? []).length;
  if (left === 0) return { ok: true, value };
  return {
    ok: true,
    value,
    warning: `${left} ${left === 1 ? 'place was' : 'places were'} not valid percent-encoding (a “%” without two hex digits, or bytes that are not UTF-8) and ${left === 1 ? 'was' : 'were'} left as typed.`,
  };
}

/** btoa() only handles Latin-1 — go through UTF-8 bytes so emoji and accents survive. */
export function base64Encode(s: string, urlSafe = false): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin);
  return urlSafe ? b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b64;
}

/**
 * Base64 → UTF-8 text. Takes what people actually paste: either alphabet (`+/` or the URL-safe `-_`), padding or none, line breaks and spaces
 * anywhere (MIME wraps at 76 columns), and a `data:…;base64,` prefix. Says what is wrong when it can't: a character that is not Base64, a
 * length no Base64 has (truncated), or bytes that are valid Base64 but not text (a picture, a zip).
 */
export function base64Decode(s: string): Result {
  const clean = s
    .replace(/^\s*data:[^,;]*(?:;[^,;]*)*;base64,/i, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const bad = /[^A-Za-z0-9+/=]/u.exec(clean);
  if (bad) return { ok: false, error: `Not Base64: “${bad[0]}” is not in the Base64 alphabet (A–Z, a–z, 0–9, + / or - _ , and = at the end)` };
  const body = clean.replace(/=+$/, '');
  if (body.includes('=')) return { ok: false, error: 'Not Base64: “=” padding can only come at the very end' };
  if (body.length % 4 === 1) return { ok: false, error: 'Not valid Base64: the length is impossible (one character too many or too few — it may be cut off)' };
  let bytes: Uint8Array;
  try {
    const bin = atob(body + '='.repeat((4 - (body.length % 4)) % 4));
    bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return { ok: false, error: 'Not valid Base64' };
  }
  try {
    return { ok: true, value: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return {
      ok: false,
      error: `Valid Base64, but the ${bytes.length.toLocaleString()} bytes it holds are not UTF-8 text (a picture, a file, or another encoding?)`,
    };
  }
}

/** Pretty-prints JSON with the numbers and strings exactly as written; says so when a key is repeated. */
export function formatJson(s: string, indent: number | '\t' = 2, sort = false): Result {
  const parsed = parseJson(s);
  if (!parsed.ok) return parsed;
  return { ok: true, value: printJson(parsed.node, { indent, sort }), warning: duplicateWarning(parsed.duplicates) };
}
export function minifyJson(s: string): Result {
  const parsed = parseJson(s);
  if (!parsed.ok) return parsed;
  return { ok: true, value: printJson(parsed.node, { indent: null }), warning: duplicateWarning(parsed.duplicates) };
}
