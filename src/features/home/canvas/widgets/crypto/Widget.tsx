import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GroupLabel, Input } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { CONSENT } from '@/lib/dataConsent';
import { useApiKey } from '../../keys';
import { NeedsSetup, RemoteView } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { percent } from '../currency/logic';
import { Change, WAY_CLASS } from './Change';
import {
  type Coin,
  type Found,
  isFound,
  isPrices,
  MAX_COINS,
  marketsUrl,
  POPULAR,
  type Price,
  priceText,
  question,
  readMarkets,
  readSearch,
  searchUrl,
  sortedIds,
  timeOf,
  wayOf,
} from './logic';
import { meta } from './meta';
import { PickList } from './PickList';
import { useRoom } from './room';
import { Sparkline } from './Sparkline';
import { arrange, type Tiles } from './tiles';

type Props = WidgetProps<{ coins: Coin[]; currency: string }>;
const TTL = 5 * 60_000;
const FOOT = 18;

/** A made-up week that ends where it should: a slow drift with two waves on it. */
const week = (last: number, drift: number, phase: number) =>
  Array.from({ length: 57 }, (_, i) => {
    const t = i / 56;
    return (
      last *
      (1 -
        drift * (1 - t) +
        0.014 * (1 - t) * Math.sin(t * 17 + phase) +
        0.02 * Math.sin((1 - t) * 7) * Math.cos(phase) +
        0.011 * (i < 56 ? Math.sin(i * 12.9898 + phase * 78.2) : 0))
    );
  });
const DEMO: Price[] = [
  { id: 'bitcoin', price: 47_845, d1: 1.84, d7: 6.2, week: week(47_845, 0.062, 1) },
  { id: 'ethereum', price: 3208.4, d1: -0.92, d7: 3.1, week: week(3208.4, 0.031, 2.6) },
  { id: 'solana', price: 142.16, d1: -3.47, d7: -5.4, week: week(142.16, -0.054, 4) },
];

export default function Widget({ id, config }: Props) {
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {config.coins.length === 0 ? (
        <NeedsSetup id={id} button="Choose coins">
          Follow the coins you care about.
        </NeedsSetup>
      ) : (
        <Prices id={id} coins={config.coins} currency={config.currency} />
      )}
    </WidgetCard>
  );
}

const withKey = (key: string | null) => (key ? { headers: { 'x-cg-demo-api-key': key } } : undefined);

function Prices({ id, coins, currency }: { id: string; coins: Coin[]; currency: string }) {
  const { w, h } = useRoom();
  const apiKey = useApiKey('coingecko');
  const consent = apiKey ? CONSENT.widgetKey : undefined;
  const remote = useRemote<Price[]>({
    key: `coins:${currency}:${sortedIds(coins)}`,
    ttl: TTL,
    load: async (ask) => readMarkets(await ask(marketsUrl(coins, currency), withKey(apiKey))),
    check: isPrices,
    demo: DEMO,
    consent,
  });
  const box = arrange(coins.length, w, h - FOOT);
  // one size for all, set by the longest price
  const sizeFor = (prices: Price[]) => {
    const longest = Math.max(6, ...prices.map((p) => priceText(p.price, currency, undefined, box.w < 190).length));
    return Math.max(18, Math.min(88, box.h * 0.2, (box.w - 4) / (longest * 0.65)));
  };
  return (
    <RemoteView remote={remote} id={id} provider={apiKey ? 'coingecko' : undefined} consent={consent} staleAfter={TTL * 6}>
      {(prices) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <ul
            className="grid min-h-0 flex-1 content-start overflow-y-auto overflow-x-hidden"
            style={{ gridTemplateColumns: `repeat(${box.cols}, minmax(0, 1fr))`, columnGap: box.gap, rowGap: box.kind === 'card' ? box.gap : 0 }}
          >
            {coins.map((c) => (
              <li key={c.id} style={{ height: box.h }}>
                <Tile coin={c} price={prices.find((p) => p.id === c.id)} currency={currency} box={box} font={sizeFor(prices)} at={remote.at ?? 0} />
              </li>
            ))}
          </ul>
          <p className="flex shrink-0 items-end text-[11px] leading-4 text-subtle-foreground" style={{ height: FOOT }}>
            <a href="https://www.coingecko.com" target="_blank" rel="noreferrer noopener" className="truncate hover:text-foreground hover:underline">
              Data by CoinGecko
            </a>
          </p>
        </div>
      )}
    </RemoteView>
  );
}

const moment = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric' });

