import { Copy, Delete, X } from 'lucide-react';
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { plainResult } from '@/features/tools/lib/calc';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { isImeEvent } from '@/lib/hotkeys';
import { useWidgetData } from '../../data';
import { useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { useRoom } from '../crypto/room';
import { decimalMark } from '../currency/number';
import {
  type Calc,
  cleanTape,
  EMPTY,
  type Entry,
  fitted,
  isSum,
  type Key,
  keyFor,
  layout,
  MAX_TAPE,
  paste,
  press,
  pretty,
  shown,
  type Tape,
  use,
  work,
} from './logic';
import { meta } from './meta';

const DEMO: Tape = {
  tape: [
    { e: '1840÷4', v: '460' },
    { e: '68×1.2', v: '81.6' },
    { e: '249−15%', v: '211.65' },
    { e: '12.5×8', v: '100' },
    { e: '3×(14+7)', v: '63' },
    { e: '960÷24', v: '40' },
  ],
};
const DEMO_CALC: Calc = { expr: '1840÷4+15%', from: null, note: null };

type Pad = { key: Key; label: string; name?: string; tone?: 'op' | 'fn' | 'equals' };
const PAD: readonly Pad[] = [
  { key: 'clear', label: 'C', name: 'Clear', tone: 'fn' },
  { key: '()', label: '( )', name: 'Bracket', tone: 'fn' },
  { key: '%', label: '%', name: 'Percent', tone: 'fn' },
  { key: '÷', label: '÷', name: 'Divided by', tone: 'op' },
  { key: '7', label: '7' },
  { key: '8', label: '8' },
  { key: '9', label: '9' },
  { key: '×', label: '×', name: 'Times', tone: 'op' },
  { key: '4', label: '4' },
  { key: '5', label: '5' },
  { key: '6', label: '6' },
  { key: '−', label: '−', name: 'Minus', tone: 'op' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: '+', label: '+', name: 'Plus', tone: 'op' },
  { key: '0', label: '0' },
  { key: '.', label: '.', name: 'Decimal point' },
  { key: 'back', label: '', name: 'Backspace', tone: 'fn' },
  { key: '=', label: '=', name: 'Equals', tone: 'equals' },
];

export default function Widget({ id }: WidgetProps) {
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <Calculator id={id} />
    </WidgetCard>
  );
}

function Calculator({ id }: { id: string }) {
  const { w, h } = useRoom(true);
  const { preview } = useWidgetPlace();
  const [{ tape }, save] = useWidgetData(id, cleanTape, DEMO);
  const [calc, setCalc] = useState<Calc>(preview ? DEMO_CALC : EMPTY);
  const input = useRef<HTMLInputElement>(null);
  const box = layout(w, h);

  const apply = (next: Calc) => {
    if (next.from !== null && next !== calc && isSum(next.from)) {
      const entry: Entry = { e: next.from, v: next.expr.replace('−', '-') };
      save((t) => ({ tape: [entry, ...t.tape].slice(0, MAX_TAPE) }));
    }
    setCalc(next);
  };
  const hit = (key: Key) => apply(press(calc, key));

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || isImeEvent(e.nativeEvent)) return;
    const key = keyFor(e.key);
    // Escape on an empty calculator is somebody else's (it closes things)
    if (!key || (e.key === 'Escape' && !calc.expr)) return;
    e.preventDefault();
    e.stopPropagation();
    hit(key);
  };

  const live = work(calc.expr);
  const sum = isSum(calc.expr);
  const under = calc.note ?? (calc.from !== null ? `${pretty(calc.from)} =` : sum && live.ok ? `= ${shown(live.value)}` : '');
  const main = pretty(calc.expr) || '0';
  const big = fitted(main, box.pad.w - 4, box.screen * 0.62, 14);
  const small = Math.max(12, Math.min(20, box.screen * 0.24));

  // the end is what is being typed: keep it in sight
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text or size is what moves the end
  useEffect(() => {
    const el = input.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [main, big, box.pad.w]);

  const copy = () => {
    if (live.ok && !preview) void copyText(plainResult(live.value), 'Result copied');
  };

  const tapeView = box.tape && (
    <TapeList
      tape={tape}
      side={box.tape === 'side'}
      size={box.tapeSize}
      onUse={(v) => setCalc(use(calc, v))}
      onClear={() => save({ tape: [] })}
      input={input}
    />
  );

  return (
    <div className="flex min-h-0 flex-1" style={{ gap: 16 }}>
      {box.tape === 'side' && tapeView}
      <div className="flex min-h-0 shrink-0 flex-col" style={{ width: box.pad.w }}>
        {box.tape === 'top' && tapeView}
        <div className="group/screen relative flex shrink-0 flex-col justify-center" style={{ height: box.screen, marginBottom: box.gap }}>
          {/* A field nobody types letters into: it takes the keys (so the page's shortcuts leave them alone), pasting and a screen reader's attention. */}
          <input
            ref={input}
            readOnly
            inputMode="none"
            data-display={big >= 20 ? '' : undefined}
            value={main}
            aria-label="Calculation"
            aria-describedby={`${id}-under`}
            onKeyDown={onKeyDown}
            onPaste={(e: ClipboardEvent) => {
              e.preventDefault();
              setCalc(paste(calc, e.clipboardData.getData('text')));
            }}
            onCopy={(e) => {
              if (window.getSelection()?.toString() || !live.ok) return;
              e.preventDefault();
              e.clipboardData.setData('text/plain', plainResult(live.value));
            }}
            className={cn(
              'tabular w-full min-w-0 cursor-default bg-transparent text-right font-light leading-none tracking-tighter outline-none',
              !calc.expr && 'text-subtle-foreground',
            )}
            style={{ fontSize: big, height: box.screen * 0.66, textShadow: 'none' }}
          />
          <div className="flex items-center justify-end gap-1" style={{ height: box.screen * 0.34, fontSize: small }}>
            {live.ok && (sum || calc.from !== null) && (
              <IconButton
                label="Copy the result"
                size="icon-xs"
                className="-ml-1 mr-auto opacity-60 hover:opacity-100 focus-visible:opacity-100 group-hover/screen:opacity-100"
                onClick={copy}
              >
                <Copy />
              </IconButton>
            )}
            <p
              id={`${id}-under`}
              role="status"
              className={cn(
                'tabular min-w-0 truncate leading-tight',
                calc.note ? 'text-destructive-text' : calc.from !== null ? 'text-muted-foreground' : 'text-brand-text',
              )}
            >
              {under}
            </p>
          </div>
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-px bg-border transition-colors duration-150 group-focus-within/screen:h-0.5 group-focus-within/screen:bg-brand"
          />
        </div>
        <Keys gap={box.gap} w={box.pad.w} h={box.pad.h - 2} onKey={hit} input={input} />
      </div>
    </div>
  );
}

