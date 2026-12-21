import { describe, expect, it } from 'vitest';
import { contrastRatio, parseColor, suggestForeground, toHex, toHslString, toOklchString, toRgbString, wcag } from '@/features/tools/lib/color';
import { base64Decode, base64Encode, formatJson, minifyJson, urlDecode, urlEncode } from '@/features/tools/lib/encode';
import { entropyBits, generatePassword, randomInt, SETS, strengthLabel } from '@/features/tools/lib/password';
import { CASES, LINES, reverseText, textStats } from '@/features/tools/lib/text';
import { convert, formatUnit, parseNumber } from '@/features/tools/lib/units';

describe('units', () => {
  it('converts linear units through the base unit', () => {
    expect(convert(10, 'length', 'km', 'mi')).toBeCloseTo(6.21371, 4);
    expect(convert(1, 'mass', 'kg', 'lb')).toBeCloseTo(2.20462, 4);
    expect(convert(1, 'data', 'gb', 'mb')).toBe(1000);
    expect(convert(1, 'data', 'gib', 'mib')).toBe(1024);
    expect(convert(90, 'time', 'min', 'h')).toBe(1.5);
  });
  it('handles temperature, including the −40 crossover', () => {
    expect(convert(100, 'temperature', 'c', 'f')).toBeCloseTo(212);
    expect(convert(32, 'temperature', 'f', 'c')).toBeCloseTo(0);
    expect(convert(0, 'temperature', 'c', 'k')).toBeCloseTo(273.15);
    expect(convert(-40, 'temperature', 'c', 'f')).toBeCloseTo(-40);
  });
  it('round-trips and rejects unknown units', () => {
    expect(convert(convert(42.5, 'length', 'ft', 'm'), 'length', 'm', 'ft')).toBeCloseTo(42.5);
    expect(convert(1, 'length', 'nope', 'm')).toBeNaN();
    expect(convert(1, 'nope', 'm', 'm')).toBeNaN();
  });
  it('formats without float noise', () => {
    expect(formatUnit(0.1 + 0.2)).toBe('0.3');
    expect(formatUnit(Number.NaN)).toBe('—');
  });
});

describe('parseNumber (the unit converter’s value box)', () => {
  it('reads plain numbers, signs and exponents', () => {
    expect(parseNumber('10')).toBe(10);
    expect(parseNumber('  -2.5 ')).toBe(-2.5);
    expect(parseNumber('+7')).toBe(7);
    expect(parseNumber('−5')).toBe(-5); // a real minus sign
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('5.')).toBe(5); // mid-typing
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('1E-3')).toBe(0.001);
    expect(parseNumber('1.5e+3')).toBe(1500);
    expect(parseNumber('-2e2')).toBe(-200);
  });

  it('reads thousands separators in every convention', () => {
    expect(parseNumber('1,000')).toBe(1000);
    expect(parseNumber('12,345')).toBe(12345);
    expect(parseNumber('1,234,567')).toBe(1_234_567);
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('1,234,567.89')).toBe(1_234_567.89);
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('1.234.567,89')).toBe(1_234_567.89);
    expect(parseNumber('1.234.567')).toBe(1_234_567);
    expect(parseNumber('1 234 567')).toBe(1_234_567);
    expect(parseNumber('1\u00a0234,5')).toBe(1234.5); // a no-break space
    expect(parseNumber("1'234'567")).toBe(1_234_567);
  });

  it('reads a comma as the decimal mark when it cannot be a thousands mark', () => {
    expect(parseNumber('3,5')).toBe(3.5);
    expect(parseNumber('0,500')).toBe(0.5);
    expect(parseNumber('1,2345')).toBe(1.2345);
    expect(parseNumber('12,34')).toBe(12.34);
    expect(parseNumber('2,5e3')).toBe(2500);
    expect(parseNumber('-1,5')).toBe(-1.5);
    expect(parseNumber('1.234')).toBe(1.234); // a lone point is always a decimal point
  });

  it('is NaN for anything that is not a number — it no longer reads "12abc" as 12', () => {
    for (const bad of ['', ' ', '-', '.', ',', 'abc', '12abc', '1.2.3', '1,2,3', '1,23,456', '12,3456,789', '1 23', 'e3', '1e', '--1', '1-1', '1,234.567,8']) {
      expect(parseNumber(bad), JSON.stringify(bad)).toBeNaN();
    }
  });
});

