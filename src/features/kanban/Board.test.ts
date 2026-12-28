import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Board } from '@/features/kanban/Board';
import { DEFAULT_BOARD_ID, useKanbanStore } from '@/features/kanban/store';
import { click, type Mounted, mount, run, type } from '@/test/render';

/** The drag library, reduced to the handlers the board gives it. */
type Handlers = { onDragStart: () => void; onDragEnd: (e: object) => void };
const drag = vi.hoisted(() => ({ handlers: null as unknown }));
vi.mock('@dnd-kit/react', () => ({
  DragDropProvider: (p: { children: unknown }) => {
    drag.handlers = p;
    return p.children;
  },
}));
vi.mock('@dnd-kit/react/sortable', () => ({ useSortable: () => ({ ref: () => {}, isDragging: false, isDropTarget: false }) }));

function Host() {
  const tasks = useKanbanStore((s) => s.tasks);
  return createElement(Board, { boardId: DEFAULT_BOARD_ID, tasks, members: [], dragDisabled: false, onOpen: () => {}, onDelete: () => {} });
}

let view: Mounted;
const column = () => view.container.querySelector('section[aria-label="To do"]') as HTMLElement;
const button = (label: string) => column().querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
const composer = () => column().querySelector('input');

beforeEach(async () => {
  useKanbanStore.setState({ tasks: [] });
  useKanbanStore.getState().addTask(DEFAULT_BOARD_ID, 'todo', 'first');
  view = await mount(createElement(Host));
});
afterEach(() => view.unmount());

describe('the board', () => {
  it('a drag that is cancelled shows what the store holds now, not what it held when the drag began', async () => {
    const h = () => drag.handlers as Handlers;
    await run(() => h().onDragStart());
    await run(() => void useKanbanStore.getState().addTask(DEFAULT_BOARD_ID, 'todo', 'added in another tab'));
    await run(() => h().onDragEnd({ canceled: true, operation: { source: null } }));
    expect(column().textContent).toContain('added in another tab');
  });

  it('“Cancel adding” closes the empty composer: pressing it must not take the focus first (that closes it, and the click opens it again)', async () => {
    await click(button('Add task to To do'));
    expect(composer()).not.toBeNull();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    await run(() => void button('Cancel adding').dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    await click(button('Cancel adding'));
    expect(button('Add task to To do')).not.toBeNull();
    await click(button('Add task to To do'));
    await type(composer() as HTMLInputElement, 'typed');
    expect(composer()?.value).toBe('typed');
  });
});
