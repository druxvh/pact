import { Check, Flame, Pencil, Target, Timer } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Button, IconButton, Input } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { MainFocusCanvas } from '@/features/home/widgets/MainFocusCanvas';
import { MAX_FOCUS_CHARS, relativeDay } from '@/features/home/widgets/mainFocus';
import { CheckButton, useMainFocus } from '@/features/home/widgets/mainFocusParts';
import { startFocusSession } from '@/features/home/widgets/mainFocusStore';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { pluralize } from '@/lib/format';

/**
 * One intention for the day. Works without an account (it only ever touches this device); the "start a focus session"
 * shortcut appears for signed-in people only, because the Focus timer needs an account.
 */
export function MainFocusWidget() {
  return useWidgetPlace().canvas ? <MainFocusCanvas /> : <MainFocusSimple />;
}

function MainFocusSimple() {
  const f = useMainFocus();
  const { day, entry, earlier, days, done, editing, showForm, text, setText, inputRef, motionOff, timerStatus } = f;

  const streakBadge =
    days > 0 ? (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-text" title={`${pluralize(days, 'day')} in a row`}>
        <Flame className="size-3.5" aria-hidden="true" />
        {days}
        <span className="sr-only"> {days === 1 ? 'day' : 'days'} in a row</span>
      </span>
    ) : undefined;

  return (
    <WidgetCard icon={Target} title="Main focus" action={streakBadge}>
      {showForm ? (
        <form onSubmit={f.submit} className="flex flex-1 flex-col justify-between gap-3">
          <div>
            <label htmlFor="main-focus-input" className="block text-[15px] font-medium leading-snug">
              What’s your main focus today?
            </label>
            <p className="mb-2.5 mt-0.5 text-[13px] leading-snug text-muted-foreground">One thing that would make today a good day.</p>
            <Input
              id="main-focus-input"
              dir="auto"
              ref={inputRef}
              value={text}
              maxLength={MAX_FOCUS_CHARS}
              placeholder="e.g. Finish the project outline"
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={f.onKeyDown}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-xs text-subtle-foreground">
              {earlier && !editing ? (
                <>
                  {relativeDay(earlier.day, day)}: {earlier.text}
                  {earlier.doneAt ? ' ✓' : ''}
                </>
              ) : null}
            </span>
            <div className="flex shrink-0 gap-1.5">
              {editing && (
                <Button type="button" variant="ghost" size="sm" onClick={f.cancel}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="primary" size="sm" disabled={text.trim() === ''}>
                {editing ? 'Save' : 'Set focus'}
              </Button>
            </div>
          </div>
        </form>
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckButton done={done} celebrate={f.celebrating} onToggle={f.toggle} />
            <div className="min-w-0 flex-1">
              <p
                dir="auto"
                className={cn(
                  'break-words text-[15px] font-medium leading-snug transition-colors duration-300',
                  done && 'text-muted-foreground line-through decoration-brand/70',
                )}
              >
                {entry?.text}
              </p>
              <AnimatePresence initial={false} mode="wait">
                <motion.p
                  key={done ? 'done' : 'open'}
                  initial={motionOff ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="mt-1 flex items-center gap-1 text-xs text-subtle-foreground"
                >
                  {done ? (
                    <>
                      <Check className="size-3 text-brand-text" aria-hidden="true" />
                      {days > 1 ? `Done — ${days} days in a row` : 'Done. Nice work.'}
                    </>
                  ) : (
                    'Check it off when it’s done.'
                  )}
                </motion.p>
              </AnimatePresence>
            </div>
            {!done && (
              <IconButton id="main-focus-edit" label="Edit main focus" size="icon-sm" onClick={f.edit}>
                <Pencil />
              </IconButton>
            )}
          </div>

          <div className="flex items-end justify-between gap-2">
            <p className="min-w-0 truncate text-xs text-muted-foreground">
              {earlier ? (
                <>
                  {relativeDay(earlier.day, day)}: {earlier.text}
                  {earlier.doneAt ? ' ✓' : ''}
                </>
              ) : null}
            </p>
            {f.canStart && entry && (
              <Button variant={timerStatus === 'running' ? 'soft' : 'primary'} size="sm" onClick={() => startFocusSession(entry.text)}>
                <Timer />
                {timerStatus === 'running' ? 'Open timer' : 'Start a focus session'}
              </Button>
            )}
          </div>
        </div>
      )}
    </WidgetCard>
  );
}