describe('colour', () => {
  it('parses hex in every length (the old tool printed NaN:1 for short hex)', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('0a0a0a')).toEqual({ r: 10, g: 10, b: 10, a: 1 });
    expect(parseColor('#f008')).toEqual({ r: 255, g: 0, b: 0, a: 0.533 });
    expect(parseColor('#ff000080')?.a).toBeCloseTo(0.502, 2);
  });
  it('parses rgb()/hsl() in comma and space syntax', () => {
    expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('rgb(10 20 30 / 50%)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseColor('hsl(0 100% 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('hsl(120, 100%, 25%)')).toEqual({ r: 0, g: 128, b: 0, a: 1 });
  });
  it('rejects garbage', () => {
    for (const bad of ['', 'banana', '#12', '#12345', 'rgb(a,b,c)', 'hsl()']) expect(parseColor(bad)).toBeNull();
  });
  it('computes WCAG contrast', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, white)).toBeCloseTo(1, 5);
    // #767676 is the lightest grey that passes AA on white
    const grey = parseColor('#767676') ?? black;
    expect(contrastRatio(grey, white)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseColor('#777') ?? black, white)).toBeLessThan(4.6);
    expect(wcag(4.6)).toEqual({ aaNormal: true, aaaNormal: false, aaLarge: true, aaaLarge: true });
    expect(wcag(2.9).aaLarge).toBe(false);
  });
  it('formats colours', () => {
    const c = parseColor('#fb923c') ?? { r: 0, g: 0, b: 0, a: 1 };
    expect(toHex(c)).toBe('#fb923c');
    expect(toRgbString(c)).toBe('rgb(251 146 60)');
    expect(toHslString(c)).toMatch(/^hsl\(\d+ \d+% \d+%\)$/);
    expect(toOklchString({ r: 255, g: 255, b: 255, a: 1 })).toBe('oklch(1 0 0)');
    expect(toOklchString({ r: 0, g: 0, b: 0, a: 1 })).toBe('oklch(0 0 0)');
    expect(toHex({ r: 1, g: 2, b: 3, a: 0.5 })).toBe('#01020380');
  });
  it('suggests a foreground that actually passes', () => {
    const bg = parseColor('#0a0a0a') ?? { r: 0, g: 0, b: 0, a: 1 };
    const fg = parseColor('#2a2a2a') ?? bg;
    const fixed = suggestForeground(fg, bg, 4.5);
    expect(contrastRatio(fixed, bg)).toBeGreaterThanOrEqual(4.5);
    // already-passing colours are returned untouched
    const good = parseColor('#ffffff') ?? bg;
    expect(suggestForeground(good, bg)).toBe(good);
  });
});

describe('text tools', () => {
  it('converts between identifier cases', () => {
    expect(CASES.camel('hello world-foo_bar')).toBe('helloWorldFooBar');
    expect(CASES.pascal('hello world')).toBe('HelloWorld');
    expect(CASES.snake('Hello World FooBar')).toBe('hello_world_foo_bar');
    expect(CASES.kebab('someCamelCase')).toBe('some-camel-case');
    expect(CASES.constant('some camelCase')).toBe('SOME_CAMEL_CASE');
    expect(CASES.slug('  Crème Brûlée & Co.  ')).toBe('creme-brulee-co');
  });
  it('title/sentence case', () => {
    expect(CASES.title('the quick-brown fox')).toBe('The Quick-Brown Fox');
    expect(CASES.title('THE QUICK BROWN FOX')).toBe('The Quick Brown Fox');
    expect(CASES.sentence('hello there. how ARE you? fine!')).toBe('Hello there. How are you? Fine!');
  });
  it('title case does not capitalise after an apostrophe inside a word, or after a digit or accent mark', () => {
    expect(CASES.title("don't stop believing")).toBe("Don't Stop Believing");
    expect(CASES.title("it's the dog's bone, isn’t it")).toBe("It's The Dog's Bone, Isn’t It");
    expect(CASES.title("i'm o'brien's d'artagnan o'clock")).toBe("I'm O'Brien's D'Artagnan O'Clock");
    expect(CASES.title("rock 'n' roll, 'quoted' and “curly” words")).toBe("Rock 'N' Roll, 'Quoted' And “Curly” Words");
    expect(CASES.title('1st 2nd 3rd place')).toBe('1st 2nd 3rd Place');
    expect(CASES.title('cafe\u0301 s')).toBe('Cafe\u0301 S'); // "e" + combining acute: the next letter is a new word only after the space
    expect(CASES.title('e\u0301s')).toBe('E\u0301s'); // …and not straight after the accent
    expect(CASES.title('привет мир')).toBe('Привет Мир');
    expect(CASES.title('(draft) [beta] state-of-the-art')).toBe('(Draft) [Beta] State-Of-The-Art');
    expect(CASES.title('example.com is a/b')).toBe('Example.com Is A/B');
  });
  it('reverses by grapheme, not UTF-16 unit (the old version tore emoji apart)', () => {
    expect(reverseText('abc')).toBe('cba');
    expect(reverseText('a👨‍👩‍👧b')).toBe('b👨‍👩‍👧a');
    expect(reverseText('éx')).toBe('xé');
  });
  it('line tools', () => {
    expect(LINES.sort('b\na\nc10\nc2')).toBe('a\nb\nc2\nc10');
    expect(LINES.unique('a\nb\na')).toBe('a\nb');
    expect(LINES.dropEmpty('a\n\n  \nb')).toBe('a\nb');
    expect(LINES.reverse('1\n2\n3')).toBe('3\n2\n1');
  });
  it('counts', () => {
    const s = textStats('Hello world. This is pact!\nSecond line.');
    expect(s.words).toBe(7);
    expect(s.lines).toBe(2);
    expect(s.sentences).toBe(3);
    expect(textStats('').words).toBe(0);
    expect(textStats('👍👍').chars).toBe(2);
  });
});

