/**
 * A JSON reader and printer that keeps the text as written.
 *
 * `JSON.parse` followed by `JSON.stringify` quietly changes the data: a number is squeezed through a double (12345678901234567890 becomes
 * 12345678901234567000, `1.10` becomes `1.1`, `1E400` becomes `null`), and a repeated key keeps only its last value. A formatter that says
 * "Valid JSON ✓" after doing that is wrong about what it was given. This one reads the text into a small tree whose numbers and strings are
 * the original characters, prints that tree with new whitespace (or sorted keys), and reports repeated keys instead of dropping them.
 *
 * The grammar is strict JSON, like `JSON.parse` (no comments, no trailing commas, no leading zeros, no NaN). A leading byte-order mark is skipped.
 */

export type JsonNode = { t: 'num' | 'str' | 'lit'; raw: string } | { t: 'arr'; items: JsonNode[] } | { t: 'obj'; members: JsonMember[] };
export type JsonMember = { key: string; keyRaw: string; value: JsonNode };

export type JsonParse = { ok: true; node: JsonNode; duplicates: string[] } | { ok: false; error: string };

/** `JSON.parse` copes with thousands of levels; this stays well clear of the call stack while accepting anything a person would paste. */
export const MAX_JSON_DEPTH = 1000;

class JsonSyntaxError extends Error {}

const isDigit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';
const isHex = (c: string | undefined): boolean => c !== undefined && /^[0-9a-fA-F]$/.test(c);

export function parseJson(input: string): JsonParse {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const duplicates = new Set<string>();
  let i = 0;

  const where = (at: number): string => {
    let line = 1;
    let col = 1;
    for (let k = 0; k < at && k < text.length; k++) {
      if (text[k] === '\n') {
        line++;
        col = 1;
      } else col++;
    }
    return `line ${line}, column ${col}`;
  };
  const describe = (c: string | undefined): string => (c === undefined ? 'the end of the text' : `“${c === '\n' ? '⏎' : c}”`);
  const fail = (expected: string): never => {
    if (i >= text.length) throw new JsonSyntaxError(`Unexpected end of JSON — expected ${expected}`);
    throw new JsonSyntaxError(`Expected ${expected}, found ${describe(String.fromCodePoint(text.codePointAt(i) ?? 0))} at ${where(i)}`);
  };
  const skipWs = () => {
    while (i < text.length) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') i++;
      else break;
    }
  };

  /** The string literal at `i`, quotes and escapes exactly as written. */
  const readString = (): string => {
    const start = i;
    i++; // opening quote
    for (;;) {
      const c = text[i];
      if (c === undefined) throw new JsonSyntaxError(`A string is never closed (it starts at ${where(start)})`);
      if (c === '"') {
        i++;
        return text.slice(start, i);
      }
      if (c < ' ')
        throw new JsonSyntaxError(
          `A raw ${c === '\n' ? 'line break' : 'control character'} inside a string at ${where(i)} (write it as an escape such as \\n)`,
        );
      if (c === '\\') {
        const e = text[i + 1];
        if (e === 'u') {
          if (!(isHex(text[i + 2]) && isHex(text[i + 3]) && isHex(text[i + 4]) && isHex(text[i + 5])))
            throw new JsonSyntaxError(`A \\u escape needs four hex digits, at ${where(i)}`);
          i += 6;
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
        else
          throw new JsonSyntaxError(
            `Unknown escape “\\${e === undefined ? '' : String.fromCodePoint(text.codePointAt(i + 1) ?? 0)}” in a string at ${where(i)}`,
          );
      } else i++;
    }
  };

  const readNumber = (): string => {
    const start = i;
    if (text[i] === '-') i++;
    if (text[i] === '0') i++;
    else if (isDigit(text[i])) while (isDigit(text[i])) i++;
    else return fail('a digit');
    if (text[i] === '.') {
      i++;
      if (!isDigit(text[i])) return fail('a digit after the decimal point');
      while (isDigit(text[i])) i++;
    }
    if (text[i] === 'e' || text[i] === 'E') {
      i++;
      if (text[i] === '+' || text[i] === '-') i++;
      if (!isDigit(text[i])) return fail('a digit in the exponent');
      while (isDigit(text[i])) i++;
    }
    return text.slice(start, i);
  };

  const value = (depth: number): JsonNode => {
    if (depth > MAX_JSON_DEPTH) throw new JsonSyntaxError(`Nested more than ${MAX_JSON_DEPTH.toLocaleString()} levels deep`);
    skipWs();
    const c = text[i];
    if (c === '{') return object(depth);
    if (c === '[') return array(depth);
    if (c === '"') return { t: 'str', raw: readString() };
    if (c === '-' || isDigit(c)) return { t: 'num', raw: readNumber() };
    for (const word of ['true', 'false', 'null']) {
      if (text.startsWith(word, i)) {
        i += word.length;
        return { t: 'lit', raw: word };
      }
    }
    return fail('a value');
  };

  const array = (depth: number): JsonNode => {
    i++; // [
    const items: JsonNode[] = [];
    skipWs();
    if (text[i] === ']') {
      i++;
      return { t: 'arr', items };
    }
    for (;;) {
      items.push(value(depth + 1));
      skipWs();
      if (text[i] === ',') i++;
      else if (text[i] === ']') {
        i++;
        return { t: 'arr', items };
      } else return fail('“,” or “]”');
    }
  };

  const object = (depth: number): JsonNode => {
    i++; // {
    const members: JsonMember[] = [];
    const seen = new Set<string>();
    skipWs();
    if (text[i] === '}') {
      i++;
      return { t: 'obj', members };
    }
    for (;;) {
      skipWs();
      if (text[i] !== '"') return fail('a key in quotes');
      const keyRaw = readString();
      const key = JSON.parse(keyRaw) as string;
      if (seen.has(key)) duplicates.add(key);
      seen.add(key);
      skipWs();
      if (text[i] !== ':') return fail('“:” after the key');
      i++;
      members.push({ key, keyRaw, value: value(depth + 1) });
      skipWs();
      if (text[i] === ',') i++;
      else if (text[i] === '}') {
        i++;
        return { t: 'obj', members };
      } else return fail('“,” or “}”');
    }
  };

  try {
    const node = value(0);
    skipWs();
    if (i < text.length)
      throw new JsonSyntaxError(`Unexpected ${describe(String.fromCodePoint(text.codePointAt(i) ?? 0))} after the end of the JSON at ${where(i)}`);
    return { ok: true, node, duplicates: [...duplicates] };
  } catch (e) {
    return { ok: false, error: e instanceof JsonSyntaxError ? e.message : 'Invalid JSON' };
  }
}

