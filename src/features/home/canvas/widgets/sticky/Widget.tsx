import { type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useWidgetData } from '../../data';
import { padOf, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { COLOR_LABEL, COLORS, type Color, cleanNote, fitType, MAX_NOTE, maxType, merge, type Note, nextColor } from './logic';
import { meta } from './meta';
import './sticky.css';

type Config = { color: Color; name: string };

const DEMO: Note = { text: 'Call Mum\nabout Sunday' };
const SAVE_AFTER = 400;

/** What is being written: saved a moment after the last key, and at once when the field is left, the tab is hidden or closed, or the widget goes. */
function useDraft(id: string): [string, (text: string) => void, () => void] {
  const [note, set] = useWidgetData(id, cleanNote, DEMO);
  const [draft, setDraft] = useState<string | null>(null);
  const waiting = useRef<string | null>(null);
  const base = useRef(''); // the note as it was when this bit of writing began
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const text = waiting.current;
    if (text === null) return;
    waiting.current = null;
    set((now) => cleanNote({ text: merge(base.current, text, now.text) })); // another tab may have written in it meanwhile
    setDraft(null);
  }, [set]);
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, [flush]);
  const write = (text: string) => {
    const kept = text.slice(0, MAX_NOTE);
    if (waiting.current === null) base.current = note.text;
    waiting.current = kept;
    setDraft(kept);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_AFTER);
  };
  return [draft ?? note.text, write, flush];
}

/** Counts up when a font arrives or the style (and so the typeface) changes: then the words have to be measured again. */
function useTypeface(): number {
  const [n, bump] = useState(0);
  const style = useAppearanceStore((s) => s.style);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the new style's font applies after this render
  useEffect(() => {
    const again = () => bump((x) => x + 1);
    const frame = requestAnimationFrame(again);
    document.fonts?.addEventListener?.('loadingdone', again);
    return () => {
      cancelAnimationFrame(frame);
      document.fonts?.removeEventListener?.('loadingdone', again);
    };
  }, [style]);
  return n;
}

function useFit(ref: RefObject<HTMLTextAreaElement | null>, text: string, w: number, h: number): void {
  const typeface = useTypeface();
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again whenever one of these changes what fits
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const at = el.scrollTop;
    // a word that would have to be broken counts as not fitting
    el.style.overflowWrap = 'normal';
    const set = (px: number) => {
      el.style.fontSize = `${px}px`;
      el.style.lineHeight = px > 24 ? '1.2' : px > 17 ? '1.3' : '1.35';
    };
    const px = fitType(text.length > 1200 ? 0 : maxType(w, h), (size) => {
      set(size);
      return el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth;
    });
    set(px);
    el.style.overflowWrap = 'anywhere';
    el.style.overflowY = el.scrollHeight > el.clientHeight + 1 ? 'auto' : 'hidden';
    el.scrollTop = at;
  }, [ref, text, w, h, typeface]);
}

function Writing({ id, label, w, h, className }: { id: string; label: string; w: number; h: number; className?: string }) {
  const [text, write, flush] = useDraft(id);
  const ref = useRef<HTMLTextAreaElement>(null);
  useFit(ref, text, w, h);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      dir="auto"
      placeholder="Write something"
      value={text}
      maxLength={MAX_NOTE}
      spellCheck={false}
      onChange={(e) => write(e.target.value)}
      onBlur={flush}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.blur();
      }}
      // the caret says where one is, and a ring round the whole sheet would look like an error
      className={cn('block size-full resize-none bg-transparent font-medium tracking-tight text-inherit outline-none', className)}
    />
  );
}

export default function Widget({ id, config, setConfig }: WidgetProps<Config>) {
  const { frame, title, w, h } = useWidgetPlace();
  const name = config.name.trim() || meta.label;
  const small = w < 150 || h < 110;
  const pad = w < 110 || h < 80 ? 8 : small ? 10 : 16;
  const head = title && (frame !== 'card' || h - pad * 2 - 24 >= 18) ? 24 : 0; // never the name instead of the note

  if (frame !== 'card') {
    // no sheet: the words alone, or on a pane of glass tinted like their paper
    const glass = frame === 'glass';
    const tight = glass && pad === 8;
    const inset = glass ? padOf({ frame, w, h }) * 2 + 2 : 0;
    return (
      <div className={cn('sticky-paper sticky-loose relative h-full rounded-lg', `sticky-${config.color}`)}>
        {glass && <div className="pointer-events-none absolute inset-0 rounded-lg opacity-20" style={{ background: 'var(--paper)' }} />}
        <WidgetCard icon={meta.icon} title={name} className={cn('relative', tight && 'p-[7px]!')}>
          <Writing id={id} label={name} w={w - (tight ? 16 : inset)} h={h - (tight ? 16 : inset) - head} className="placeholder:text-muted-foreground" />
        </WidgetCard>
      </div>
    );
  }

  const next = nextColor(config.color);
  return (
    <section aria-label={name} data-widget-frame="card" className={cn('sticky-paper relative h-full', `sticky-${config.color}`)}>
      <div className={cn('sticky-next absolute inset-px rounded-sm', `sticky-${next}`)} aria-hidden="true" />
      <div className="sticky-shadow absolute inset-0">
        <div className="sticky-sheet flex h-full flex-col rounded-sm" style={{ padding: pad }}>
          {head > 0 && <h2 className="mb-1 h-5 shrink-0 truncate text-[13px] font-semibold text-(--ink-soft)">{name}</h2>}
          <div className="min-h-0 flex-1">
            <Writing id={id} label={name} w={w - pad * 2} h={h - pad * 2 - head} className="placeholder:text-(--ink-soft)" />
          </div>
        </div>
        <div className="sticky-flap pointer-events-none absolute bottom-0 right-0" aria-hidden="true" />
      </div>
      <button
        type="button"
        aria-label={`Paper: ${COLOR_LABEL[config.color]}. Change to ${COLOR_LABEL[next]}`}
        title="Next colour"
        onClick={() => setConfig({ color: next })}
        className="sticky-peel absolute bottom-0 right-0 size-7 rounded-sm"
      />
    </section>
  );
}

export function Settings({ config, setConfig }: WidgetProps<Config>) {
  const group = useId();
  return (
    <fieldset className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <legend className="float-left text-[13px] font-medium">Paper</legend>
      <div className="flex flex-wrap gap-1.5">
        {COLORS.map((c) => (
          <label
            key={c}
            title={COLOR_LABEL[c]}
            className={cn(
              'sticky-paper grid size-6 cursor-pointer place-items-center rounded-full border border-foreground/20 bg-(--paper) outline-offset-2 transition-transform hover:scale-110',
              'has-checked:outline-2 has-checked:outline-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring',
              `sticky-${c}`,
            )}
          >
            <input
              type="radio"
              name={group}
              aria-label={COLOR_LABEL[c]}
              checked={config.color === c}
              onChange={() => setConfig({ color: c })}
              className="sr-only"
            />
            {c === 'theme' && <span className="text-[11px] font-semibold">Aa</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
