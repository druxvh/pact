import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { budgetFrom, eagerSize, normalize, overBudget } from './bundleBudget';

const files: Record<string, string> = {
  'chunks/entry.js': 'import"./a.js";import{x}from"./b.js";const lazy=()=>import("./lazy.js");',
  'chunks/a.js': 'export const a=1;',
  'chunks/b.js': 'import"../shared/c.js";export const x=2;',
  'shared/c.js': 'export const c=3;',
  'chunks/lazy.js': `export const l="${'x'.repeat(5000)}";`,
  'assets/app.css': 'body{margin:0}',
};
const read = (p: string) => files[p] ?? null;
const html = `<script type="module" src="/chunks/entry.js"></script><link rel="modulepreload" href="/chunks/a.js"><link rel="stylesheet" href="/assets/app.css">`;

describe('eagerSize', () => {
  it('follows static imports (also through ../), counts each file once and ignores lazy import()', () => {
    const s = eagerSize(html, read);
    expect(s.chunks).toBe(4); // entry, a, b, shared/c — not lazy
    expect(s.bytes).toBe(['chunks/entry.js', 'chunks/a.js', 'chunks/b.js', 'shared/c.js'].reduce((n, f) => n + (files[f] as string).length, 0));
    expect(s.entryBytes).toBe((files['chunks/entry.js'] as string).length);
    expect(s.cssBytes).toBe(14);
  });

  it('skips a file that is not in the build instead of throwing', () => {
    expect(eagerSize('<script src="/chunks/missing.js"></script>', read)).toEqual({ chunks: 0, bytes: 0, entryBytes: 0, cssBytes: 0 });
  });
});

describe('overBudget / budgetFrom', () => {
  const size = { chunks: 69, bytes: 1_528_441, entryBytes: 78_103, cssBytes: 307_454 };
  it('passes a build that is within its budget and flags each metric that is over', () => {
    expect(overBudget('newtab.html', size, budgetFrom(size))).toEqual([]);
    const grown = { ...size, bytes: size.bytes * 1.2, chunks: size.chunks + 1 };
    expect(
      overBudget('newtab.html', grown, { bytes: budgetFrom(size).bytes, chunks: size.chunks })
        .map((f) => f.metric)
        .sort(),
    ).toEqual(['bytes', 'chunks']);
  });
  it('gives about 10 % headroom, rounded up', () => {
    const b = budgetFrom(size);
    expect(b.bytes).toBe(1_682_000);
    expect(b.chunks).toBe(76);
    expect(b.bytes / size.bytes).toBeLessThan(1.11);
  });
  it('does not check a metric that has no limit', () => {
    expect(overBudget('p', size, {})).toEqual([]);
  });
});

describe('normalize', () => {
  it('resolves . and ..', () => {
    expect(normalize('chunks/../shared/./c.js')).toBe('shared/c.js');
  });
});

describe('scripts/bundle-budget.json', () => {
  // The budget once held `{}` for every page, so `bun run bundle:budget` passed whatever was built. Every page needs real limits.
  it('gives every page a limit for chunks, bytes, entry bytes and css bytes', () => {
    const file = JSON.parse(readFileSync(join(process.cwd(), 'scripts/bundle-budget.json'), 'utf8')) as { pages: Record<string, Record<string, unknown>> };
    expect(Object.keys(file.pages).sort()).toEqual(['capture.html', 'newtab.html', 'party-host.html', 'privacy.html']);
    for (const [page, b] of Object.entries(file.pages)) {
      for (const key of ['chunks', 'bytes', 'entryBytes', 'cssBytes']) expect(typeof b[key], `${page}.${key}`).toBe('number');
      expect(b.bytes as number, `${page}.bytes`).toBeGreaterThan(0);
    }
  });
});
