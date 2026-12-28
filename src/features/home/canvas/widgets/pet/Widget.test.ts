import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKanbanStore } from '@/features/kanban/store';
import { useTimerStore } from '@/features/timer/store';
import { click, mount, run } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame } from '../../frame';
import { clean } from './logic';
import Widget from './Widget';

vi.mock('@/components/omnibox/useMotionOff', () => ({ useMotionOff: () => true }));

let unmount: (() => Promise<void>) | null = null;
const show = async (config = {}, preview = false) => {
  const m = await mount(
    createElement(
      WidgetFrame.Provider,
      { value: { canvas: true, frame: 'card', title: false, preview, w: 240, h: 204 } },
      createElement(Widget, { id: 'p1', config: { kind: 'cat', name: '', talks: true, ...config }, setConfig: () => {} }),
    ),
  );
  unmount = m.unmount;
  return m.container;
};
const saved = () => clean(useWidgetDataStore.getState().data.p1);
const pet = (c: Element) => c.querySelector('[data-pet]') as Element;
const pose = (c: Element) => pet(c).getAttribute('data-pet');
const treat = (c: Element) => c.querySelector('[data-treat]') as Element;
const at = (h: number) => vi.setSystemTime(new Date(2026, 11, 28, h, 10));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  at(14);
  useWidgetDataStore.setState({ data: {} });
  useTimerStore.setState({ sessions: [], status: 'idle', phase: 'focus' });
  useKanbanStore.setState({ tasks: [] });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.useRealTimers();
  useTimerStore.setState({ sessions: [], status: 'idle' });
});

describe('Pocket pet', () => {
  it('likes a pat, for a moment, and remembers it', async () => {
    const c = await show();
    expect(pose(c)).toBe('idle');
    await click(pet(c));
    expect(pose(c)).toBe('happy');
    expect(c.querySelectorAll('.pet-heart')).toHaveLength(3);
    expect(saved().fondness).toBe(1);
    await run(() => void vi.advanceTimersByTime(1500));
    expect(pose(c)).toBe('idle');
  });
  it('earns a treat for a finished session, eats it, and an empty jar is not a reproach', async () => {
    const c = await show();
    expect(treat(c).textContent).toBe('1');
    await run(() => {
      useTimerStore.setState({
        sessions: [{ id: 's', phase: 'focus', minutes: 25, completedAt: new Date(2026, 11, 28, 14).toISOString(), intent: null, taskId: null }],
      });
    });
    expect(treat(c).textContent).toBe('2');
    expect(c.querySelector('[data-state]')?.textContent).toBe('Happy');
    await click(treat(c));
    expect(pose(c)).toBe('eat');
    await click(treat(c));
    await click(treat(c));
    expect(saved()).toMatchObject({ jar: 0, fondness: 6, counted: 1, day: '2026-12-28' });
    expect(c.textContent).toContain('Finish something small');
  });
  it('sleeps at night and wakes for a pat', async () => {
    at(23);
    const c = await show();
    expect(pose(c)).toBe('sleep');
    expect(c.querySelector('.pet-says')).toBeNull();
    await click(pet(c));
    expect(pose(c)).toBe('happy');
    await run(() => void vi.advanceTimersByTime(2000));
    expect(pose(c)).toBe('idle');
    await run(() => void vi.advanceTimersByTime(9000));
    expect(pose(c)).toBe('sleep');
  });
  it('knows the hour at once when the page comes back after a night in the background', async () => {
    at(23);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const turn = (v: boolean) =>
      run(() => {
        hidden.mockReturnValue(v);
        document.dispatchEvent(new Event('visibilitychange'));
      });
    const c = await show();
    expect(pose(c)).toBe('sleep');
    await turn(true);
    vi.setSystemTime(new Date(2026, 11, 29, 9));
    await turn(false);
    expect(pose(c)).toBe('idle');
    hidden.mockRestore();
  });
  it('puts its glasses on while you focus, and says nothing', async () => {
    useTimerStore.setState({ status: 'running', phase: 'focus', endsAt: Date.now() + 60_000 });
    const c = await show();
    expect(pose(c)).toBe('focus');
    expect(c.querySelector('.pet-says')).toBeNull();
  });
  it('keeps quiet when asked to, and carries the name it was given', async () => {
    const c = await show({ talks: false, name: 'Rex', kind: 'dog' });
    await click(pet(c));
    expect(c.querySelector('.pet-says')).toBeNull();
    expect(pet(c).getAttribute('aria-label')).toMatch(/^Pat Rex, a dog/);
  });
  it('saves nothing in the gallery', async () => {
    const c = await show({}, true);
    await click(pet(c));
    await click(treat(c));
    await run(() => void vi.advanceTimersByTime(300_000));
    expect(useWidgetDataStore.getState().data).toEqual({});
    expect(pose(c)).toBe('idle');
  });
});
