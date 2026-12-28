import { RotateCcw, Shapes } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { IconButton } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { frameDt, subscribe } from '@/features/stylewall/loop';
import { useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { drawField, drawLife, drawOrbits, drawOrbitsBack } from './draw';
import {
  bloom,
  fadeLife,
  gridFor,
  launch,
  newField,
  newLife,
  newOrbits,
  type Pointer,
  put,
  seedLife,
  stale,
  stamp,
  stepField,
  stepLife,
  stepOrbits,
} from './logic';
import { meta, SCENE_LABEL, SCENES, type Scene } from './meta';
import { type Palette, readPalette, watchPalette } from './palette';

type Config = { scene: Scene; pace: 'slow' | 'calm' | 'lively' };
const PACE = { slow: 0.5, calm: 1, lively: 2 } as const;
const FPS = 30;

/** One world with its brush. `still` is the picture shown when nothing may move. */
type World = {
  step: (dt: number, p: Pointer) => void;
  draw: (ctx: CanvasRenderingContext2D, colours: Palette) => void;
  tap: (x: number, y: number, dragging: boolean) => void;
};

function makeWorld(scene: Scene, w: number, h: number): World {
  const rand = Math.random; // only decoration hangs on it
  if (scene === 'life') {
    const { cell, cols, rows, ox, oy } = gridFor(w, h);
    const life = newLife(cols, rows);
    seedLife(life, rand);
    for (let i = 0; i < 12; i++) {
      stepLife(life);
      fadeLife(life, 0.1);
    }
    let wait = 0;
    let tired = 0;
    let last = '';
    return {
      step: (dt) => {
        fadeLife(life, dt);
        wait += dt;
        if (wait < 0.24) return;
        wait = 0;
        stepLife(life);
        // a few more rounds of what has settled, then something new walks in
        tired = stale(life) ? tired + 1 : 0;
        if (tired > 14 || life.gen % 1500 === 0) {
          seedLife(life, rand);
          tired = 0;
        }
      },
      draw: (ctx, colours) => drawLife(ctx, life, w, h, colours),
      tap: (x, y, dragging) => {
        const cx = Math.floor((x - ox) / cell);
        const cy = Math.floor((y - oy) / cell);
        if (dragging && last === `${cx},${cy}`) return;
        last = `${cx},${cy}`;
        // one cell alone would die at once: a tap plants something that lives, a drag paints
        if (dragging) {
          put(life, cx, cy);
          put(life, cx + 1, cy);
        } else stamp(life, rand, cx - 1, cy - 1);
        fadeLife(life, 0.1);
      },
    };
  }
  if (scene === 'orbits') {
    const o = newOrbits(w, h, rand);
    const back = document.createElement('canvas');
    let lean = Number.NaN;
    let worn: Palette | null = null;
    return {
      step: (dt, p) => stepOrbits(o, dt, p),
      draw: (ctx, colours) => {
        const pen = back.getContext('2d');
        if (pen && (worn !== colours || !(Math.abs(o.lean - lean) < 0.006))) {
          lean = o.lean;
          worn = colours;
          back.width = ctx.canvas.width; // (also wipes it)
          back.height = ctx.canvas.height;
          pen.scale(back.width / w, back.height / h);
          drawOrbitsBack(pen, o, colours);
        }
        ctx.drawImage(back, 0, 0, w, h);
        drawOrbits(ctx, o, colours);
      },
      tap: (x, y, dragging) => !dragging && launch(o, x, y),
    };
  }
  const f = newField(w, h, rand);
  for (let i = 0; i < 110; i++) stepField(f, 1 / 30, rand); // it opens as a finished picture, not as an empty page
  return {
    step: (dt, p) => stepField(f, dt, rand, p),
    draw: (ctx, colours) => drawField(ctx, f, colours),
    tap: (x, y, dragging) => bloom(f, x, y, rand, dragging ? 3 : 28),
  };
}

export default function Widget({ config, setConfig }: WidgetProps<Config>) {
  const { w: boxW, h: boxH, frame, preview, title } = useWidgetPlace();
  const edge = frame === 'bare' ? 0 : 2;
  const w = Math.max(1, boxW - edge);
  const h = Math.max(1, boxH - edge);
  const still = useMotionOff();
  const canvas = useRef<HTMLCanvasElement>(null);
  const restart = useRef<() => void>(() => {});
  const { scene } = config;
  const pace = PACE[config.pace] ?? 1;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    // sharp on a dense screen and at the widget's own zoom, but never more than twice: the rest is only heat
    const shown = el.getBoundingClientRect().width / w || 1;
    const scale = Math.min(2, Math.max(1, window.devicePixelRatio * Math.min(2, shown)));
    el.width = Math.round(w * scale);
    el.height = Math.round(h * scale);
    let colours = readPalette(el);
    let world = makeWorld(scene, w, h);
    const pointer: Pointer = { x: w / 2, y: h / 2, force: 0 };
    let near = false;
    let down = false;

    const paint = () => {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, w, h);
      world.draw(ctx, colours);
    };
    let last = 0;
    const gap = 1000 / (preview ? 15 : FPS) - 4; // (a screen's frames never fall exactly on ours)
    const tick = (now: number) => {
      if (now - last < gap) return;
      const dt = frameDt(now, last);
      last = now;
      pointer.force += ((near ? 1 : 0) - pointer.force) * Math.min(1, dt * 1.3); // slowly, or the lines get a kink where it began
      world.step(dt * pace, pointer);
      paint();
    };
    let stop: (() => void) | null = null;
    const run = (on: boolean) => {
      if (on && !stop && !still) {
        last = 0;
        stop = subscribe(tick);
      } else if (!on) {
        stop?.();
        stop = null;
      }
    };
    paint();
    const io = new IntersectionObserver((entries) => run(entries.at(-1)?.isIntersecting ?? false));
    io.observe(el);
    const unwatch = watchPalette(() => {
      colours = readPalette(el);
      paint();
    });
    restart.current = () => {
      world = makeWorld(scene, w, h);
      paint();
    };

    const where = (e: PointerEvent): [number, number] => {
      const r = el.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h];
    };
    const onMove = (e: PointerEvent) => {
      const [x, y] = where(e);
      if (near) {
        pointer.x += (x - pointer.x) * 0.5;
        pointer.y += (y - pointer.y) * 0.5;
      } else [pointer.x, pointer.y] = [x, y];
      near = true;
      if (down) {
        world.tap(x, y, true);
        if (still) paint();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = true;
      world.tap(...where(e), false);
      if (still) paint();
    };
    const onUp = () => {
      down = false;
    };
    const onLeave = () => {
      near = false;
      down = false;
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onLeave);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      run(false);
      io.disconnect();
      unwatch();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onLeave);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [scene, pace, w, h, still, preview]);

  const next = SCENES[(SCENES.indexOf(scene) + 1) % SCENES.length] as Scene;
  const roomy = w >= 96 && h >= 60;
  return (
    <WidgetCard icon={meta.icon} title={meta.label} className="group/flow relative isolate overflow-hidden rounded-lg">
      {/* its own layer over the padding and the title row, so the picture reaches every edge */}
      <div className="absolute inset-0 z-10 bg-[radial-gradient(120%_110%_at_85%_0%,color-mix(in_oklab,var(--brand)_9%,transparent),transparent_65%)]">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`${SCENE_LABEL[scene]}: a slowly changing picture in your colours`}
          className="block size-full touch-pan-y"
          style={title ? { maskImage: 'linear-gradient(transparent 20px, #000 58px)' } : undefined}
        />
        {roomy && (
          <div className="absolute bottom-2 end-2 flex gap-1 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover/flow:opacity-100 [@media(hover:none)]:opacity-70">
            <IconButton
              label={`Next: ${SCENE_LABEL[next]}`}
              size="icon-xs"
              variant="secondary"
              className="border bg-popover text-popover-foreground"
              onClick={() => setConfig({ scene: next })}
            >
              <Shapes />
            </IconButton>
            <IconButton
              label="Start over"
              size="icon-xs"
              variant="secondary"
              className="border bg-popover text-popover-foreground"
              onClick={() => restart.current()}
            >
              <RotateCcw />
            </IconButton>
          </div>
        )}
      </div>
    </WidgetCard>
  );
}
