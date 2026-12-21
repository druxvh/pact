import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { ConvertTool } from '@/features/tools/tools/ConvertTool';
import { type Mounted, mount, type as typeInto } from '@/test/render';

let view: Mounted | null = null;
beforeEach(() => {
  if (!('ResizeObserver' in globalThis))
    (globalThis as Record<string, unknown>).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
});
afterEach(async () => {
  await view?.unmount();
  view = null;
});

/** Type `value` into the converter (length, km → mi by default) and return what it shows and whether it calls the input invalid. */
async function convertKm(value: string) {
  view ??= await mount(createElement(TooltipProvider, null, createElement(ConvertTool)));
  const field = view.container.querySelector('input[aria-label="Value to convert"]') as HTMLInputElement;
  await typeInto(field, value);
  return { text: view.container.textContent ?? '', invalid: field.getAttribute('aria-invalid') === 'true' };
}

describe('the unit converter reads numbers the way people write them', () => {
  it('thousands separators and decimal commas', async () => {
    expect((await convertKm('1,000')).text).toContain('621.371'); // 1,000 km = 621.371 mi — not 1 km
    expect((await convertKm('1.000,5')).text).toContain('1,000.5 km equals');
    expect((await convertKm('1 000')).text).toContain('621.371');
    expect((await convertKm('3,5')).text).toContain('3.5 km equals'); // a decimal comma: 3.5 km
    expect((await convertKm('1,234.5')).text).toContain('1,234.5 km equals');
  });

  it('exponent forms', async () => {
    expect((await convertKm('1e3')).text).toContain('621.371');
    expect((await convertKm('2,5e3')).text).toContain('2,500 km equals');
    expect((await convertKm('1E-3')).text).toContain('0.001 km equals');
  });

  it('does not read half a number: "12abc" is invalid, not 12', async () => {
    const r = await convertKm('12abc');
    expect(r.invalid).toBe(true);
    expect(r.text).not.toContain('7.45');
    expect((await convertKm('1.2.3')).invalid).toBe(true);
    expect((await convertKm('10')).invalid).toBe(false);
  });
});
