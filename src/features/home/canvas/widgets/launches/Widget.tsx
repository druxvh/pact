import { ArrowUpRight, Play } from 'lucide-react';
import { useState } from 'react';
import { buttonClass } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { useWidgetPlace } from '../../frame';
import { RemoteView, WidgetNote } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { useNow } from '../weather/useNow';
import { useRoom } from '../weather/useRoom';
import { format, useTimes } from '../weather/zone';
import {
  ahead,
  countTo,
  demoLaunches,
  isLaunches,
  type Launch,
  type LaunchPlan,
  launchPlan,
  loadLaunches,
  STATE_TEXT,
  type State,
  shapeOf,
  spoken,
  stateText,
} from './logic';
import { meta } from './meta';
import { RocketArt } from './RocketArt';

/** The service gives everybody about 15 questions an hour; this asks one. */
const TTL = 60 * 60_000;

export default function Widget({ id }: WidgetProps) {
  const [demo] = useState(() => demoLaunches(Date.now()));
  const remote = useRemote<Launch[]>({ key: 'launches:next', ttl: TTL, load: loadLaunches, check: isLaunches, demo });
  return (
    <WidgetCard icon={meta.icon} title="Launches">
      <RemoteView remote={remote} id={id} staleAfter={6 * TTL}>
        {(list) => <Board list={list} late={Boolean(remote.problem && remote.at !== null && Date.now() - remote.at > 6 * TTL)} />}
      </RemoteView>
    </WidgetCard>
  );
}

