import { MapPin, Sunrise, Sunset } from 'lucide-react';
import { type ReactNode, useId, useMemo, useState } from 'react';
import { Button, IconButton } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { openItemSettings } from '../../editor';
import { useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { Backdrop } from '../weather/Backdrop';
import { PlacePicker } from '../weather/PlacePicker';
import type { Place } from '../weather/place';
import { Scrub } from '../weather/Scrub';
import { useNow } from '../weather/useNow';
import { useRoom } from '../weather/useRoom';
import { format, span, useTimes, zonedDay } from '../weather/zone';
import { gained, HORIZON, litShare, moonAngle, nextPhase, nextSun, phaseName, type SunDay, southern, sunDay, sunHeight } from './logic';
import { Moon } from './Moon';
import { meta } from './meta';
import { GAP, type SkyPlan, skyPlan } from './plan';

type Config = { place: Place | null };
const DAY = 86_400_000;
/** Almanacs round to the nearest minute; a clock rounds down. */
const HALF = 30_000;
const DEMO: Place = { name: 'Lisbon', country: 'Portugal', lat: 38.73, lon: -9.15, tz: 'Europe/Lisbon' };

export default function Widget({ id, config }: WidgetProps<Config>) {
  const { preview, title, frame } = useWidgetPlace();
  const { w, h } = useRoom();
  const now = useNow(preview ? 0 : 60_000);
  const place = config.place ?? (preview ? DEMO : null);
  const [night, setNight] = useState<number | null>(null);
  /** Which moment of the day is looked at (a time), so the sky behind can follow. */
  const [moment, setMoment] = useState<number | null>(null);
  const plan = skyPlan(w, h, place !== null);
  const south = southern(place, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const height = place ? sunHeight(moment ?? now, place.lat, place.lon) : -90;
  const invite = () => openItemSettings(id);

  const moon = <MoonPart plan={plan} now={now} night={night} setNight={setNight} south={south} tz={place?.tz} />;
  let body: ReactNode;
  if (!place) {
    body = (
      <div className="flex min-h-0 flex-1 flex-col justify-between" style={{ gap: GAP }}>
        {moon}
        {plan.invite && (
          <Button variant="ghost" size="xs" className="self-start bg-muted/60" onClick={invite}>
            <MapPin />
            {w > 220 ? 'Add a place for sunrise and sunset' : 'Add a place'}
          </Button>
        )}
      </div>
    );
  } else {
    body = (
      <WithSun
        plan={plan}
        now={now}
        place={place}
        moon={moon}
        moonAt={<Moon angle={moonAngle(now)} size={plan.moon} south={south} />}
        named={!title}
        onLook={setMoment}
      />
    );
  }
  return (
    <WidgetCard
      icon={meta.icon}
      title={place?.name ?? meta.label}
      action={
        !place && !plan.invite ? (
          <IconButton label="Add a place for sunrise and sunset" size="icon-xs" onClick={invite}>
            <MapPin />
          </IconButton>
        ) : undefined
      }
      className="relative isolate overflow-hidden"
    >
      {frame !== 'bare' && <Backdrop kind={Math.abs(height) < 7 ? 'dusk' : 'clear'} day={height > -4} disc={false} />}
      {body}
    </WidgetCard>
  );
}

// ── the sun ──────────────────────────────────────────────────────────────────

function WithSun({
  plan,
  now,
  place,
  moon,
  moonAt,
  named,
  onLook,
}: {
  plan: SkyPlan;
  now: number;
  place: Place;
  moon: ReactNode;
  moonAt: ReactNode;
  named: boolean;
  onLook: (t: number | null) => void;
}) {
  const times = useTimes();
  const [look, setLook] = useState<number | null>(null);
  // the day's curve changes once a day; the minute only moves the sun along it
  const quarter = Math.floor(now / 900_000);
  const start = useMemo(() => sunDay(quarter * 900_000, place), [place, quarter]);
  const longer = useMemo(() => gained(start, place), [start, place]);
  const next = nextSun(now, place);

  const what = next
    ? `${next.up ? 'Sunrise' : 'Sunset'} in ${span(next.t - now)}`
    : sunHeight(now, place.lat, place.lon) > HORIZON
      ? 'The sun stays up'
      : 'The sun stays down';
  const timeOf = (i: number) => start.start + ((start.end - start.start) * i) / (start.heights.length - 1);
  const t = look === null ? now : timeOf(look);
  const see = (i: number | null) => {
    setLook(i);
    onLook(i === null ? null : timeOf(i));
  };
  const height = Math.round(sunHeight(t, place.lat, place.lon));
  const moment = `${times.time(t, place.tz)} · ${Math.abs(height)}° ${height < 0 ? 'below' : 'above'} the horizon`;

  if (plan.shape === 'tiny') {
    const Icon = next?.up ? Sunrise : Sunset;
    return (
      <div className="flex min-h-0 flex-1 items-center justify-between gap-2">
        <div className="min-w-0 leading-tight">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon className="size-3.5 shrink-0 text-brand-text" aria-hidden="true" />
            {next ? (next.up ? 'Sunrise' : 'Sunset') : 'Today'}
          </p>
          {next ? (
            <p className="tabular whitespace-nowrap text-lg font-medium tracking-tight">{times.time(next.t + HALF, place.tz)}</p>
          ) : (
            <p className="text-[13px] font-medium">{what}</p>
          )}
          {named && <p className="truncate text-xs text-muted-foreground">{place.name}</p>}
        </div>
        {moonAt}
      </div>
    );
  }

  const words = plan.words && (
    <div className="h-[42px] shrink-0 leading-snug" aria-live="off">
      <p className="tabular truncate text-[15px] font-medium tracking-tight">{look === null ? what : moment}</p>
      <p className="tabular truncate text-xs text-muted-foreground">
        {named && `${place.name} · `}
        {start.kind === 'polar night' ? 'No daylight today' : `${span(start.light)} of daylight`}
        {start.kind === 'normal' &&
          Math.abs(longer) >= 30_000 &&
          plan.arcW > 250 &&
          `, ${span(Math.abs(longer))} ${longer > 0 ? 'longer' : 'shorter'} than yesterday`}
      </p>
    </div>
  );
  const arc = <Arc day={start} t={t} place={place} w={plan.arcW} h={plan.arcH} look={look} setLook={see} text={moment} />;
  if (plan.shape === 'strip' || plan.shape === 'side') {
    return (
      <div className={cn('flex min-h-0 flex-1', plan.shape === 'side' ? 'gap-7' : 'items-center gap-6')}>
        <div className="flex min-w-0 flex-col justify-between" style={{ width: plan.arcW }}>
          {words}
          {arc}
        </div>
        <div className="flex min-w-0 flex-col" style={{ width: plan.moonW }}>
          {moon}
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-between" style={{ gap: GAP }}>
      {words}
      {arc}
      {plan.moon > 0 && moon}
    </div>
  );
}

/** The height of the sun from midnight to midnight, and where it stands. */
function Arc({
  day,
  t,
  place,
  w,
  h,
  look,
  setLook,
  text,
}: {
  day: SunDay;
  t: number;
  place: Place;
  w: number;
  h: number;
  look: number | null;
  setLook: (i: number | null) => void;
  text: string;
}) {
  const times = useTimes();
  const clock = (at: number) => times.time(at + HALF, place.tz);
  const id = useId();
  const LABEL = 18;
  const R = Math.max(6, Math.min(10, h / 14));
  const TOP = R + 6;
  const floor = h - LABEL;
  const high = Math.max(12, ...day.heights);
  // the night is drawn only as deep as leaves the day most of the room
  const low = Math.max(Math.min(-6, ...day.heights), -high * 0.55 - 6);
  const y = (deg: number) => TOP + ((high - deg) / (high - low)) * (floor - TOP);
  const x = (at: number) => R + 2 + ((at - day.start) / (day.end - day.start)) * (w - 2 * R - 4);
  const n = day.heights.length - 1;
  const line = day.heights.map((deg, i) => `${i ? 'L' : 'M'}${x(day.start + ((day.end - day.start) * i) / n).toFixed(1)} ${y(deg).toFixed(1)}`).join('');
  const horizon = y(0);
  const deg = sunHeight(t, place.lat, place.lon);
  const [sx, sy] = [x(Math.min(day.end, t)), Math.min(floor - R, y(deg))];
  const up = deg > -0.833;
  const marks = ([day.rise, day.set].filter((v) => v !== null) as number[]).sort((a, b) => a - b);
  const wide = 30;
  const spots = marks.map((m) => Math.min(w - wide, Math.max(wide, x(m))));
  const [a, b] = spots;
  // short winter days: the two times move apart rather than over each other
  if (a !== undefined && b !== undefined && b - a < 2 * wide + 4) {
    const mid = Math.min(w - 2 * wide - 2, Math.max(2 * wide + 2, (a + b) / 2));
    [spots[0], spots[1]] = [mid - wide - 2, mid + wide + 2];
  }
  return (
    <Scrub
      label="The sun through the day"
      count={n + 1}
      value={look}
      rest={Math.round(((t - day.start) / (day.end - day.start)) * n)}
      text={text}
      at={(f) => Math.round(((f * w - R - 2) / (w - 2 * R - 4)) * n)}
      onChange={setLook}
      className="shrink-0"
    >
      <svg width={w} height={h} className="block" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}f`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--brand)" stopOpacity=".34" />
            <stop offset="1" stopColor="var(--brand)" stopOpacity=".04" />
          </linearGradient>
          <clipPath id={`${id}d`}>
            <rect width={w} height={Math.max(0, horizon)} />
          </clipPath>
          <clipPath id={`${id}n`}>
            <rect y={horizon} width={w} height={Math.max(0, floor - horizon)} />
          </clipPath>
          {/* what has already passed of the day */}
          <clipPath id={`${id}p`}>
            <rect width={Math.max(0, sx)} height={Math.max(0, horizon)} />
          </clipPath>
        </defs>
        <path d={`${line}L${x(day.end)} ${h * 2}L${x(day.start)} ${h * 2}Z`} fill={`url(#${id}f)`} clipPath={`url(#${id}d)`} opacity=".35" />
        <path d={`${line}L${x(day.end)} ${h * 2}L${x(day.start)} ${h * 2}Z`} fill={`url(#${id}f)`} clipPath={`url(#${id}p)`} />
        <path d={line} fill="none" stroke="var(--brand-text)" strokeOpacity=".4" strokeWidth="1.5" clipPath={`url(#${id}d)`} />
        <path d={line} fill="none" stroke="var(--brand-text)" strokeWidth="2.25" clipPath={`url(#${id}p)`} />
        <path
          d={line}
          fill="none"
          stroke="var(--foreground)"
          strokeOpacity=".3"
          strokeWidth="1.5"
          strokeDasharray="1 4"
          strokeLinecap="round"
          clipPath={`url(#${id}n)`}
        />
        <line x1="0" x2={w} y1={horizon} y2={horizon} stroke="var(--foreground)" strokeOpacity=".2" />
        {marks.map((m, i) => (
          <g key={m}>
            <line x1={x(m)} x2={x(m)} y1={horizon - 3} y2={horizon + 3} stroke="var(--foreground)" strokeOpacity=".5" />
            <text x={spots[i]} y={h - 4} textAnchor="middle" className="tabular fill-muted-foreground text-xs">
              {m === day.rise ? '↑ ' : '↓ '}
              {clock(m)}
            </text>
          </g>
        ))}
        {up && <circle cx={sx} cy={sy} r={R + 5} fill="var(--brand)" opacity=".2" />}
        <circle cx={sx} cy={sy} r={R} fill={up ? 'var(--brand)' : 'var(--card)'} stroke={up ? 'var(--card)' : 'var(--muted-foreground)'} strokeWidth="1.5" />
      </svg>
      {marks.length > 0 && (
        <span className="sr-only">
          {day.rise !== null && `Sunrise ${clock(day.rise)}. `}
          {day.set !== null && `Sunset ${clock(day.set)}.`}
        </span>
      )}
    </Scrub>
  );
}

// ── the moon ─────────────────────────────────────────────────────────────────

function MoonPart({
  plan,
  now,
  night,
  setNight,
  south,
  tz,
}: {
  plan: SkyPlan;
  now: number;
  night: number | null;
  setNight: (n: number | null) => void;
  south: boolean;
  tz?: string;
}) {
  const at = now + (night ?? 0) * DAY;
  const angle = moonAngle(at);
  // counted from noon: just after midnight, 24 hours on can still be the same day when the clocks go back
  const dayOf = night ? zonedDay(now, tz).start + (night + 0.5) * DAY : now;
  const date = (t: number, long = false) => format(t, { timeZone: tz, day: 'numeric', month: 'short', ...(long && { weekday: 'short' }) });
  // the next of the two that comes first, then the other
  const hour = Math.floor(now / 3_600_000);
  const coming = useMemo(
    () =>
      [
        { name: 'Full moon', t: nextPhase(hour * 3_600_000, 180) },
        { name: 'New moon', t: nextPhase(hour * 3_600_000, 0) },
      ].sort((a, b) => a.t - b.t),
    [hour],
  );
  const angles = useMemo(() => Array.from({ length: plan.nights }, (_, i) => moonAngle(hour * 3_600_000 + i * DAY)), [plan.nights, hour]);
  const { w } = useRoom();
  const small = plan.moon < 64 && !plan.tall;
  /** Next to the moon there is no room for a long line: the name takes two. */
  const narrow = !plan.tall && w < 190;
  const mini = plan.beside ? Math.min(28, (w - 254) / plan.nights - 4) : 16;
  return (
    <div
      className={cn('flex justify-between', plan.beside ? 'flex-row items-center' : 'flex-col', plan.shape === 'stack' ? 'shrink-0' : 'min-h-0 flex-1')}
      style={{ gap: GAP }}
    >
      <div
        className={cn(
          'flex min-h-0 min-w-0 items-center',
          plan.tall ? 'flex-1 flex-col justify-center gap-3 text-center' : small ? 'gap-3' : 'gap-4',
          !plan.nights && 'my-auto',
        )}
      >
        <Moon angle={angle} size={plan.moon} south={south} />
        <div className="min-w-0 max-w-full leading-snug">
          <p
            className={cn(
              'font-medium',
              narrow ? 'text-[13px] leading-tight' : 'truncate tracking-tight',
              plan.moon >= 90 ? 'text-base' : !narrow && 'text-sm',
            )}
          >
            {phaseName(angle)}
          </p>
          <p className="tabular truncate text-xs text-muted-foreground">
            {night ? `${date(dayOf, true)} · ` : ''}
            {Math.round(litShare(angle) * 100)}% lit
          </p>
          {coming.slice(0, narrow ? 0 : plan.moon >= 64 || plan.tall ? 2 : 1).map((c) => (
            <p key={c.name} className="tabular truncate text-xs text-muted-foreground">
              {c.name} <span className="text-foreground">{date(c.t)}</span>
            </p>
          ))}
        </div>
      </div>
      {plan.nights > 0 && (
        <Scrub
          label="The moon over the next nights"
          count={plan.nights}
          value={night}
          rest={0}
          text={`${date(dayOf, true)}: ${phaseName(angle)}, ${Math.round(litShare(angle) * 100)}% lit`}
          at={(f) => Math.floor(f * plan.nights)}
          onChange={setNight}
          className={cn('flex shrink-0 items-center', plan.beside ? 'h-12' : 'h-[26px]')}
          style={plan.beside ? { width: w - 254 } : undefined}
        >
          {angles.map((a, i) => (
            <span key={a} className={cn('flex h-full min-w-0 flex-1 items-center justify-center rounded-sm', (night ?? 0) === i && 'bg-accent')}>
              <Moon angle={a} size={mini} south={south} plain />
            </span>
          ))}
        </Scrub>
      )}
    </div>
  );
}

export function Settings({ config, setConfig }: WidgetProps<Config>) {
  return (
    <div className="space-y-2">
      <PlacePicker value={config.place} onChange={(place) => setConfig({ place })} />
      <p className="text-xs leading-snug text-muted-foreground">
        A place adds sunrise, sunset and the sun’s path, worked out on this device. Place search by{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-foreground">
          Open-Meteo.com
        </a>
        .
      </p>
    </div>
  );
}