function Keys({ gap, w, h, onKey, input }: { gap: number; w: number; h: number; onKey: (k: Key) => void; input: React.RefObject<HTMLInputElement | null> }) {
  const [kw, kh] = [(w - gap * 3) / 4, (h - gap * 4) / 5];
  const font = Math.max(13, Math.min(34, Math.min(kw, kh) * 0.44));
  const mark = decimalMark();
  return (
    <div className="grid shrink-0 grid-cols-4 grid-rows-5" style={{ gap, height: h, marginTop: 2 }}>
      {PAD.map((k) => (
        <Button
          key={k.key}
          variant={k.tone === 'equals' ? 'primary' : k.tone === 'op' ? 'soft' : k.tone === 'fn' ? 'ghost' : 'secondary'}
          aria-label={k.name ?? k.label}
          // the field above takes every one of these from the keyboard: twenty stops for Tab would only be in the way
          tabIndex={-1}
          // a press keeps the keyboard where it was going: click 7, then type
          onMouseDown={(e) => {
            e.preventDefault();
            input.current?.focus({ preventScroll: true });
          }}
          onClick={() => onKey(k.key)}
          className="h-auto min-h-0 w-auto min-w-0 px-0 font-normal"
          style={{ fontSize: font }}
        >
          {k.key === 'back' ? <Delete style={{ width: font * 1.05, height: font * 1.05 }} /> : k.key === '.' ? mark : k.label}
        </Button>
      ))}
    </div>
  );
}

function TapeList({
  tape,
  side,
  size,
  onUse,
  onClear,
  input,
}: {
  tape: readonly Entry[];
  side: boolean;
  size: number;
  onUse: (v: string) => void;
  onClear: () => void;
  input: React.RefObject<HTMLInputElement | null>;
}) {
  const big = size > 260;
  return (
    <section
      aria-label="Tape"
      className={cn('relative flex min-h-0 min-w-0 flex-col', side ? 'border-r pr-3' : 'mb-1.5 border-b pb-1.5')}
      style={side ? { width: size } : { height: size - 6 }}
    >
      {tape.length === 0 ? (
        <p className="m-auto max-w-44 text-pretty text-center text-xs text-muted-foreground">Results land here. Tap one to use it again.</p>
      ) : (
        <>
          {/* newest at the bottom, next to the keys, like paper */}
          <ul className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
            {tape.map((t, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a log whose lines may repeat
              <li key={`${tape.length - i}`} className="shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onUse(t.v);
                    input.current?.focus({ preventScroll: true });
                  }}
                  aria-label={`Use ${shown(Number(t.v))}, from ${pretty(t.e)}`}
                  className={cn(
                    'tabular flex w-full items-center justify-end gap-2 rounded-md px-1.5 text-right hover:bg-accent',
                    big ? 'h-9 text-[15px]' : 'h-7 text-[13px]',
                  )}
                >
                  <span className={cn('min-w-0 truncate text-muted-foreground', big ? 'text-[13px]' : 'text-xs')}>{pretty(t.e)}</span>
                  <span className="shrink-0 font-medium">{shown(Number(t.v))}</span>
                </button>
              </li>
            ))}
          </ul>
          <IconButton
            label="Clear the tape"
            size="icon-xs"
            side="right"
            onClick={onClear}
            className="absolute left-0 top-0 opacity-50 hover:opacity-100 focus-visible:opacity-100"
          >
            <X />
          </IconButton>
        </>
      )}
    </section>
  );
}
