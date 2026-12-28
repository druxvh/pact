import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplet,
  Droplets,
  Leaf,
  type LucideIcon,
  Moon,
  Sun,
  Wind,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { CONSENT } from '@/lib/dataConsent';
import { openItemSettings } from '../../editor';
import { useWidgetPlace } from '../../frame';
import { useApiKey } from '../../keys';
import { RemoteView } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { Backdrop } from './Backdrop';
import {
  AIR,
  curve,
  type Day,
  DEMO_PLACE,
  daysFrom,
  deg,
  demoWeather,
  fallOf,
  GAP,
  hoursFrom,
  hoursOf,
  isWeather,
  type Kind,
  kindOf,
  loadOpenMeteo,
  loadOpenWeather,
  outlook,
  type Plan,
  type Point,
  planFor,
  speed,
  type Unit,
  type Weather,
  wordsFor,
} from './logic';
import { meta } from './meta';
import { PlacePicker } from './PlacePicker';
import type { Place } from './place';
import { Scrub } from './Scrub';
import { useNow } from './useNow';
import { useRoom } from './useRoom';
import { format, type Times, useTimes, zonedKey } from './zone';

type Config = { place: Place | null; unit: Unit };
const TTL = 25 * 60_000;
const HOUR = 3_600_000;

const ICONS: Record<Kind, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};
function Glyph({ code, day = true, className }: { code: number; day?: boolean; className?: string }) {
  const kind = kindOf(code);
  const Icon = !day && kind === 'clear' ? Moon : !day && kind === 'partly' ? CloudMoon : ICONS[kind];
  return <Icon className={cn('shrink-0', className)} aria-hidden="true" />;
}

export default function Widget({ id, config }: WidgetProps<Config>) {
  const { preview, frame } = useWidgetPlace();
  const key = useApiKey('openweather');
  const place = config.place ?? (preview ? DEMO_PLACE : null);
  const [demo] = useState(() => demoWeather(Date.now()));
  const remote = useRemote<Weather>({
    key: place && `weather:${key ? 'ow' : 'om'}:${place.lat},${place.lon},${place.tz}`,
    ttl: TTL,
    load: (ask) => (key ? loadOpenWeather(ask, place as Place, key) : loadOpenMeteo(ask, place as Place)),
    check: isWeather,
    demo,
    consent: CONSENT.widgetPlace,
  });

  if (!place) {
    return (
      <WidgetCard icon={meta.icon} title={meta.label} className="relative isolate overflow-hidden">
        {frame !== 'bare' && <Backdrop kind="partly" day />}
        <Setup id={id} />
      </WidgetCard>
    );
  }
  if (!remote.data) {
    return (
      <WidgetCard icon={meta.icon} title={place.name}>
        <RemoteView remote={remote} id={id} provider={key ? 'openweather' : undefined} consent={CONSENT.widgetPlace} staleAfter={2 * TTL}>
          {() => null}
        </RemoteView>
      </WidgetCard>
    );
  }
  // while the last answer is old and a new one can't be had, RemoteView adds a line saying so
  const late = Boolean(remote.problem && remote.at !== null && Date.now() - remote.at > 2 * TTL);
  return <Forecast data={remote.data} place={place} unit={config.unit} late={late} remote={remote} id={id} />;
}

function Setup({ id }: { id: string }) {
  const { h } = useRoom();
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
      {h > 100 && <CloudSun className="size-6 text-brand-text" aria-hidden="true" />}
      {h > 70 && (
        <p className="max-w-60 text-pretty text-[13px] leading-snug text-muted-foreground">
          {h > 100 ? 'Pick a town to see its sky. Your location is never asked for.' : 'Weather for where?'}
        </p>
      )}
      <Button size="sm" variant="primary" onClick={() => openItemSettings(id)}>
        Choose a place
      </Button>
    </div>
  );
}

