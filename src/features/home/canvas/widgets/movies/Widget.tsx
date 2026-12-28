import { ChevronRight, Star } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { CONSENT } from '@/lib/dataConsent';
import { useWidgetPlace } from '../../frame';
import { useApiKey } from '../../keys';
import { NeedsKey, RemoteView } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { useRoom } from '../weather/useRoom';
import { backdropUrl, DEMO, type Film, FOOT, isFilms, type Kind, loadFilms, NOTICE, type Plan, pageUrl, planFor, posterUrl, type Span } from './logic';
import { meta } from './meta';
import { PosterArt } from './PosterArt';

type Props = WidgetProps<{ kind: Kind; span: Span }>;
const TTL = 6 * 3_600_000;
const OUT = { target: '_blank', rel: 'noreferrer noopener' } as const;
const density = () => (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);

export default function Widget({ id, config: { kind, span }, setConfig }: Props) {
  const key = useApiKey('tmdb');
  const { preview } = useWidgetPlace();
  const { w, h } = useRoom();
  const ready = key !== null || preview;
  const remote = useRemote<Film[]>({
    key: ready ? `tmdb:${kind}:${span}` : null,
    ttl: TTL,
    load: (ask) => loadFilms(ask, key ?? '', kind, span),
    check: isFilms,
    demo: DEMO,
    consent: CONSENT.widgetKey,
  });
  const late = Boolean(remote.problem && remote.at !== null && Date.now() - remote.at > TTL * 4);
  return (
    <WidgetCard
      icon={meta.icon}
      title={kind === 'tv' ? 'Trending series' : meta.label}
      action={
        ready &&
        w >= 300 && (
          <div className="flex shrink-0">
            {(['day', 'week'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={s === span}
                onClick={() => setConfig({ span: s })}
                className={cn(
                  'h-6 rounded-sm px-2 text-xs font-medium transition-colors focus-visible:-outline-offset-2',
                  s === span ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {s === 'day' ? 'Today' : 'This week'}
              </button>
            ))}
          </div>
        )
      }
    >
      {ready ? (
        <RemoteView remote={remote} id={id} provider="tmdb" consent={CONSENT.widgetKey} staleAfter={TTL * 4}>
          {(films) => <Films key={`${kind}${span}`} films={films} kind={kind} plan={planFor(w, h - (late ? 22 : 0))} />}
        </RemoteView>
      ) : (
        <NeedsKey id={id} provider="tmdb" />
      )}
    </WidgetCard>
  );
}

function Films({ films, kind, plan }: { films: Film[]; kind: Kind; plan: Plan }) {
  const [at, setAt] = useState(0);
  const shown = films[at % films.length] as Film;
  const tiles = films.slice(0, plan.cols * plan.rows);
  const look = plan.mode === 'hero' || plan.mode === 'strip';
  const wall = (
    <ul className="grid shrink-0" style={{ gridTemplateColumns: `repeat(${plan.cols}, ${plan.pw}px)`, gap: plan.gap }}>
      {tiles.map((f, i) => (
        <li key={f.id}>
          <Tile film={f} kind={kind} plan={plan} picked={look && f === shown} onLook={look ? () => setAt(i) : undefined} />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {plan.mode === 'one' && (
        <div className="flex gap-3" style={{ height: plan.ph }}>
          <div aria-hidden="true" className="relative block shrink-0 overflow-hidden rounded-md bg-muted" style={{ width: plan.pw, height: plan.ph }}>
            <Picture key={shown.id} film={shown} w={plan.pw} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <a
              href={pageUrl(kind, shown.id)}
              {...OUT}
              dir="auto"
              className="line-clamp-2 break-words text-[13px] font-medium leading-[17px] hover:text-(--brand-text) focus-visible:-outline-offset-2"
            >
              {shown.title}
            </a>
            <Facts film={shown} className="mt-0.5" />
            <IconButton
              label={kind === 'tv' ? 'Next series' : 'Next film'}
              size="icon-xs"
              onClick={() => setAt((at + 1) % films.length)}
              className="-ml-1 mt-auto focus-visible:-outline-offset-2"
            >
              <ChevronRight />
            </IconButton>
          </div>
        </div>
      )}
      {plan.mode === 'strip' && (
        <div className="flex gap-5" style={{ height: plan.ph }}>
          <div className="min-w-0 shrink-0" style={{ width: plan.textW }}>
            <a
              href={pageUrl(kind, shown.id)}
              {...OUT}
              dir="auto"
              className="block truncate text-base font-semibold leading-5 tracking-tight hover:text-(--brand-text) focus-visible:-outline-offset-2"
            >
              {shown.title}
            </a>
            <Facts film={shown} className="mt-0.5" />
            {/* title 20, facts 18, a gap of 6, then lines of 18 */}
            <p
              className="mt-1.5 line-clamp-3 text-xs leading-[18px] text-muted-foreground"
              style={{ WebkitLineClamp: Math.max(1, Math.floor((plan.ph - 46) / 18)) }}
            >
              {shown.about}
            </p>
          </div>
          {wall}
        </div>
      )}
      {plan.mode === 'hero' && (
        <>
          <Hero film={shown} kind={kind} h={plan.heroH} />
          <div style={{ marginTop: plan.gap }}>{wall}</div>
        </>
      )}
      {plan.mode === 'wall' && wall}
      <p className="mt-auto flex shrink-0 items-end text-[11px] leading-4 text-subtle-foreground" style={{ height: FOOT }}>
        <a href="https://www.themoviedb.org" {...OUT} title={NOTICE} className="hover:text-foreground hover:underline">
          Data by TMDB
        </a>
      </p>
    </div>
  );
}

/** The poster; drawn when there is none, or it doesn't come. */
function Picture({ film: f, w }: { film: Film; w: number }) {
  const [broken, setBroken] = useState(false);
  if (f.poster && !broken) {
    return (
      <img
        src={posterUrl(f.poster, w, density())}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="absolute inset-0 size-full object-cover"
      />
    );
  }
  return (
    <>
      <PosterArt id={f.id} seed={f.title} className="absolute inset-0 size-full" />
      {w >= 64 && (
        <span className="absolute inset-x-0 bottom-0 px-[9%] pb-[9%]" aria-hidden="true">
          <span
            className="line-clamp-3 text-balance break-words font-semibold leading-[1.12] tracking-tight text-white"
            style={{ fontSize: Math.max(11, Math.min(26, w / 7.5)), textShadow: '0 1px 8px rgb(0 0 0 / .55)' }}
          >
            {f.title}
          </span>
        </span>
      )}
    </>
  );
}

const Facts = ({ film: f, className, light = false }: { film: Film; className?: string; light?: boolean }) => (
  <p className={cn('tabular flex h-4 items-center gap-2 text-[11px] leading-4', light ? 'text-white/85' : 'text-muted-foreground', className)}>
    {f.year}
    {f.rating > 0 && (
      <span className="flex items-center gap-1">
        <Star className={cn('size-3 fill-current', !light && 'text-brand-text')} aria-hidden="true" />
        {f.rating.toFixed(1)}
        <span className="sr-only"> out of 10</span>
      </span>
    )}
  </p>
);

function Tile({ film: f, kind, plan, picked, onLook }: { film: Film; kind: Kind; plan: Plan; picked: boolean; onLook?: () => void }) {
  const words = !onLook && plan.pw >= 100 && plan.ph >= 140;
  const lines = Math.max(2, Math.floor((plan.ph - 58) / 15));
  return (
    <a
      href={pageUrl(kind, f.id)}
      {...OUT}
      title={words ? undefined : f.title}
      aria-label={`${f.title}${f.year && `, ${f.year}`}${f.rating ? `, rated ${f.rating.toFixed(1)}` : ''}`}
      onPointerEnter={onLook}
      onFocus={onLook}
      className="group block focus-visible:-outline-offset-2"
      style={{ width: plan.pw }}
    >
      <span className="relative block overflow-hidden rounded-md bg-muted" style={{ height: plan.ph }}>
        <span className="absolute inset-0 transition-transform duration-500 ease-out-quart group-hover:scale-105">
          <Picture film={f} w={plan.pw} />
        </span>
        {words && (
          <span className="absolute inset-0 flex flex-col justify-end bg-black/90 p-2.5 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
            <span dir="auto" className="line-clamp-2 break-words text-xs font-semibold leading-[15px]">
              {f.title}
            </span>
            <span className="mt-1 line-clamp-6 text-[11px] leading-[15px] text-white/85" style={{ WebkitLineClamp: lines }}>
              {f.about}
            </span>
          </span>
        )}
        {picked && <span className="absolute inset-0 rounded-md border-2 border-brand" />}
      </span>
      {plan.caption > 0 && (
        <span className="block pt-1" style={{ height: plan.caption }}>
          <span dir="auto" className="block truncate text-xs font-medium leading-4">
            {f.title}
          </span>
          <span className="tabular flex h-4 items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
            {f.year}
            {f.rating > 0 && (
              <span className="flex items-center gap-0.5">
                <Star className="size-2.5 fill-current text-brand-text" aria-hidden="true" />
                {f.rating.toFixed(1)}
              </span>
            )}
          </span>
        </span>
      )}
    </a>
  );
}

function Hero({ film: f, kind, h }: { film: Film; kind: Kind; h: number }) {
  const { w } = useRoom();
  const [broken, setBroken] = useState<string | null>(null);
  const src = f.backdrop && f.backdrop !== broken ? f.backdrop : null;
  const size = Math.round(Math.max(24, Math.min(52, h / 6.5, w / 15)));
  const lines = Math.max(1, Math.min(4, Math.floor((h - size * 1.1 - 66) / 19)));
  return (
    <a
      href={pageUrl(kind, f.id)}
      {...OUT}
      className="relative block shrink-0 overflow-hidden rounded-md bg-neutral-900 text-white focus-visible:-outline-offset-2"
      style={{ height: h }}
    >
      <span key={f.id} className="absolute inset-0 animate-[fade-up_.45s_var(--ease-out-quart)_both]">
        {src ? (
          <img
            src={backdropUrl(src, w, density())}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBroken(src)}
            className="size-full object-cover"
            style={{ objectPosition: '50% 25%' }}
          />
        ) : (
          <PosterArt id={f.id} seed={f.title} className="size-full" />
        )}
      </span>
      <span className="absolute inset-0 bg-linear-to-r from-black/85 via-black/50 to-black/5" />
      <span className="absolute inset-0 flex max-w-[34rem] flex-col justify-end p-5" style={{ width: '72%' }}>
        <span dir="auto" className="truncate pb-1 font-semibold leading-[1.1] tracking-tight" style={{ fontSize: size }}>
          {f.title}
        </span>
        <Facts film={f} light className="text-xs" />
        <span className="mt-1.5 line-clamp-4 text-pretty text-[13px] leading-[19px] text-white/85" style={{ WebkitLineClamp: lines }}>
          {f.about}
        </span>
      </span>
    </a>
  );
}

/** TMDB asks everyone who uses its data to say this. */
export function Settings(_: Props) {
  return <p className="text-xs leading-snug text-muted-foreground">{NOTICE}</p>;
}
