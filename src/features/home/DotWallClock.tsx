import { useMemo } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import {
  type ClockRoom,
  cometLevels,
  cometLook,
  DOT_RADIUS,
  dialAngles,
  FACE_RADIUS,
  FIELD,
  fieldLevels,
  fieldLook,
  QUIET_INK,
  RING,
  readoutFor,
  VIEW_HALF,
} from './dotClock';

const HUB_SCALE = DOT_RADIUS.hub / DOT_RADIUS.quiet;

/** The dial's side: it grows with the window (width and height), within a range per how much else Home has to fit. Whole class names so Tailwind finds them. */
const DIAL_SIZE: Record<ClockRoom, string> = {
  tight: '[--dial:clamp(160px,min(22vw,20vh),200px)]',
  normal: '[--dial:clamp(160px,min(26vw,25vh),260px)]',
  roomy: '[--dial:clamp(176px,min(32vw,30vh),280px)]',
};

const round = (n: number) => Number(n.toFixed(3));

/**
 * The Nothing-inspired wall clock the Dot Matrix style puts on Home: a round matrix of small dots with the hands drawn by lighting the dots
 * they pass near, a ring of 60 dots round it (a bigger one at each hour, a red one ticking the seconds) and, for the digital Home clock, the
 * time in Doto dot-matrix digits underneath. The face and dots take their colours from the theme (ink = `foreground`, the red = `brand`), so
 * light and dark, the accent and wallpapers all just work. See ./dotClock.ts for what is lit and why.
 *
 * Animation is declarative: the caller re-renders it once a second (or a minute, with seconds hidden) and CSS transitions in
 * styles/dotmatrix.css ease each dot to its new size and strength — no timers or frame loops here, so there is nothing to pause when the tab
 * is hidden, and with motion off (the in-app Animations setting, or the OS) the very same dots simply change at the tick.
 */
export function DotWallClock({
  now,
  showSeconds,
  hour12,
  readout,
  label,
  room = 'normal',
}: {
  now: Date;
  /** Seconds are drawn (the red ticking dot, and the seconds beside the digits); otherwise the hands sit on the whole minute and the 12 marker is the red one. */
  showSeconds: boolean;
  /** The digits are 12-hour with AM/PM; otherwise 24-hour. (The dial itself is always a 12-hour dial.) */
  hour12: boolean;
  /** Show the digits under the dial (the Home "digital" clock); the "analog" clock is the dial alone. */
  readout: boolean;
  /** The time as it is spoken ("10:42 PM"): the dial's accessible name. With digits the page heading says it instead and the dial is a picture. */
  label: string;
  /** How big the dial may be (see ClockRoom). */
  room?: ClockRoom;
}) {
  const motionOff = useMotionOff();

  const field = useMemo(() => fieldLevels(dialAngles(now, showSeconds)), [now, showSeconds]);
  const comet = useMemo(() => (showSeconds ? cometLevels(now.getSeconds()) : null), [now, showSeconds]);
  const digits = readoutFor(now, hour12);

  return (
    <div data-dotclock-block="" className={`flex flex-col items-center gap-[calc(var(--dial)*0.07)] ${DIAL_SIZE[room]}`}>
      <svg
        viewBox={`${-VIEW_HALF} ${-VIEW_HALF} ${VIEW_HALF * 2} ${VIEW_HALF * 2}`}
        data-dotclock=""
        data-motion={motionOff ? 'off' : 'on'}
        role="img"
        aria-label={label}
        // with the digits the page heading says the time, so the dial and the digits are only pictures of it
        aria-hidden={readout || undefined}
        className="size-(--dial) shrink-0"
      >
        <circle r={FACE_RADIUS} className="fill-card stroke-border" strokeWidth="1" vectorEffect="non-scaling-stroke" />

        <g data-layer="ring">
          {RING.map((d) => (
            <circle
              key={d.i}
              cx={d.x}
              cy={d.y}
              r={d.i === 0 ? DOT_RADIUS.twelve : d.quarter ? DOT_RADIUS.quarter : d.hour ? DOT_RADIUS.hour : DOT_RADIUS.ring}
              // the red one is the 12 marker, when there are no seconds to be red instead
              className={d.i === 0 && !showSeconds ? 'fill-brand' : 'fill-foreground'}
              style={d.hour ? undefined : { opacity: QUIET_INK }}
            />
          ))}
        </g>

        <g data-layer="field" className="fill-foreground">
          {FIELD.map((d, n) => {
            const level = field[n] ?? { hour: 0, minute: 0 };
            const lit = Math.max(level.hour, level.minute);
            const hub = d.col === 0 && d.row === 0;
            const look = fieldLook(level);
            return (
              <circle
                key={d.id}
                cx={d.col}
                cy={d.row}
                r={DOT_RADIUS.quiet}
                data-lit={lit > 0 ? round(lit) : undefined}
                style={{ transform: `scale(${round(hub ? HUB_SCALE : look.scale)})`, opacity: hub ? 1 : round(look.ink) }}
              />
            );
          })}
        </g>

        {comet && (
          <g data-layer="comet" className="fill-brand">
            {RING.map((d) => {
              const level = comet[d.i] ?? 0;
              const look = cometLook(level);
              return (
                <circle
                  key={d.i}
                  cx={d.x}
                  cy={d.y}
                  r={DOT_RADIUS.head}
                  data-lit={level > 0 ? round(level) : undefined}
                  style={{ transform: `scale(${round(look.scale)})`, opacity: round(look.ink) }}
                />
              );
            })}
          </g>
        )}
      </svg>

      {readout && (
        <p
          aria-hidden="true"
          data-display=""
          data-dotclock-readout=""
          className="flex items-baseline justify-center whitespace-nowrap leading-none text-foreground text-[calc(var(--dial)*0.17)]"
        >
          <span>
            {digits.hours}:{digits.minutes}
          </span>
          {/* the small labels are set in the style's mono face: Doto's 5×7 dots are unreadable at their size. Their floors are on the screen, not in
              the frame's scaled pixels (--clock-z is how much the Home clock frame scales; 1 anywhere else), so Small keeps them as readable as Medium */}
          {showSeconds && (
            <span className="ml-[0.4em] font-mono text-[max(calc(12px/var(--clock-z,1)),0.42em)] font-normal tabular tracking-normal text-muted-foreground">
              :{digits.seconds}
            </span>
          )}
          {digits.period && (
            <span className="ml-[0.4em] inline-block w-[2ch] font-mono text-[max(calc(11px/var(--clock-z,1)),0.36em)] font-normal uppercase tracking-widest text-muted-foreground">
              {digits.period}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