export type PrintOptions = {
  /** Spaces per level, or a tab; `null` writes it all on one line. */
  indent: number | '\t' | null;
  sort?: boolean;
};

const byKey = (a: JsonMember, b: JsonMember): number => a.key.localeCompare(b.key);

export function printJson(root: JsonNode, { indent, sort = false }: PrintOptions): string {
  const unit = indent === null ? '' : indent === '\t' ? '\t' : ' '.repeat(indent);
  const colon = indent === null ? ':' : ': ';
  const write = (node: JsonNode, level: number): string => {
    if ('raw' in node) return node.raw;
    const inner = unit ? `\n${unit.repeat(level + 1)}` : '';
    const close = unit ? `\n${unit.repeat(level)}` : '';
    if (node.t === 'arr') return node.items.length === 0 ? '[]' : `[${inner}${node.items.map((x) => write(x, level + 1)).join(`,${inner}`)}${close}]`;
    const members = sort ? [...node.members].sort(byKey) : node.members;
    return members.length === 0 ? '{}' : `{${inner}${members.map((m) => `${m.keyRaw}${colon}${write(m.value, level + 1)}`).join(`,${inner}`)}${close}}`;
  };
  return write(root, 0);
}

/** One sentence about repeated keys, or `undefined` when there are none. */
export function duplicateWarning(keys: readonly string[]): string | undefined {
  if (keys.length === 0) return undefined;
  const shown = keys
    .slice(0, 3)
    .map((k) => `“${k.length > 30 ? `${k.slice(0, 30)}…` : k}”`)
    .join(', ');
  const more = keys.length > 3 ? ` and ${keys.length - 3} more` : '';
  return `${keys.length === 1 ? 'The key' : 'The keys'} ${shown}${more} appear${keys.length === 1 ? 's' : ''} more than once in the same object. Both are kept here, but most parsers keep only the last.`;
}
