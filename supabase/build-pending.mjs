// Refreshes supabase/pending-setup.sql — the file pasted into the Supabase SQL editor — from the migrations it holds.
// Each part of that file is one migration, word for word, under a marker line `-- N / M — <migration file name>`. Edit a migration, run
// `bun supabase/build-pending.mjs`, and the part is replaced; `bun run test:db` (hardening.mjs) fails while any part differs.
// To add a migration: add a line describing it to the file's header (hardening.mjs checks that every part is described there), then run this —
// any migration newer than BASELINE that has no part yet is appended as the next part, in file-name order.
import fs from 'node:fs';

const FILE = new URL('./pending-setup.sql', import.meta.url).pathname;
const MIGRATIONS = new URL('./migrations/', import.meta.url).pathname;
const BASELINE = '20261118000200'; // the last migration the hosted project had before the pending ones (hardening.mjs uses the same)
const BAR = `-- ${'═'.repeat(97)}\n`;
const MARKER = /-- ═+\n-- (\d+) \/ (\d+) — (\S+\.sql)\n-- ═+\n\n/g;

/** The parts of a pending-setup file: the header, then `{ n, total, file, body }` in order. */
export function parts(text) {
  const marks = [...text.matchAll(MARKER)];
  return {
    header: text.slice(0, marks[0]?.index ?? text.length),
    parts: marks.map((m, i) => ({
      n: Number(m[1]),
      total: Number(m[2]),
      file: m[3],
      body: text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length),
      marker: m[0],
    })),
  };
}

if (import.meta.main) {
  const { header, parts: existing } = parts(fs.readFileSync(FILE, 'utf8'));
  const known = new Set(existing.map((p) => p.file));
  const fresh = fs
    .readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql') && f.slice(0, 14) > BASELINE && !known.has(f))
    .sort();
  const ps = [...existing, ...fresh.map((file) => ({ file }))];
  let out = header;
  ps.forEach((p, i) => {
    const sql = fs.readFileSync(MIGRATIONS + p.file, 'utf8').trimEnd();
    out += `${BAR}-- ${i + 1} / ${ps.length} — ${p.file}\n${BAR}\n${sql}\n${i + 1 < ps.length ? '\n' : ''}`;
  });
  fs.writeFileSync(FILE, out);
  console.log(`pending-setup.sql: ${ps.length} parts refreshed${fresh.length ? ` (new: ${fresh.join(', ')})` : ''}`);
}
