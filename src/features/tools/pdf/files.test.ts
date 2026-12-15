import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/tools/pdf/pdfRunner', () => ({ pdfRunner: { run: vi.fn(async () => ({ files: [], info: { pages: 3 } })) } }));

import { MAX_FILE_BYTES, MAX_TOTAL_BYTES, readPdfs } from '@/features/tools/pdf/files';

const pdf = (name: string, size: number) => {
  const f = new File([new Uint8Array(8)], name, { type: 'application/pdf' });
  Object.defineProperty(f, 'size', { value: size }); // a "big" file without allocating it
  return f;
};

describe('readPdfs size limits', () => {
  it('takes ordinary files', async () => {
    const { ok, problems } = await readPdfs([pdf('a.pdf', 1000)]);
    expect(ok).toHaveLength(1);
    expect(problems).toEqual([]);
  });

  it('refuses one file over the per-file limit', async () => {
    const { ok, problems } = await readPdfs([pdf('big.pdf', MAX_FILE_BYTES + 1)]);
    expect(ok).toEqual([]);
    expect(problems[0]).toMatch(/big\.pdf.*limit/);
  });

  it('refuses a file that would take the tool past the total, counting what is already open', async () => {
    const { ok, problems } = await readPdfs([pdf('late.pdf', 60 * 1024 * 1024)], MAX_TOTAL_BYTES - 10 * 1024 * 1024);
    expect(ok).toEqual([]);
    expect(problems[0]).toMatch(/late\.pdf.*past/);
  });

  it('counts files from the same drop against each other', async () => {
    const each = 140 * 1024 * 1024; // 140 + 140 fits in 400, a third does not
    const { ok, problems } = await readPdfs([pdf('1.pdf', each), pdf('2.pdf', each), pdf('3.pdf', each)]);
    expect(ok.map((f) => f.name)).toEqual(['1.pdf', '2.pdf']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^3\.pdf/);
  });
});