function Forecast({
  data,
  place,
  unit,
  late,
  remote,
  id,
}: {
  data: Weather;
  place: Place;
  unit: Unit;
  late: boolean;
  remote: ReturnType<typeof useRemote<Weather>>;
  id: string;
}) {
  const { frame, title, preview } = useWidgetPlace();
  const { w, h } = useRoom();
  const times = useTimes();
  const now = useNow(preview ? 0 : 60_000);
  const [picked, setPicked] = useState<string | null>(null);
  const [look, setLook] = useState<number | null>(null);

  const days = useMemo(() => daysFrom(data, now, place.tz), [data, now, place.tz]);
  const chars = Math.max(0, ...days.map((d) => (deg(d.hi, unit) + deg(d.lo, unit)).length));
  const plan = planFor(w, h - (late ? 20 : 0), days.length, chars);
  const curveW = plan.shape === 'side' ? w - 20 - sideW(w) : plan.shape === 'strip' ? w - stripW(w) - 20 : w;
  const day = days.find((d) => zonedKey(d.t, place.tz) === picked);
  const points = useMemo(() => {
    const own = day ? hoursOf(data, day, place.tz) : [];
    return own.length > 1 ? own : hoursFrom(data, now, Math.min(24, Math.max(7, Math.round(curveW / 26))) * HOUR);
  }, [data, day, now, place.tz, curveW]);
  // there may be fewer hours than when the look began (a narrower widget, a new answer)
  const spot = look === null ? null : Math.min(look, points.length - 1);
  const seen = spot === null ? undefined : points[spot];

  const show = seen
    ? { c: seen.c, k: seen.k, day: seen.day, line: `${times.time(seen.t, place.tz)} · ${seen.r}% ${fallOf(seen.k)}` }
    : day && points[0]?.t !== now
      ? { c: day.hi, k: day.k, day: true, line: `${format(day.t, { timeZone: place.tz, weekday: 'long' })} · ${day.r}% ${fallOf(day.k)}` }
      : { c: data.now.c, k: data.now.k, day: data.now.day, line: `Feels like ${deg(data.now.feels, unit)}` };

  const present = <Present plan={plan} show={show} today={day ?? days[0]} unit={unit} place={title ? null : place.name} />;
  const graph = plan.curveH > 0 && points.length > 1 && (
    <Curve points={points} w={curveW} h={plan.curveH} look={spot} setLook={setLook} unit={unit} times={times} place={place} fromNow={points[0]?.t === now} />
  );
  const pick = (d: Day) => {
    const key = zonedKey(d.t, place.tz);
    setLook(null);
    setPicked((p) => (p === key || key === zonedKey(now, place.tz) ? null : key));
  };
  const week = plan.days !== 'none' && (
    <Week
      days={days.slice(0, plan.dayCount)}
      plan={plan}
      unit={unit}
      tz={place.tz}
      today={zonedKey(now, place.tz)}
      picked={day ? picked : null}
      onPick={pick}
    />
  );
  const ahead = outlook(hoursFrom(data, now, 12 * HOUR), (t) => times.hour(t, place.tz));
  const extras = (
    <>
      {plan.outlook && <p className="h-[18px] shrink-0 truncate text-[13px] leading-[18px] text-muted-foreground">{ahead}</p>}
      {graph}
      {plan.stats && <Stats data={data} unit={unit} />}
    </>
  );

  return (
    <WidgetCard icon={meta.icon} title={place.name} className="relative isolate overflow-hidden">
      {frame !== 'bare' && <Backdrop kind={kindOf(show.k)} day={show.day} />}
      <RemoteView remote={remote} id={id} staleAfter={2 * TTL}>
        {() => (
          <div className="flex min-h-0 flex-1 flex-col" style={{ gap: GAP }}>
            {plan.shape === 'strip' ? (
              <div className="flex items-center gap-5">
                <div className="shrink-0" style={{ width: stripW(w) }}>
                  {present}
                </div>
                {graph}
              </div>
            ) : plan.shape === 'side' ? (
              <div className="flex min-h-0 flex-1 gap-5">
                <div className="flex min-w-0 flex-1 flex-col justify-between" style={{ gap: GAP }}>
                  {present}
                  {extras}
                </div>
                <div className="flex shrink-0 flex-col" style={{ width: sideW(w) }}>
                  {week}
                </div>
              </div>
            ) : (
              <div className={cn('flex min-h-0 flex-1 flex-col', plan.curveH ? 'justify-between' : 'justify-center')} style={{ gap: GAP }}>
                {present}
                {extras}
                {week}
              </div>
            )}
            {plan.credit && <Footer source={data.source} text={!plan.outlook && !day && w >= 260 ? ahead : ''} />}
          </div>
        )}
      </RemoteView>
    </WidgetCard>
  );
}
const sideW = (w: number) => Math.min(300, Math.round(w * 0.38));
const stripW = (w: number) => Math.min(210, Math.round(w * 0.36));

