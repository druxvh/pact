import { CalendarClock, CalendarPlus, Pencil, X } from 'lucide-react';
import { type ReactElement, useId, useState } from 'react';
import { Button, IconButton, Input, Label, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { daysUntil, useHomeLayoutStore } from '@/features/home/layout';
import { clamp, type Dots, dotGrid, inWeeks, longDate } from '@/features/home/widgets/canvasLogic';
import { FitText } from '@/features/home/widgets/FitText';
import { addDays } from '@/features/home/widgets/mainFocus';
import { useRoom } from '@/features/home/widgets/useRoom';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { pluralize } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';

const MAX_TITLE = 40;

/**
 * The date. A year is typed digit by digit and the browser reports every step ("0002" on the way to "2027"), and a half-typed or emptied field as nothing:
 * only a whole year counts as chosen, and an emptied field once it is left, or the form would close under the person's hands.
 */
function DateInput({ id }: { id: string }) {
  const date = useHomeLayoutStore((s) => s.countdown.date);
  const setCountdown = useHomeLayoutStore((s) => s.setCountdown);
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      id={id}
      type="date"
      max="9999-12-31"
      value={typed ?? date ?? ''}
      onChange={(e) => {
        const v = e.target.value;
        const whole = /^[1-9]\d{3}-/.test(v);
        setTyped(whole ? null : v);
        if (whole) setCountdown({ date: v });
      }}
      onBlur={() => {
        if (typed === '') setCountdown({ date: null });
        setTyped(null);
      }}
    />
  );
}

/** Days until (or since) a date you choose — set it once, and it keeps counting on every new tab. */
export function CountdownWidget() {
  return useWidgetPlace().canvas ? <CountdownCanvas /> : <CountdownSimple />;
}

