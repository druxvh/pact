import { createElement, type FunctionComponent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetFrame, type WidgetPlace } from '@/features/home/canvas/frame';
import { useHomeLayoutStore } from '@/features/home/layout';
import { useKanbanStore } from '@/features/kanban/store';
import { useNotesStore } from '@/features/notes/store';
import { useTimerStore } from '@/features/timer/store';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { click, type Mounted, mount, press, run, type } from '@/test/render';
import { CountdownWidget } from './CountdownWidget';
import { FocusWidget } from './FocusWidget';
import { MainFocusWidget } from './MainFocusWidget';
import { useMainFocusStore } from './mainFocusStore';
import { PinnedNotesWidget } from './PinnedNotesWidget';
import { QuickNoteWidget } from './QuickNoteWidget';
import { QuoteWidget } from './QuoteWidget';
import { quoteOfTheDay } from './quotes';
import { TodayWidget } from './TodayWidget';

/** The classic widgets as the custom Home draws them (the simple Home's own views have their tests beside this file). */
let view: Mounted | null = null;
const show = async (widget: FunctionComponent, over: Partial<WidgetPlace> = {}) => {
  const place: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 324, h: 204, ...over };
  view = await mount(createElement(WidgetFrame.Provider, { value: place }, createElement(widget)));
  return view.container;
};
const button = (name: RegExp, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => name.test(b.getAttribute('aria-label') ?? b.textContent ?? '')) as HTMLButtonElement;

