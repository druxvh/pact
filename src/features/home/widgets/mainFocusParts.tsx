import { motion } from 'motion/react';
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { entryFor, type FocusEntry, previousEntry, streak } from '@/features/home/widgets/mainFocus';
import { useMainFocusStore } from '@/features/home/widgets/mainFocusStore';
import { useTimerStore } from '@/features/timer/store';
import { cn } from '@/lib/cn';
import { ease, spring } from '@/lib/motion';
import { useDayKey } from '@/lib/useDayKey';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';

const CONFETTI = ['bg-brand', 'bg-success', 'bg-warning', 'bg-brand', 'bg-success', 'bg-warning', 'bg-brand', 'bg-success'] as const;

/** A small burst of dots and a ring around the check — played once when today's focus is completed. */
function Celebration() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
      <motion.span
        className="absolute size-7 rounded-full border-2 border-brand"
        initial={{ scale: 1, opacity: 0.7 }}
        animate={{ scale: 2.4, opacity: 0 }}
        transition={{ duration: 0.55, ease: ease.outExpo }}
      />
      {CONFETTI.map((tone, i) => {
        const angle = (i / CONFETTI.length) * Math.PI * 2 - Math.PI / 2;
        return (
          <motion.span
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed ring of identical dots
            key={i}
            className={cn('absolute size-1.5 rounded-full', tone)}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: Math.cos(angle) * 30, y: Math.sin(angle) * 30, opacity: 0, scale: 0.3 }}
            transition={{ duration: 0.65, ease: ease.outExpo, delay: 0.04 }}
          />
        );
      })}
    </span>
  );
}

export function CheckButton({
  id = 'main-focus-check',
  size,
  done,
  celebrate,
  onToggle,
}: {
  id?: string;
  /** Its diameter on the custom Home, px (28 otherwise). */
  size?: number;
  done: boolean;
  celebrate: boolean;
  onToggle: () => void;
}) {
  return (
    <motion.button
      id={id}
      type="button"
      aria-pressed={done}
      aria-label={done ? 'Main focus done. Press to undo' : 'Mark main focus as done'}
      onClick={onToggle}
      whileTap={{ scale: 0.88 }}
      transition={spring.snappy}
      className={cn(
        'relative grid shrink-0 place-items-center rounded-full border-2 outline-offset-2 transition-colors duration-200',
        size ? undefined : 'mt-0.5 size-7',
        done ? 'border-brand bg-brand text-brand-foreground' : 'border-input hover:border-brand hover:bg-brand-soft',
      )}
      style={size ? { width: size, height: size } : undefined}
    >
      <svg viewBox="0 0 24 24" fill="none" className={size ? 'size-[58%]' : 'size-4'} aria-hidden="true">
        <motion.path
          d="M5 12.5l4.5 4.5L19 7.5"
          stroke="currentColor"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
          transition={{ duration: 0.28, ease: ease.outQuart, delay: done ? 0.06 : 0 }}
        />
      </svg>
      {celebrate && <Celebration />}
    </motion.button>
  );
}

/** Everything the widget does, for both homes. `demo` (the gallery) stands in for the person's own days: nothing is saved then. */
export function useMainFocus(demo?: (day: string) => FocusEntry[]) {
  const day = useDayKey();
  const saved = useMainFocusStore((s) => s.entries);
  const entries = useMemo(() => demo?.(day) ?? saved, [demo, day, saved]);
  const setToday = useMainFocusStore((s) => s.setToday);
  const toggleToday = useMainFocusStore((s) => s.toggleToday);
  const signedIn = useAuthStore(selectSignedIn);
  const timerStatus = useTimerStore((s) => s.status);
  const motionOff = useMotionOff();

  const entry = entryFor(entries, day);
  const earlier = previousEntry(entries, day);
  const days = streak(entries, day);
  const done = Boolean(entry?.doneAt);

  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [celebrating, setCelebrating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusTo = useRef<string | null>(null);

  // Only move focus because of something the person just did — never on page load, where `/` and the search box own the keyboard.
  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  const showForm = !entry || editing;
  // The form disappears when it's submitted or cancelled; hand focus to the control that replaces it instead of dropping it on <body>.
  useEffect(() => {
    if (showForm || !returnFocusTo.current) return;
    document.getElementById(returnFocusTo.current)?.focus();
    returnFocusTo.current = null;
  }, [showForm]);

  useEffect(() => {
    if (!celebrating) return;
    const t = window.setTimeout(() => setCelebrating(false), 1000);
    return () => window.clearTimeout(t);
  }, [celebrating]);

  const stopEditing = (focusId: string) => {
    returnFocusTo.current = focusId;
    setEditing(false);
  };

  return {
    day,
    entries,
    entry,
    earlier,
    days,
    done,
    editing,
    showForm,
    text,
    setText,
    inputRef,
    celebrating,
    motionOff,
    timerStatus,
    /** A focus session can be started for it (the Focus timer needs an account). */
    canStart: signedIn && !done && Boolean(entry),
    edit: () => {
      setText(entry?.text ?? '');
      setEditing(true);
    },
    cancel: () => stopEditing('main-focus-edit'),
    submit: (e: FormEvent) => {
      e.preventDefault();
      if (demo) return;
      setToday(text);
      stopEditing(editing ? 'main-focus-edit' : 'main-focus-check');
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Escape' && entry) {
        e.stopPropagation();
        stopEditing('main-focus-edit');
      }
    },
    toggle: () => {
      if (demo) return;
      toggleToday();
      // Celebrate completing it, not un-completing; and not for people who asked for less motion.
      if (!done && !motionOff) setCelebrating(true);
    },
  };
}