function Board({ list, late }: { list: Launch[]; late: boolean }) {
  const { w, h } = useRoom();
  const { preview } = useWidgetPlace();
  const [picked, setPicked] = useState<string | null>(null);
  // the list only needs to know which launches are over; the seconds belong to the countdown alone
  const now = useNow(preview ? 0 : 60_000);
  const all = ahead(list, now);
  const main = all.find((l) => l.id === picked) ?? all[0];
  if (!main)
    return (
      <WidgetNote>
        {list.length ? 'The launches known here have flown. The next ones come with the next answer.' : 'No launches are planned right now.'}
      </WidgetNote>
    );
  const plan = launchPlan(w, h - (late ? 20 : 0), all.length);
  const rest = all.filter((l) => l !== main).slice(0, plan.more);
  return (
    <div className={cn('flex min-h-0 flex-1', plan.side ? 'gap-7' : 'flex-col justify-between gap-2.5')}>
      <Next key={main.id} launch={main} plan={plan} />
      {rest.length > 0 && (
        <ul aria-label="Other launches" className={cn('flex min-w-0 shrink-0 flex-col', plan.side ? 'flex-1 justify-start' : 'border-t border-foreground/10')}>
          {rest.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the picked one leaves the list, and the keyboard stays where it was in it
            <Row key={i} launch={l} h={plan.rowH} onPick={() => setPicked(l === all[0] ? null : l.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function useWhen() {
  const times = useTimes();
  return (l: Launch, short = false): string => {
    // a date without an hour comes as midnight UTC, which is still the day before in America
    const timeZone = l.sure === 'day' || l.sure === 'month' ? 'UTC' : undefined;
    const day = format(l.t, { timeZone, day: 'numeric', month: 'short', ...(!short && { weekday: 'short' }) });
    if (l.sure === 'month') return format(l.t, { timeZone, month: short ? 'short' : 'long', year: 'numeric' });
    if (l.sure === 'day') return day;
    return `${day}, ${l.sure === 'hour' ? 'about ' : ''}${times.time(l.t)}`;
  };
}

const DOT: Record<State, string> = { go: 'bg-success', flying: 'bg-success', unsure: 'bg-warning', hold: 'bg-destructive', done: 'bg-muted-foreground' };

function Next({ launch: l, plan }: { launch: Launch; plan: LaunchPlan }) {
  const { preview } = useWidgetPlace();
  const counting = l.sure === 'exact' || l.sure === 'hour';
  const now = useNow(preview ? 0 : l.sure === 'exact' ? 1000 : 60_000);
  const when = useWhen();
  const state = stateText(l, now);
  // beside the state and the link there is not always room for the date: then it leads the line about the place
  const dated = plan.mainW - plan.rocketW > (l.link ? 340 : 250);
  const room = plan.mainW - (plan.rocketW ? plan.rocketW + 16 : 0);
  const flying = l.state === 'flying' || (l.sure === 'exact' && l.state === 'go' && l.t <= now);
  return (
    <div className="flex min-h-0 gap-4" style={{ width: plan.mainW, flex: plan.side ? 'none' : '1 1 0' }}>
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div className="min-w-0">
          <p className="h-[22px] truncate text-[15px] font-medium leading-[22px] tracking-tight" title={l.mission}>
            {l.mission}
          </p>
          {plan.lines > 1 && (
            <p className="truncate text-xs leading-[18px] text-muted-foreground">
              {l.rocket}
              {l.provider && ` · ${l.provider}`}
            </p>
          )}
          {plan.lines > 2 && (
            <p className="truncate text-xs leading-[18px] text-muted-foreground">
              {counting && !(dated && plan.foot) && `${when(l, true)} · `}
              {[l.pad, l.site.split(',')[0]].filter(Boolean).join(', ')}
            </p>
          )}
        </div>
        {plan.about > 0 && l.about && (
          <p
            className="overflow-hidden text-xs leading-[18px] text-muted-foreground"
            style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: plan.about }}
          >
            {l.about}
          </p>
        )}
        {counting ? (
          <Countdown launch={l} now={now} size={plan.digits} room={room} />
        ) : (
          <p className="truncate text-lg font-medium tracking-tight">{when(l)}</p>
        )}
        {plan.foot && (
          <div className="flex h-[26px] items-center gap-2 text-xs">
            <span className={cn('flex min-w-0 items-center gap-1.5', dated && 'shrink-0')}>
              <span className={cn('size-2 shrink-0 rounded-full', DOT[l.state])} aria-hidden="true" />
              <span className="truncate font-medium">{state}</span>
            </span>
            {counting && dated && <span className="tabular min-w-0 truncate text-muted-foreground">{when(l)}</span>}
            {l.link && (
              <a
                href={l.link.url}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={`${l.link.watch ? 'Watch' : 'Read about'} ${l.mission}`}
                className={buttonClass(l.link.watch ? 'soft' : 'ghost', 'xs', 'ml-auto')}
              >
                {l.link.watch ? <Play /> : <ArrowUpRight />}
                {l.link.watch ? 'Watch' : 'Page'}
              </a>
            )}
          </div>
        )}
      </div>
      {plan.rocketW > 0 && <RocketArt shape={shapeOf(l.rocket)} w={plan.rocketW} h={plan.rocketH} flying={flying} />}
    </div>
  );
}

function Countdown({ launch, now, size: most, room }: { launch: Launch; now: number; size: number; room: number }) {
  const c = countTo(launch.t, now);
  // "+" takes the room of one more digit
  const size = c.sign === '+' ? Math.min(most, Math.floor(room / 6.3)) : most;
  // days away, the seconds are noise; an hour that is only roughly known has no minutes to count
  const cells: Array<[number, string]> =
    launch.sure === 'hour'
      ? [
          [c.d, c.d === 1 ? 'day' : 'days'],
          [c.h, 'hours'],
        ]
      : c.d > 0
        ? [
            [c.d, c.d === 1 ? 'day' : 'days'],
            [c.h, 'hours'],
            [c.m, 'min'],
          ]
        : [
            [c.h, 'hours'],
            [c.m, 'min'],
            [c.s, 'sec'],
          ];
  return (
    <div role="img" aria-label={`Lift-off ${spoken(c)}`} className="flex items-start">
      {cells.map(([n, unit], i) => (
        <div key={unit} className="flex">
          {i > 0 && (
            <span data-display className="px-[0.14em] font-light leading-none text-muted-foreground" style={{ fontSize: size }}>
              :
            </span>
          )}
          <div className="text-center">
            <p data-display className="tabular font-light leading-none tracking-tighter" style={{ fontSize: size }}>
              {i === 0 && c.sign === '+' ? '+' : ''}
              {String(n).padStart(2, '0')}
            </p>
            <p className="h-[14px] text-[11px] leading-[14px] text-muted-foreground">{unit}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Row({ launch: l, h, onPick }: { launch: Launch; h: number; onPick: () => void }) {
  const when = useWhen();
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        className="flex w-full items-center gap-2.5 rounded-sm px-1 text-left leading-tight transition-colors hover:bg-accent"
        style={{ height: h }}
      >
        <span className={cn('size-2 shrink-0 rounded-full', DOT[l.state])} title={STATE_TEXT[l.state]} aria-hidden="true" />
        <span className="sr-only">{STATE_TEXT[l.state]}: </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{l.mission}</span>
          <span className="block truncate text-xs text-muted-foreground">{l.rocket}</span>
        </span>
        <span className="tabular shrink-0 text-right text-xs text-muted-foreground">
          <span className="block">{when(l, true).split(', ')[0]}</span>
          <span className="block">{l.state === 'hold' ? 'On hold' : l.sure === 'exact' ? when(l, true).split(', ').slice(1).join(', ') : 'Not final'}</span>
        </span>
      </button>
    </li>
  );
}
