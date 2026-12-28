import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NoteEditor } from '@/features/notes/NoteEditor';
import { savePendingEdits } from '@/features/notes/pendingEdits';
import { useNotesStore } from '@/features/notes/store';
import type { Note } from '@/features/notes/types';
import { click, type Mounted, mount, press, type } from '@/test/render';

let id = '';
let view: Mounted;
const note = () => useNotesStore.getState().notes.find((n) => n.id === id) as Note;
const Host = () => createElement(NoteEditor, { note: useNotesStore((s) => s.notes.find((n) => n.id === id)) as Note, members: [] });
const title = () => view.container.querySelector('input[aria-label="Note title"]') as HTMLInputElement;
const body = () => view.container.querySelector('textarea') as HTMLTextAreaElement;

beforeEach(async () => {
  useNotesStore.setState({ notes: [] });
  id = useNotesStore.getState().addNote({ title: 'T', body: 'text' });
  view = await mount(createElement(Host));
});
afterEach(() => view.unmount());

describe('Enter in the title', () => {
  it('goes to the text, but not when it only confirms an input-method candidate', async () => {
    title().focus();
    await press(title(), 'Enter', { isComposing: true });
    expect(document.activeElement).toBe(title());
    await press(title(), 'Enter');
    expect(document.activeElement).toBe(body());
  });

  it('goes to the text from Preview too', async () => {
    const preview = [...view.container.querySelectorAll<HTMLElement>('button, [role="radio"]')].find((b) => b.textContent === 'Preview');
    await click(preview as HTMLElement);
    expect(body()).toBeNull();
    title().focus();
    await press(title(), 'Enter');
    expect(document.activeElement).toBe(body());
  });
});

it('hands in what is being typed before another device’s changes are merged', async () => {
  await type(body(), 'not saved yet');
  expect(note().body).toBe('text');
  savePendingEdits();
  expect(note().body).toBe('not saved yet');
});
