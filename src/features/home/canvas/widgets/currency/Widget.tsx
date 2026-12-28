import { ArrowUpDown, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { GroupLabel, IconButton, Input, Select } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { useWidgetData } from '../../data';
import { NeedsSetup, RemoteView } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { PickList } from '../crypto/PickList';
import { useRoom } from '../crypto/room';
import { Sparkline } from '../crypto/Sparkline';
import {
  amountOf,
  CURRENCIES,
  change,
  cleanSaved,
  currencyName,
  type History,
  historyUrl,
  isHistory,
  isRates,
  latestUrl,
  layout,
  MAX_TARGETS,
  money,
  percent,
  type Rates,
  rateText,
  readHistory,
  type Saved,
  shortDay,
  turn,
} from './logic';
import { meta } from './meta';

type Props = WidgetProps<{ from: string; to: string[] }>;

/** The ECB publishes once a working day, about 16:00 in Frankfurt. */
const TTL = 6 * 3_600_000;
const DEMO_RATES: Rates = { date: '2026-12-24', rates: { EUR: 0.93502, GBP: 0.78278, INR: 92.89, JPY: 161.95 } };
const DEMO_HISTORY: History = [
  0.91266, 0.91794, 0.91684, 0.92115, 0.92362, 0.92584, 0.92039, 0.922, 0.91912, 0.92123, 0.92421, 0.92989, 0.93171, 0.93423, 0.93362, 0.93423, 0.93397, 0.9338,
  0.93441, 0.93502,
].map((rate, i) => ({ day: `2026-12-${String(i + 5).padStart(2, '0')}`, rate }));
const NO_RATE = 'No rate';
/** A line this wide also has room for the currency's name. */
const NAMED = 280;
const DEMO_SAVED: Saved = { amount: '100' };

export default function Widget(props: Props) {
  const { from } = props.config;
  const to = props.config.to.filter((c) => c !== from);
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {to.length === 0 ? (
        <NeedsSetup id={props.id} button="Choose currencies">
          What should {from} be converted to?
        </NeedsSetup>
      ) : (
        <Converter {...props} from={from} to={to} />
      )}
    </WidgetCard>
  );
}

function Converter({ id, setConfig, from, to }: Props & { from: string; to: string[] }) {
  const { w, h } = useRoom();
  const field = useId();
  const [{ amount }, save] = useWidgetData(id, cleanSaved, DEMO_SAVED);
  const box = layout(w, h, to.length);
  const lineWidth = (box.w - 24 * (box.cols - 1)) / box.cols;
  const first = to[0] as string;
  const rates = useRemote<Rates>({
    key: `fx:${from}`,
    ttl: TTL,
    load: async (ask) => {
      const { date, rates: r } = await ask<Rates>(latestUrl(from));
      return { date, rates: r };
    },
    check: isRates,
    demo: DEMO_RATES,
  });
  const n = amountOf(amount);
  const swap = (next: string) => setConfig(turn(from, to, next));

  return (
    <RemoteView remote={rates} id={id} staleAfter={TTL * 2}>
      {({ date, rates: r }) => {
        const lines = to.map((code) => {
          const rate = r[code];
          return { code, text: rate === undefined ? NO_RATE : n === null ? '–' : money(n * rate, code) };
        });
        // one size for all, set by the longest amount
        const longest = Math.max(5, ...lines.map((l) => l.text.length));
        const font = Math.max(13, Math.min(box.row * 0.52, (lineWidth - (lineWidth > NAMED ? 150 : 48)) / (longest * 0.65), 56));
        return (
          <div className="flex min-h-0 flex-1 justify-between">
            <div className="flex min-h-0 flex-col" style={{ width: box.w }}>
              <div className="flex shrink-0 items-center gap-1.5 border-b" style={{ height: box.head }}>
                <label htmlFor={field} className="shrink-0 text-[13px] font-semibold" title={currencyName(from)}>
                  {from}
                </label>
                <input
                  id={field}
                  data-display
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  value={amount}
                  maxLength={40}
                  aria-label={`Amount in ${currencyName(from)}`}
                  aria-invalid={n === null}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const next = e.target.value;
                    save({ amount: next });
                  }}
                  placeholder="0"
                  className={cn(
                    'tabular h-full min-w-0 flex-1 bg-transparent text-right font-light leading-none tracking-tighter outline-none placeholder:text-subtle-foreground',
                    n === null && 'text-destructive-text',
                  )}
                  style={{ fontSize: Math.max(13, Math.min(box.head * 0.66, (box.w - 74) / Math.max(4, amount.length * 0.65))), textShadow: 'none' }}
                />
                <IconButton size="icon-xs" label={`Swap ${from} and ${first}`} onClick={() => swap(first)}>
                  <ArrowUpDown />
                </IconButton>
              </div>
              <ul
                className="mt-1 grid min-h-0 shrink-0 content-start gap-x-6 overflow-y-auto"
                style={{ height: box.list, gridTemplateColumns: `repeat(${box.cols}, minmax(0, 1fr))` }}
              >
                {lines.map((l) => (
                  <Line key={l.code} {...l} font={font} width={lineWidth} height={box.row} onPick={() => swap(l.code)} />
                ))}
              </ul>
              {box.chart?.where === 'below' && <Trend id={id} from={from} to={first} width={box.chart.w} height={box.chart.h} />}
              <p className="mt-auto flex shrink-0 items-end justify-between gap-2 text-[11px] leading-4 text-subtle-foreground" style={{ height: box.foot }}>
                <span className="shrink-0">ECB, {shortDay(date)}</span>
                {w >= 200 && r[first] !== undefined && (
                  <span className="tabular truncate">
                    1 {from} = {rateText(r[first])} {first}
                  </span>
                )}
              </p>
            </div>
            {box.chart?.where === 'beside' && <Trend id={id} from={from} to={first} width={box.chart.w} height={box.chart.h} beside />}
          </div>
        );
      }}
    </RemoteView>
  );
}

