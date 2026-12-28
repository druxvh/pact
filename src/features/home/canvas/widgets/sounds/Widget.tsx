import {
  AudioWaveform,
  Check,
  ChevronDown,
  CloudRain,
  Droplets,
  Flame,
  type LucideIcon,
  MoonStar,
  Pause,
  Play,
  Timer,
  Volume2,
  Waves,
  Wind,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { useWidgetData } from '../../data';
import { useBody, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { Bars } from './Bars';
import { LevelTile } from './LevelTile';
import {
  clean,
  type Data,
  DEMO,
  nameOf,
  PRESETS,
  presetOf,
  SOUND_LABEL,
  SOUNDS,
  type Sound,
  STOPS,
  setLevel,
  silent,
  tileGrid,
  timeLeft,
  toggle,
} from './logic';
import { meta } from './meta';
import { follow, pause, play, restop, useMixer } from './mixer';

const ICON: Record<Sound, LucideIcon> = { rain: CloudRain, waves: Waves, wind: Wind, fire: Flame, stream: Droplets, night: MoonStar, brown: AudioWaveform };
const GAP = 6;

/** "28 min left", counted from the clock. */
function useLeft(endsAt: number | null): string | null {
  const read = () => (endsAt === null ? null : `${timeLeft(endsAt - Date.now())} left`);
  const [text, setText] = useState(read);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `read` only depends on endsAt
  useEffect(() => {
    setText(read());
    if (endsAt === null) return;
    const t = setInterval(() => setText(read()), 1000);
    return () => clearInterval(t);
  }, [endsAt]);
  return text;
}

export default function Widget({ id }: WidgetProps) {
  const { preview } = useWidgetPlace();
  const body = useBody();
  const [w, h] = [body.w - 2, body.h - 2]; // Grind's frame is 2px thick
  const [data, setData] = useWidgetData(id, clean, DEMO);
  const { levels, volume, stop } = data;
  const playing = useMixer((s) => s.owner === id);
  const endsAt = useMixer((s) => (s.owner === id ? s.endsAt : null));
  const blocked = useMixer((s) => s.blocked);
  const left = useLeft(endsAt);

  useEffect(() => follow(id, data), [id, data]);
  useEffect(() => () => pause(id), [id]);
  const nothing = silent(levels);
  useEffect(() => {
    if (nothing) pause(id);
  }, [nothing, id]);

  /** Applies a change and starts to play if it makes sense; only ever called from a click or a key. */
  const change = (edit: (now: Data) => Data, start = false) => {
    if (preview) return;
    let next = data;
    setData((d) => {
      next = edit(d);
      return next;
    });
    if (start && !playing && !silent(next.levels)) void play(id, next);
  };
  const choose = (p: (typeof PRESETS)[number]) => change((d) => ({ ...d, levels: p.levels }), true);
  const press = () => {
    if (preview) return;
    if (playing) pause(id);
    else if (nothing) choose(PRESETS[0] as (typeof PRESETS)[number]);
    else void play(id, data);
  };
  const setStop = (minutes: Data['stop']) => {
    change((d) => ({ ...d, stop: minutes }));
    restop(id, { ...data, stop: minutes });
  };

  const tiles = tileGrid(SOUNDS.length + 1, w, h - 50, GAP).th > 0; // no room for all of them: just the button and the mixes
  const big = h >= 220 && w >= 220;
  const disc = big ? 52 : tiles ? 40 : Math.min(44, Math.max(36, h));
  const showTimer = w >= 230;
  // what the tiles don't need goes to the picture of the sound
  const deck = tiles ? disc : h;
  const free = h - deck - 10;
  const tilesH = big ? Math.min(free - 62, Math.max(110, Math.round(free * 0.62)), w < 260 ? 330 : 240) : free;
  const stripH = big ? free - tilesH - 10 : 0;
  const { cols, tw, th } = tileGrid(SOUNDS.length + 1, w, Math.max(40, tilesH), GAP);
  const barsW = big ? 0 : w - disc - 10 - 130 - (showTimer ? 34 : 0);
  const preset = presetOf(levels);

  const status = blocked && !playing ? 'The browser kept it quiet. Try again' : playing ? (left ?? 'Playing') : nothing ? 'Tap a sound to start' : 'Paused';

  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <div className="flex shrink-0 items-center gap-2.5" style={{ height: deck }}>
        <button
          type="button"
          aria-label={playing ? 'Pause' : 'Play'}
          aria-pressed={playing}
          onClick={press}
          data-play
          className="grid shrink-0 place-items-center bg-brand text-brand-foreground outline-offset-1 transition-[filter,transform,translate,scale] duration-150 hover:brightness-110 active:scale-95"
          style={{ width: disc, height: disc, borderRadius: '50%' }}
        >
          {playing ? (
            <Pause className={cn('fill-current', big ? 'size-6' : 'size-[18px]')} />
          ) : (
            <Play className={cn('translate-x-px fill-current', big ? 'size-6' : 'size-[18px]')} />
          )}
        </button>
        <div className={cn('min-w-0', barsW >= 40 ? 'w-[120px] shrink-0' : 'flex-1')}>
          <DropdownMenu>
            <DropdownTrigger
              aria-label={`Mix: ${nameOf(levels)}. Choose another`}
              className={cn('-mx-1 flex h-6 max-w-full items-center gap-1 rounded-sm px-1 font-medium hover:bg-accent', big ? 'text-base' : 'text-[13px]')}
            >
              <span className="truncate">{nameOf(levels)}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </DropdownTrigger>
            <DropdownContent align="start">
              {PRESETS.map((p) => (
                <DropdownItem key={p.id} icon={<Check className={cn(preset !== p && 'invisible')} />} onClick={() => choose(p)}>
                  {p.label}
                </DropdownItem>
              ))}
              {!showTimer && (
                <>
                  <DropdownSeparator />
                  <StopItems stop={stop} onPick={setStop} />
                </>
              )}
            </DropdownContent>
          </DropdownMenu>
          <p className="truncate text-xs leading-4 text-muted-foreground" data-status>
            {status}
          </p>
        </div>
        {barsW >= 40 && <Bars w={barsW} h={tiles ? 32 : Math.min(56, h)} playing={playing} levels={levels} />}
        {showTimer && (
          <DropdownMenu>
            <DropdownTrigger
              render={
                <Button variant={stop ? 'soft' : 'ghost'} size="icon-xs" aria-label={stop ? `Stops after ${stop} minutes` : 'Stop after a while'}>
                  <Timer />
                </Button>
              }
            />
            <DropdownContent>
              <StopItems stop={stop} onPick={setStop} />
            </DropdownContent>
          </DropdownMenu>
        )}
      </div>
      {tiles && (
        <>
          {big && (
            <div className="mt-2.5 grid shrink-0 place-items-center" style={{ height: stripH }}>
              <Bars w={w} h={Math.min(stripH - 8, 190)} playing={playing} levels={levels} />
            </div>
          )}
          <fieldset className="mt-2.5 flex shrink-0 flex-wrap content-start" style={{ gap: GAP, maxWidth: cols * (tw + GAP) }}>
            <legend className="sr-only">How much of each sound</legend>
            {SOUNDS.map((s) => (
              <LevelTile
                key={s}
                label={SOUND_LABEL[s]}
                icon={ICON[s]}
                value={levels[s]}
                w={tw}
                h={th}
                onLevel={(v) => change((d) => setLevel(d, s, v))}
                onToggle={() => change((d) => toggle(d, s), levels[s] === 0)}
              />
            ))}
            <LevelTile
              label="Volume"
              icon={Volume2}
              value={volume}
              w={tw}
              h={th}
              onLevel={(v) => change((d) => ({ ...d, volume: v }))}
              onToggle={() => change((d) => ({ ...d, volume: d.volume > 0 ? 0 : 70 }))}
            />
          </fieldset>
        </>
      )}
    </WidgetCard>
  );
}

function StopItems({ stop, onPick }: { stop: Data['stop']; onPick: (m: Data['stop']) => void }) {
  return (
    <>
      <DropdownLabel>Stop after</DropdownLabel>
      {STOPS.map((m) => (
        <DropdownItem key={m} icon={<Check className={cn(stop !== m && 'invisible')} />} onClick={() => onPick(m)}>
          {m ? `${m} minutes` : 'Keep playing'}
        </DropdownItem>
      ))}
    </>
  );
}
