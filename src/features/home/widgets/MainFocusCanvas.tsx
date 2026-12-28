import { ArrowRight, Check, Flame, Pencil, Target, Timer, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, IconButton, Input } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { clamp, type FocusDay, focusDays } from '@/features/home/widgets/canvasLogic';
import { FitText } from '@/features/home/widgets/FitText';
import { addDays, type FocusEntry, MAX_FOCUS_CHARS, relativeDay } from '@/features/home/widgets/mainFocus';
import { CheckButton, useMainFocus } from '@/features/home/widgets/mainFocusParts';
import { startFocusSession } from '@/features/home/widgets/mainFocusStore';
import { useRoom } from '@/features/home/widgets/useRoom';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { pluralize } from '@/lib/format';

const DEMO_TEXT = [
  'Finish the project outline',
  'Send the proposal',
  'Tidy the budget',
  'Long run',
  'Read two chapters',
  'Call the bank',
  'Fix the bike',
  'Plan the week',
];
/** For the gallery: a good fortnight, with one day missed. */
const demoEntries = (day: string): FocusEntry[] =>
  Array.from({ length: 14 }, (_, i) => ({ day: addDays(day, -i), text: DEMO_TEXT[i % DEMO_TEXT.length] as string, doneAt: i === 0 || i === 6 ? null : 'x' }));

/** The last days as a row of dots: filled when that day's focus was done. */
function Days({ days, streak, size }: { days: FocusDay[]; streak: number; size: number }) {
  const done = days.filter((d) => d.state === 'done').length;
  return (
    <div
      role="img"
      aria-label={`Done on ${done} of the last ${days.length} days${streak ? `, ${pluralize(streak, 'day')} in a row` : ''}`}
      className="flex justify-between"
    >
      {days.map((d, i) => (
        <span key={d.day} className="flex flex-col items-center gap-1" title={d.text ? `${d.text}${d.state === 'done' ? ' ✓' : ''}` : undefined}>
          <span
            className={cn(
              'grid place-items-center rounded-full',
              d.state === 'done' ? 'bg-brand text-brand-foreground' : d.state === 'open' ? 'border-2 border-brand/45' : 'bg-muted',
            )}
            style={{ width: size, height: size }}
          >
            {d.state === 'done' && <Check strokeWidth={3} style={{ width: size * 0.55, height: size * 0.55 }} />}
          </span>
          <span className={cn('text-[11px] leading-4', i === days.length - 1 ? 'font-semibold text-foreground' : 'text-subtle-foreground')}>{d.letter}</span>
        </span>
      ))}
    </div>
  );
}