/** The present, or the moment being looked at. */
function Present({
  plan,
  show,
  today,
  unit,
  place,
}: {
  plan: Plan;
  show: { c: number; k: number; day: boolean; line: string };
  today: Day | undefined;
  unit: Unit;
  place: string | null;
}) {
  const { w } = useRoom();
  const size = { xs: 34, sm: 40, md: 50, tall: 46, lg: 76 }[plan.now];
  const roomy = plan.now !== 'xs' && plan.now !== 'sm';
  const tall = plan.now === 'tall';
  const range = today && `H ${deg(today.hi, unit)}  L ${deg(today.lo, unit)}`;
  return (
    <div className={cn('flex shrink-0', tall ? 'flex-col gap-1' : 'items-center gap-3')} style={{ minHeight: plan.nowH > 110 ? undefined : plan.nowH }}>
      <p data-display className="tabular shrink-0 whitespace-nowrap font-light leading-none tracking-tighter" style={{ fontSize: size }}>
        {deg(show.c, unit)}
      </p>
      <div className={cn('min-w-0 leading-snug', !tall && 'flex-1')}>
        <p className={cn('flex min-w-0 items-center gap-1.5 font-medium', roomy ? 'text-sm' : 'text-[13px]')}>
          <Glyph code={show.k} day={show.day} className="size-4 text-brand-text" />
          {(w >= 170 || roomy) && <span className="truncate">{wordsFor(show.k, show.day)}</span>}
        </p>
        {roomy && <p className="truncate text-xs text-muted-foreground">{show.line}</p>}
        <p className="tabular truncate whitespace-pre text-xs text-muted-foreground">
          {place && w > 230 && <span className="font-medium text-foreground">{place} </span>}
          {roomy || !today ? range : [deg(today.hi, unit), deg(today.lo, unit)].join(w < 170 ? '/' : ' / ')}
        </p>
      </div>
    </div>
  );
}

