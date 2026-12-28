import { useNotesStore } from '@/features/notes/store';
import type { Note } from '@/features/notes/types';
import { useNavStore } from '@/store/useNavStore';

/** Goes to a note in Notes: its notebook, then the note itself. */
export function openNote(note: Pick<Note, 'id' | 'notebookId'>): void {
  const store = useNotesStore.getState();
  store.setActiveNotebook(note.notebookId);
  store.select(note.id);
  useNavStore.getState().go('notes');
}
