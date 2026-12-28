import { Quote as QuoteIcon, Shuffle } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { clamp } from '@/features/home/widgets/canvasLogic';
import { FitText } from '@/features/home/widgets/FitText';
import { dayNumber, QUOTES, quoteOfTheDay } from '@/features/home/widgets/quotes';
import { useRoom } from '@/features/home/widgets/useRoom';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { useDayKey } from '@/lib/useDayKey';

/** One line to think about, the same all day and different tomorrow. Bundled — no network. */
export function QuoteWidget() {
  const { canvas } = useWidgetPlace();
  const day = useDayKey(); // a new quote when midnight passes under an open tab
  if (canvas) return <QuoteCanvas key={day} />; // (and tomorrow starts from its own quote, however many were leafed through today)
  const q = quoteOfTheDay();
  return (
    <WidgetCard icon={QuoteIcon} title="Quote of the day">
      <figure className="flex flex-1 flex-col justify-between gap-3">
        <blockquote className="text-[15px] leading-relaxed">{q.text}</blockquote>
        <figcaption className="text-[13px] text-muted-foreground">— {q.by}</figcaption>
      </figure>
    </WidgetCard>
  );
}

/** As large as the box allows, set like a page of a book. */
function QuoteCanvas() {
  const { title, preview } = useWidgetPlace();
  const { w, h } = useRoom();
  const [skip, setSkip] = useState(0);
  // the gallery always shows the same short one
  const q = preview ? QUOTES[20] : QUOTES[(((dayNumber(new Date()) + skip) % QUOTES.length) + QUOTES.length) % QUOTES.length];
  if (!q) return null;
  const small = h < 84 || w < 150;
  const beside = small && w >= 360; // the name at the end of the line instead of under it
  const mark = !small && h >= 170 ? clamp(24, Math.round(Math.min(w, h) / 8), 64) : 0;
  // (the smallest box needs all of it for the words; pointing at them says whose they are)
  const by = beside || h < 56 ? 0 : small ? 16 : 24;
  const gap = by === 0 ? 0 : small ? 2 : clamp(6, Math.round(h / 18), 20);
  const room = h - by - gap - (mark ? mark + gap : 0);
  const words = beside ? w - 150 : w;
  const another = (
    <IconButton label="Another quote" size="icon-xs" onClick={() => setSkip((n) => n + 1)}>
      <Shuffle />
    </IconButton>
  );
  return (
    <WidgetCard icon={QuoteIcon} title={w < 200 ? 'Quote' : 'Quote of the day'} action={small || !title ? undefined : another}>
      <figure
        className={beside ? 'flex flex-1 items-center justify-between gap-4' : 'flex flex-1 flex-col justify-center'}
        style={beside ? undefined : { gap }}
      >
        {mark > 0 && <QuoteIcon aria-hidden="true" className="shrink-0 fill-current text-brand-text" strokeWidth={0} style={{ width: mark, height: mark }} />}
        <blockquote key={q.text} className="animate-fade-up text-balance" title={by || beside ? undefined : `${q.text} — ${q.by}`}>
          <FitText
            fit={q.text}
            w={words}
            h={room}
            min={small ? 11 : 12}
            max={small ? 24 : clamp(18, Math.sqrt(w * h) / 8, 72)}
            leading={small ? 1.2 : 1.25}
            className="font-medium tracking-tight"
          />
        </blockquote>
        {beside ? (
          <figcaption className="min-w-0 truncate text-xs text-muted-foreground">{q.by}</figcaption>
        ) : by === 0 ? (
          <figcaption className="sr-only">{q.by}</figcaption>
        ) : (
          <figcaption className="flex shrink-0 items-center gap-2 text-muted-foreground" style={{ height: by }}>
            {!small && <span aria-hidden="true" className="h-px w-5 shrink-0 bg-brand" />}
            <span className={small ? 'truncate text-[11px] leading-4' : 'truncate text-[13px]'}>{q.by}</span>
            {!small && !title && <span className="ml-auto">{another}</span>}
          </figcaption>
        )}
      </figure>
    </WidgetCard>
  );
}
