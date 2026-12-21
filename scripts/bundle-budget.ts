/**
 * Bundle budget: `bun run bundle:budget` (after `bun run build`).
 *
 * Measures what each page of the built extension has to download before it runs (see scripts/release/bundleBudget.ts) and fails (exit 1)
 * when a page is over the limits in scripts/bundle-budget.json. The limits are the measured sizes plus ~10 %, so ordinary work passes and
 * an accidental import that drags a library into the first paint does not. When a bigger number is intended, raise it in the JSON in the
 * same change and say why in the message. `--print` shows the sizes and a fresh budget (measured + 10 %) without checking anything.
 *
 *   --dir=.output/chrome-mv3   which build to read (default: .output/chrome-mv3)
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Budget, budgetFrom, type EagerSize, eagerSize, type Finding, overBudget } from './release/bundleBudget';

const ROOT = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const dirArg = args.find((a) => a.startsWith('--dir='))?.slice(6);
const dir = resolve(ROOT, dirArg ?? '.output/chrome-mv3');
const print = args.includes('--print');

const budgets = JSON.parse(readFileSync(join(ROOT, 'scripts/bundle-budget.json'), 'utf8')) as { pages: Record<string, Budget> };

if (!existsSync(join(dir, 'manifest.json'))) {
  console.error(`No build in ${dir} — run \`bun run build\` first.`);
  process.exit(1);
}

const read = (p: string): string | null => {
  const file = join(dir, p);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
};
const kb = (n: number) => `${(n / 1000).toFixed(1)} kB`;

const findings: Finding[] = [];
const fresh: Record<string, Required<Budget>> = {};
for (const [page, budget] of Object.entries(budgets.pages)) {
  const html = read(page);
  if (html === null) {
    console.error(`${page}: not in the build`);
    findings.push({ page, metric: 'chunks', actual: 0, limit: -1 });
    continue;
  }
  const size: EagerSize = eagerSize(html, read);
  fresh[page] = budgetFrom(size);
  const over = overBudget(page, size, budget);
  findings.push(...over);
  console.log(
    `${over.length ? 'FAIL' : 'ok  '} ${page.padEnd(16)} ${String(size.chunks).padStart(3)} files  ${kb(size.bytes).padStart(10)} js  entry ${kb(size.entryBytes).padStart(8)}  css ${kb(size.cssBytes).padStart(8)}`,
  );
  for (const f of over) console.log(`       ${f.metric}: ${f.actual} > ${f.limit}`);
}
if (print) console.log(`\n${JSON.stringify({ pages: fresh }, null, 2)}`);
if (!print && findings.length > 0) {
  console.error(
    `\nOver budget. Find what was added to the first load (\`bunx wxt build --analyze\`), make it a lazy import — or raise scripts/bundle-budget.json on purpose.`,
  );
  process.exit(1);
}
