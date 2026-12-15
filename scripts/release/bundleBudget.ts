/**
 * The size of what a page must download before it can run: its scripts and, through their static `import`s, every chunk they pull in
 * (a lazy `import()` is not counted: that is what lazy means), plus its stylesheets. Pure — the caller hands in a way to read files — so the
 * rules are a unit test; `scripts/bundle-budget.ts` does the I/O and `bun run bundle:budget` runs it against `.output/chrome-mv3`.
 */

export type EagerSize = {
  /** Files in the eager graph: the page's scripts and every chunk they import statically. */
  chunks: number;
  /** Their bytes on disk (minified, not compressed — what the browser has to parse). */
  bytes: number;
  /** The page's own entry script (the biggest single thing the page itself owns). */
  entryBytes: number;
  cssBytes: number;
};

export type ReadFile = (path: string) => string | null;

const STATIC_IMPORT = /(?:import|export)\s*(?:[^'"()]*?from\s*)?["'](\.{1,2}\/[^"']+\.js)["']/g;
const dirname = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));

/** `a/b/../c.js` → `a/c.js` (no leading slash, forward slashes only). */
export function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

const attr = (html: string, tag: RegExp): string[] => [...html.matchAll(tag)].map((m) => normalize(m[1] as string));

/** Measure one built HTML page (`newtab.html`, `capture.html`…) whose files are read through `read` (paths relative to the build folder). */
export function eagerSize(html: string, read: ReadFile): EagerSize {
  const scripts = attr(html, /<script[^>]*\ssrc="\/?([^"]+\.js)"/g);
  const preloads = attr(html, /<link[^>]*rel="modulepreload"[^>]*\shref="\/?([^"]+\.js)"/g);
  const styles = attr(html, /<link[^>]*rel="stylesheet"[^>]*\shref="\/?([^"]+\.css)"/g);
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    const src = read(file);
    if (src === null) return;
    seen.add(file);
    for (const m of src.matchAll(STATIC_IMPORT)) walk(normalize(`${dirname(file)}/${m[1]}`));
  };
  for (const f of [...scripts, ...preloads]) walk(f);
  let bytes = 0;
  for (const f of seen) bytes += Buffer.byteLength(read(f) ?? '');
  const entry = scripts.find((f) => f.startsWith('chunks/')) ?? scripts[0];
  const cssBytes = styles.reduce((a, f) => a + Buffer.byteLength(read(f) ?? ''), 0);
  return { chunks: seen.size, bytes, entryBytes: entry ? Buffer.byteLength(read(entry) ?? '') : 0, cssBytes };
}

export type Budget = Partial<Record<keyof EagerSize, number>>;

export type Finding = { page: string; metric: keyof EagerSize; actual: number; limit: number };

/** Every metric that is over its limit (a metric with no limit is not checked). */
export function overBudget(page: string, size: EagerSize, budget: Budget): Finding[] {
  const out: Finding[] = [];
  for (const metric of Object.keys(budget) as Array<keyof EagerSize>) {
    const limit = budget[metric];
    if (limit !== undefined && size[metric] > limit) out.push({ page, metric, actual: size[metric], limit });
  }
  return out;
}

/** A budget with `headroom` (0.1 = 10 %) above what was measured, rounded up to a tidy number. */
export function budgetFrom(size: EagerSize, headroom = 0.1): Required<Budget> {
  const up = (n: number, step: number) => Math.ceil((n * (1 + headroom)) / step) * step;
  return { chunks: up(size.chunks, 1), bytes: up(size.bytes, 1000), entryBytes: up(size.entryBytes, 1000), cssBytes: up(size.cssBytes, 1000) };
}