/** The temperature as a line, the chance of rain as bars under it. */
function Curve({
  points,
  w,
  h,
  look,
  setLook,
  unit,
  times,
  place,
  fromNow,
}: {
  points: Point[];
  w: number;
  h: number;
  look: number | null;
  setLook: (i: number | null) => void;
  unit: Unit;
  times: Times;
  place: Place;
  fromNow: boolean;
}) {
  const fill = useId();
  const AXIS = 16;
  const TOP = 17;
  const PAD = 10;
  const floor = h - AXIS;
  const [first, last] = [points[0] as Point, points[points.length - 1] as Point];
  const x = (t: number) => PAD + ((t - first.t) / (last.t - first.t || 1)) * (w - 2 * PAD);
  const temps = points.map((p) => p.c);
  const [lo, hi] = [Math.min(...temps), Math.max(...temps)];
  // a day without change is a flat line in the middle, not a mountain range of tenths
  const reach = Math.max(4, hi - lo);
  const y = (c: number) => TOP + (1 - (c - (lo + hi - reach) / 2) / reach) * (floor - TOP - 8);
  const xy = points.map((p) => [x(p.t), y(p.c)] as const);
  const line = curve(xy);
  const [top, low] = [temps.indexOf(hi), temps.indexOf(lo)];

  // hours on the axis: as many as have room, on round hours of the place
  const step = Math.max(1, Math.ceil((points.length * 46) / w));
  const ticks: number[] = [];
  let edge = fromNow ? 34 : -99;
  for (let i = fromNow ? 1 : 0; i < points.length; i++) {
    const at = x((points[i] as Point).t);
    if ((i - (fromNow ? 1 : 0)) % step === 0 && at - 20 > edge && at <= w - 16) {
      ticks.push(i);
      edge = at + 16;
    }
  }
  const nearest = (f: number) => {
    const t = first.t + ((f * w - PAD) / (w - 2 * PAD)) * (last.t - first.t);
    return points.reduce((best, p, i) => (Math.abs(p.t - t) < Math.abs((points[best] as Point).t - t) ? i : best), 0);
  };
  const seen = points[look ?? 0] as Point;
  const spot = xy[look ?? 0] as readonly [number, number];
  const bar = Math.max(3, Math.min(10, (w / points.length) * 0.45));
  const say = (p: Point) => `${times.time(p.t, place.tz)}, ${deg(p.c, unit)}, ${wordsFor(p.k, p.day)}, ${p.r}% chance of ${fallOf(p.k)}`;
  return (
    <Scrub label="Forecast by the hour" count={points.length} value={look} rest={0} text={say(seen)} at={nearest} onChange={setLook} className="shrink-0">
      <svg width={w} height={h} className="block overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--brand)" stopOpacity=".28" />
            <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {points.map((p, i) =>
          p.r >= 5 ? (
            <rect
              key={p.t}
              x={(xy[i] as readonly [number, number])[0] - bar / 2}
              width={bar}
              y={floor - (p.r / 100) * (floor - TOP)}
              height={(p.r / 100) * (floor - TOP)}
              rx={Math.min(2, bar / 2)}
              fill="var(--foreground)"
              opacity={look === i ? 0.32 : 0.13}
            />
          ) : null,
        )}
        <path d={`${line}L${x(last.t)} ${floor}L${x(first.t)} ${floor}Z`} fill={`url(#${fill})`} />
        <path d={line} fill="none" stroke="var(--brand-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="0" x2={w} y1={floor + 0.5} y2={floor + 0.5} stroke="var(--foreground)" strokeOpacity=".14" />
        {look !== null && <line x1={spot[0]} x2={spot[0]} y1={TOP - 6} y2={floor} stroke="var(--foreground)" strokeOpacity=".45" />}
        {look === null &&
          (top === low ? [top] : [top, low])
            // the first point is the big number above
            .filter((i) => !fromNow || (xy[i] as readonly [number, number])[0] > 30)
            .map((i) => {
              const [px, py] = xy[i] as readonly [number, number];
              return (
                <text
                  key={i}
                  x={Math.min(w - 14, Math.max(14, px))}
                  y={i === top ? py - 7 : py + 14 > floor - 3 ? Math.min(py, xy[i - 1]?.[1] ?? py) - 7 : py + 14}
                  textAnchor="middle"
                  className="tabular fill-foreground text-[11px] font-medium"
                >
                  {deg((points[i] as Point).c, unit)}
                </text>
              );
            })}
        {(fromNow || look !== null) && <circle cx={spot[0]} cy={spot[1]} r="4" fill="var(--brand-text)" stroke="var(--card)" strokeWidth="2" />}
        {fromNow && (
          <text x="0" y={h - 2} className="fill-foreground text-[11px] font-medium">
            Now
          </text>
        )}
        {ticks.map((i) => (
          <text key={i} x={x((points[i] as Point).t)} y={h - 2} textAnchor="middle" className="tabular fill-muted-foreground text-[11px]">
            {times.hour((points[i] as Point).t, place.tz)}
          </text>
        ))}
      </svg>
    </Scrub>
  );
}