/** The day's intention on the custom Home: the sentence as large as the box allows, and what the last days looked like when there is room. */
export function MainFocusCanvas() {
  const { preview, title: titled } = useWidgetPlace();
  const { w, h } = useRoom();
  const f = useMainFocus(preview ? demoEntries : undefined);
  const { day, entries, entry, earlier, days, done, showForm, editing } = f;
  const id = (name: string) => (preview ? undefined : name); // (a picture in the gallery must not double the ids of the real one)
  const form = useRef<HTMLFormElement>(null);
  const [typing, setTyping] = useState(false);

  const flame =
    days > 0 ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand-text" title={`${pluralize(days, 'day')} in a row`}>
        <Flame className="size-3.5" aria-hidden="true" />
        {days}
        <span className="sr-only"> {days === 1 ? 'day' : 'days'} in a row</span>
      </span>
    ) : null;

  /** What the flame takes at the end of the line, when there is no title row for it. */
  const flameW = titled || days === 0 ? 0 : 20 + 8 * String(days).length;
  const narrow = w < 240;
  const low = h < 104;
  const dot = clamp(18, Math.round(Math.min(w / 14, h / 9)), 34);
  const many = w >= (dot + 8) * 14 ? 14 : 7;
  const strip =
    h >= 190 && w >= 150 && entries.length > 0 ? (
      <Days days={focusDays(entries, day, many)} streak={days} size={Math.min(dot, Math.floor(w / many) - 4)} />
    ) : null;
  const stripH = strip ? dot + 20 + 14 : 0;
  const before = earlier ? `${relativeDay(earlier.day, day)}: ${earlier.text}${earlier.doneAt ? ' ✓' : ''}` : '';

  if (showForm) {
    const question = h >= 58;
    const hint = h >= 128 && w >= 200;
    const spare = low ? h - 28 - 6 : h - 32 - stripH - (hint ? 22 : 0) - 10;
    const big = low ? 15 : clamp(15, Math.min(w / 14, h / 8), 34);
    return (
      <WidgetCard icon={Target} title="Main focus" action={flame ?? undefined}>
        <form ref={form} onSubmit={f.submit} className={cn('flex flex-1 flex-col', strip ? 'justify-between' : 'justify-center')}>
          <div className={cn('flex flex-col', low ? 'gap-1.5' : 'gap-2.5')}>
            {question && (
              <label htmlFor={id('main-focus-input')} className="block font-medium">
                <FitText fit="What’s your main focus today?" w={w} h={Math.max(18, spare)} min={12} max={big} className="tracking-tight" />
              </label>
            )}
            {hint && <p className="-mt-1.5 truncate text-[13px] leading-5 text-muted-foreground">{before || 'One thing that would make today a good day.'}</p>}
            <div className="flex items-center gap-1.5">
              <Input
                id={id('main-focus-input')}
                aria-label="Main focus today"
                dir="auto"
                ref={f.inputRef}
                value={f.text}
                maxLength={MAX_FOCUS_CHARS}
                placeholder={!question ? 'Main focus today' : w < 180 ? 'One thing…' : 'e.g. Finish the outline'}
                autoComplete="off"
                className={cn('min-w-0 flex-1', low && 'h-7 px-2 text-[13px]')}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                onChange={(e) => f.setText(e.target.value)}
                onKeyDown={f.onKeyDown}
              />
              {editing && (
                <IconButton type="button" label="Cancel" size="icon-sm" tooltip={false} onClick={f.cancel}>
                  <X />
                </IconButton>
              )}
              {narrow ? (
                // Enter does the same: in a small box the arrow only takes room once there is something to send
                (typing || f.text.trim() !== '') &&
                !editing && (
                  <IconButton type="submit" variant="primary" label="Set focus" size="icon-sm" tooltip={false} disabled={f.text.trim() === ''}>
                    <ArrowRight />
                  </IconButton>
                )
              ) : (
                <Button type="submit" variant="primary" size={low ? 'sm' : 'md'} disabled={f.text.trim() === ''}>
                  {editing ? 'Save' : 'Set focus'}
                </Button>
              )}
            </div>
          </div>
          {strip}
        </form>
      </WidgetCard>
    );
  }

  const text = entry?.text ?? '';
  const start = f.canStart && (
    <Button
      variant={f.timerStatus === 'running' ? 'soft' : 'primary'}
      size="sm"
      onClick={() => startFocusSession(text)}
      className={narrow ? 'w-full' : undefined}
    >
      <Timer />
      {f.timerStatus === 'running' ? 'Open timer' : narrow ? 'Start focus' : 'Start a focus session'}
    </Button>
  );
  const sentence = (tw: number, th: number, max: number) => {
    const words = (
      <FitText
        fit={text}
        w={tw}
        h={th}
        min={12}
        max={max}
        className={cn('font-medium tracking-tight transition-colors duration-300', done && 'text-muted-foreground line-through decoration-brand/70')}
      />
    );
    // the sentence is its own edit button: a pencil beside it would take the room of a word
    return done ? (
      <div title={text}>{words}</div>
    ) : (
      <button
        id={id('main-focus-edit')}
        type="button"
        aria-label={`Edit main focus: ${text}`}
        title={text}
        onClick={f.edit}
        className="group/edit relative block min-h-6 rounded-sm text-left outline-offset-4"
      >
        {words}
        <Pencil
          aria-hidden="true"
          className="absolute right-0 top-0 size-6 rounded-sm bg-card p-1.5 text-muted-foreground opacity-0 transition-opacity group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100"
        />
      </button>
    );
  };

  if (low) {
    const check = clamp(24, Math.round(h * 0.55), 40);
    const button = w >= 460 && start;
    const icon = !button && w >= 250 && f.canStart;
    return (
      <WidgetCard icon={Target} title="Main focus" action={flame ?? undefined}>
        <div className="flex flex-1 items-center gap-2.5">
          <CheckButton id={id('main-focus-check')} size={check} done={done} celebrate={f.celebrating} onToggle={f.toggle} />
          <div className="flex min-w-0 flex-1 items-center">{sentence(w - check - 12 - (button ? 190 : icon ? 38 : 0) - (flameW && flameW + 10), h, 24)}</div>
          {!titled && flame}
          {button}
          {icon && (
            <IconButton variant="soft" label="Start a focus session" size="icon-sm" onClick={() => startFocusSession(text)}>
              <Timer />
            </IconButton>
          )}
        </div>
      </WidgetCard>
    );
  }

  const room = h - stripH - 28 - 12;
  const beside = w >= 220; // the check in front of the sentence, or above it in a narrow box
  // as high as a line of the sentence at its largest, so the two sit on one line
  const check = clamp(26, Math.round(beside ? (Math.sqrt(w * room) / 7) * 1.25 : Math.min(w, h) * 0.17), 60);
  const th = beside ? room : room - check - 10;
  return (
    <WidgetCard icon={Target} title="Main focus" action={flame ?? undefined}>
      <div className="flex flex-1 flex-col justify-between">
        <div className={beside ? 'flex items-start gap-3.5' : 'flex flex-col items-start gap-2.5'} style={{ minHeight: room }}>
          <CheckButton id={id('main-focus-check')} size={check} done={done} celebrate={f.celebrating} onToggle={f.toggle} />
          {sentence(beside ? w - check - 14 - (flameW && flameW + 14) : w, th, clamp(17, Math.sqrt(w * th) / 7, 56))}
          {!titled && beside && <span className="ml-auto">{flame}</span>}
        </div>
        {strip}
        <div className="flex h-7 items-center justify-between gap-2">
          {(!narrow || !start) && (
            <p className="min-w-0 truncate text-xs text-muted-foreground" title={before || undefined}>
              {done ? (days > 1 ? `Done. ${days} days in a row` : 'Done. Nice work.') : before || (w >= 380 ? 'Check it off when it’s done.' : '')}
            </p>
          )}
          {start}
        </div>
      </div>
    </WidgetCard>
  );
}
