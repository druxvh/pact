'use client';
import { useEffect, useRef } from 'react';
import { gsap } from '~/lib/gsap';
import { motionIsOff } from '~/lib/prefs';

/**
 * "pact." drawn with the same pen as the icon: one stroke width, one circle. The bowls of the p and the a happen to be a pair of eyes, so they are one. They
 * follow the pointer, look at the install button when it is hovered, and blink now and then.
 */
const EYES = [
  { x: 68, y: 59 },
  { x: 131, y: 59 },
] as const;

export function Wordmark({ watch }: { watch?: string }) {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = svg.current as SVGSVGElement;
    // two nested groups per eye: the outer one looks around, the inner one blinks (one transform each, so they never get in each other's way)
    const eyes = [...el.querySelectorAll<SVGGElement>('.eye')];
    const pupils = [...el.querySelectorAll<SVGEllipseElement>('.pupil')];
    const strokes = [...el.querySelectorAll<SVGPathElement | SVGCircleElement>('.pen')];
    const dot = el.querySelector('.stop') as SVGCircleElement;
    const look = eyes.map((e) => ({
      x: gsap.quickTo(e, 'x', { duration: 0.35, ease: 'power3' }),
      y: gsap.quickTo(e, 'y', { duration: 0.35, ease: 'power3' }),
    }));
    const at = (cx: number, cy: number) => {
      const m = el.getScreenCTM();
      if (!m) return;
      EYES.forEach((e, i) => {
        const sx = m.a * e.x + m.e;
        const sy = m.d * e.y + m.f;
        const d = Math.hypot(cx - sx, cy - sy) || 1;
        const reach = 6 * Math.min(1, d / (60 * m.a));
        look[i]?.x(((cx - sx) / d) * reach);
        look[i]?.y(((cy - sy) / d) * reach);
      });
    };
    const move = (e: PointerEvent) => {
      const target = watch ? (e.target as Element | null)?.closest?.(watch) : null;
      if (target) {
        const b = target.getBoundingClientRect();
        at(b.x + b.width / 2, b.y + b.height / 2);
      } else at(e.clientX, e.clientY);
    };
    window.addEventListener('pointermove', move, { passive: true });

    let blink: gsap.core.Timeline | null = null;
    let come: gsap.core.Timeline | null = null;
    if (!motionIsOff()) {
      blink = gsap.timeline({ repeat: -1, repeatDelay: 3.4, paused: true });
      blink
        .to(pupils, { attr: { ry: 0.5 }, duration: 0.07, yoyo: true, repeat: 1 })
        .to(pupils, { attr: { ry: 0.5 }, duration: 0.06, yoyo: true, repeat: 1 }, '+=0.12');
      // the pen writes the word, then the full stop drops in
      for (const s of strokes) {
        const len = s.getTotalLength() + 1;
        gsap.set(s, { strokeDasharray: len, strokeDashoffset: len });
      }
      gsap.set(pupils, { attr: { rx: 0, ry: 0 } });
      gsap.set(dot, { y: -150, autoAlpha: 0 });
      come = gsap
        .timeline({ paused: true })
        .to(strokes, { strokeDashoffset: 0, duration: 0.75, stagger: 0.13, ease: 'power2.inOut' })
        .to(dot, { autoAlpha: 1, duration: 0.05 }, 0.95)
        .to(dot, { y: 0, duration: 0.95, ease: 'bounce.out' }, 0.95)
        .to(pupils, { attr: { rx: 5.6, ry: 5.6 }, duration: 0.45, stagger: 0.08, ease: 'back.out(2.5)' }, 1.15)
        .add(() => void blink?.play(), 3.5);
    }
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) if (e.isIntersecting) come?.play();
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      window.removeEventListener('pointermove', move);
      io.disconnect();
      blink?.kill();
      come?.kill();
    };
  }, [watch]);

  return (
    <svg ref={svg} className="wordmark" viewBox="38 14 246 92" role="img" aria-label="pact">
      <g fill="none" stroke="currentColor" strokeWidth="15" strokeLinecap="round" strokeLinejoin="round">
        <path className="pen" d="M48 97V41" />
        <circle className="pen" cx="68" cy="59" r="20" transform="rotate(180 68 59)" />
        <circle className="pen" cx="131" cy="59" r="20" />
        <path className="pen" d="M151 41v38" />
        <path className="pen" d="M209.300 45.700a20 20 0 1 0 0 26.600" />
        <path className="pen" d="M238 25v44c0 7 4 10.500 11 10" />
        <path className="pen" d="M224 41h26" />
      </g>
      {EYES.map((e) => (
        <g key={e.x} transform={`translate(${e.x} ${e.y})`}>
          <g className="eye">
            <ellipse className="pupil" rx="5.6" ry="5.6" fill="currentColor" />
          </g>
        </g>
      ))}
      <circle className="stop" cx="271" cy="77.500" r="9.500" fill="currentColor" />
    </svg>
  );
}