function Week({
  days,
  plan,
  unit,
  tz,
  today,
  picked,
  onPick,
}: {
  days: Day[];
  plan: Plan;
  unit: Unit;
  tz: string;
  today: string;
  picked: string | null;
  onPick: (d: Day) => void;
}) {
  const lo = Math.min(...days.map((d) => d.lo));
  const reach = Math.max(1, Math.max(...days.map((d) => d.hi)) - lo);
  const rows = plan.days === 'rows';
  const wide = useRoom().w >= 200;
  return (
    <ul aria-label="The next days" className={cn('flex shrink-0', rows && 'flex-col')}>
      {days.map((d) => {
        const key = zonedKey(d.t, tz);
        const name = key === today ? 'Today' : format(d.t, { timeZone: tz, weekday: 'short' });
        const label = `${key === today ? 'Today' : format(d.t, { timeZone: tz, weekday: 'long' })}: ${wordsFor(d.k, true)}, ${deg(d.lo, unit)} to ${deg(d.hi, unit)}, ${d.r}% chance of ${fallOf(d.k)}`;
        const own = 'rounded-sm transition-colors hover:bg-accent aria-pressed:bg-accent';
        return (
          <li key={key} className={rows ? '' : 'min-w-0 flex-1'}>
            {rows ? (
              <button
                type="button"
                aria-label={label}
                aria-pressed={picked === key}
                onClick={() => onPick(d)}
                className={cn('flex w-full items-center gap-1.5 px-1 text-xs', own)}
                style={{ height: plan.rowH }}
              >
                <span className="w-10 shrink-0 truncate text-left font-medium">{name}</span>
                <Glyph code={d.k} className="size-4 text-muted-foreground" />
                <span className="tabular w-8 shrink-0 text-right text-muted-foreground">{deg(d.lo, unit)}</span>
                {wide && (
                  <span className="relative h-1 min-w-4 flex-1 rounded-sm bg-foreground/10">
                    <span
                      className="absolute inset-y-0 rounded-sm bg-brand"
                      style={{ left: `${((d.lo - lo) / reach) * 100}%`, right: `${100 - ((d.hi - lo) / reach) * 100}%`, minWidth: 4 }}
                    />
                  </span>
                )}
                <span className={cn('tabular w-7 shrink-0 text-right font-medium', !wide && 'ml-auto')}>{deg(d.hi, unit)}</span>
              </button>
            ) : (
              <button
                type="button"
                aria-label={label}
                aria-pressed={picked === key}
                onClick={() => onPick(d)}
                className={cn('flex h-[62px] w-full flex-col items-center justify-between py-0.5 text-xs', own)}
              >
                <span className="max-w-full truncate text-muted-foreground">{name}</span>
                <Glyph code={d.k} className="size-[18px]" />
                <span className="tabular whitespace-nowrap font-medium">
                  {deg(d.hi, unit)} <span className="font-normal text-muted-foreground">{deg(d.lo, unit)}</span>
                </span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Stats({ data, unit }: { data: Weather; unit: Unit }) {
  const { air, now } = data;
  const soon = data.hours.find((p) => p.t > Date.now());
  const cells: Array<[LucideIcon, string, string]> = [
    [Wind, 'Wind', speed(now.wind, unit)],
    [Droplets, 'Humidity', `${now.damp}%`],
    air
      ? [Leaf, 'Air', `${AIR[air.band] ?? AIR[5]}${air.index === null ? '' : ` ${air.index}`}`]
      : [Droplet, soon && fallOf(soon.k) === 'snow' ? 'Snow' : 'Rain', `${soon?.r ?? 0}%`],
  ];
  return (
    <dl className="grid h-[38px] shrink-0 grid-cols-3 gap-2 border-t border-foreground/10 pt-1.5">
      {cells.map(([Icon, name, value]) => (
        <div key={name} className="min-w-0 leading-tight">
          <dt className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Icon className="size-3 shrink-0" aria-hidden="true" />
            {name}
          </dt>
          <dd className="tabular truncate text-[13px] font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const CREDITS = {
  'open-meteo': ['Open-Meteo', 'https://open-meteo.com/'],
  openweather: ['OpenWeather', 'https://openweathermap.org/'],
} as const;
/** What is coming, and whose forecast it is. */
function Footer({ source, text }: { source: Weather['source']; text: string }) {
  const { preview } = useWidgetPlace();
  const [name, url] = CREDITS[source];
  return (
    <p className="-mt-1 flex h-3.5 shrink-0 justify-between gap-3 text-[11px] leading-[14px] text-muted-foreground">
      <span className="truncate">{text}</span>
      <a href={url} target="_blank" rel="noreferrer noopener" tabIndex={preview ? -1 : undefined} className="shrink-0 hover:underline">
        {name}
      </a>
    </p>
  );
}

export function Settings({ config, setConfig }: WidgetProps<Config>) {
  const key = useApiKey('openweather');
  return (
    <div className="space-y-2">
      <PlacePicker value={config.place} onChange={(place) => setConfig({ place })} />
      <p className="text-xs leading-snug text-muted-foreground">
        {key ? 'Weather by OpenWeather with your key. Place search by ' : 'Weather data by '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-foreground">
          Open-Meteo.com
        </a>
        {key ? '.' : ' (CC BY 4.0). No key needed; an OpenWeather key is optional.'}
      </p>
    </div>
  );
}
