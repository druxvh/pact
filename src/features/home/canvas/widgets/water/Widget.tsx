import { Check, Minus, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { IconButton } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { dayKey } from '@/lib/dayClock';
import { pluralize } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetData } from '../../data';
import type { WidgetProps } from '../../types';
import { dayLetter, dayNum, keyOf, sayDay, weekdayOf } from '../habits/days';
import { useRoom } from '../habits/useRoom';
import { Glass } from './Glass';
import { addGlasses, clean, demoWater, glassesOn, MAX_GLASSES, type Water } from './logic';
import { meta } from './meta';
import './water.css';

const lastDays = (today: string, count = 7): string[] => Array.from({ length: count }, (_, i) => keyOf(dayNum(today) - count + 1 + i));
const DEMO = demoWater(lastDays(dayKey()));

export default function Widget({ id, config }: WidgetProps<{ goal: number }>) {
  const { goal } = config;
  const [data, save] = useWidgetData(id, clean, DEMO);
  const { w, h } = useRoom();
  const today = useDayKey();
  const [pour, setPour] = useState(0);
  const count = glassesOn(data, today);
  const full = count >= goal;

  const change = (by: 1 | -1) => {
    if (by > 0) setPour((n) => n + 1);
    // the day of the press, not of the last render: right after midnight they may differ for a moment
    save((s) => addGlasses(s, dayKey(), by));
  };
  const less = (size: 'icon-xs' | 'icon' | 'icon-lg') => (
    <IconButton label="Take one away" size={size} variant="outline" tooltip={false} disabled={count === 0} onClick={() => change(-1)}>
      <Minus />
    </IconButton>
  );
  const more = (size: 'icon-xs' | 'icon' | 'icon-lg') => (
    <IconButton label="Add a glass" size={size} variant="primary" tooltip={false} disabled={count >= MAX_GLASSES} onClick={() => change(1)}>
      <Plus />
    </IconButton>
  );
  /** The glass is a large target for the mouse; the plus button is the one for everything else. */
  const glass = (width: number, height: number, inside?: ReactNode) => (
    <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => count < MAX_GLASSES && change(1)} className="relative shrink-0 rounded-md">
      <Glass width={width} height={height} count={count} goal={goal} pour={pour} />
      {inside}
    </button>
  );
  const number = (size: number) => (
    <span data-display="" data-water-number="" className="tabular font-light leading-none tracking-tighter" style={{ fontSize: size }}>
      {count}
    </span>
  );
  const line = full ? (
    <span className="inline-flex items-center gap-1 text-foreground">
      <Check className="size-3.5 text-success-text" aria-hidden="true" />
      {count === goal ? 'Goal reached' : w < 160 || h < 46 ? `${count - goal} over` : `${count - goal} over your goal`}
    </span>
  ) : (
    `of ${pluralize(goal, 'glass', 'glasses')}`
  );

  // side by side: the glass, the number, the week
  const low = h < 120;
  const room = Math.min(h - 4, 320);
  const gw = Math.min(room * 0.82, w * (low ? 0.3 : 0.4), 230);
  let body: ReactNode;
  if (w > h * 1.15 && w - gw - 24 >= (low ? 180 : 190)) {
    const gh = Math.min(room, gw * 1.45);
    const tall = Math.min(room, Math.max(gh, 220));
    const rest = w - gw - 24;
    const weekW = low ? rest - 210 : rest;
    const withWeek = low ? weekW >= 130 : h >= 170;
    const tight = h < 46; // the words beside the number instead of under it
    const size = Math.min(low ? 52 : 96, tight ? h * 0.8 : h * (withWeek && !low ? 0.3 : 0.5), rest * 0.3);
    body = (
      <div className="my-auto flex items-center gap-6">
        {glass(gw, gh)}
        <div className={cn('flex min-w-0 flex-1', low ? 'items-center gap-6' : 'flex-col justify-between')} style={{ height: low ? undefined : tall }}>
          <div className={cn('flex items-end justify-between gap-3', tight ? 'flex-1' : low && 'w-[180px] shrink-0')}>
            <div className={cn('min-w-0', tight && 'flex items-baseline gap-2')}>
              {number(size)}
              <p className={cn('whitespace-nowrap text-xs text-muted-foreground', !tight && 'mt-1.5')}>{line}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              {less(low ? 'icon' : 'icon-lg')}
              {more(low ? 'icon' : 'icon-lg')}
            </div>
          </div>
          {withWeek && <Week data={data} today={today} goal={goal} width={weekW} height={low ? h - 6 : Math.min(160, tall - size - 50)} />}
        </div>
      </div>
    );
  } else if (w < 90) {
    // no room for a button on each side of anything: they go underneath, or only the number and the plus are left
    const gh = Math.min(h - 32, w * 1.3);
    body =
      gh < 36 ? (
        <div className="m-auto flex items-center gap-1.5">
          {number(Math.min(22, h))}
          {more('icon-xs')}
        </div>
      ) : (
        <div className="m-auto flex flex-col items-center gap-1.5">
          {glass(Math.min(gh * 0.82, w), gh, <span className="absolute inset-0 grid place-items-center">{number(Math.max(16, gh * 0.36))}</span>)}
          <div className="flex">
            {less('icon-xs')}
            {more('icon-xs')}
          </div>
        </div>
      );
  } else if (h < 128 || w < 120) {
    // the glass with a button on each side, or under it when there is no room beside
    const beside = w < h * 1.5 + 60 || h < 100;
    const gh = beside ? Math.min(h - 2, (w - 64) * 1.7) : h - 34;
    const gw = Math.min(gh * 0.82, w - (beside ? 62 : 0));
    const inside = <span className="absolute inset-0 grid place-items-center pr-1">{number(Math.max(18, Math.min(gw * 0.52, gh * 0.42)))}</span>;
    body = (
      <div className="m-auto flex items-center gap-1.5">
        {less('icon-xs')}
        {glass(gw, gh, inside)}
        {more('icon-xs')}
      </div>
    );
  } else {
    // one column: the glass, a row of buttons round the words, the week when tall enough
    const week = h >= 270 ? Math.min(96, h * 0.24) : 0;
    const controls = 40;
    const gh = Math.min(h - controls - 8 - (week ? week + 16 : 0), w * 1.3);
    const gw = Math.min(gh * 0.82, w * 0.8);
    body = (
      <div className="m-auto flex w-full flex-col items-center gap-2">
        {glass(gw, gh, <span className="absolute inset-0 grid place-items-center pr-2">{number(Math.min(gw * 0.5, gh * 0.4))}</span>)}
        <div className="flex h-10 w-full max-w-64 items-center justify-between gap-2">
          {less('icon')}
          <p className="min-w-0 text-center text-xs leading-tight text-muted-foreground">{line}</p>
          {more('icon')}
        </div>
        {week > 0 && (
          <div className="pt-2">
            <Week data={data} today={today} goal={goal} width={Math.min(w, 320)} height={week} />
          </div>
        )}
      </div>
    );
  }

  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {body}
      <span className="sr-only" role="status">
        {pluralize(count, 'glass', 'glasses')} of {goal} today{full ? ', goal reached' : ''}
      </span>
    </WidgetCard>
  );
}