function Tile({ coin, price: p, currency, box, font, at }: { coin: Coin; price: Price | undefined; currency: string; box: Tiles; font: number; at: number }) {
  const [point, setPoint] = useState<number | null>(null);
  const then = point === null ? undefined : p?.week[point];
  const card = box.kind === 'card';
  const text = p ? priceText(then ?? p.price, currency, undefined, box.w < 190) : 'No price';
  const line = p && (
    <Sparkline
      values={p.week}
      width={card ? box.w : Math.min(110, box.w * 0.27)}
      height={card ? Math.max(24, Math.min(box.w * 1.05, box.h - (box.h >= 150 ? 48 + font * 1.4 : 62))) : Math.min(30, box.h - 10)}
      className={WAY_CLASS[wayOf(p.d7)]}
      area={card}
      label={`${coin.n}, last 7 days${p.d7 === null ? '' : `: ${percent(p.d7)}`}`}
      onPoint={card ? setPoint : undefined}
    />
  );
  const link = (
    <a
      href={`https://www.coingecko.com/en/coins/${encodeURIComponent(coin.id)}`}
      target="_blank"
      rel="noreferrer noopener"
      title={coin.n}
      className="min-w-0 truncate hover:underline"
    >
      <span className="text-[13px] font-semibold">{coin.s}</span>
      {(card || box.w >= 330) && <span className="ml-1.5 text-xs text-muted-foreground">{coin.n}</span>}
    </a>
  );
  if (card) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-5 items-center justify-between gap-2">
          {link}
          {then !== undefined && p ? (
            <span className="shrink-0 text-xs text-muted-foreground">{moment.format(timeOf(point ?? 0, p.week.length, at))}</span>
          ) : (
            <Change value={p?.d1 ?? null} />
          )}
        </div>
        <p
          data-display={font >= 20 ? '' : undefined}
          className="tabular shrink-0 truncate font-light leading-snug tracking-tighter"
          style={{ fontSize: font, textShadow: 'none' }}
        >
          {text}
        </p>
        {box.h >= 150 && p && p.d7 !== null && (
          <p className="mt-1 flex h-4 items-center gap-1.5 text-[11px] text-muted-foreground">
            7 days
            <Change value={p.d7} size={11} />
          </p>
        )}
        <div className="mt-auto">{line}</div>
      </div>
    );
  }
  return (
    <div className="flex h-full items-center gap-2">
      <div className="flex min-w-0 flex-1 flex-col">{link}</div>
      {box.w >= (box.h >= 40 ? 170 : 260) && line}
      <div className={box.h >= 40 ? cn('flex shrink-0 flex-col items-end gap-1', box.w >= 120 && 'min-w-20') : 'flex shrink-0 items-center gap-2'}>
        <span className={p ? 'tabular text-[13px] font-medium leading-tight' : 'text-xs text-muted-foreground'}>{text}</span>
        {box.w >= (box.h >= 40 ? 120 : 150) && <Change value={p?.d1 ?? null} size={11} />}
      </div>
    </div>
  );
}

export function Settings({ config: { coins }, setConfig }: Props) {
  const [text, setText] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const apiKey = useApiKey('coingecko');
  // one question per pause in the typing, not one per letter
  useEffect(() => {
    const t = setTimeout(() => setAsked(question(text)), 450);
    return () => clearTimeout(t);
  }, [text]);
  const found = useRemote<Found>({
    key: asked && `coinsearch:${asked}`,
    ttl: 86_400_000,
    load: async (ask) => readSearch(await ask(searchUrl(asked ?? ''), withKey(apiKey))),
    check: isFound,
    demo: [],
    consent: apiKey ? CONSENT.widgetKey : undefined,
  });
  const has = (id: string) => coins.some((c) => c.id === id);
  const searching = question(text) !== null;
  const list = (searching ? (found.data ?? []) : POPULAR).filter((c) => !has(c.id));
  const waiting = searching && (asked !== question(text) || found.loading);
  return (
    <div className="space-y-3">
      <PickList
        label="Coins"
        items={coins.map((c) => ({ id: c.id, code: c.s, name: c.n }))}
        onChange={(ids) => setConfig({ coins: ids.flatMap((i) => coins.find((c) => c.id === i) ?? []) })}
        empty="Add one below."
      />
      {coins.length >= MAX_COINS ? (
        <p className="text-xs text-muted-foreground">That’s all {MAX_COINS}. Remove one to add another.</p>
      ) : (
        <div>
          <Input aria-label="Search coins" placeholder="Search coins" value={text} maxLength={40} onChange={(e) => setText(e.target.value)} className="h-7" />
          {!searching && list.length > 0 && <GroupLabel className="mb-0 mt-2">Popular</GroupLabel>}
          <ul className="mt-1" aria-busy={waiting}>
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    setConfig({ coins: [...coins, c] });
                    setText('');
                  }}
                  className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-accent"
                >
                  <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="shrink-0 font-medium">{c.s}</span>
                  <span className="truncate text-xs text-muted-foreground">{c.n}</span>
                </button>
              </li>
            ))}
          </ul>
          {searching && list.length === 0 && (
            <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
              {waiting ? 'Searching…' : found.problem ? 'CoinGecko didn’t answer. Try again in a moment.' : 'No other coin found.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