function Line({ code, text, font, width, height, onPick }: { code: string; text: string; font: number; width: number; height: number; onPick: () => void }) {
  return (
    <li style={{ height }}>
      <button
        type="button"
        onClick={onPick}
        aria-label={`${text}, ${currencyName(code)}. Convert from ${code}`}
        className="flex h-full w-full items-center gap-2 rounded-md text-left transition-colors hover:bg-accent"
      >
        <span className="shrink-0 text-[13px] font-medium">{code}</span>
        {width > NAMED && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{currencyName(code)}</span>}
        <span
          data-display={text !== NO_RATE && font >= 20 ? '' : undefined}
          className={cn('tabular ml-auto truncate font-light leading-tight tracking-tight', text === NO_RATE && 'text-muted-foreground')}
          style={{ fontSize: text === NO_RATE ? 13 : font, textShadow: 'none' }}
        >
          {text}
        </span>
      </button>
    </li>
  );
}

/** Thirty days of the first pair. Only asked for when there is room to draw it. */
function Trend({ id, from, to, width, height, beside }: { id: string; from: string; to: string; width: number; height: number; beside?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const history = useRemote<History>({
    key: `fx30:${from}-${to}`,
    ttl: TTL,
    load: async (ask) => readHistory(await ask(historyUrl(from, to, new Date())), to),
    check: isHistory,
    demo: DEMO_HISTORY,
  });
  return (
    <div className={cn('flex shrink-0 flex-col', !beside && 'mt-2.5')} style={{ height, width }}>
      <RemoteView remote={history} id={id} staleAfter={TTL * 8}>
        {(list) => {
          const point = at === null ? undefined : list[at];
          const last = list.at(-1) as History[number];
          const diff = change((list[0] as History[number]).rate, (point ?? last).rate);
          return (
            <>
              <p className="tabular flex h-4 shrink-0 items-center justify-between gap-2 text-[11px] leading-4 text-muted-foreground">
                <span className="truncate">{point ? shortDay(point.day) : `${to}, 30 days`}</span>
                <span className="shrink-0 text-foreground">{point ? rateText(point.rate) : percent(diff)}</span>
              </p>
              <Sparkline
                values={list.map((p) => p.rate)}
                width={width}
                height={height - 18}
                className="mt-0.5 text-brand-text"
                label={`${from} to ${to} over 30 days: ${percent(change((list[0] as History[number]).rate, last.rate))}`}
                onPoint={setAt}
              />
            </>
          );
        }}
      </RemoteView>
    </div>
  );
}

const byName = () => CURRENCIES.map((value) => ({ value, label: `${value} · ${currencyName(value)}` }));

export function Settings({ config: { from, to }, setConfig }: Props) {
  const [text, setText] = useState('');
  const needle = text.trim().toLowerCase();
  const rest = byName().filter((c) => c.value !== from && !to.includes(c.value) && c.label.toLowerCase().includes(needle));
  const full = to.length >= MAX_TARGETS;
  return (
    <div className="space-y-3">
      <div>
        <GroupLabel>Convert from</GroupLabel>
        <Select size="sm" aria-label="Convert from" value={from} onValueChange={(c) => setConfig(turn(from, to, c))} options={byName()} />
      </div>
      <PickList
        label="To"
        items={to.filter((c) => c !== from).map((c) => ({ id: c, code: c, name: currencyName(c) }))}
        onChange={(next) => setConfig({ to: next })}
        empty="Add at least one below."
      />
      {full ? (
        <p className="text-xs text-muted-foreground">That’s all {MAX_TARGETS}. Remove one to add another.</p>
      ) : (
        <div>
          <Input aria-label="Find a currency" placeholder="Find a currency" value={text} onChange={(e) => setText(e.target.value)} className="h-7" />
          <ul className="mt-1 max-h-36 overflow-y-auto">
            {rest.map((c) => (
              <li key={c.value}>
                <button
                  type="button"
                  onClick={() => {
                    setConfig({ to: [...to, c.value] });
                    setText('');
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-accent"
                >
                  <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{c.label}</span>
                </button>
              </li>
            ))}
            {rest.length === 0 && <li className="px-2 py-1 text-xs text-muted-foreground">No currency like that here.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
