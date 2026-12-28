import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GroupLabel, Input } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { CONSENT } from '@/lib/dataConsent';
import { visiblePoll } from '@/lib/visiblePoll';
import { useWidgetPlace } from '../../frame';
import { useApiKey } from '../../keys';
import { NeedsKey, NeedsSetup, RemoteView } from '../../RemoteView';
import { type Ask, RemoteError, useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { Change, WAY_CLASS } from '../crypto/Change';
import { question, wayOf } from '../crypto/logic';
import { PickList } from '../crypto/PickList';
import { useRoom } from '../crypto/room';
import { arrange, type Tiles } from '../crypto/tiles';
import {
  isOpen,
  isQuotes,
  isShares,
  MAX_SHARES,
  POPULAR,
  type Quote,
  quoteUrl,
  readQuote,
  readSearch,
  type Share,
  searchUrl,
  tradingHours,
  usd,
  within,
} from './logic';
import { meta } from './meta';

type Props = WidgetProps<{ symbols: Share[] }>;
const FOOT = 18;
const WHILE_OPEN = 3 * 60_000;
const WHILE_CLOSED = 60 * 60_000;

const demo = (id: string, price: number, pct: number, low: number, high: number): Quote => {
  const prev = price / (1 + pct / 100);
  return { id, price, pct, diff: price - prev, low, high, prev, t: 0 };
};
const DEMO: Quote[] = [
  demo('AAPL', 271.86, 0.84, 268.9, 272.75),
  demo('MSFT', 487.1, -0.31, 484.66, 490.4),
  demo('NVDA', 188.61, 2.12, 183.9, 189.33),
  demo('TSLA', 475.19, -1.76, 472.6, 486.9),
];

export default function Widget({ id, config }: Props) {
  const { preview } = useWidgetPlace();
  const apiKey = useApiKey('finnhub');
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {!apiKey && !preview ? (
        <NeedsKey id={id} provider="finnhub" />
      ) : config.symbols.length === 0 ? (
        <NeedsSetup id={id} button="Choose shares">
          Follow the shares you care about.
        </NeedsSetup>
      ) : (
        <Quotes id={id} shares={config.symbols} apiKey={apiKey ?? ''} />
      )}
    </WidgetCard>
  );
}

/** Finnhub answers one symbol at a time. One it won't answer for (not a US share, on the free plan) doesn't take the others with it;
 * one lost on the way does, so that the last prices stay and are soon asked for again. */
async function loadQuotes(ask: Ask, symbols: readonly string[], key: string): Promise<Quote[]> {
  const answers = await Promise.allSettled(symbols.map((s) => ask<unknown>(quoteUrl(s, key)).then((raw) => readQuote(s, raw))));
  const failed = answers.flatMap((a) => (a.status === 'rejected' ? [a.reason as unknown] : []));
  const limited = failed.find((e) => e instanceof RemoteError && e.problem === 'limited');
  if (limited) throw limited;
  const lost = failed.find((e) => !(e instanceof RemoteError && ['refused', 'forbidden', 'missing'].includes(e.problem)));
  if (lost) throw lost;
  if (failed.length === symbols.length) throw failed[0];
  return answers.flatMap((a) => (a.status === 'fulfilled' && a.value ? [a.value] : []));
}

