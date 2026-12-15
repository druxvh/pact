import { Palette } from 'lucide-react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResultRow } from '@/components/omnibox/ResultRow';
import type { OmniResult } from '@/lib/omnibox/types';
import { mount } from '@/test/render';

const result = (over: Partial<OmniResult> = {}): OmniResult => ({
  id: 'style:dusk',
  group: 'appearance',
  title: 'Use Dusk style',
  subtitle: 'Plum and rose after sunset',
  icon: Palette,
  score: 1,
  primary: { id: 'run', label: 'Use Dusk', run: () => {} },
  ...over,
});

let unmount: (() => Promise<void>) | null = null;
const show = async (r: OmniResult, selected = false) => {
  const m = await mount(
    createElement(ResultRow, { result: r, id: 'opt-1', selected, layoutId: 'hl', onHover: vi.fn(), onActivate: vi.fn(), primaryLabel: r.primary.label }),
  );
  unmount = m.unmount;
  return m.container.querySelector('[role=option]') as HTMLElement;
};

afterEach(async () => {
  await unmount?.();
  unmount = null;
});

describe('the "Current" mark on a row', () => {
  it('says which option is on right now, in the option’s own text (so a screen reader reads it too)', async () => {
    const row = await show(result({ current: true }));
    expect(row.textContent).toContain('Current');
    expect(row.textContent).toContain('Use Dusk style');
    // the checkmark beside it is decoration
    expect(row.querySelector('svg[aria-hidden="true"].size-3')).not.toBeNull();
  });

  it('is absent for every other row', async () => {
    expect((await show(result())).textContent).not.toContain('Current');
    await unmount?.();
    expect((await show(result({ current: false }))).textContent).not.toContain('Current');
  });

  it('shows next to the user’s alias and while the row is highlighted (with what ↵ does)', async () => {
    const row = await show(result({ current: true, hint: 'dk' }), true);
    expect(row.textContent).toContain('Current');
    expect(row.textContent).toContain('dk');
    expect(row.textContent).toContain('Use Dusk'); // the highlighted row also names its ↵ action
  });
});
