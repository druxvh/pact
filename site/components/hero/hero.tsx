'use client';
import { useEffect, useRef, useState } from 'react';
import { Tab } from '~/components/shell/tab';
import { Clip } from '~/components/ui/clip';
import { InstallButton } from '~/components/ui/install-button';
import { TOOLS } from '~/lib/facts';
import { gsap } from '~/lib/gsap';
import { currentTheme, motionIsOff, onPrefs } from '~/lib/prefs';
import { useScene } from '~/lib/scene';
import { bitmap, type StyleId } from '~/lib/shots';
import { useTabLive } from '~/lib/stage';
import { FlipWall, PICTURE_ASPECT } from './flip-wall';
import './hero.css';

/** How long the hero holds the screen, in screens of scrolling. */
const LENGTH = 1.7;
/** Styles the wall goes through while it waits; the first is also the first frame of the recorded clip. */
const SHOW: StyleId[] = ['dusk', 'ultramarine', 'grind', 'petal', 'dotmatrix'];
const HOLD = 4.2;

export function Hero() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(true);
  const [moved, setMoved] = useState(false); // someone is scrolling: time to fetch the clip
  const [round, setRound] = useState(0); // goes up when the browser hands back a WebGL context it had taken away
  /** What the scroll says (scroll, flat) and what the opening says (intro). The wall reads all three every frame. */
  const v = useRef({ intro: 0, scroll: 0, flat: 0 }).current;
  useTabLive(root, (on) => {
    live.current = on;
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new round builds the wall again from nothing
  useEffect(() => {
    const el = root.current as HTMLElement;
    const cv = canvas.current as HTMLCanvasElement;
    let w: FlipWall;
    try {
      w = new FlipWall(cv);
    } catch {
      el.dataset.plain = ''; // no WebGL: a still picture stands in (hero.css)
      return;
    }
    let gone = false;
    let stale = 12; // with motion off, the wall is a still picture: drawn again only when something about it changed
    let style = 0;
    let since = 0;
    const key = (s: StyleId) => `home-${s}-${currentTheme()}`;
    const load = async (s: StyleId) => {
      const k = key(s);
      if (w.has(k)) return k;
      const b = await bitmap(k, 1280, 754);
      if (!gone) w.add(k, b);
      b.close();
      return k;
    };
    const show = async (i: number, x?: number, y?: number) => {
      style = i % SHOW.length;
      since = 0;
      const want = SHOW[style] as StyleId;
      const k = await load(want).catch(() => null);
      if (k && !gone && k === key(want) && SHOW[style] === want) w.show(k, x, y);
      // have the next one ready before it is wanted
      void load(SHOW[(style + 1) % SHOW.length] as StyleId).catch(() => {});
    };
    const film = el.querySelector('.hero-film') as HTMLElement;
    const copy = el.querySelector('.hero-copy') as HTMLElement;
    const size = () => {
      stale = 12;
      const [cw, ch] = [cv.clientWidth, cv.clientHeight];
      w.resize(cw, ch, Math.min(window.devicePixelRatio || 1, 2));
      if (w.tall) {
        w.rect = { x: film.offsetLeft, y: film.offsetTop, w: film.offsetWidth, h: film.offsetHeight };
        w.words = (copy.offsetTop + copy.offsetHeight) / ch;
      } else {
        // like the clip itself: `object-fit: cover`, top edge to top edge
        const h = Math.max(ch, cw / PICTURE_ASPECT);
        w.rect = { x: (cw - h * PICTURE_ASPECT) / 2, y: 0, w: h * PICTURE_ASPECT, h };
      }
    };
    w.setTheme(currentTheme() === 'dark');
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);

    const tick = (_t: number, ms: number) => {
      if (!live.current || document.hidden) return;
      if (motionIsOff()) {
        if (stale-- <= 0) return;
        w.reach = 0.52;
        w.flat = 0;
        w.pointer = null;
        w.settle();
        w.frame(0);
        return;
      }
      const dt = Math.min(0.05, ms / 1000);
      w.reach = gsap.utils.clamp(0, 1, v.intro * 0.52 + v.scroll * 0.48);
      w.flat = v.flat;
      w.frame(dt);
      since += dt;
      if (v.scroll < 0.3 && since > HOLD) void show(style + 1, 0.7 + (style % 3) * 0.12, (style * 0.37) % 1);
      // about to become the clip: be on the clip's own first picture
      else if (v.scroll >= 0.3 && style !== 0) void show(0, 1, 0.5);
    };
    gsap.ticker.add(tick);

    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const b = cv.getBoundingClientRect();
      w.pointer = { x: (e.clientX - b.x) / b.width, y: (e.clientY - b.y) / b.height };
    };
    const away = () => {
      w.pointer = null;
    };
    const lost = (e: Event) => e.preventDefault(); // = "yes, I'd like it back"
    const back = () => setRound((n) => n + 1);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', away);
    cv.addEventListener('webglcontextlost', lost);
    cv.addEventListener('webglcontextrestored', back);
    const offPrefs = onPrefs(() => {
      w.setTheme(currentTheme() === 'dark');
      void show(style, 1, 0).then(() => {
        stale = 12;
      });
      // motion was switched back on
      if (!motionIsOff() && v.intro === 0) v.intro = 1;
    });
    let intro: gsap.core.Tween | null = null;
    void show(0).then(() => {
      if (gone) return;
      stale = 12;
      if (motionIsOff()) v.intro = 1;
      else intro = gsap.to(v, { intro: 1, duration: 2.6, ease: 'power2.inOut', delay: 0.3 });
    });
    return () => {
      gone = true;
      intro?.kill();
      ro.disconnect();
      gsap.ticker.remove(tick);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', away);
      cv.removeEventListener('webglcontextlost', lost);
      cv.removeEventListener('webglcontextrestored', back);
      offPrefs();
      w.dispose();
    };
  }, [v, round]);

  // "Stop opening nothing." loses its letters until it says "Open something.", and then the wall does.
  useScene(root, LENGTH, ({ el, q, tl, staged }) => {
    if (!staged) {
      setMoved(true);
      return undefined;
    }
    const tall = el.clientWidth / el.clientHeight < 0.95;
    // how wide the arriving letters will be once they are heavy
    const [thin, some, o, up] = ['.h-thin', '.h-some', '.h-o', '.h-up'].map((c) => q(c)[0] as HTMLElement) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    // (in em: on a tall screen the headline changes size on the way)
    thin.style.fontWeight = '800';
    const em = (px: number) => `${px / Number.parseFloat(getComputedStyle(some).fontSize)}em`;
    const wide = em(some.scrollWidth);
    thin.style.fontWeight = '';
    tl.eventCallback('onUpdate', () => {
      el.toggleAttribute('data-film', v.flat > 0.985);
      el.toggleAttribute('data-gone', !tall && tl.progress() > 0.56);
      if (tl.progress() > 0.02) setMoved(true);
    });
    tl.to(q('.h-stop'), { height: 0, autoAlpha: 0, yPercent: -60, duration: 0.2, ease: 'power2.inOut' }, 0.02)
      .to(q('.h-ing'), { width: 0, autoAlpha: 0, duration: 0.16, ease: 'power2.inOut' }, 0.06)
      .to(q('.h-lo'), { autoAlpha: 0, duration: 0.05 }, 0.12)
      .to(up, { autoAlpha: 1, duration: 0.05 }, 0.12)
      .fromTo(o, { width: em(o.offsetWidth) }, { width: em(up.offsetWidth), duration: 0.1 }, 0.1)
      .to(q('.h-no'), { width: 0, autoAlpha: 0, duration: 0.14, ease: 'power2.inOut' }, 0.1)
      .fromTo(some, { width: '0em', autoAlpha: 0 }, { width: wide, autoAlpha: 1, duration: 0.16, ease: 'power2.inOut' }, 0.14)
      .to(q('.h-thin'), { fontWeight: 800, duration: 0.2, ease: 'power1.inOut' }, 0.12)
      .to(q('.hero-hint'), { autoAlpha: 0, duration: 0.08 }, 0.02)
      .to(v, { scroll: 0.35, duration: 0.3 }, 0.05)
      .to(v, { scroll: 1, duration: 0.42, ease: 'power1.in' }, 0.4)
      .to(v, { flat: 1, duration: 0.44, ease: 'power2.inOut' }, 0.48)
      .to({}, { duration: 0.08 }, 0.92);
    // a wide screen becomes the clip, so the words leave; a tall one keeps them above it, a size smaller ("something." is a long word)
    if (tall) tl.to(q('h1'), { fontSize: () => `${Math.min(el.clientWidth * 0.158, el.clientHeight * 0.12)}px`, duration: 0.2, ease: 'power2.inOut' }, 0.08);
    else tl.to(q('.hero-copy'), { xPercent: -12, opacity: 0, duration: 0.18, ease: 'power2.in' }, 0.5);
    return undefined;
  });

  return (
    <Tab id="top" length={LENGTH} labelledBy="hero-title" className="hero-tab">
      <div ref={root} className="hero">
        <canvas ref={canvas} className="hero-wall" aria-hidden="true" tabIndex={-1} />
        <div className="hero-copy">
          <h1 id="hero-title" aria-label="Stop opening nothing.">
            <span aria-hidden="true">
              <span className="h-line h-stop">
                <span className="h-rise">Stop</span>
              </span>
              <span className="h-line">
                <span className="h-rise">
                  <span className="h-o">
                    <span className="h-lo">o</span>
                    <span className="h-up">O</span>
                  </span>
                  pen<span className="h-ing">ing</span>
                </span>
              </span>
              <span className="h-line">
                <span className="h-rise h-thin">
                  <span className="h-no">no</span>
                  <span className="h-some">some</span>thing<span className="h-dot">.</span>
                </span>
              </span>
            </span>
          </h1>
          <p className="hero-lead">
            A new tab is the page you see most and use least. pact fills it with your notes, tasks, a focus timer and {TOOLS.length} small tools, and lets you
            watch YouTube in sync with friends.
          </p>
          <div className="hero-cta" data-span="0 0.45">
            <InstallButton />
            <span className="hero-free">
              Free, with no ads.
              <br />
              For Chrome, Edge and Firefox on a computer.
            </span>
          </div>
        </div>
        <p className="hero-hint" aria-hidden="true">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 2v11M3.500 8.500 8 13l4.500-4.500" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Scroll. It opens tabs.
        </p>
        <div className="hero-film" data-span="0.97 1">
          <Clip
            name="home"
            label="A recording of pact as a new tab: typing a sum gets the answer, typing a style's name changes the whole look"
            w={1440}
            h={848}
            when={moved}
            small
          />
          <p className="hero-caption">This is pact, recorded in a real tab.</p>
        </div>
      </div>
    </Tab>
  );
}
