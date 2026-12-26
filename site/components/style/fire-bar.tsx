'use client';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { mountEffect } from '@/features/home/effects/engine';
import type { EffectName } from '@/features/home/effects/types';
import { EFFECTS } from '~/lib/facts';
import { gsap } from '~/lib/gsap';
import { prepare } from '~/lib/near';
import { useMotionOff, useTheme } from '~/lib/prefs';

/** The search bar with its light show: the extension's own canvas engine, live. It flares when someone types, as it does in pact. */
export function FireBar() {
  const theme = useTheme();
  const still = useMotionOff();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [name, setName] = useState<EffectName>('fire');

  useEffect(() => {
    const h = host.current;
    const c = canvas.current;
    if (!h || !c) return;
    let off = () => {};
    const cancel = prepare(h, () => {
      const m = mountEffect(h, c, { name, scale: h.clientWidth < 500 ? 1 : 1.35, dark: theme === 'dark', still, mode: 'box' });
      off = m.destroy;
      // say hello: a short flare whenever a new one is put on
      if (!still) gsap.delayedCall(0.15, () => m.poke('enter'));
    });
    return () => {
      cancel();
      off();
    };
  }, [name, theme, still]);

  return (
    <div className="firebar">
      <div ref={host} className="firebar-box" style={{ '--radius-lg': '14px', '--brand': '#3a3aff' } as CSSProperties}>
        <canvas ref={canvas} aria-hidden="true" tabIndex={-1} />
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="9" cy="9" r="5.500" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="m13.200 13.200 3.600 3.600" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <input
          type="text"
          aria-label="A search bar to try the effects on"
          placeholder="Type in it. It likes that."
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
        />
      </div>
      <div className="firebar-pick" role="radiogroup" aria-label="Search bar effect">
        {EFFECTS.map((e) => (
          // biome-ignore lint/a11y/useSemanticElements: a pill that is a radio button to everyone, including screen readers
          <button key={e.id} type="button" role="radio" aria-checked={e.id === name} onClick={() => setName(e.id)}>
            {e.label}
          </button>
        ))}
      </div>
    </div>
  );
}
