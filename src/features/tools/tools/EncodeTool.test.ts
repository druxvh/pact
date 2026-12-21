import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { EncodeTool } from '@/features/tools/tools/EncodeTool';
import { click, type Mounted, mount, type as typeInto } from '@/test/render';

let view: Mounted | null = null;
afterEach(async () => {
  await view?.unmount();
  view = null;
});

async function open() {
  view = await mount(createElement(TooltipProvider, null, createElement(EncodeTool)));
  const root = view.container;
  const choose = (name: string) => click([...root.querySelectorAll('[role=radio], button')].find((b) => b.textContent?.trim() === name) as Element);
  const field = () => root.querySelector('textarea[aria-label="Input"]') as HTMLTextAreaElement;
  return { root, choose, field };
}

describe('Encode tool', () => {
  it('JSON: says "Valid JSON ✓" for clean input, and keeps numbers as written', async () => {
    const { root, choose, field } = await open();
    await choose('JSON');
    await typeInto(field(), '{"id":12345678901234567890,"p":1.10}');
    const text = root.textContent ?? '';
    expect(text).toContain('Valid JSON ✓');
    expect(text).toContain('12345678901234567890');
    expect(text).toContain('1.10');
    expect(root.querySelector('[role=status]')).toBeNull();
  });

  it('JSON: a repeated key is a warning next to the result, and the label no longer claims a plain "Valid JSON ✓"', async () => {
    const { root, choose, field } = await open();
    await choose('JSON');
    await typeInto(field(), '{"a":1,"a":2}');
    const text = root.textContent ?? '';
    expect(text).not.toContain('Valid JSON ✓');
    expect(text).toContain('Valid JSON — check the note');
    const note = root.querySelector('[role=status]');
    expect(note?.textContent).toMatch(/“a”.*more than once/);
    expect(text).toMatch(/"a": 1[\s\S]*"a": 2/); // both are still there
  });

  it('JSON: an error is an error, with a position', async () => {
    const { root, choose, field } = await open();
    await choose('JSON');
    await typeInto(field(), '{"a":}');
    expect(root.textContent).toMatch(/line 1, column 6/);
    expect(root.textContent).not.toContain('Valid JSON');
  });

  it('URL decode: a stray % is shown with a note instead of the whole input being rejected', async () => {
    const { root, choose, field } = await open();
    await choose('Decode');
    await typeInto(field(), '50% off%20today');
    expect(root.textContent).toContain('50% off today');
    expect(root.querySelector('[role=status]')?.textContent).toMatch(/was left as typed/);
  });
});
