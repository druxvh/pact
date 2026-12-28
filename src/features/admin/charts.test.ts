import { createElement, type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { click, type Mounted, mount, press, run } from '@/test/render';
import { ChartCard, COLOR, ColumnChart, RankedBars, type Series, Spark } from './charts';

let m: Mounted | null = null;
afterEach(async () => {
  await m?.unmount();
  m = null;
});

const days = ['2026-11-17', '2026-11-18', '2026-11-19'];
const people: Series[] = [
  { label: 'Signed in', color: COLOR.primary, values: [8, 0, 3] },
  { label: 'Guests', color: COLOR.neutral, values: [4, 6, 0] },
];
const slots = (c: HTMLElement) => [...c.querySelectorAll<HTMLButtonElement>('fieldset button')];

describe('ColumnChart', () => {
  it('has one slot per day, each named with the day and every series', async () => {
    m = await mount(createElement(ColumnChart, { days, series: people, noun: 'people' }));
    expect(slots(m.container).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Tue 17 Nov: 12 people (8 signed in, 4 guests)',
      'Wed 18 Nov: 6 people (0 signed in, 6 guests)',
      'Thu 19 Nov: 3 people (3 signed in, 0 guests)',
    ]);
  });

  it('is one tab stop; the arrow keys, Home and End move between days', async () => {
    m = await mount(createElement(ColumnChart, { days, series: people, noun: 'people' }));
    const s = slots(m.container);
    expect(s.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    s[0]?.focus();
    await press(s[0] as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(s[1]);
    await press(s[1] as HTMLElement, 'End');
    expect(document.activeElement).toBe(s[2]);
    await press(s[2] as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(s[2]);
    await press(s[2] as HTMLElement, 'Home');
    expect(document.activeElement).toBe(s[0]);
    expect(slots(m.container).map((b) => b.tabIndex)).toEqual([0, -1, -1]);
  });

  it('shows the same details on keyboard focus as on hover — the day, the total, each series — and hides them when focus leaves', async () => {
    m = await mount(createElement(ColumnChart, { days, series: people, noun: 'people' }));
    const s = slots(m.container);
    expect(m.container.querySelector('[role="status"]')).toBeNull();
    await run(() => s[0]?.focus());
    const tip = m.container.querySelector('[role="status"]');
    expect(tip?.textContent).toContain('Tue 17 Nov');
    expect(tip?.textContent).toContain('12');
    expect(tip?.textContent).toContain('Signed in');
    expect(tip?.textContent).toContain('Guests');
    await run(() => s[0]?.blur());
    expect(m.container.querySelector('[role="status"]')).toBeNull();
    await run(() => {
      s[2]?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    expect(m.container.querySelector('[role="status"]')?.textContent).toContain('Thu 19 Nov');
  });

  it('draws thin columns (at most 24px) with the data end rounded 4px and a 2px gap between stacked segments', async () => {
    m = await mount(createElement(ColumnChart, { days, series: people, noun: 'people' }));
    const stack = slots(m.container)[0]?.querySelector('span') as HTMLElement;
    expect(stack.className).toContain('max-w-6');
    expect(stack.className).toContain('gap-[2px]');
    const segs = [...stack.querySelectorAll('span')];
    expect(segs).toHaveLength(2);
    expect(segs.filter((s) => s.className.includes('rounded-t-[4px]'))).toHaveLength(1);
    expect(segs[1]?.className).toContain('rounded-t-[4px]'); // the topmost segment
  });

  it('puts the rounded end on the top-most segment that has something in it (a day with no guests rounds the signed-in segment)', async () => {
    m = await mount(createElement(ColumnChart, { days, series: people, noun: 'people' }));
    const last = slots(m.container)[2]?.querySelectorAll('span span');
    expect(last).toHaveLength(1);
    expect(last?.[0]?.className).toContain('rounded-t-[4px]');
  });

  it('keeps its axis sensible with nothing in it (no bars, a top of 4) and labels the first and last day', async () => {
    m = await mount(createElement(ColumnChart, { days, series: [{ label: 'x', color: COLOR.primary, values: [0, 0, 0] }], noun: 'people' }));
    expect(slots(m.container).every((b) => b.querySelectorAll('span span').length === 0)).toBe(true);
    expect(m.container.textContent).toContain('17 Nov');
    expect(m.container.textContent).toContain('19 Nov');
    expect(m.container.textContent).toContain('4');
  });
});

/** `createElement` with the children given the usual way (the type of ChartCard makes `children` a required prop). */
const card = (props: object, child: ReactNode) => createElement(ChartCard as never, props as never, child);

describe('ChartCard', () => {
  it('shows a legend for two series (never for one) and swaps to a table twin on request', async () => {
    m = await mount(
      card(
        {
          title: 'People',
          legend: people,
          table: {
            columns: ['Day', 'People'],
            rows: [
              ['2026-11-17', 12],
              ['2026-11-18', 1234],
            ],
          },
        },
        createElement('div', { 'data-chart': true }, 'the chart'),
      ),
    );
    expect(m.container.textContent).toContain('Signed in');
    expect(m.container.textContent).toContain('Guests');
    expect(m.container.querySelector('[data-chart]')).not.toBeNull();
    const toggle = [...m.container.querySelectorAll('button')].find((b) => b.textContent?.includes('Table')) as HTMLButtonElement;
    await click(toggle);
    expect(m.container.querySelector('[data-chart]')).toBeNull();
    const cells = [...m.container.querySelectorAll('td')].map((c) => c.textContent);
    expect(cells).toEqual(['2026-11-17', '12', '2026-11-18', '1,234']);
    expect(m.container.textContent).not.toContain('Guests'); // the legend belongs to the chart
    await click([...m.container.querySelectorAll('button')].find((b) => b.textContent?.includes('Chart')) as HTMLButtonElement);
    expect(m.container.querySelector('[data-chart]')).not.toBeNull();
  });

  it('has no legend box for a single series, and no table switch when there is no table', async () => {
    m = await mount(card({ title: 'One', legend: [people[0] as Series] }, createElement('p', null, 'x')));
    expect(m.container.querySelector('ul')).toBeNull();
    expect(m.container.querySelector('button')).toBeNull();
  });
});

describe('Spark and RankedBars', () => {
  it('draws a line with a marker on the latest value, and nothing for fewer than two points', async () => {
    m = await mount(createElement(Spark, { values: [1, 4, 2, 6], label: 'Trend', className: 'h-6 w-20' }));
    expect(m.container.querySelector('polyline')).not.toBeNull();
    expect(m.container.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Trend');
    expect(m.container.querySelector('.ring-2')).not.toBeNull();
    await m.unmount();
    m = await mount(createElement(Spark, { values: [3], label: 'x' }));
    expect(m.container.querySelector('polyline')).toBeNull();
  });

  it('draws ranked bars at their share of the biggest, in one colour, with the figure at the end', async () => {
    m = await mount(
      createElement(RankedBars, {
        rows: [
          { label: 'A', value: 100 },
          { label: 'B', value: 25 },
        ],
      }),
    );
    const bars = [...m.container.querySelectorAll<HTMLElement>('li span[style]')];
    expect(bars.map((b) => b.style.width)).toEqual(['100%', '25%']);
    expect(m.container.textContent).toContain('100');
  });
});

let showDays = (_: number) => {};
const ShrinkingChart = () => {
  const [n, setN] = useState(3);
  showDays = setN;
  return createElement(ColumnChart, { days: days.slice(0, n), series: people, noun: 'people' });
};
describe('a shorter range', () => {
  it('still has a tab stop when the day that had it is gone', async () => {
    m = await mount(createElement(ShrinkingChart));
    await run(() => slots(m?.container as HTMLElement)[2]?.focus());
    await run(() => showDays(2));
    expect(slots(m.container).map((b) => b.tabIndex)).toEqual([-1, 0]);
  });
});
