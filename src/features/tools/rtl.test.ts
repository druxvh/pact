import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TodayWidget } from '@/features/home/widgets/TodayWidget';
import { useKanbanStore } from '@/features/kanban/store';
import { EncodeTool } from '@/features/tools/tools/EncodeTool';
import { QrTool } from '@/features/tools/tools/QrTool';
import { TextTool } from '@/features/tools/tools/TextTool';
import { OutputBox } from '@/features/tools/ui';
import { type Mounted, mount, type as typeInto } from '@/test/render';

/** Text people write in Arabic, Hebrew or Persian must run right-to-left whatever the page's own direction is: `dir="auto"` follows the first strong letter. */
let view: Mounted | null = null;
afterEach(async () => {
  await view?.unmount();
  view = null;
});

describe('right-to-left text', () => {
  it('the text tools’ fields and outputs pick their direction from what is typed', async () => {
    view = await mount(createElement(TextTool));
    expect(view.container.querySelector('textarea[aria-label="Text"]')?.getAttribute('dir')).toBe('auto');
    await view.unmount();

    view = await mount(createElement(EncodeTool));
    expect(view.container.querySelector('textarea[aria-label="Input"]')?.getAttribute('dir')).toBe('auto');
    await view.unmount();

    view = await mount(createElement(QrTool));
    expect(view.container.querySelector('textarea[aria-label="QR content"]')?.getAttribute('dir')).toBe('auto');
    await view.unmount();

    view = await mount(createElement(OutputBox, { value: 'مرحبا بالعالم' }));
    expect(view.container.querySelector('pre')?.getAttribute('dir')).toBe('auto');
  });

  it('the Today widget shows a task title and takes a new one with dir="auto"', async () => {
    const board = useKanbanStore.getState().activeBoardId;
    useKanbanStore.getState().addTask(board, 'todo', 'اشترِ الحليب');
    view = await mount(createElement(TodayWidget));
    const title = [...view.container.querySelectorAll('span')].find((s) => s.textContent === 'اشترِ الحليب');
    expect(title?.getAttribute('dir')).toBe('auto');
    const input = view.container.querySelector('input[aria-label="Add a task for today"]') as HTMLInputElement | null;
    expect(input?.getAttribute('dir')).toBe('auto');
    if (input) await typeInto(input, 'משימה');
    expect(input?.value).toBe('משימה');
  });
});