describe('encoders', () => {
  it('base64 is unicode-safe (btoa alone throws on emoji)', () => {
    const text = 'héllo 👋 世界';
    const enc = base64Encode(text);
    expect(enc).toBe('aMOpbGxvIPCfkYsg5LiW55WM');
    expect(base64Decode(enc)).toEqual({ ok: true, value: text });
  });
  it('base64 url-safe + unpadded input', () => {
    const enc = base64Encode('???>>>', true);
    expect(enc).not.toMatch(/[+/=]/);
    expect(base64Decode(enc)).toEqual({ ok: true, value: '???>>>' });
  });
  it('base64 rejects garbage, and says why', () => {
    expect(base64Decode('%%%').ok).toBe(false);
    const alphabet = base64Decode('abc#def');
    expect(alphabet.ok).toBe(false);
    if (!alphabet.ok) expect(alphabet.error).toContain('“#”');
    const truncated = base64Decode('aGVsb');
    expect(truncated.ok).toBe(false);
    if (!truncated.ok) expect(truncated.error).toMatch(/length/);
    const padding = base64Decode('aG=VsbG8=');
    expect(padding.ok).toBe(false);
  });
  it('base64 decodes what people paste: wrapped lines, spaces, a data: prefix, either alphabet, any padding', () => {
    expect(base64Decode('aGVs\nbG8g\r\nd29ybGQ=')).toEqual({ ok: true, value: 'hello world' }); // MIME wraps lines
    expect(base64Decode('  aGVs bG8g d29y bGQ=  ')).toEqual({ ok: true, value: 'hello world' });
    expect(base64Decode('data:text/plain;base64,aGVsbG8=')).toEqual({ ok: true, value: 'hello' });
    expect(base64Decode('data:text/plain;charset=utf-8;base64,aGVsbG8')).toEqual({ ok: true, value: 'hello' });
    expect(base64Decode('aGVsbG8')).toEqual({ ok: true, value: 'hello' }); // no padding
    expect(base64Decode('aGVsbA')).toEqual({ ok: true, value: 'hell' });
    expect(base64Decode('aGVsbA==')).toEqual({ ok: true, value: 'hell' });
    expect(base64Decode('')).toEqual({ ok: true, value: '' });
    // UTF-8 in the URL-safe alphabet, unpadded
    const text = 'héllo ✓ 👋 >>>???';
    expect(base64Decode(base64Encode(text, true))).toEqual({ ok: true, value: text });
    expect(base64Decode(base64Encode(text))).toEqual({ ok: true, value: text });
  });
  it('base64 that is not text says so instead of pretending the input was bad', () => {
    const png = base64Decode('iVBORw0KGgo='); // the start of a PNG: valid Base64, not UTF-8
    expect(png.ok).toBe(false);
    if (!png.ok) expect(png.error).toMatch(/not UTF-8 text/);
  });
  it('url encode/decode', () => {
    expect(urlEncode('a b&c=d/é')).toEqual({ ok: true, value: 'a%20b%26c%3Dd%2F%C3%A9' });
    expect(urlEncode('https://x.dev/a b?q=é', true)).toEqual({ ok: true, value: 'https://x.dev/a%20b?q=%C3%A9' });
    expect(urlDecode('a%20b+c')).toEqual({ ok: true, value: 'a b c' });
    expect(urlDecode('%C3%A9%E2%9C%93')).toEqual({ ok: true, value: 'é✓' });
    expect(urlDecode('')).toEqual({ ok: true, value: '' });
  });
  it('url decode does not throw or stop at a malformed % — it decodes the rest and says what it left alone', () => {
    expect(urlDecode('50% off')).toMatchObject({ ok: true, value: '50% off', warning: expect.stringContaining('1 place') });
    expect(urlDecode('100%')).toMatchObject({ ok: true, value: '100%' });
    expect(urlDecode('a%zzb%20c')).toMatchObject({ ok: true, value: 'a%zzb c' });
    expect(urlDecode('%E0%A4%A')).toMatchObject({ ok: true, warning: expect.any(String) });
    // bytes that are not UTF-8 stay as typed; the valid ones around them are decoded
    expect(urlDecode('%E4%F6 ok %C3%A9')).toMatchObject({ ok: true, value: '%E4%F6 ok é' });
    expect(urlDecode('x%C3')).toMatchObject({ ok: true, value: 'x%C3' }); // a cut-off sequence
    expect(urlDecode('%80%C3%A9')).toMatchObject({ ok: true, value: '%80é' }); // a stray continuation byte
    expect(urlDecode('%C0%AF')).toMatchObject({ ok: true, value: '%C0%AF' }); // an overlong "/"
    expect(urlDecode('%ED%A0%80')).toMatchObject({ ok: true, value: '%ED%A0%80' }); // a UTF-16 surrogate
    expect((urlDecode('a%20b') as { warning?: string }).warning).toBeUndefined();
  });
  it('json format / minify / sort / errors', () => {
    expect(formatJson('{"b":1,"a":[1,2]}', 2)).toEqual({ ok: true, value: '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}' });
    expect(formatJson('{"b":1,"a":2}', 2, true)).toEqual({ ok: true, value: '{\n  "a": 2,\n  "b": 1\n}' });
    expect(minifyJson('{ "a" : [ 1 , 2 ] }')).toEqual({ ok: true, value: '{"a":[1,2]}' });
    const bad = formatJson('{"a":');
    expect(bad.ok).toBe(false);
  });
  it('json output is the same as JSON.stringify for ordinary data (indent, empties, nesting, tabs)', () => {
    const data = { a: [1, 2.5, -3, true, null, 'x'], b: { c: {}, d: [], e: [[1], [{}]] }, f: 'é "q" \\ \n', g: 1e21 };
    const text = JSON.stringify(data);
    for (const indent of [2, 4] as const) expect(formatJson(text, indent)).toEqual({ ok: true, value: JSON.stringify(data, null, indent) });
    expect(formatJson(text, '\t')).toEqual({ ok: true, value: JSON.stringify(data, null, '\t') });
    expect(minifyJson(JSON.stringify(data, null, 3))).toEqual({ ok: true, value: text });
    expect(formatJson('[]')).toEqual({ ok: true, value: '[]' });
    expect(formatJson('{}')).toEqual({ ok: true, value: '{}' });
    expect(formatJson(' "just a string" ')).toEqual({ ok: true, value: '"just a string"' });
    expect(formatJson('0')).toEqual({ ok: true, value: '0' });
  });
  it('json keeps numbers and strings exactly as written (no precision loss, no Infinity, no null)', () => {
    const src =
      '{"id":12345678901234567890,"price":1.10,"tiny":1.0E-7,"huge":1E400,"neg0":-0,"exp":2e+3,"u":"\\u00e9\\/x","pi":3.141592653589793238462643383279}';
    expect(minifyJson(src)).toEqual({ ok: true, value: src });
    const pretty = formatJson(src, 2);
    expect(pretty.ok && pretty.value).toContain('"id": 12345678901234567890');
    expect(pretty.ok && pretty.value).toContain('"price": 1.10');
    expect(pretty.ok && pretty.value).toContain('"huge": 1E400');
    expect(pretty.ok && pretty.value).toContain('"u": "\\u00e9\\/x"');
    expect(pretty.ok && pretty.value).toContain('3.141592653589793238462643383279');
    expect(pretty.ok && pretty.warning).toBeUndefined();
    // …and the result is still the same JSON
    expect(pretty.ok && JSON.parse(pretty.value)).toEqual(JSON.parse(src));
  });
  it('json warns about a repeated key instead of dropping it — and still prints both', () => {
    const r = formatJson('{"a":1,"b":{"x":1,"x":2},"a":3}', 2);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toContain('"a": 1');
      expect(r.value).toContain('"a": 3');
      expect(r.value.match(/"x"/g)).toHaveLength(2);
      expect(r.warning).toContain('“a”');
      expect(r.warning).toContain('“x”');
      expect(r.warning).toMatch(/more than once/);
    }
    const m = minifyJson('{"k":1,"k":2}');
    expect(m).toMatchObject({ ok: true, value: '{"k":1,"k":2}' });
    expect(m.ok && m.warning).toContain('“k”');
    // the same name in two different objects is not a repeat
    expect((formatJson('[{"a":1},{"a":2}]') as { warning?: string }).warning).toBeUndefined();
    // a key spelled two ways in the source is still one key
    expect((formatJson('{"a":1,"\\u0061":2}') as { warning?: string }).warning).toContain('“a”');
  });
  it('json sorts keys without losing duplicates or number text', () => {
    const r = formatJson('{"b":1.0,"a":{"z":1,"y":2},"b":2}', 2, true);
    expect(r.ok && r.value).toBe('{\n  "a": {\n    "y": 2,\n    "z": 1\n  },\n  "b": 1.0,\n  "b": 2\n}');
  });
  it('json is strict like JSON.parse, and says where it went wrong', () => {
    const bad = [
      '',
      '   ',
      '{',
      '{"a":}',
      '{"a":1,}',
      '[1,]',
      "{'a':1}",
      '{a:1}',
      '[01]',
      '[1.]',
      '[.5]',
      '[+1]',
      '[1e]',
      '[NaN]',
      '[Infinity]',
      '{"a":1}}',
      '{"a":1} x',
      '"unterminated',
      '"bad \\x escape"',
      '"bad \\u12 escape"',
      '"raw\nbreak"',
      '[1 2]',
      '{"a" 1}',
      '// c\n{}',
      'undefined',
      'tru',
    ];
    for (const text of bad) {
      expect(formatJson(text).ok, JSON.stringify(text)).toBe(false);
      expect(() => JSON.parse(text), JSON.stringify(text)).toThrow(); // …so we agree with the platform parser about what is invalid
    }
    const r = formatJson('{\n  "a": 1,\n  "b": x\n}');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('line 3, column 8');
    for (const text of ['{"a":[1,2,{"b":null}],"c":"\\ud83d\\ude00"}', '[true,false,null,-0.5e-3]', '\ufeff{"bom":1}', '\t\r\n[ ]\n']) {
      expect(formatJson(text).ok, JSON.stringify(text)).toBe(true);
    }
  });
  it('json copes with very deep nesting instead of overflowing the stack', () => {
    const deep = `${'['.repeat(5000)}${']'.repeat(5000)}`;
    const r = formatJson(deep);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/levels deep/);
    const ok = `${'['.repeat(900)}${']'.repeat(900)}`;
    expect(formatJson(ok).ok).toBe(true);
  });
});

