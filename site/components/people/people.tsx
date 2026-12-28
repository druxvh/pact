'use client';
import { type CSSProperties, useEffect, useRef } from 'react';
import { Tab } from '~/components/shell/tab';
import { Clip } from '~/components/ui/clip';
import { SceneCanvas } from '~/components/ui/scene-canvas';
import { clamp, seeded } from '~/lib/gl';
import { gsap } from '~/lib/gsap';
import { useScene } from '~/lib/scene';
import { useTabLive } from '~/lib/stage';
import { Pile, type Pill } from './pile';
import './people.css';

const LENGTH = 2;

/** One group chat, on a normal day. `row` marks the messages that turn up again, in order, in the tidy version. */
const CHAT: Array<{ t: string; c: 'pink' | 'blue' | 'lilac' | 'cream' | 'mint'; s?: number; row?: number }> = [
  { t: 'the pigeon man said yes!!', c: 'pink', s: 1.25, row: 0 },
  { t: 'who has the stapler', c: 'blue' },
  { t: '😭', c: 'cream', s: 1.5 },
  { t: 'his name is Gerald', c: 'mint', s: 1.1, row: 1 },
  { t: 'wait what time', c: 'lilac', s: 1.2 },
  { t: 'can’t, laundry', c: 'cream' },
  { t: 'printer has a slot on Friday', c: 'blue', s: 1.15, row: 2 },
  { t: 'Thursday??', c: 'pink' },
  { t: 'no FRIDAY', c: 'mint', s: 1.35 },
  { t: 'scroll up', c: 'lilac' },
  { t: 'I have bought crisps', c: 'cream', s: 1.2, row: 3 },
  { t: '+1', c: 'blue', s: 1.3 },
  { t: 'which roof', c: 'pink' },
  { t: '🐦', c: 'mint', s: 1.6 },
  { t: 'someone send the address again', c: 'lilac' },
  { t: 'back cover: “look up more”', c: 'cream', s: 1.15, row: 4 },
  { t: 'omw', c: 'pink', s: 1.3 },
  { t: 'save me a chair', c: 'blue' },
  { t: 'is it a potluck', c: 'mint' },
  { t: 'golden hour in 20', c: 'pink', s: 1.25, row: 5 },
  { t: 'see pinned', c: 'cream' },
  { t: 'nothing is pinned', c: 'lilac', s: 1.1 },
  { t: '💛', c: 'blue', s: 1.5 },
  { t: 'new phone who dis', c: 'mint' },
];
const ROWS = 6;

