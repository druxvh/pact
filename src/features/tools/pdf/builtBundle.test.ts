// A guard on the BUILT extension (`bun run build` → .output/chrome-mv3), skipped when nothing has been built. The default extension-page CSP is
// `script-src 'self'`: no eval, no `new Function`. A bundle that contains one passes every unit test and still fails in a real Chrome (or is
// flagged by store scanners) — which is how "works in the dev server, breaks in the built extension" happens. Also checks that the PDF worker
// pdf.js starts and the one pact's own worker are real same-origin files.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), '.output', 'chrome-mv3');
const built = existsSync(join(DIR, 'manifest.json'));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const FORBIDDEN: Array<[string, RegExp]> = [
  ['Function("return this")', /Function\((["'`])return this\1\)/],
  ['new Function(', /new Function\(/],
  ['eval(', /(?<![\w$.])eval\(/],
  ['setTimeout with a string', /setTimeout\((["'`])[^"'`]+\1/],
];

describe.skipIf(!built)('built extension bundle (.output/chrome-mv3)', () => {
  const files = built ? walk(DIR).filter((f) => /\.(m?js)$/.test(f)) : [];

  it('contains nothing that Chrome’s extension CSP would block', () => {
    const hits: string[] = [];
    for (const f of files) {
      const code = readFileSync(f, 'utf8');
      for (const [name, re] of FORBIDDEN) if (re.test(code)) hits.push(`${f.slice(DIR.length + 1)}: ${name}`);
    }
    expect(hits).toEqual([]);
  });

  it('ships pdf.js’s worker and pact’s PDF worker as separate files', () => {
    const names = files.map((f) => f.slice(DIR.length + 1));
    expect(names.some((n) => /^assets\/pdf\.worker\.min-.*\.mjs$/.test(n))).toBe(true);
    expect(names.some((n) => /^assets\/pdf\.worker-.*\.js$/.test(n))).toBe(true);
  });

  it('declares no CSP override (the safe default applies) and no remote script', () => {
    const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest.content_security_policy).toBeUndefined();
    for (const f of readdirSync(DIR).filter((n) => n.endsWith('.html'))) {
      expect(readFileSync(join(DIR, f), 'utf8')).not.toMatch(/<script[^>]+src=["']https?:/i);
    }
  });
});
