import { createElement, useLayoutEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKanbanStore } from '@/features/kanban/store';
import { TaskDialog, type TaskDialogTarget } from '@/features/kanban/TaskDialog';
import { notify } from '@/lib/toast';
import { type Mounted, mount, run } from '@/test/render';

vi.mock('@/lib/toast', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), action: vi.fn(), undo: vi.fn() } }));

/** What the title field showed at the end of every commit — a stale first frame (the last task's text, or an empty form) lands here. */
const frames: string[] = [];
let setTarget: (t: TaskDialogTarget) => void = () => {};

function Probe({ target }: { target: TaskDialogTarget }) {
  // runs after every commit of the host (which re-renders with the target) and before the browser paints
  useLayoutEffect(() => {
    frames.push((document.getElementById('task-title') as HTMLInputElement | null)?.value ?? '(closed)');
  });
  return target ? null : null;
}

function Host() {
  const [target, set] = useState<TaskDialogTarget>(null);
  setTarget = set;
  return createElement(
    'div',
    null,
    createElement(TaskDialog, { target, members: [], onClose: () => set(null), onDelete: () => {} }),
    createElement(Probe, { target }),
  );
}

let view: Mounted | null = null;
let a = '';
let b = '';

beforeEach(() => {
  frames.length = 0;
  const board = useKanbanStore.getState().activeBoardId;
  a = useKanbanStore.getState().addTask(board, 'todo', 'Write the report');
  b = useKanbanStore.getState().addTask(board, 'todo', 'Book the flights');
});
afterEach(async () => {
  await view?.unmount();
  view = null;
  setTarget = () => {};
});

const titleField = () => document.getElementById('task-title') as HTMLInputElement | null;

describe('TaskDialog', () => {
  it('shows the task’s own title in the very first frame it opens — not an empty form or the last task’s text first', async () => {
    view = await mount(createElement(Host));
    await run(() => setTarget({ kind: 'edit', id: a }));
    expect(titleField()?.value).toBe('Write the report');
    expect(frames.filter((f) => f !== '(closed)' && f !== 'Write the report')).toEqual([]);
  });

  it('switching straight to another task never paints the first one’s text under the second one', async () => {
    view = await mount(createElement(Host));
    await run(() => setTarget({ kind: 'edit', id: a }));
    frames.length = 0;
    await run(() => setTarget({ kind: 'edit', id: b }));
    expect(titleField()?.value).toBe('Book the flights');
    expect(frames).not.toContain('Write the report');
  });

  it('opening "new task" after editing one starts from an empty form, and re-opening the same task after closing loads it again', async () => {
    view = await mount(createElement(Host));
    await run(() => setTarget({ kind: 'edit', id: a }));
    await run(() => setTarget({ kind: 'create', boardId: useKanbanStore.getState().activeBoardId, columnId: 'todo' }));
    expect(titleField()?.value).toBe('');
    await run(() => setTarget(null));
    // the task changed while the dialog was closed (e.g. renamed on another device): opening it shows the new title
    await run(() => useKanbanStore.getState().updateTask(a, { title: 'Write the final report' }));
    await run(() => setTarget({ kind: 'edit', id: a }));
    expect(titleField()?.value).toBe('Write the final report');
  });

  it('a task deleted in another tab while it is open here: saving says so and keeps what was typed, not “Task updated”', async () => {
    view = await mount(createElement(Host));
    await run(() => setTarget({ kind: 'edit', id: a }));
    await run(() => void useKanbanStore.getState().deleteTask(a));
    await run(() => {
      titleField()?.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(notify.success).not.toHaveBeenCalled();
    expect(titleField()?.value).toBe('Write the report');
    expect(document.body.textContent).toContain('was deleted in another tab');
  });
});
