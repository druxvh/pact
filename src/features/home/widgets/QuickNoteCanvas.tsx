import { Check, NotebookPen } from 'lucide-react';
import { useId } from 'react';
import { Button, IconButton, Kbd } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { useHomeLayoutStore } from '@/features/home/layout';
import { useRoom } from '@/features/home/widgets/useRoom';
import { useSaveDraft } from '@/features/home/widgets/useSaveDraft';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { isImeEvent, MOD_KEY } from '@/lib/hotkeys';
import { notify } from '@/lib/toast';

const DEMO = 'Ideas for Friday\nmovie on the roof, bring the big blanket\nask Mia about the projector';
const LIMIT = 4000;

/** The scratch pad on the custom Home: the whole box is the paper. */
export function QuickNoteCanvas() {
  const { preview, title: titled } = useWidgetPlace();
  const { w, h } = useRoom();
  const id = useId();
  const saved = useHomeLayoutStore((s) => s.draft);
  const setDraft = useHomeLayoutStore((s) => s.setDraft);
  const { save, account } = useSaveDraft();
  const draft = preview ? DEMO : saved;
  const empty = draft.trim() === '';

  const clear = () => {
    const was = draft;
    setDraft('');
    // (what was written since stays, under it)
    notify.undo('Note cleared', () => {
      const now = useHomeLayoutStore.getState().draft;
      setDraft(now.trim() ? `${was}\n${now}`.slice(0, LIMIT) : was);
    });
  };

  const footer = h >= 96 && w >= 150;
  const large = Math.min(w, h * 1.6) >= 420;
  const line = large ? 28 : h < 60 ? 18 : 22;
  const lines = Math.max(1, Math.floor((h - (footer ? 46 : 0)) / line)); // whole lines only: half a line of text at the edge looks broken
  const words = empty ? 0 : draft.trim().split(/\s+/).length;
  const quick = account && !empty && !footer && (
    <IconButton label="Save as note" variant="primary" size="icon-xs" onClick={save}>
      <Check />
    </IconButton>
  );

  return (
    <WidgetCard icon={NotebookPen} title="Quick note" action={titled && quick ? quick : undefined}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <textarea
          id={id}
          aria-label="Quick note"
          dir="auto"
          placeholder="Jot something down…"
          value={draft}
          maxLength={LIMIT}
          readOnly={preview}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !isImeEvent(e.nativeEvent) && !preview) {
              e.preventDefault();
              save();
            }
          }}
          className={cn(
            'peer block w-full resize-none rounded-sm bg-transparent text-foreground outline-none placeholder:text-subtle-foreground',
            large ? 'text-[17px]' : h < 60 ? 'text-[13px]' : 'text-sm',
            !titled && quick && 'pr-8',
          )}
          style={{ height: lines * line, lineHeight: `${line}px` }}
        />
        {!titled && quick && <span className="absolute bottom-0 right-0">{quick}</span>}
        {footer && (
          <div className="mt-auto flex h-9 shrink-0 items-end justify-between gap-2 border-t transition-colors peer-focus:border-brand">
            <span className="flex min-w-0 items-center gap-1 self-center truncate pt-1.5 text-xs text-subtle-foreground">
              {!account && w >= 250 ? (
                'Kept on this device. Sign in to save notes.'
              ) : empty || !account ? null : w >= 420 ? (
                <>
                  <Kbd className="text-[11px]">{MOD_KEY}</Kbd>
                  <Kbd className="text-[11px]">↵</Kbd>
                  to save · {words} {words === 1 ? 'word' : 'words'}
                </>
              ) : w >= 240 ? (
                `${words} ${words === 1 ? 'word' : 'words'}`
              ) : null}
            </span>
            <span className="flex shrink-0 gap-1">
              {!empty && (
                <Button variant="ghost" size="sm" onClick={preview ? undefined : clear}>
                  Clear
                </Button>
              )}
              {account && (
                <Button variant="primary" size="sm" disabled={empty} onClick={preview ? undefined : save}>
                  {w >= 250 ? 'Save as note' : 'Save'}
                </Button>
              )}
            </span>
          </div>
        )}
      </div>
    </WidgetCard>
  );
}
