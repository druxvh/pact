'use client';
import { type CSSProperties, useCallback, useRef } from 'react';
import type { SceneOptions } from '@/features/stylewall/types';
import { Tab } from '~/components/shell/tab';
import { SceneCanvas } from '~/components/ui/scene-canvas';
import { Shot } from '~/components/ui/shot';
import { STYLES } from '~/lib/facts';
import { clamp } from '~/lib/gl';
import { gsap, SplitText } from '~/lib/gsap';
import { currentTheme } from '~/lib/prefs';
import { useScene } from '~/lib/scene';
import { FireBar } from './fire-bar';
import './style-tab.css';

const LENGTH = 3.3;
const BLUE = '#3a3aff';

export function StyleTab() {
  const root = useRef<HTMLDivElement>(null);
  const ink = useRef(BLUE);

  const drive = useCallback((o: SceneOptions, dt: number) => {
    const want = currentTheme() === 'dark' ? 1 : 0;
    o.dark += (want - o.dark) * (dt ? 1 - Math.exp(-dt / 0.16) : 1);
    if (Math.abs(want - o.dark) < 0.002) o.dark = want;
    o.accent = ink.current;
  }, []);

  useScene(root, LENGTH, ({ el, section, q, tl, arrive, leave, staged }) => {
    if (!staged) return undefined;
    const track = q('.rail-track')[0] as HTMLElement;
    const items = q('.garment');
    const split = SplitText.create(q('.style-title')[0] as HTMLElement, { type: 'chars,words', mask: 'words', wordsClass: 'sw' });
    gsap.from(split.chars, {
      yPercent: 115,
      stagger: 0.022,
      duration: 0.9,
      ease: 'pact',
      scrollTrigger: { trigger: section, start: 'top 42%', toggleActions: 'play none none reverse' },
    });
    gsap.from(q('.style-lead'), {
      opacity: 0,
      y: 30,
      duration: 0.8,
      delay: 0.35,
      ease: 'pact',
      scrollTrigger: { trigger: section, start: 'top 42%', toggleActions: 'play none none reverse' },
    });

    // every garment is a pendulum hanging from the rail; the rail's own movement swings it
    const swing = items.map((_, i) => ({ a: 0, v: 0, k: 58 + (i % 3) * 9 }));
    const pos = { x: 0 };
    let lastX = 0;
    let lastV = 0;
    const measure = () => ({ from: el.clientWidth * 1.04, to: -(track.scrollWidth + el.clientWidth * 0.08) });
    const tick = (_t: number, ms: number) => {
      if (section.dataset.state !== 'live') return;
      const dt = clamp(ms / 1000, 0.004, 0.033);
      const v = (pos.x - lastX) / dt;
      const acc = clamp((v - lastV) / dt, -52000, 52000);
      lastX = pos.x;
      lastV += (v - lastV) * 0.5;
      const mid = el.clientWidth / 2;
      let near = Number.POSITIVE_INFINITY;
      let front = BLUE;
      items.forEach((it, i) => {
        const s = swing[i] as { a: number; v: number; k: number };
        s.v += (-s.k * Math.sin(s.a) - 2.1 * s.v - (acc / 900) * Math.cos(s.a)) * dt;
        s.a = clamp(s.a + s.v * dt, -0.62, 0.62);
        it.style.transform = `rotate(${(s.a * 57.3).toFixed(2)}deg)`;
        const c = pos.x + it.offsetLeft + it.offsetWidth / 2;
        if (Math.abs(c - mid) < near && Math.abs(c - mid) < el.clientWidth * 0.42) {
          near = Math.abs(c - mid);
          front = STYLES[i]?.ink ?? BLUE;
        }
      });
      // (redrawing the engraving takes a few frames: do it when the rail has slowed down, not while it flies past)
      if (Math.abs(lastV) < 160) ink.current = front;
    };
    gsap.ticker.add(tick);
    leave(q('.style-intro'), { yPercent: -30, opacity: 0 }, { duration: 0.09, ease: 'power2.in' }, 0.09);
    tl.fromTo(
      pos,
      { x: () => measure().from },
      {
        x: () => measure().to,
        duration: 0.68,
        onUpdate: () => {
          track.style.transform = `translate3d(${pos.x.toFixed(1)}px,0,0)`;
        },
      },
      0.07,
    )
      .fromTo(q('.rail-bar'), { scaleX: 0 }, { scaleX: 1, duration: 0.07, ease: 'power2.out' }, 0.05)
      .to(q('.rail-bar'), { scaleX: 0, transformOrigin: '0% 50%', duration: 0.06, ease: 'power2.in' }, 0.72)
      .to({}, { duration: 0.1 }, 0.9);
    track.style.transform = `translate3d(${measure().from}px,0,0)`;
    arrive(q('.style-veil'), { opacity: 0 }, { duration: 0.08 }, 0.74);
    arrive(q('.style-fire > :not(.style-veil)'), { y: 80, opacity: 0 }, { stagger: 0.02, duration: 0.1, ease: 'power3.out' }, 0.76);
    return () => {
      gsap.ticker.remove(tick);
      split.revert();
      // (written by hand above: without motion the clothes hang straight, in an ordinary row)
      for (const e of [track, ...items]) e.style.transform = '';
    };
  });

  return (
    <Tab id="style" length={LENGTH} labelledBy="style-title">
      <div ref={root} className="style">
        <SceneCanvas id="ultramarine" accent={BLUE} className="fill" drive={drive} density={0.8} />
        <div className="style-intro">
          <h2 id="style-title" className="style-title">
            Seven ways to wear it.
          </h2>
          <p className="style-lead">
            A style changes the type, the colours and the wallpaper together, in light and in dark. If none of them fits, hang up your own photo or video.
          </p>
        </div>
        <div className="rail">
          <span className="rail-bar" aria-hidden="true" />
          <ul className="rail-track">
            {STYLES.map((s) => (
              <li key={s.id} className="garment" data-style={s.id} style={{ '--c': s.ink } as CSSProperties}>
                <svg className="hanger" viewBox="0 0 200 74" aria-hidden="true">
                  <path
                    d="M100 30c0-9 11-9 11-18a11 11 0 1 0-22 0M100 30 22 66c-7 3-5 7 0 7h156c5 0 7-4 0-7z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <figure>
                  <Shot name={`home-${s.id}`} alt={`pact’s Home in the ${s.name} style`} w={1440} h={848} sizes="(max-width: 899px) 78vw, 50vw" />
                  <figcaption>
                    <b>{s.name}</b>
                    <span>{s.line}</span>
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </div>
        <div className="style-fire" data-span="0.9 1">
          <span className="style-veil" aria-hidden="true" />
          <h3>And yes, you can set the search bar on fire.</h3>
          <FireBar />
        </div>
      </div>
    </Tab>
  );
}
