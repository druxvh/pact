import { Check, GripVertical, ListX, Plus, X } from 'lucide-react';
import { type ClipboardEvent, type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { Button, IconButton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { pluralize, uid } from '@/lib/format';
import { isImeEvent } from '@/lib/hotkeys';
import { notify } from '@/lib/toast';
import { addText, type Entry, type List, MAX_ENTRIES, MAX_TEXT, progressOf, putBack, rename, setDone, sortBy, take } from './logic';
import { useSort } from './sort';

export type SetList = (next: (now: List) => List) => void;

/** Everything that can be done to the list; all of it works on the latest one, which another tab may have changed. */
export function useActions(set: SetList) {
  return {
    add: (text: string): boolean => {
      let added = 0;
      let left = 0;
      set((now) => {
        const r = addText(now, text, () => uid('i'));
        added = r.added;
        left = r.left;
        return r.list;
      });
      if (left) notify.info(`A checklist holds ${MAX_ENTRIES} items`, `${pluralize(left, 'line')} didn’t fit.`);
      return added > 0;
    },
    tick: (e: Entry) => set((now) => setDone(now, e.id, !e.done)),
    rename: (id: string, text: string) => set((now) => rename(now, id, text)),
    sort: (order: string[]) => set((now) => sortBy(now, order)),
    remove: (gone: (e: Entry) => boolean, words: (n: number, first: string) => string) => {
      let taken: ReturnType<typeof take>['taken'] = [];
      set((now) => {
        const r = take(now, gone);
        taken = r.taken;
        return r.list;
      });
      const first = taken[0];
      if (first) notify.undo(words(taken.length, first.entry.text), () => set((now) => putBack(now, taken)));
    },
  };
}
export type Actions = ReturnType<typeof useActions>;

/** A real checkbox under a drawn box (`sr-only`, because several styles draw native ones their own way, at their own size). */
export function TickBox({ entry, onTick }: { entry: Entry; onTick: () => void }) {
  return (
    // the box stays 18px; its target is 30px
    <label data-fixed className="group/tick relative block size-[18px] shrink-0 cursor-pointer after:absolute after:-inset-1.5 after:content-['']">
      <input type="checkbox" aria-label={entry.text} checked={entry.done} onChange={onTick} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={cn(
          'grid size-full place-items-center rounded-sm border text-brand-foreground transition-[background-color,border-color,scale] duration-200 group-active/tick:scale-90',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring',
          entry.done ? 'border-brand bg-brand' : 'border-muted-foreground/70 group-hover/tick:border-brand group-hover/tick:bg-brand-soft',
        )}
      >
        <Check
          className="size-3 transition-[stroke-dashoffset] duration-300 ease-out-expo"
          strokeWidth={3.5}
          style={{ strokeDasharray: 24, strokeDashoffset: entry.done ? 0 : 24 }}
        />
      </span>
    </label>
  );
}

/** The line runs through the words from left to right, over as many lines as there are. */
export function Struck({ entry }: { entry: Entry }) {
  return (
    <span
      className={cn('transition-[background-size,color] duration-300 ease-out-quart', entry.done && 'text-muted-foreground')}
      style={{
        backgroundImage: 'linear-gradient(currentColor, currentColor)',
        backgroundRepeat: 'no-repeat',
        backgroundPosition: '0 54%',
        backgroundSize: entry.done ? '100% 1px' : '0% 1px',
      }}
    >
      {entry.text}
    </span>
  );
}

const TEXT = 'min-w-0 flex-1 text-left text-[13px] leading-[18px] [overflow-wrap:anywhere]';

function Edit({ entry, onDone }: { entry: Entry; onDone: (text: string | null) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(entry.text);
  const closed = useRef(false);
  const close = (value: string | null) => {
    if (closed.current) return; // Enter closes it, and then so does the blur that follows
    closed.current = true;
    onDone(value);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: as tall as its text, after every change of it
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  useEffect(() => {
    const el = ref.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label="Edit item"
      dir="auto"
      value={text}
      maxLength={MAX_TEXT}
      onChange={(e) => setText(e.target.value.replace(/[\r\n]+/g, ' '))}
      onBlur={() => close(text)}
      onKeyDown={(e) => {
        if (isImeEvent(e.nativeEvent)) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          close(text);
        } else if (e.key === 'Escape') {
          e.stopPropagation();
          close(null);
        }
      }}
      className={cn(TEXT, 'block resize-none overflow-hidden bg-transparent outline-none')}
    />
  );
}

/** The rows: tick, click to edit, drag to reorder, remove. */
export function Items({ list, actions, columns = 1, narrow, tight }: { list: List; actions: Actions; columns?: number; narrow: boolean; tight?: boolean }) {
  const still = useMotionOff();
  const [editing, setEditing] = useState<string | null>(null);
  const sort = useSort(
    list.items.map((i) => i.id),
    actions.sort,
    still,
  );
  const by = new Map(list.items.map((i) => [i.id, i]));
  const removed = (_: number, text: string) => `Removed “${text.length > 40 ? `${text.slice(0, 40)}…` : text}”`;
  return (
    <>
      <ul
        ref={sort.list}
        aria-label="Items"
        className="relative grid items-start gap-x-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } as CSSProperties}
      >
        {sort.order.map((id) => {
          const e = by.get(id);
          if (!e) return null;
          const edit = editing === id;
          return (
            <li
              key={id}
              {...sort.row(id)}
              className={cn(
                'group/row relative flex select-none items-start gap-2.5 rounded-md px-1 transition-[background-color,box-shadow]',
                tight ? 'py-1' : 'py-1.5',
                !edit && 'pointer-coarse:pr-[54px]', // the buttons are always there for a finger: beside the words, not on them
                sort.held === id ? 'z-10 bg-popover shadow-lg ring-1 ring-border ring-inset' : 'hover:bg-accent/60 focus-within:bg-accent/60',
              )}
            >
              <TickBox entry={e} onTick={() => actions.tick(e)} />
              {edit ? (
                <Edit
                  entry={e}
                  onDone={(text) => {
                    setEditing(null);
                    if (text === null || text.trim() === e.text) return;
                    if (text.trim()) actions.rename(id, text);
                    else actions.remove((x) => x.id === id, removed);
                  }}
                />
              ) : (
                <button
                  type="button"
                  dir="auto"
                  title="Click to edit"
                  aria-label={`Edit ${e.text}`}
                  onClick={() => setEditing(id)}
                  className={cn(TEXT, 'cursor-text')}
                >
                  <Struck entry={e} />
                </button>
              )}
              {!edit && (
                <span
                  className={cn(
                    'absolute right-0.5 flex rounded-md border bg-popover opacity-0 shadow-xs transition-opacity',
                    'focus-within:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100',
                    tight ? 'top-px' : 'top-[3px]',
                    sort.held && 'invisible',
                  )}
                >
                  {list.items.length > 1 && (
                    <button
                      type="button"
                      {...sort.grip(id)}
                      aria-label={`Move ${e.text}: arrow keys, or drag`}
                      className={cn(
                        'grid h-6 w-5 cursor-grab place-items-center rounded-sm text-muted-foreground hover:text-foreground',
                        // the mouse can take a row anywhere, so in a narrow list the grip is only there for keys and fingers
                        narrow && 'w-0 overflow-hidden focus-visible:w-5 pointer-coarse:w-6',
                      )}
                    >
                      <GripVertical className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    data-fixed
                    aria-label={`Remove ${e.text}`}
                    onClick={() => actions.remove((x) => x.id === id, removed)}
                    className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="sr-only" aria-live="polite">
        {sort.said}
      </p>
    </>
  );
}

/** The line under the last item. */
export function AddRow({
  list,
  actions,
  narrow,
  tight,
  autoFocus,
  onClose,
}: {
  list: List;
  actions: Actions;
  narrow: boolean;
  tight?: boolean;
  autoFocus?: boolean;
  onClose?: () => void;
}) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const { done } = progressOf(list);
  const full = list.items.length >= MAX_ENTRIES;
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const more = e.clipboardData.getData('text/plain');
    if (!/[\r\n]/.test(more.trim())) return;
    e.preventDefault();
    const { selectionStart, selectionEnd, value } = e.currentTarget;
    const all = value.slice(0, selectionStart ?? value.length) + more + value.slice(selectionEnd ?? value.length);
    if (actions.add(all)) setText('');
  };
  const clear = () =>
    actions.remove(
      (e) => e.done,
      (n) => `Cleared ${pluralize(n, 'done item')}`,
    );
  return (
    <div
      className={cn('flex shrink-0 items-center gap-2.5 rounded-md px-1 transition-colors focus-within:bg-accent/60 hover:bg-accent/40', tight ? 'h-7' : 'h-8')}
    >
      <Plus className="size-[18px] shrink-0 p-px text-muted-foreground" aria-hidden="true" />
      <input
        ref={input}
        aria-label="Add an item"
        placeholder={full ? 'The list is full' : 'Add an item'}
        dir="auto"
        disabled={full}
        value={text}
        maxLength={MAX_TEXT}
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onPaste={paste}
        onBlur={() => !text.trim() && onClose?.()}
        onKeyDown={(e) => {
          if (isImeEvent(e.nativeEvent)) return;
          if (e.key === 'Enter' && actions.add(text)) setText('');
          if (e.key === 'Escape' && (text || onClose)) {
            e.stopPropagation();
            setText('');
            onClose?.();
          }
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
      />
      {done > 0 &&
        !text &&
        !onClose &&
        (narrow ? (
          <IconButton label={`Clear ${done} done`} size="icon-xs" onClick={clear} className="-mr-1">
            <ListX />
          </IconButton>
        ) : (
          <Button size="xs" variant="ghost" onClick={clear} className="-mr-1">
            Clear {done} done
          </Button>
        ))}
    </div>
  );
}
