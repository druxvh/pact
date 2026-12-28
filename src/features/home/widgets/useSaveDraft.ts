import { useHomeLayoutStore } from '@/features/home/layout';
import { splitNote } from '@/features/home/widgets/noteText';
import { useNotesStore } from '@/features/notes/store';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';

/** Files the quick note's text as a real note. A guest has no notes to file it in: `account` is false and saving does nothing. */
export function useSaveDraft(): { save: () => void; account: boolean } {
  // `loading` is a stored session still being checked — treat it as an account so a returning user's button doesn't flicker away.
  const account = useAuthStore((s) => s.status !== 'guest');
  const save = () => {
    const { draft, setDraft } = useHomeLayoutStore.getState();
    if (!draft.trim() || !account) return;
    const id = useNotesStore.getState().addNote(splitNote(draft));
    setDraft('');
    notify.action('Saved to Notes', 'Open', () => {
      useNotesStore.getState().select(id);
      useNavStore.getState().go('notes');
    });
  };
  return { save, account };
}
