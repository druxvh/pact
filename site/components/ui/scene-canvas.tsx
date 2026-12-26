'use client';
import { useEffect, useRef } from 'react';
import { gsap } from '~/lib/gsap';
import { prepare } from '~/lib/near';
import { type Scene, type SceneId, type SceneOptions, scene } from '~/lib/pact';
import { currentTheme, motionIsOff } from '~/lib/prefs';
import { useTabLive } from '~/lib/stage';

/**
 * One of pact's animated wallpapers, running live behind a tab. `drive` may steer it on every frame: light to dark, accent colour, which engraving, and the
 * parallax the pointer gives it. With motion off it draws a single still frame, as pact does.
 */
export function SceneCanvas({
  id,
  className,
  accent = '#ff6b12',
  drive,
  density = 1,
}: {
  id: SceneId;
  className?: string;
  accent?: string;
  drive?: (o: SceneOptions, dt: number) => void;
  density?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(false);
  const steer = useRef(drive);
  steer.current = drive;
  useTabLive(canvas, (on) => {
    live.current = on;
  });

  useEffect(() => {
    const cv = canvas.current as HTMLCanvasElement;
    const ctx = cv.getContext('2d', { alpha: false });
    if (!ctx) return;
    let gone = false;
    let made: Scene | null = null;
    let stop = () => {};
    const mount = () =>
      void scene(id).then((factory) => {
        if (!factory || gone) return;
        const dark = () => (currentTheme() === 'dark' ? 1 : 0);
        const options: SceneOptions = { dark: dark(), accent, plate: '', tone: '', still: motionIsOff(), px: 0, py: 0 };
        const s = factory({ canvas: cv, ctx, options, seed: 0x5ca1ab1e });
        made = s;
        const aim = { x: 0, y: 0 };
        let t = s.stillTime;
        let since = 0;
        let key = '';
        let drawn = ''; // with motion off: what the still picture on the canvas shows
        const size = () => {
          const w = Math.max(1, cv.clientWidth);
          const h = Math.max(1, cv.clientHeight);
          const dpr = Math.min(window.devicePixelRatio || 1, 2) * density;
          const next = `${w}|${h}|${dpr}`;
          if (next === key) return;
          key = next;
          const z = s.size(w, h, dpr);
          cv.width = Math.max(1, Math.round(z.w));
          cv.height = Math.max(1, Math.round(z.h));
          cv.style.imageRendering = z.smooth ? 'auto' : 'pixelated';
          s.resize(cv.width, cv.height, dpr);
          steer.current?.(options, 0);
          s.frame(t, 0);
        };
        size();
        cv.dataset.ready = '';
        const ro = new ResizeObserver(size);
        ro.observe(cv);
        void s.ready?.then(() => {
          drawn = '';
          if (!gone) s.frame(t, 0);
        });
        const tick = (_time: number, ms: number) => {
          since += Math.min(0.1, ms / 1000);
          if (!live.current || document.hidden || since < 1 / s.fps - 0.002) return;
          const dt = since;
          since = 0;
          const still = motionIsOff();
          options.still = still;
          const ease = (from: number, to: number, tau: number) => (Math.abs(to - from) < 0.002 ? to : from + (to - from) * (1 - Math.exp(-dt / tau)));
          if (steer.current) steer.current(options, dt);
          else options.dark = ease(options.dark, dark(), 0.16);
          options.px = still ? 0 : ease(options.px, aim.x, 0.35);
          options.py = still ? 0 : ease(options.py, aim.y, 0.35);
          if (still) {
            const now = `${options.dark.toFixed(2)}|${options.accent}|${key}`;
            if (now === drawn) return;
            drawn = now;
          } else {
            t += dt;
            drawn = '';
          }
          s.frame(t, still ? 0 : dt);
        };
        gsap.ticker.add(tick);
        const move = (e: PointerEvent) => {
          if (e.pointerType === 'touch') return;
          aim.x = (e.clientX / innerWidth) * 2 - 1;
          aim.y = (e.clientY / innerHeight) * 2 - 1;
        };
        window.addEventListener('pointermove', move, { passive: true });
        stop = () => {
          gsap.ticker.remove(tick);
          ro.disconnect();
          window.removeEventListener('pointermove', move);
        };
      });
    const cancel = prepare(cv, mount);
    return () => {
      cancel();
      gone = true;
      stop();
      made?.dispose();
    };
  }, [id, accent, density]);

  return <canvas ref={canvas} className={`scene-canvas ${className ?? ''}`} aria-hidden="true" tabIndex={-1} />;
}