export function People() {
  const root = useRef<HTMLDivElement>(null);
  const live = useRef(false);
  const sort = useRef(0); // 0 = a pile, 1 = every message in its place
  const dropped = useRef(false);
  useTabLive(root, (on) => {
    live.current = on;
  });

  useEffect(() => {
    const el = root.current as HTMLElement;
    const yard = el.querySelector('.people-yard') as HTMLElement;
    const room = el.querySelector('.people-room') as HTMLElement;
    const els = [...yard.querySelectorAll<HTMLElement>('.pill')];
    const rand = seeded(23);
    const pills: Pill[] = els.map((e, i) => ({
      el: e,
      x: 0,
      y: -200,
      vx: 0,
      vy: 0,
      a: 0,
      r: 20,
      m: 1,
      squash: 0,
      held: false,
      wait: 0.1 + i * 0.075,
      asleep: 0,
    }));
    const pile = new Pile(pills);
    let box = { x: 0, y: 0, w: 1, h: 1 };
    const size = () => {
      pile.w = yard.clientWidth;
      pile.h = yard.clientHeight;
      const y = yard.getBoundingClientRect();
      const r = room.getBoundingClientRect();
      box = { x: r.x - y.x, y: r.y - y.y, w: r.width, h: r.height };
      for (const p of pills) {
        p.r = p.el.offsetHeight / 2;
        p.a = Math.max(0, p.el.offsetWidth / 2 - p.r);
        p.m = p.el.offsetWidth * p.el.offsetHeight;
      }
    };
    const rain = () => {
      pills.forEach((p, i) => {
        p.x = pile.w * (0.12 + 0.76 * rand());
        p.y = -60 - rand() * 180;
        p.vx = (rand() - 0.5) * 300;
        p.vy = 0;
        p.wait = 0.05 + i * 0.07;
      });
      dropped.current = true;
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(yard);
    ro.observe(room);

    let held: Pill | null = null;
    let grab = { x: 0, y: 0, lx: 0, ly: 0, t: 0 };
    const tick = (_t: number, ms: number) => {
      if (!live.current || document.hidden || !dropped.current) return;
      const dt = Math.min(0.033, ms / 1000);
      const k = sort.current;
      if (k < 1) pile.step(dt);
      pills.forEach((p, i) => {
        const def = CHAT[i] as (typeof CHAT)[number];
        // sorted: six of them line up as messages, the rest are let go
        const late = (i % 8) * 0.045;
        const e = gsap.parseEase('power3.inOut')(clamp((k - late) / (1 - 0.36), 0, 1));
        let x = p.x;
        let y = p.y;
        let s = 1;
        let o = p.wait > 0 ? 0 : 1;
        if (e > 0) {
          const row = def.row;
          const tx = row === undefined ? p.x + (p.x < pile.w / 2 ? -1 : 1) * pile.w * 0.1 : box.x + box.w * 0.37 + p.a * 0.6;
          const ty = row === undefined ? -160 : box.y + box.h * (0.2 + (row / ROWS) * 0.62);
          x += (tx - x) * e;
          y += (ty - y) * e;
          s = row === undefined ? 1 : 1 - 0.42 * e;
          o *= row === undefined ? 1 - e * 0.2 : 1 - clamp((e - 0.82) / 0.18, 0, 1);
        }
        const q = p.squash * (1 - e);
        p.el.style.transform = `translate3d(${(x - p.a - p.r).toFixed(1)}px,${(y - p.r).toFixed(1)}px,0) scale(${(s * (1 + q * 0.55)).toFixed(3)},${(s * (1 - q)).toFixed(3)})`;
        p.el.style.opacity = o.toFixed(2);
      });
    };
    gsap.ticker.add(tick);

    // grab, drag, throw
    const point = (e: PointerEvent) => {
      const b = yard.getBoundingClientRect();
      return { x: e.clientX - b.x, y: e.clientY - b.y };
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || sort.current > 0.05 || !dropped.current) return; // on a phone a finger scrolls
      const i = els.indexOf((e.target as HTMLElement).closest('.pill') as HTMLElement);
      if (i < 0) return;
      held = pills[i] as Pill;
      held.held = true;
      const p = point(e);
      grab = { x: held.x - p.x, y: held.y - p.y, lx: p.x, ly: p.y, t: e.timeStamp };
      yard.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (!held) return;
      const p = point(e);
      const dt = Math.max(0.008, (e.timeStamp - grab.t) / 1000);
      held.vx = held.vx * 0.5 + ((p.x - grab.lx) / dt) * 0.5;
      held.vy = held.vy * 0.5 + ((p.y - grab.ly) / dt) * 0.5;
      held.x = p.x + grab.x;
      held.y = p.y + grab.y;
      Object.assign(grab, { lx: p.x, ly: p.y, t: e.timeStamp });
    };
    const up = () => {
      if (!held) return;
      held.vx = clamp(held.vx, -2200, 2200);
      held.vy = clamp(held.vy, -2200, 2200);
      held.held = false;
      held = null;
    };
    yard.addEventListener('pointerdown', down);
    yard.addEventListener('pointermove', move);
    yard.addEventListener('pointerup', up);
    yard.addEventListener('pointercancel', up);
    el.addEventListener('rain', rain);
    return () => {
      ro.disconnect();
      gsap.ticker.remove(tick);
      yard.removeEventListener('pointerdown', down);
      yard.removeEventListener('pointermove', move);
      yard.removeEventListener('pointerup', up);
      yard.removeEventListener('pointercancel', up);
      el.removeEventListener('rain', rain);
    };
  }, []);

  useScene(root, LENGTH, ({ el, section, q, tl, arrive, leave, staged: on }) => {
    dropped.current = false; // (nothing falls before the "rain" below, which only a staged page has)
    sort.current = 0;
    if (!on) return undefined;
    gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 45%', onEnter: () => el.dispatchEvent(new Event('rain')) } });
    gsap.fromTo(
      q('.people-mess'),
      { clipPath: 'inset(-10% 100% -20% -5%)' },
      {
        clipPath: 'inset(-10% -5% -20% -5%)',
        duration: 1.1,
        ease: 'pact',
        scrollTrigger: { trigger: section, start: 'top 42%', toggleActions: 'play none none reverse' },
      },
    );
    const s = { k: 0 };
    leave(q('.people-mess'), { yPercent: -40, opacity: 0 }, { duration: 0.14, ease: 'power2.in' }, 0.28);
    tl.to(
      s,
      {
        k: 1,
        duration: 0.4,
        onUpdate: () => {
          sort.current = s.k;
        },
      },
      0.26,
    ).to({}, { duration: 0.2 }, 0.8);
    // (`y`, not `yPercent`: the window is centred with a CSS -50 % that GSAP keeps in yPercent)
    arrive(q('.people-room'), { y: 110, scale: 0.9, opacity: 0 }, { duration: 0.24, ease: 'power3.out' }, 0.4);
    arrive(q('.people-tidy > *'), { y: 70, opacity: 0 }, { stagger: 0.03, duration: 0.16, ease: 'power3.out' }, 0.44);
    return undefined;
  });

  return (
    <Tab id="people" length={LENGTH} labelledBy="people-title">
      <div ref={root} className="people">
        <SceneCanvas id="petal" accent="#ec6f9f" className="fill" />
        <h2 id="people-title" className="people-mess">
          The plan is in the group chat. <span>Somewhere.</span>
        </h2>
        <div className="people-tidy">
          <h3>Give your people a room instead.</h3>
          <p>
            Invite-only groups for a class, a team or five friends. Channels keep the plan apart from the pigeons, and replies, reactions, GIFs and short videos
            are all there. Nobody gets in without an invite.
          </p>
          <p className="people-note">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.4" opacity=".25" />
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray="72 100"
                transform="rotate(-90 12 12)"
              />
            </svg>
            <span>For everything smaller, leave a note. It’s gone in 24 hours.</span>
          </p>
        </div>
        <div className="people-room" data-span="0.68 1">
          <Clip name="people" label="A recording of a pact community: a message arrives, someone reacts, a reply is typed" w={1120} h={720} />
        </div>
        <div className="people-yard" aria-hidden="true">
          {CHAT.map((m) => (
            <span key={m.t} className="pill" data-c={m.c} style={{ '--s': m.s ?? 1 } as CSSProperties}>
              {m.t}
            </span>
          ))}
        </div>
      </div>
    </Tab>
  );
}
