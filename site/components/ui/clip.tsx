'use client';
import { useEffect, useRef, useState } from 'react';
import { useMotionOff, useTheme } from '~/lib/prefs';
import { useTabLive } from '~/lib/stage';

type Props = {
  /** public/clips/<name>-<theme>.mp4, and a .jpg of its first frame. */
  name: string;
  /** What happens in it, for someone who can't see it. */
  label: string;
  w: number;
  h: number;
  /** Recorded in one theme only (a thing that is always dark). */
  only?: 'dark' | 'light';
  /** There is a lighter <name>-<theme>-small.mp4 for phones. */
  small?: boolean;
  /** Don't fetch anything, not even the poster, before this is true. */
  when?: boolean;
};

/**
 * A recorded clip of pact. Loads only when it is about to be seen, plays only while it is, and has a pause button. With motion off it stays on its first
 * frame until someone presses play.
 */
export function Clip({ name, label, w, h, only, small = false, when = true }: Props) {
  const theme = useTheme();
  const still = useMotionOff();
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const now = useRef({ seen: false, live: true, held: false }).current;
  const [close, setClose] = useState(false);
  const [phone, setPhone] = useState(false);
  const [paused, setPaused] = useState(true);
  const near = close && when;
  const file = `/clips/${name}-${only ?? theme}`;
  const src = `${file}${small && phone ? '-small' : ''}.mp4`;

  /** Plays if it can be seen and nobody stopped it; pauses otherwise. */
  const settle = useRef(() => {});
  settle.current = () => {
    const v = video.current;
    if (!v || !near) return;
    if (now.seen && now.live && !now.held && !still) void v.play().catch(() => {});
    else if (!(now.seen && now.live) || now.held) v.pause();
  };
  useTabLive(box, (on) => {
    now.live = on;
    settle.current();
  });

  useEffect(() => {
    const el = box.current as HTMLElement;
    setPhone(window.matchMedia('(max-width: 899px)').matches);
    const load = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setClose(true), { rootMargin: '60% 0px' });
    const run = new IntersectionObserver(
      (es) => {
        for (const e of es) now.seen = e.intersectionRatio >= 0.35;
        settle.current();
      },
      { threshold: [0, 0.35] },
    );
    load.observe(el);
    run.observe(el);
    return () => {
      load.disconnect();
      run.disconnect();
    };
  }, [now]);

  // a new theme is a new recording: carry on from the same second
  // biome-ignore lint/correctness/useExhaustiveDependencies: `src` is what changes the video under us
  useEffect(() => {
    const v = video.current;
    if (!v || !near) return;
    const at = v.currentTime;
    const go = () => {
      if (at) v.currentTime = Math.min(at, Math.max(0, v.duration - 0.1) || 0);
      settle.current();
    };
    v.addEventListener('loadedmetadata', go, { once: true });
    v.load();
    return () => v.removeEventListener('loadedmetadata', go);
  }, [src, near]);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    now.held = !v.paused;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };
  return (
    <div ref={box} className="clip" style={{ aspectRatio: `${w} / ${h}` }}>
      <video
        ref={video}
        aria-label={label}
        width={w}
        height={h}
        muted
        loop
        playsInline
        preload={near ? 'auto' : 'none'}
        poster={when ? `${file}.jpg` : undefined}
        src={near ? src : undefined}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
      />
      <button type="button" className="clip-toggle" onClick={toggle} aria-label={paused ? `Play: ${label}` : `Pause: ${label}`}>
        <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
          {paused ? <path d="M4 2.6v10.8L13 8z" /> : <path d="M3.5 3h3v10h-3zM9.5 3h3v10h-3z" />}
        </svg>
      </button>
    </div>
  );
}