const SIZES = [[184, 88], [184, 96], [212, 204], [324, 204], [660, 123], [212, 420], [604, 339], [1000, 700]] as const; // biome-ignore format: pairs
const ALL = { MainFocusWidget, TodayWidget, FocusWidget, PinnedNotesWidget, QuickNoteWidget, QuoteWidget, CountdownWidget };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0));
  useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: 'a@b.c', provider: 'github', name: 'A' } });
  useMainFocusStore.setState({ entries: [] });
  useTimerStore.setState(useTimerStore.getInitialState(), true);
  useNotesStore.setState({ notes: [] });
  useKanbanStore.setState({ tasks: [] });
  useHomeLayoutStore.setState({ draft: '', countdown: { title: '', date: null } });
  useNavStore.setState({ section: 'home', sub: null });
});
afterEach(async () => {
  await view?.unmount();
  view = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('in the gallery', () => {
  for (const [name, widget] of Object.entries(ALL))
    it(`${name} shows sample content at every size, takes no focus and writes nothing`, async () => {
      const stores = [useMainFocusStore, useTimerStore, useNotesStore, useKanbanStore, useHomeLayoutStore, useNavStore];
      const before = stores.map((s) => s.getState());
      for (const [w, h] of SIZES)
        for (const title of [true, false]) {
          const c = await show(widget, { preview: true, w, h, title });
          expect(c.textContent?.length).toBeGreaterThan(3);
          expect(c.textContent).not.toMatch(/undefined|NaN|\[object/);
          expect(document.activeElement).toBe(document.body);
          // the gallery is inert; should a press get through all the same, it does nothing to the person's data
          for (const b of c.querySelectorAll('button'))
            if (!/Timer|All|Notes|more|note$|Lisbon|Talk|Books|Flat|session|countdown/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))
              await click(b);
          await view?.unmount();
          view = null;
        }
      stores.forEach((s, i) => void expect(s.getState()).toBe(before[i]));
    });
});

describe('main focus', () => {
  it('asks, takes an answer, and is edited by pressing the sentence', async () => {
    await show(MainFocusWidget);
    expect(document.activeElement).toBe(document.body);
    await type(document.querySelector('input') as HTMLInputElement, 'Ship it');
    await run(() => void document.querySelector('form')?.requestSubmit());
    expect(useMainFocusStore.getState().entries[0]).toMatchObject({ day: '2026-12-28', text: 'Ship it' });
    expect(document.activeElement?.id).toBe('main-focus-check');
    await click(button(/^Edit main focus/));
    const input = document.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('Ship it');
    expect(document.activeElement).toBe(input);
    await type(input, 'Something else');
    await press(input, 'Escape');
    expect(useMainFocusStore.getState().entries[0]?.text).toBe('Ship it');
    expect(document.activeElement?.id).toBe('main-focus-edit');
  });
  it('is checked off and back in the smallest box', async () => {
    useMainFocusStore.getState().setToday('Ship it');
    await show(MainFocusWidget, { w: 184, h: 96 });
    await click(document.querySelector('#main-focus-check') as HTMLElement);
    expect(useMainFocusStore.getState().entries[0]?.doneAt).not.toBeNull();
    expect(button(/^Edit main focus/)).toBeUndefined();
    await click(document.querySelector('#main-focus-check') as HTMLElement);
    expect(useMainFocusStore.getState().entries[0]?.doneAt).toBeNull();
  });
  it('shows the last fortnight where there is room', async () => {
    useMainFocusStore.getState().setToday('Yesterday’s', new Date(2026, 11, 27, 9));
    useMainFocusStore.getState().toggleToday(new Date(2026, 11, 27, 20));
    useMainFocusStore.getState().setToday('Ship it');
    const c = await show(MainFocusWidget, { w: 604, h: 339 });
    expect(c.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Done on 1 of the last 14 days, 1 day in a row');
  });
});

describe('today', () => {
  const add = (title: string, due: string | null = null) => useKanbanStore.getState().addTask(useKanbanStore.getState().activeBoardId, 'todo', title, { due });
  it('shows as many tasks as fit, most urgent first, and always the line to add one', async () => {
    for (let i = 0; i < 30; i++) add(`Later ${i}`);
    add('Late one', '2026-12-01');
    for (const [w, h] of SIZES) {
      const c = await show(TodayWidget, { w, h });
      expect(c.querySelector('input[aria-label="Add a task for today"]')).not.toBeNull();
      const rows = [...c.querySelectorAll('li')];
      if (h < 400) expect(rows.length).toBeLessThan(31);
      if (rows[0]) expect(rows[0].textContent).toContain('Late one');
      if (rows[0]) expect(rows[0].textContent).toContain('Overdue'); // in words, whatever stands for it on the screen
      await view?.unmount();
    }
    view = null;
  });
  it('adds a task due today on Enter, not in the middle of composing one', async () => {
    const c = await show(TodayWidget);
    const input = c.querySelector('input') as HTMLInputElement;
    await type(input, ' Call mum ');
    await press(input, 'Enter', { isComposing: true });
    expect(useKanbanStore.getState().tasks).toHaveLength(0);
    await press(input, 'Enter');
    expect(useKanbanStore.getState().tasks[0]).toMatchObject({ title: 'Call mum', due: '2026-12-28', columnId: 'todo' });
    expect(input.value).toBe('');
  });
  it('a task ticked off can be taken back', async () => {
    const undo = vi.spyOn(notify, 'undo').mockReturnValue(1);
    add('Slip of the finger', '2026-12-28');
    const c = await show(TodayWidget);
    await click(button(/Mark “Slip/, c));
    expect(useKanbanStore.getState().tasks[0]?.columnId).toBe('done');
    await run(() => void undo.mock.calls[0]?.[1]());
    expect(useKanbanStore.getState().tasks[0]).toMatchObject({ columnId: 'todo', completedAt: null });
  });
});

describe('focus', () => {
  it('starts, pauses and goes on without leaving Home', async () => {
    const c = await show(FocusWidget);
    expect(c.textContent).toContain('No sessions yet today');
    await click(button(/^Start 25 min/));
    expect(useTimerStore.getState().status).toBe('running');
    expect(c.querySelector('[data-display]')?.textContent).toBe('25:00');
    await click(button(/^Pause/));
    expect(useTimerStore.getState().status).toBe('paused');
    expect(c.textContent).toContain('Paused');
    await click(button(/^Continue/));
    expect(useTimerStore.getState().status).toBe('running');
    expect(useNavStore.getState().section).toBe('home');
  });
  it('counts today’s minutes and draws the days before', async () => {
    const at = (d: number, h: number, minutes: number) => ({
      id: `${d}${h}`,
      phase: 'focus' as const,
      minutes,
      completedAt: new Date(2026, 11, d, h).toISOString(),
      intent: null,
      taskId: null,
    });
    useTimerStore.setState({ sessions: [at(28, 0, 50), at(28, 9, 35), at(27, 23, 25)] });
    const c = await show(FocusWidget, { w: 604, h: 339 });
    expect(c.querySelector('[data-display]')?.textContent).toBe('1h25m');
    expect(c.textContent).toContain('2 sessions today');
    expect(c.querySelector('[role="img"]')?.getAttribute('aria-label')).toMatch(/^1h 50m of focus in the last \d+ days$/);
  });
});

describe('pinned notes', () => {
  it('opens the note it shows', async () => {
    const id = useNotesStore.getState().addNote({ title: 'Trip', body: '- pack\n- go' });
    useNotesStore.setState((s) => ({ notes: s.notes.map((n) => ({ ...n, pinned: true })) }));
    const c = await show(PinnedNotesWidget, { w: 604, h: 339 });
    expect(c.textContent).toContain('pack\ngo');
    await click(button(/Trip/, c));
    expect(useNavStore.getState().section).toBe('notes');
    expect(useNotesStore.getState().selectedId).toBe(id);
  });
  it('says what to do when nothing is pinned', async () => {
    const c = await show(PinnedNotesWidget, { w: 184, h: 96 });
    expect(c.textContent).toContain('Nothing pinned');
    await click(button(/^Notes$/, c));
    expect(useNavStore.getState().section).toBe('notes');
  });
});

describe('quick note', () => {
  it('keeps what is typed, and files it with the button of the smallest box or with the keys', async () => {
    vi.spyOn(notify, 'action').mockReturnValue(1);
    const c = await show(QuickNoteWidget, { w: 184, h: 96 });
    expect(button(/Save as note/)).toBeUndefined(); // nothing to save yet
    const pad = c.querySelector('textarea') as HTMLTextAreaElement;
    await type(pad, 'Milk\nand bread');
    expect(useHomeLayoutStore.getState().draft).toBe('Milk\nand bread');
    await click(button(/Save as note/));
    expect(useNotesStore.getState().notes[0]).toMatchObject({ title: 'Milk', body: 'and bread' });
    expect(useHomeLayoutStore.getState().draft).toBe('');
    await type(pad, 'Eggs');
    await press(pad, 'Enter', { ctrlKey: true });
    expect(useNotesStore.getState().notes.map((n) => n.title)).toContain('Eggs');
  });
  it('a cleared note can be taken back', async () => {
    const undo = vi.spyOn(notify, 'undo').mockReturnValue(1);
    useHomeLayoutStore.setState({ draft: 'Long thoughts' });
    await show(QuickNoteWidget);
    await click(button(/^Clear$/));
    expect(useHomeLayoutStore.getState().draft).toBe('');
    await run(() => void undo.mock.calls[0]?.[1]());
    expect(useHomeLayoutStore.getState().draft).toBe('Long thoughts');
  });
});

describe('quote', () => {
  it('shows the day’s own first and leafs on', async () => {
    const c = await show(QuoteWidget);
    const first = quoteOfTheDay(new Date(2026, 11, 28)).text;
    expect(c.querySelector('blockquote')?.textContent).toBe(first);
    await click(button(/Another quote/));
    expect(c.querySelector('blockquote')?.textContent).not.toBe(first);
  });
});

describe('countdown', () => {
  it('is set up from a button, at any size', async () => {
    const c = await show(CountdownWidget, { w: 184, h: 96 });
    expect(document.activeElement).toBe(document.body);
    await click(button(/Pick a date/));
    const date = document.querySelector('input[type="date"]') as HTMLInputElement;
    await type(document.querySelector('form input') as HTMLInputElement, 'Launch');
    await type(date, '2027-01-02');
    expect(useHomeLayoutStore.getState().countdown).toEqual({ title: 'Launch', date: '2027-01-02' });
    expect(c.querySelector('[data-display]')?.textContent).toBe('5');
    expect(c.textContent).toContain('Launch');
  });
  it.each([
    ['2026-12-28', 'Today', 'is the day'],
    ['2026-12-29', '1', 'day to go'],
    ['2026-12-26', '2', 'days ago'],
  ])('%s reads %s %s', async (date, number, unit) => {
    useHomeLayoutStore.setState({ countdown: { title: '', date } });
    const c = await show(CountdownWidget);
    expect(c.querySelector('[data-display]')?.textContent).toBe(number);
    expect(c.textContent).toContain(unit);
  });
});

describe('while something is going on', () => {
  for (const canvas of [true, false])
    it(`a year typed digit by digit does not close the countdown’s form (${canvas ? 'custom' : 'simple'} Home)`, async () => {
      const c = await show(CountdownWidget, { canvas });
      if (canvas) await click(button(/Pick a date/));
      const date = document.querySelector('input[type="date"]') as HTMLInputElement;
      for (const v of ['0002-02-05', '0020-02-05', '0202-02-05']) {
        await type(date, v);
        expect(document.contains(date)).toBe(true);
        expect(useHomeLayoutStore.getState().countdown.date).toBeNull();
      }
      await type(date, '2027-02-05');
      expect(useHomeLayoutStore.getState().countdown.date).toBe('2027-02-05');
      expect(c.textContent).toContain('39');
    });
  it('taking back a cleared note keeps what was written since', async () => {
    const undo = vi.spyOn(notify, 'undo').mockReturnValue(1);
    useHomeLayoutStore.setState({ draft: 'The long one' });
    await show(QuickNoteWidget);
    await click(button(/^Clear$/));
    useHomeLayoutStore.getState().setDraft('And this');
    await run(() => void undo.mock.calls[0]?.[1]());
    expect(useHomeLayoutStore.getState().draft).toBe('The long one\nAnd this');
  });
  it('a running timer does not go through the whole history every second', async () => {
    let read = 0;
    const session = {
      id: 's',
      phase: 'focus',
      minutes: 25,
      get completedAt() {
        read++;
        return new Date(2026, 11, 28, 9).toISOString();
      },
    };
    useTimerStore.setState({ sessions: [session] as never, status: 'paused', remainingMs: 60_000 });
    await show(FocusWidget);
    const before = read;
    expect(before).toBeGreaterThan(0);
    await run(() => void useTimerStore.setState({ remainingMs: 59_000 }));
    expect(document.body.textContent).toContain('0:59');
    expect(read - before).toBeLessThanOrEqual(1); // (once by the store, saving itself)
  });
});
