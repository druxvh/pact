'use client';
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import type { SceneOptions } from '@/features/stylewall/types';
import { Tab } from '~/components/shell/tab';
import { Clip } from '~/components/ui/clip';
import { SceneCanvas } from '~/components/ui/scene-canvas';
import { lerp } from '~/lib/gl';
import { gsap } from '~/lib/gsap';
import { currentTheme, motionIsOff, onPrefs } from '~/lib/prefs';
import { useScene } from '~/lib/scene';
import { useTabLive } from '~/lib/stage';
import { clock, drawFilm, FILM_H, FILM_LENGTH, FILM_W } from './film';
import './watch.css';

const LENGTH = 2.4;
/** Three people, three connections. `drift` is how far each is from yours while everyone presses play for themselves. */
const SCREENS = [
  { id: 'noor', name: 'Noor', where: 'on the sofa', drift: -4.2 },
  { id: 'you', name: 'You', where: 'at your desk', drift: 0 },
  { id: 'theo', name: 'Theo', where: 'in bed, allegedly', drift: 2.7 },
] as const;

export function Watch() {
  const root = useRef<HTMLDivElement>(null);
  const live = useRef(false);
  const s = useRef({ t: 31, playing: true, sync: 0, hour: 0, hushed: false, wait: [0, 0, 0] as number[], shown: [31, 31, 31] as number[] }).current;
  const [playing, setPlaying] = useState(true);
  useTabLive(root, (on) => {
    live.current = on;
  });

  useEffect(() => {
    const el = root.current as HTMLElement;
    const views = SCREENS.map((d) => {
      const box = el.querySelector(`[data-screen="${d.id}"]`) as HTMLElement;
      return {
        d,
        box,
        ctx: (box.querySelector('canvas') as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D,
        time: box.querySelector('.screen-time') as HTMLElement,
        state: box.querySelector('.screen-state') as HTMLElement,
      };
    });
    const bar = el.querySelector('.watch-range') as HTMLInputElement;
    const now = el.querySelector('.watch-now') as HTMLElement;
    const said: string[] = [];
    const say = (node: HTMLElement, i: number, text: string) => {
      if (said[i] === text) return;
      said[i] = text;
      node.textContent = text;
    };
    let first = true;
    const tick = (_t: number, ms: number) => {
      if (!first && (!live.current || document.hidden)) return;
      const dt = Math.min(0.05, ms / 1000);
      if (s.playing && !first) s.t = (s.t + dt) % FILM_LENGTH;
      views.forEach((v, i) => {
        // news of a pause or a jump takes a blink to travel
        if ((s.wait[i] as number) > 0) {
          s.wait[i] = (s.wait[i] as number) - dt;
          s.shown[i] = (s.shown[i] as number) + (s.playing ? 0 : dt * 0.5);
        } else s.shown[i] = s.t + v.d.drift * (1 - s.sync);
        drawFilm(v.ctx, s.shown[i] as number);
        const off = Math.abs(v.d.drift * (1 - s.sync));
        v.box.toggleAttribute('data-late', off > 0.05);
        say(v.time, i, clock(s.shown[i] as number));
        say(v.state, i + 3, i === 1 ? (s.sync > 0.98 ? 'in sync' : '') : off > 0.05 ? `${v.d.drift > 0 ? '+' : '−'}${off.toFixed(1)} s` : 'in sync');
      });
      if (document.activeElement !== bar) bar.value = String(Math.round(s.t));
      bar.style.setProperty('--at', `${(s.t / FILM_LENGTH) * 100}%`);
      say(now, 6, `${clock(s.t)} / ${clock(FILM_LENGTH - 0.01)}`);
      first = false;
    };
    gsap.ticker.add(tick);
    // with motion off nothing plays by itself; the play button still works
    const hush = () => {
      if (motionIsOff() !== s.hushed) {
        s.hushed = motionIsOff();
        s.playing = !s.hushed;
        setPlaying(s.playing);
      }
    };
    hush();
    const off = onPrefs(hush);
    return () => {
      gsap.ticker.remove(tick);
      off();
    };
  }, [s]);

  /** A pause, a play or a jump: your screen first, then two dots carry it to the others. */
  const tell = useCallback(() => {
    s.wait = [0.16, 0, 0.19];
    if (motionIsOff()) return;
    const q = gsap.utils.selector(root.current);
    gsap.fromTo(
      q('.watch-dot'),
      { x: 0, y: 0, autoAlpha: 1, scale: 1.4 },
      { x: (i) => (i ? 1 : -1) * (root.current?.clientWidth ?? 0) * 0.3, y: -34, scale: 0.6, duration: 0.24, ease: 'power1.in' },
    );
    gsap.to(q('.watch-dot'), { autoAlpha: 0, duration: 0.12, delay: 0.24 });
    gsap.fromTo(q('.screen'), { '--ring': 1 }, { '--ring': 0, duration: 0.8, ease: 'power2.out', stagger: { each: 0.1, from: 'center' } });
  }, [s]);
  const toggle = () => {
    s.sync = 1;
    s.playing = !s.playing;
    setPlaying(s.playing);
    tell();
  };

  useScene(root, LENGTH, ({ q, tl, arrive, leave, staged, section, el }) => {
    if (!staged) {
      s.sync = 1;
      return undefined;
    }
    s.sync = 0;
    const [noor, you, theo] = q('.screen') as [HTMLElement, HTMLElement, HTMLElement];
    const w = () => el.clientWidth;
    const narrow = w() < 900;
    gsap.set(you, { z: 0 });
    gsap.set(noor, { xPercent: narrow ? -40 : -70, rotationY: 28, scale: 0.68, z: -100 });
    gsap.set(theo, { xPercent: narrow ? 40 : 70, rotationY: -28, scale: 0.68, z: -100 });
    gsap.from(q('.watch-screens'), {
      y: 220,
      opacity: 0,
      duration: 1.1,
      ease: 'pact',
      scrollTrigger: { trigger: section, start: 'top 45%', toggleActions: 'play none none reverse' },
    });
    gsap.fromTo(
      q('.watch-count b'),
      { opacity: 0, scale: 1.7 },
      {
        opacity: 1,
        scale: 1,
        stagger: 0.28,
        duration: 0.5,
        ease: 'back.out(2.2)',
        scrollTrigger: { trigger: section, start: 'top 42%', toggleActions: 'play none none reverse' },
      },
    );
    tl.to(s, { hour: 1, duration: 1 }, 0)
      // everyone lands on the same second
      .to(s, { sync: 1, duration: 0.07, ease: 'power3.in', onComplete: tell }, 0.28)
      .fromTo(q('.watch-line'), { scaleX: 0, autoAlpha: 1 }, { scaleX: 1, duration: 0.08, ease: 'power3.inOut' }, 0.27)
      .to(q('.watch-line'), { autoAlpha: 0, duration: 0.05 }, 0.37)
      // then your screen comes forward and the panel joins it
      .to(noor, { xPercent: narrow ? -30 : -84, scale: 0.46, rotationY: 40, autoAlpha: narrow ? 0 : 1, duration: 0.16, ease: 'power2.inOut' }, 0.6)
      .to(theo, { xPercent: narrow ? 30 : 96, scale: 0.5, rotationY: -44, autoAlpha: 0, duration: 0.16, ease: 'power2.inOut' }, 0.6)
      .to(you, { xPercent: narrow ? 0 : -14, duration: 0.18, ease: 'power2.inOut' }, 0.6)
      .to({}, { duration: 0.12 }, 0.88);
    leave(q('.watch-count'), { y: -70, opacity: 0 }, { duration: 0.09, ease: 'power2.in' }, 0.2);
    arrive(q('.watch-once > *'), { y: 60, opacity: 0 }, { stagger: 0.02, duration: 0.09, ease: 'power3.out' }, 0.29);
    arrive(q('.watch-bar'), { y: 40, opacity: 0 }, { duration: 0.08, ease: 'power3.out' }, 0.36);
    arrive(q('.watch-panel'), { xPercent: 40, y: 60, rotation: 5, opacity: 0 }, { duration: 0.18, ease: 'power3.out' }, 0.64);
    return undefined;
  });

  // the sun goes down as you scroll
  const drive = useCallback(
    (o: SceneOptions, dt: number) => {
      const dark = currentTheme() === 'dark';
      const want = dark ? lerp(0.86, 1, s.hour) : lerp(0, 0.24, s.hour);
      o.dark += (want - o.dark) * (dt ? 1 - Math.exp(-dt / 0.2) : 1);
    },
    [s],
  );

  return (
    <Tab id="watch" length={LENGTH} labelledBy="watch-title">
      <div ref={root} className="watch">
        <SceneCanvas id="dusk" className="fill" drive={drive} />
        <div className="watch-copy">
          <h2 id="watch-title" className="watch-count" aria-label="“3, 2, 1, play.” “Wait, mine’s buffering.”">
            <span aria-hidden="true">
              <b>“3,</b> <b>2,</b> <b>1,</b> <b>play.”</b>
              <small>“Wait, mine’s buffering.”</small>
            </span>
          </h2>
          <div className="watch-once">
            <h3>Press play once. Everyone’s watching.</h3>
            <p>
              Open a YouTube video, send an invite, and your friends’ players follow yours: play, pause and seek, with chat, reactions and a queue on the side.
            </p>
          </div>
        </div>
        <div className="watch-screens">
          <span className="watch-line" aria-hidden="true" />
          {SCREENS.map((d) => (
            <figure key={d.id} className="screen" data-screen={d.id} style={{ '--ring': 0 } as CSSProperties}>
              <div className="screen-glass">
                <canvas width={FILM_W} height={FILM_H} aria-hidden="true" tabIndex={-1} />
                <span className="screen-time" aria-hidden="true">
                  0:31
                </span>
              </div>
              <figcaption>
                <b>{d.name}</b> {d.where}
                <span className="screen-state" aria-hidden="true" />
              </figcaption>
            </figure>
          ))}
          <div className="watch-panel" data-span="0.84 1">
            <Clip name="party" label="A recording of the VibeParty panel: friends chat and react while the video plays" w={340} h={515} only="dark" />
          </div>
          <span className="watch-dot" aria-hidden="true" />
          <span className="watch-dot" aria-hidden="true" />
        </div>
        <div className="watch-bar" data-span="0.46 1">
          <button type="button" className="watch-play" onClick={toggle} aria-label={playing ? 'Pause all three screens' : 'Play all three screens'}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
              {playing ? <path d="M6 4.500h4.200v15H6zM13.800 4.500H18v15h-4.200z" /> : <path d="M7 4v16l13-8z" />}
            </svg>
          </button>
          <input
            type="range"
            className="watch-range"
            min={0}
            max={FILM_LENGTH - 1}
            defaultValue={31}
            aria-label="Seek all three screens"
            onChange={(e) => {
              s.t = Number(e.target.value);
              s.sync = 1;
              tell();
            }}
          />
          <span className="watch-now" aria-hidden="true" />
          <span className="watch-hint">{playing ? 'Go on, pause it.' : 'Paused for everyone.'}</span>
        </div>
      </div>
    </Tab>
  );
}
