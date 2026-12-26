'use client';
import { useEffect, useRef } from 'react';
import { Tab } from '~/components/shell/tab';
import { Clip } from '~/components/ui/clip';
import { gsap } from '~/lib/gsap';
import { currentTheme, motionIsOff, onPrefs } from '~/lib/prefs';
import { useScene } from '~/lib/scene';
import { useTabLive } from '~/lib/stage';
import { DayGrid, type GridLook, TAKE } from './day-grid';
import './focus.css';

const LENGTH = 2.6;
const LOOKS: Record<'light' | 'dark', GridLook> = {
  dark: { left: '#f5c400', leftLine: null, gone: '#1a1a17', hot: '#fff3b0', ember: '#ff8a1f' },
  light: { left: '#f5c400', leftLine: 'rgb(11 11 11 / 0.42)', gone: '#0b0b0b', hot: '#ffffff', ember: '#e4480a' },
};
const minuteNow = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
};
const mmss = (min: number) => {
  const s = Math.round(min * 60);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function Focus() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grid = useRef<DayGrid | null>(null);
  const live = useRef(false);
  const lit = useRef(false); // the day has burnt up to now
  useTabLive(root, (on) => {
    live.current = on;
  });

  useEffect(() => {
    const el = root.current as HTMLElement;
    const cv = canvas.current as HTMLCanvasElement;
    const g = new DayGrid(cv);
    grid.current = g;
    const pct = el.querySelector('.focus-pct') as HTMLElement;
    const seat = el.querySelector('.focus-seat') as HTMLElement;
    const look = () => g.setLook(LOOKS[currentTheme()]);
    const size = () => {
      g.resize(cv.clientWidth, cv.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
      const a = cv.getBoundingClientRect();
      const b = seat.getBoundingClientRect();
      g.block = { x: b.x - a.x, y: b.y - a.y, size: b.width };
    };
    look();
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);
    ro.observe(seat);
    let said = -1;
    const tick = (_t: number, ms: number) => {
      if (!live.current || document.hidden) return;
      if (lit.current) g.burnt = minuteNow();
      const p = Math.min(99, Math.round((g.burnt / 1440) * 100));
      if (p !== said) {
        said = p;
        pct.textContent = `${p}%`;
      }
      g.frame(Math.min(0.05, ms / 1000), motionIsOff());
    };
    gsap.ticker.add(tick);
    const off = onPrefs(look);
    return () => {
      ro.disconnect();
      gsap.ticker.remove(tick);
      off();
      grid.current = null;
    };
  }, []);

  useScene(root, LENGTH, ({ section, q, tl, arrive, leave, staged, el }) => {
    const g = () => grid.current as DayGrid;
    const digits = q('.focus-digits')[0] as HTMLElement;
    if (!staged) {
      lit.current = true;
      return undefined;
    }
    lit.current = false;
    // the day burns down to this minute while the panel arrives
    const day = { m: 0 };
    const burn = gsap.to(day, {
      m: () => minuteNow(),
      duration: 2.1,
      ease: 'power2.inOut',
      paused: true,
      onUpdate: () => {
        if (grid.current && !lit.current) g().burnt = day.m;
      },
      onComplete: () => {
        lit.current = true;
      },
    });
    gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 55%', onEnter: () => burn.play() } });
    // (a wipe, not a move: these same plates are moved by the scrollbar on their way out)
    gsap.fromTo(
      q('.focus-one .plate'),
      { clipPath: 'inset(-20px 100% -20px -20px)' },
      {
        clipPath: 'inset(-20px -20px -20px -20px)',
        stagger: 0.09,
        duration: 0.8,
        ease: 'pact',
        scrollTrigger: { trigger: section, start: 'top 42%', toggleActions: 'play none none reverse' },
      },
    );

    const s = { gather: 0, spent: 0, fade: 1 };
    const push = () => {
      const x = grid.current;
      if (!x) return;
      x.gather = s.gather;
      x.spent = s.spent;
      x.fade = s.fade;
    };
    tl.eventCallback('onUpdate', push)
      // the plates drop off the wall, one after the other
      .to(
        q('.focus-one .plate'),
        { y: () => el.clientHeight * 1.1, rotation: (i) => [-9, 6, 12, -5][i] ?? 0, duration: 0.13, stagger: 0.012, ease: 'power2.in' },
        0.12,
      )
      .to(s, { gather: 1, duration: 0.2, ease: 'power1.inOut' }, 0.14)
      .to(s, { fade: 0, duration: 0.12 }, 0.2)
      .to(
        s,
        {
          spent: TAKE,
          duration: 0.24,
          onUpdate: () => {
            digits.textContent = mmss(TAKE - s.spent);
          },
        },
        0.4,
      )
      .to(s, { gather: 0, duration: 0.001 }, 0.735)
      .to({}, { duration: 0.06 }, 0.94);
    leave(q('.focus-two'), { xPercent: -14, opacity: 0 }, { duration: 0.07, ease: 'power2.in' }, 0.67);
    arrive(q('.focus-two .plate'), { y: 80, opacity: 0 }, { stagger: 0.025, duration: 0.09, ease: 'power3.out' }, 0.24);
    arrive(q('.focus-tape'), { xPercent: (i: number) => (i % 2 ? 100 : -100) }, { duration: 0.12, ease: 'power3.out', stagger: 0.02 }, 0.69);
    arrive(q('.focus-film'), { y: el.clientHeight * 0.95, rotation: 7 }, { duration: 0.17, ease: 'power3.out' }, 0.71);
    arrive(q('.focus-three .plate'), { x: -120, opacity: 0 }, { stagger: 0.03, duration: 0.1, ease: 'power3.out' }, 0.76);
    return () => burn.kill();
  });

  return (
    <Tab id="focus" length={LENGTH} labelledBy="focus-title">
      <div ref={root} className="focus">
        <canvas ref={canvas} className="focus-grid" aria-hidden="true" tabIndex={-1} />
        <div className="focus-one">
          <h2 id="focus-title">
            <span className="plate focus-pre">Today is</span> <span className="plate focus-pct">56%</span> <span className="plate focus-post">gone.</span>
          </h2>
          <p className="focus-note plate">1,440 minutes a day, one square each. The burnt ones aren’t coming back.</p>
        </div>
        <div className="focus-two">
          <div className="focus-seat" aria-hidden="true" />
          <div className="focus-side">
            <h3 className="plate focus-big">Take 25 of the rest.</h3>
            <p className="plate focus-digits" aria-hidden="true">
              25:00
            </p>
            <p className="plate focus-say">Twenty-five minutes, one thing. The timer keeps counting even after you close the tab.</p>
          </div>
        </div>
        <div className="focus-three">
          <div className="focus-tape" aria-hidden="true" />
          <div className="focus-tape" aria-hidden="true" />
          <div className="focus-words">
            <h3 className="plate focus-big">Then cross it off.</h3>
            <p className="plate focus-say">A board for what’s left, a timer for what’s next, and a history of what you actually finished.</p>
          </div>
          <div className="focus-film" data-span="0.9 1">
            <Clip name="focus" label="A recording of pact: a task is dragged to Done, then a focus timer starts" w={1120} h={720} />
          </div>
        </div>
      </div>
    </Tab>
  );
}
