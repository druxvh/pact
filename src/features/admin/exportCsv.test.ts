import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import { EXPORTS, tableFor } from './exportCsv';
import { createMemoryAdminApi } from './memoryApi';

const overview = () => createMemoryAdminApi({ mode: 'demo', today: '2026-11-19' }).overview(30);

describe('the CSV exports', () => {
  it('has one table per kind, each with a header that matches its rows', async () => {
    const o = await overview();
    for (const kind of ['daily', 'features', 'values', 'retention', 'errors'] as const) {
      const t = tableFor(kind, o);
      expect(t.rows.length, kind).toBeGreaterThan(0);
      for (const row of t.rows) expect(row, kind).toHaveLength(t.header.length);
    }
    expect(EXPORTS.map((e) => e.kind)).toEqual(['daily', 'features', 'values', 'retention', 'errors', 'everything']);
  });

  it('daily totals: one line per day in the range', async () => {
    const o = await overview();
    const t = tableFor('daily', o);
    expect(t.rows).toHaveLength(30);
    expect(t.rows[0]?.[0]).toBe(o.range.from);
    expect(t.rows.at(-1)?.[0]).toBe(o.range.to);
  });

  it('writes a spreadsheet-safe file (a made-up value that starts like a formula is plain text)', async () => {
    const o = await overview();
    o.breakdown.push({ name: 'tool_used', key: '=HYPERLINK("http://evil")', events: 1, users: 1, installs: 1, days: [] });
    const csv = toCsv(tableFor('values', o).header, tableFor('values', o).rows);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(csv).toContain("'=HYPERLINK");
  });
});