/** Seven small bars with the goal as a line through them. */
function Week({ data, today, goal, width, height }: { data: Water; today: string; goal: number; width: number; height: number }) {
  const days = lastDays(today).map((key) => ({ key, n: glassesOn(data, key) }));
  const top = Math.max(goal, ...days.map((d) => d.n)) * 1.08;
  const room = height - 16;
  const step = width / 7;
  const bar = Math.min(22, step * 0.56);
  const y = (n: number) => room - (n / top) * room;
  const label = `The last seven days: ${days.map((d) => `${sayDay(dayNum(d.key), { weekday: 'long' })} ${d.n}`).join(', ')}. The goal is ${goal}.`;
  return (
    <svg data-water="" role="img" aria-label={label} width={width} height={height} className="block shrink-0">
      {days.map(({ key, n }, i) => {
        const x = i * step + (step - bar) / 2;
        const now = key === today;
        return (
          <g key={key}>
            <title>{`${sayDay(dayNum(key), { weekday: 'long' })}: ${n}`}</title>
            <rect x={x} y={0} width={bar} height={room} fill="transparent" />
            <rect
              x={x}
              y={Math.min(y(n), room - 2)}
              width={bar}
              height={Math.max(2, room - y(n))}
              style={{ rx: 'max(0px, min(4px, var(--radius-xs)))' }}
              fill={n >= goal ? 'var(--water-line)' : n ? 'var(--water-front)' : 'var(--border)'}
              className="transition-[y,height] duration-500"
            />
            <text
              x={i * step + step / 2}
              y={height - 2}
              textAnchor="middle"
              fontSize={11}
              fontWeight={now ? 600 : 400}
              fill={now ? 'var(--foreground)' : 'var(--muted-foreground)'}
            >
              {dayLetter(weekdayOf(dayNum(key)))}
            </text>
          </g>
        );
      })}
      <line x1={0} x2={width} y1={y(goal)} y2={y(goal)} stroke="var(--muted-foreground)" strokeOpacity={0.6} strokeDasharray="2 4" />
    </svg>
  );
}