function CountdownSimple() {
  const countdown = useHomeLayoutStore((s) => s.countdown);
  const setCountdown = useHomeLayoutStore((s) => s.setCountdown);
  const [editing, setEditing] = useState(false);
  useDayKey(); // the count is worked out from the clock: this re-renders it when midnight passes
  const days = daysUntil(countdown.date);
  const showForm = editing || days === null;

  if (showForm) {
    return (
      <WidgetCard
        icon={CalendarClock}
        title="Countdown"
        action={
          days !== null ? (
            <IconButton label="Cancel" size="icon-xs" onClick={() => setEditing(false)}>
              <X />
            </IconButton>
          ) : undefined
        }
      >
        <div className="flex flex-1 flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div>
              <Label htmlFor="cd-title">What are you counting down to?</Label>
              <Input
                id="cd-title"
                value={countdown.title}
                maxLength={MAX_TITLE}
                placeholder="Holiday, launch, birthday…"
                onChange={(e) => setCountdown({ title: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="cd-date">Date</Label>
              <DateInput id="cd-date" />
            </div>
          </div>
          {days !== null && (
            <Button variant="primary" size="sm" className="self-end" onClick={() => setEditing(false)}>
              Done
            </Button>
          )}
        </div>
      </WidgetCard>
    );
  }

  const n = Math.abs(days);
  return (
    <WidgetCard
      icon={CalendarClock}
      title="Countdown"
      action={
        <IconButton label="Edit countdown" size="icon-xs" onClick={() => setEditing(true)}>
          <Pencil />
        </IconButton>
      }
    >
      <div className="flex flex-1 flex-col justify-between gap-3">
        <div>
          <p className="tabular text-4xl font-light leading-none tracking-tight">{days === 0 ? 'Today' : n}</p>
          <p className="mt-1.5 text-[13px] text-muted-foreground">{days === 0 ? 'is the day' : `${n === 1 ? 'day' : 'days'} ${days > 0 ? 'to go' : 'ago'}`}</p>
        </div>
        <p className="truncate text-[15px] font-medium" title={countdown.title}>
          {countdown.title.trim() || pluralize(n, 'day')}
        </p>
      </div>
    </WidgetCard>
  );
}

// ── the custom Home ──────────────────────────────────────────────────────────

function Form({ onDone }: { onDone: () => void }) {
  const countdown = useHomeLayoutStore((s) => s.countdown);
  const setCountdown = useHomeLayoutStore((s) => s.setCountdown);
  const id = useId();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onDone();
      }}
    >
      <div>
        <Label htmlFor={`${id}t`}>What are you counting down to?</Label>
        <Input
          id={`${id}t`}
          dir="auto"
          value={countdown.title}
          maxLength={MAX_TITLE}
          placeholder="Holiday, launch, birthday…"
          autoComplete="off"
          onChange={(e) => setCountdown({ title: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor={`${id}d`}>Date</Label>
        <DateInput id={`${id}d`} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="sm">
          Done
        </Button>
      </div>
    </form>
  );
}

/** One dot for every day that is left, the next one in front; a row is a week as long as the weeks fit. */
function DayDots({ days, grid }: { days: number; grid: Dots }) {
  const size = Math.max(4, Math.round(grid.pitch * 0.62));
  return (
    <div
      aria-hidden="true"
      className="grid shrink-0 justify-start"
      style={{ gridTemplateColumns: `repeat(${grid.cols}, ${grid.pitch}px)`, gridAutoRows: grid.pitch }}
    >
      {Array.from({ length: days }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: identical dots, counted
          key={i}
          className={i === 0 ? 'rounded-full bg-brand' : 'rounded-full bg-brand/30'}
          style={{ width: size, height: size }}
        />
      ))}
    </div>
  );
}

/** The number as large as the box allows; the form opens from a button, so it fits whatever the size. */
function CountdownCanvas() {
  const { preview, title: titled } = useWidgetPlace();
  const { w, h } = useRoom();
  const saved = useHomeLayoutStore((s) => s.countdown);
  const [open, setOpen] = useState(false);
  const today = useDayKey();
  const countdown = preview ? { title: 'Lisbon trip', date: addDays(today, 24) } : saved;
  const days = daysUntil(countdown.date);
  const name = countdown.title.trim();

  const editor = (trigger: ReactElement) => (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent align="end" className="w-64 p-3">
        <Form onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );

  if (days === null || !countdown.date) {
    const roomy = h >= 96;
    return (
      <WidgetCard icon={CalendarClock} title="Countdown">
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          {roomy && <p className="text-balance text-[13px] leading-snug text-muted-foreground">Days left until something you’re looking forward to.</p>}
          {editor(
            <Button variant={roomy ? 'primary' : 'soft'} size="sm">
              {w >= 134 && <CalendarPlus />}
              {w >= 110 ? 'Pick a date' : 'Set date'}
            </Button>,
          )}
        </div>
      </WidgetCard>
    );
  }

  const n = Math.abs(days);
  const number = days === 0 ? 'Today' : n.toLocaleString();
  const unit = days === 0 ? 'is the day' : `${n === 1 ? 'day' : 'days'} ${days > 0 ? 'to go' : 'ago'}`;
  const pencil = editor(
    <IconButton label="Edit countdown" size="icon-xs" tooltip={false}>
      <Pencil />
    </IconButton>,
  );
  const color = days === 0 ? 'text-brand-text' : undefined;

  // beside each other in a low box, under each other in a higher one
  if (h < 96) {
    const wide = w >= 420;
    const numberW = Math.min(w * (w >= 200 ? 0.4 : titled ? 0.44 : 0.34), h * 2.6);
    const grid = wide && days > 0 ? dotGrid(days, w - numberW - 250, h, 18) : null;
    return (
      <WidgetCard icon={CalendarClock} title="Countdown" action={pencil}>
        <div className="flex flex-1 items-center gap-3">
          <FitText line display fit={number} w={numberW} h={h} min={14} max={72} leading={1} className={color} />
          <div className="min-w-0 flex-1 leading-tight">
            <p dir="auto" className={wide && h >= 44 ? 'truncate text-base font-medium' : 'truncate text-[13px] font-medium'} title={name || undefined}>
              {name || unit}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {name ? unit : longDate(countdown.date, today)}
              {name && w >= 260 && ` · ${longDate(countdown.date, today)}`}
            </p>
          </div>
          {grid && <DayDots days={days} grid={grid} />}
          {!titled && pencil}
        </div>
      </WidgetCard>
    );
  }

  const side = w >= 380 && w > h * 1.35;
  const half = Math.round(w * 0.5);
  const edge = titled ? 0 : 32; // the pencil stands in the corner when there is no title row for it
  const beside = side && days > 0 ? dotGrid(days, w - half - 16 - edge, h, clamp(14, Math.floor((w - half - 16 - edge) / 7), 44)) : null;
  const main = beside ? half : w - edge;
  const nameSize = clamp(15, Math.round(Math.min(main / 12, h / 7)), 40);
  const nameH = name ? Math.ceil(nameSize * 1.3) : 0;
  const metaH = h >= 124 ? 20 : 0;
  // dots under the words need a box that is clearly taller than they are
  const under = !side && days > 0 && h >= 230 ? dotGrid(days, w, (h - nameH - metaH - 26) * 0.5, clamp(14, Math.floor(w / 7), 44)) : null;
  const dotsH = under ? Math.ceil(days / under.cols) * under.pitch + 16 : 0;
  const numberH = h - nameH - metaH - dotsH - 26;
  const weeks = inWeeks(days);
  return (
    <WidgetCard icon={CalendarClock} title="Countdown" action={pencil}>
      <div className="relative flex flex-1 items-center justify-between gap-4">
        <div className="flex h-full min-w-0 flex-col justify-between" style={{ width: main }}>
          <div>
            <FitText line display fit={number} w={main} h={numberH} min={24} max={340} leading={1} className={color} />
            <p className="mt-1 h-[22px] text-[13px] leading-[22px] text-muted-foreground">
              {unit}
              {weeks && main >= 230 && <span className="text-subtle-foreground"> · {weeks}</span>}
            </p>
          </div>
          {under && <DayDots days={days} grid={under} />}
          <div className="min-w-0">
            {name && (
              <p dir="auto" className="truncate font-medium tracking-tight" style={{ fontSize: nameSize, lineHeight: 1.3 }} title={name}>
                {name}
              </p>
            )}
            {metaH > 0 && <p className="truncate text-xs leading-5 text-muted-foreground">{longDate(countdown.date, today)}</p>}
          </div>
        </div>
        {beside && (
          <div style={{ marginRight: edge }}>
            <DayDots days={days} grid={beside} />
          </div>
        )}
        {!titled && <span className="absolute right-0 top-0">{pencil}</span>}
      </div>
    </WidgetCard>
  );
}