describe('password generation', () => {
  const opts = { length: 24, sets: { lower: true, upper: true, digits: true, symbols: true }, excludeAmbiguous: false };

  it('produces the requested length and at least one char from every selected set', () => {
    for (let i = 0; i < 50; i++) {
      const p = generatePassword(opts);
      expect(p).toHaveLength(24);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/\d/);
      expect(p).toMatch(/[^A-Za-z0-9]/);
    }
  });
  it('honours restricted sets and the ambiguity filter', () => {
    for (let i = 0; i < 50; i++) {
      expect(generatePassword({ ...opts, sets: { lower: false, upper: false, digits: true, symbols: false } })).toMatch(/^\d+$/);
      expect(generatePassword({ ...opts, excludeAmbiguous: true })).not.toMatch(/[Il1O0o|]/);
    }
  });
  it('returns empty when nothing is selected', () => {
    expect(generatePassword({ ...opts, sets: { lower: false, upper: false, digits: false, symbols: false } })).toBe('');
  });
  it('randomInt is in range and unbiased enough (rejection sampling)', () => {
    const N = 70_000;
    const dist = new Array(7).fill(0) as number[];
    for (let i = 0; i < N; i++) {
      const v = randomInt(7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
      dist[v] = (dist[v] ?? 0) + 1;
    }
    for (const c of dist) expect(Math.abs(c / N - 1 / 7)).toBeLessThan(0.01);
    expect(() => randomInt(0)).toThrow();
  });
  it('estimates entropy sensibly', () => {
    expect(entropyBits({ ...opts, length: 20 })).toBeGreaterThan(110);
    expect(entropyBits({ length: 8, sets: { lower: true, upper: false, digits: false, symbols: false }, excludeAmbiguous: false })).toBeCloseTo(37.6, 0);
    expect(strengthLabel(30).label).toBe('Weak');
    expect(strengthLabel(100).label).toBe('Excellent');
    expect(SETS.digits).toHaveLength(10);
  });
});