/** Looks at the clock once a minute, so the opening bell is noticed. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => visiblePoll(() => setNow(Date.now()), 60_000), []);
  return now;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function Quotes({ id, shares, apiKey }: { id: string; shares: Share[]; apiKey: string }) {
  const { w, h } = useRoom();
  const { preview } = useWidgetPlace();
  const now = useNow();
  const ids = shares.map((s) => s.id).sort();
  const remote = useRemote<Quote[]>({
    key: `shares:${ids.join(',')}`,
    // (a little past the bell too, for the closing price)
    ttl: tradingHours(now) || tradingHours(now - 15 * 60_000) ? WHILE_OPEN : WHILE_CLOSED,
    load: (ask) => loadQuotes(ask, ids, apiKey),
    check: isQuotes,
    demo: DEMO,
    consent: CONSENT.widgetKey,
  });
  const box = arrange(shares.length, w, h - FOOT);
  // one size for all, set by the longest price
  const sizeFor = (quotes: Quote[]) => {
    const longest = Math.max(6, ...quotes.map((q) => usd(q.price).length));
    return Math.max(20, Math.min(104, box.h * 0.3, (box.w - 4) / (longest * 0.65)));
  };
  return (
    <RemoteView remote={remote} id={id} provider="finnhub" consent={CONSENT.widgetKey} staleAfter={WHILE_CLOSED * 2}>
      {(quotes) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <ul
            className="grid min-h-0 flex-1 content-start overflow-y-auto overflow-x-hidden"
            style={{ gridTemplateColumns: `repeat(${box.cols}, minmax(0, 1fr))`, columnGap: box.gap, rowGap: box.kind === 'card' ? box.gap : 0 }}
          >
            {shares.map((s) => (
              <li key={s.id} style={{ height: box.h }}>
                <Tile share={s} quote={quotes.find((q) => q.id === s.id)} box={box} font={sizeFor(quotes)} />
              </li>
            ))}
          </ul>
          <p className="flex shrink-0 items-end justify-between gap-2 text-[11px] leading-4 text-subtle-foreground" style={{ height: FOOT }}>
            <span className="truncate">Prices may be delayed</span>
            {w >= 240 && (
              <span className="shrink-0">
                {isOpen(now, quotes) || preview ? (remote.at && !preview ? `Market open, ${clock.format(remote.at)}` : 'Market open') : 'Market closed'}
              </span>
            )}
          </p>
        </div>
      )}
    </RemoteView>
  );
}

function Tile({ share, quote: q, box, font }: { share: Share; quote: Quote | undefined; box: Tiles; font: number }) {
  const card = box.kind === 'card';
  const name = (
    <span className="min-w-0 truncate" title={share.n || undefined}>
      <span className="text-[13px] font-semibold">{share.id}</span>
      {(card ? box.w >= 170 : box.w >= 330) && <span className="ml-1.5 text-xs text-muted-foreground">{share.n}</span>}
    </span>
  );
  if (!q) {
    return (
      <div className={cn('flex h-full gap-2', card ? 'flex-col' : 'items-center justify-between')}>
        {name}
        <span className="text-xs text-muted-foreground">No price</span>
      </div>
    );
  }
  const text = usd(q.price);
  if (card) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-5 items-center justify-between gap-2">
          {name}
          <Change value={q.pct} />
        </div>
        <p data-display className="tabular shrink-0 truncate font-light leading-snug tracking-tighter" style={{ fontSize: font, textShadow: 'none' }}>
          {text}
        </p>
        <div className="mt-auto pb-1">
          <Range q={q} />
          <p className="tabular mt-1.5 flex justify-between gap-2 text-[11px] leading-none text-muted-foreground">
            <span>{usd(q.low)}</span>
            {box.w >= 210 && <span className="text-subtle-foreground">Today</span>}
            <span>{usd(q.high)}</span>
          </p>
        </div>
      </div>
    );
  }
  if (box.h >= 64 && box.w < 200) {
    return (
      <div className="flex h-full flex-col justify-center gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          {name}
          <span className="tabular text-[15px] font-medium leading-tight">{text}</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <Range q={q} />
          </div>
          <Change value={q.pct} size={11} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full items-center gap-2.5">
      <div className="flex min-w-0 flex-1">{name}</div>
      {box.w >= (box.h >= 40 ? 200 : 235) && (
        <div style={{ width: Math.min(120, box.w * 0.25) }}>
          <Range q={q} />
        </div>
      )}
      <div className={box.h >= 40 ? cn('flex shrink-0 flex-col items-end gap-1', box.w >= 120 && 'min-w-20') : 'flex shrink-0 items-center gap-2'}>
        <span className="tabular text-[13px] font-medium leading-tight">{text}</span>
        {box.w >= (box.h >= 40 ? 120 : 145) && <Change value={q.pct} size={11} />}
      </div>
    </div>
  );
}

/** The day from its low to its high: a tick where yesterday ended, a dot where the price is, and the way between them coloured. */
function Range({ q }: { q: Quote }) {
  const [at, was] = [within(q, q.price) * 100, within(q, q.prev) * 100];
  return (
    <div role="img" aria-label={`Today from ${usd(q.low)} to ${usd(q.high)}, now ${usd(q.price)}`} className={cn('relative h-2.5', WAY_CLASS[wayOf(q.pct)])}>
      <span className="absolute inset-x-0 top-1 h-0.5" style={{ background: 'color-mix(in oklab, var(--foreground) 16%, transparent)' }} />
      <span className="absolute top-1 h-0.5 bg-current" style={{ left: `${Math.min(at, was)}%`, width: `${Math.abs(at - was)}%` }} />
      <span className="absolute top-0.5 h-1.5 w-px bg-foreground/60" style={{ left: `${was}%` }} />
      <span className="absolute top-0 size-2.5 rounded-full border-2 border-card bg-current" style={{ left: `calc(${at / 100} * (100% - 10px))` }} />
    </div>
  );
}

export function Settings({ config: { symbols }, setConfig }: Props) {
  const [text, setText] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const apiKey = useApiKey('finnhub');
  useEffect(() => {
    const t = setTimeout(() => setAsked(question(text)), 450);
    return () => clearTimeout(t);
  }, [text]);
  const found = useRemote<Share[]>({
    key: apiKey && asked && `sharesearch:${asked}`,
    ttl: 86_400_000,
    load: async (ask) => readSearch(await ask(searchUrl(asked ?? '', apiKey ?? ''))),
    check: isShares,
    demo: [],
    consent: CONSENT.widgetKey,
  });
  const searching = question(text) !== null;
  const list = (searching ? (found.data ?? []) : POPULAR).filter((s) => !symbols.some((x) => x.id === s.id));
  const waiting = searching && !!apiKey && (asked !== question(text) || found.loading);
  return (
    <div className="space-y-3">
      <PickList
        label="Shares"
        items={symbols.map((s) => ({ id: s.id, code: s.id, name: s.n }))}
        onChange={(ids) => setConfig({ symbols: ids.flatMap((i) => symbols.find((s) => s.id === i) ?? []) })}
        empty="Add one below."
      />
      {symbols.length >= MAX_SHARES ? (
        <p className="text-xs text-muted-foreground">That’s all {MAX_SHARES}. Remove one to add another.</p>
      ) : (
        <div>
          <Input
            aria-label="Search US shares"
            placeholder="Company or symbol"
            value={text}
            maxLength={40}
            onChange={(e) => setText(e.target.value)}
            className="h-7"
          />
          {!searching && list.length > 0 && <GroupLabel className="mb-0 mt-2">Popular</GroupLabel>}
          <ul className="mt-1" aria-busy={waiting}>
            {list.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    setConfig({ symbols: [...symbols, s] });
                    setText('');
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-accent"
                >
                  <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="shrink-0 font-medium">{s.id}</span>
                  <span className="truncate text-xs text-muted-foreground">{s.n}</span>
                </button>
              </li>
            ))}
          </ul>
          {searching && list.length === 0 && (
            <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
              {!apiKey
                ? 'Connect Finnhub to search.'
                : waiting
                  ? 'Searching…'
                  : found.problem
                    ? 'Finnhub didn’t answer. Check the key and try again.'
                    : 'No other share found.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
