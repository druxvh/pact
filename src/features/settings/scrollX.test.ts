import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('ScrollX may be as wide as its row plus the 0.5rem its negative margins give back (max-w-full clipped the control by 4px)', () => {
  const src = readFileSync(resolve(__dirname, 'ui.tsx'), 'utf8');
  const line = src.split('\n').find((l) => l.includes('no-scrollbar -m-1')) ?? '';
  expect(line).toContain('max-w-[calc(100%+0.5rem)]');
  expect(line).not.toContain('max-w-full');
});
