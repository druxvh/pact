import { useEffect, useState } from 'react';
import { AnalogClock } from '@/features/home/AnalogClock';
import { ClockFrame } from '@/features/home/ClockFrame';
import { useClockLook } from '@/features/home/clockLook';
import { DotWallClock } from '@/features/home/DotWallClock';
import { clockRoom } from '@/features/home/dotClock';
import { GrindDigits } from '@/features/home/GrindDigits';
import { useHomeLayoutStore } from '@/features/home/layout';
import { TimeGlyph } from '@/features/home/TimeGlyph';
import { cn } from '@/lib/cn';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useUserStore } from '@/store/useUserStore';

/** Re-renders on the minute (or every second when seconds are shown), aligned to the boundary rather than drifting. */
function useNow(everySecond: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const step = everySecond ? 1000 : 60_000;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      // A hidden tab keeps no timer: nobody can see the clock, and with seconds on it was a React render a second in every background tab.
      timer = document.hidden
        ? undefined
        : window.setTimeout(
            () => {
              setNow(new Date());
              schedule();
            },
            step - (Date.now() % step) + 20,
          );
    };
    setNow(new Date());
    schedule();
    // Tab shown again / waking from sleep: resync immediately, then carry on.
    const onVisibility = () => {
      if (!document.hidden) setNow(new Date());
      schedule();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [everySecond]);
  return now;
}

function greetingFor(hour: number): string {
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Good night';
}

/** “Good evening, Sam · Monday, 16 November” — either half can be switched off. */
function DateLine({ now, className }: { now: Date; className: string }) {
  const { showGreeting, showDate } = useClockLook();
  const name = useUserStore((s) => s.currentUser.displayName);
  // Dusk puts a small sun or moon before the greeting; no other style draws it.
  const dusk = useAppearanceStore((s) => s.style === 'dusk');
  if (!showGreeting && !showDate) return null;

  const first = name.trim().split(/\s+/)[0] ?? '';
  const named = first && first.toLowerCase() !== 'you';
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(now);

  return (
    <p data-greeting className={className}>
      {showGreeting && (
        <>
          {dusk && <TimeGlyph hour={now.getHours()} />}
          {greetingFor(now.getHours())}
          {named && <span className="text-foreground">, {first}</span>}
          {showDate && <span className="mx-2 text-subtle-foreground">·</span>}
        </>
      )}
      {showDate && date}
    </p>
  );
}

const TEXT = { start: 'text-left', center: 'text-center', end: 'text-right' } as const;
const ITEMS = { start: 'items-start', center: 'items-center', end: 'items-end' } as const;
const JUSTIFY = { start: 'justify-start', center: 'justify-center', end: 'justify-end' } as const;

export function Clock() {
  const clock = useSettingsStore((s) => s.clock);
  const { clockStyle: style, showSeconds: wantSeconds, align } = useClockLook();
  const showSeconds = wantSeconds && (style === 'digital' || style === 'analog');
  const now = useNow(showSeconds);
  // Dot Matrix draws its own clock: a wall clock of dots (see DotWallClock). It stands in for both the digital and the analog Home clock.
  const dotMatrix = useAppearanceStore((s) => s.style === 'dotmatrix');
  const room = useHomeLayoutStore((s) => clockRoom({ widgets: s.layout.widgets.length, search: s.layout.showSearch, shortcuts: s.layout.showShortcuts }));

  const hour12 = clock === 'auto' ? undefined : clock === '12h';
  const parts = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12 }).formatToParts(now);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '';
  const period = parts.find((p) => p.type === 'dayPeriod')?.value;
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const spoken = `${hour}:${minute}${period ? ` ${period}` : ''}`;

  if (style === 'none') {
    return (
      <ClockFrame>
        <DateLine now={now} className={cn('text-xl font-light tracking-tight text-muted-foreground sm:text-2xl', TEXT[align])} />
      </ClockFrame>
    );
  }

  if (dotMatrix && (style === 'digital' || style === 'analog')) {
    const digital = style === 'digital';
    return (
      <ClockFrame>
        <div className={cn('flex flex-col gap-4', ITEMS[align], TEXT[align])}>
          {/* the digital clock is the page's heading; its dial and digits are pictures of it */}
          {digital && <h1 className="sr-only">{spoken}</h1>}
          <DotWallClock now={now} showSeconds={showSeconds} hour12={period !== undefined} readout={digital} label={spoken} room={room} />
          <DateLine now={now} className="text-[15px] text-muted-foreground" />
        </div>
      </ClockFrame>
    );
  }

  if (style === 'analog') {
    return (
      <ClockFrame>
        <div className={cn('flex flex-col gap-4', ITEMS[align], TEXT[align])}>
          <AnalogClock now={now} showSeconds={showSeconds} label={spoken} />
          <DateLine now={now} className="text-[15px] text-muted-foreground" />
        </div>
      </ClockFrame>
    );
  }

  const compact = style === 'compact';
  return (
    <ClockFrame>
      <div className={TEXT[align]}>
        <h1 data-display className={cn('tabular flex items-baseline', JUSTIFY[align], 'gap-2 font-light leading-none tracking-tighter')}>
          <span className={compact ? 'text-[clamp(44px,7vw,64px)]' : 'text-[clamp(64px,11vw,112px)]'}>
            <span className="sr-only">{spoken}</span>
            <span aria-hidden="true">
              <GrindDigits text={hour} />
              <span className="mx-[0.04em] animate-pulse text-brand-text/80 [animation-duration:2s]">:</span>
              <GrindDigits text={minute} />
              {showSeconds && !compact && (
                <span className="ml-[0.12em] align-baseline text-[0.36em] font-normal text-muted-foreground">
                  <span className="mr-[0.04em] opacity-60">:</span>
                  <GrindDigits text={seconds} />
                </span>
              )}
            </span>
          </span>
          {period && (
            <span
              className={
                compact
                  ? // 13px on the screen at Small too (--clock-z is how much the clock frame scales)
                    'text-[max(13px,calc(11px/var(--clock-z,1)))] font-normal uppercase tracking-widest text-muted-foreground'
                  : 'text-[clamp(16px,2vw,24px)] font-normal uppercase tracking-widest text-muted-foreground'
              }
            >
              {period}
            </span>
          )}
        </h1>
        <DateLine now={now} className={compact ? 'mt-2 text-sm text-muted-foreground' : 'mt-3 text-[15px] text-muted-foreground'} />
      </div>
    </ClockFrame>
  );
}
