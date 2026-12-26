'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { computeAnswer } from '@/lib/omnibox/answers';
import { Tab } from '~/components/shell/tab';
import { ASKS } from '~/lib/facts';
import { gsap } from '~/lib/gsap';
import { prepare } from '~/lib/near';
import { currentTheme, motionIsOff, onPrefs } from '~/lib/prefs';
import { useScene } from '~/lib/scene';
import { useTabLive } from '~/lib/stage';
import { DotBoard, type Look } from './dot-board';
import './ask.css';

const LENGTH = 1.7;
const LOOKS: Record<'light' | 'dark', Look> = {
  dark: { off: '#3b1216', ask: '#ffffff', answer: '#ff2a33', glow: 1 },
  light: { off: '#b1111a', ask: '#3a0306', answer: '#ffffff', glow: 0.25 },
};

/** The same function pact runs on every keystroke, put as short as it goes for the board. */
function answer(q: string): string {
  const r = computeAnswer(q, { locale: 'en-US' });
  if (!r) return '';
  if (r.type === 'intent') return r.intent.kind === 'timer' ? r.intent.label : r.intent.kind;
  return r.answer.value.replace(/\u202f/g, ' ');
}

export function Ask() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const board = useRef<DotBoard | null>(null);
  const said = useRef<[string, string]>(['', '']); // what the board should say, whether or not it is lit yet
  const live = useRef(false);
  const mine = useRef(false); // someone is typing: the scroll keeps its hands off
  const step = useRef(-1);
  const typing = useRef<gsap.core.Tween | null>(null);
  const [text, setText] = useState('');
  const [found, setFound] = useState('');
  const [round, setRound] = useState(0); // goes up when the browser hands back a WebGL context it had taken away
  useTabLive(root, (on) => {
    live.current = on;
  });

  const say = useCallback((q: string, a: string) => {
    setText(q);
    setFound(a);
    said.current = [q, a];
    board.current?.write(q, a);
  }, []);
  const put = useCallback((q: string) => say(q, q.trim() ? answer(q) : ''), [say]);

  /** Types a question the way a person would, then lets the answer land. */
  const type = useCallback(
    (q: string) => {
      typing.current?.kill();
      if (motionIsOff()) return put(q);
      const at = { n: 0 };
      let shown = -1;
      typing.current = gsap.to(at, {
        n: q.length,
        duration: q.length * 0.042,
        ease: 'none',
        onUpdate: () => {
          const n = Math.round(at.n);
          if (n === shown) return;
          shown = n;
          if (n < q.length) say(q.slice(0, n), '');
          else put(q);
        },
      });
    },
    [put, say],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new round lights the board again from nothing
  useEffect(() => {
    const cv = canvas.current as HTMLCanvasElement;
    const el = root.current as HTMLElement;
    const light = (): (() => void) => {
      let b: DotBoard;
      try {
        b = new DotBoard(cv);
      } catch {
        el.dataset.plain = ''; // no WebGL: ordinary letters stand in (ask.css)
        return () => {};
      }
      board.current = b;
      const look = () => b.setLook(LOOKS[currentTheme()]);
      const size = () => {
        const copy = el.querySelector('.ask-copy') as HTMLElement;
        b.resize(cv.clientWidth, cv.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
        // letters stay clear of the words underneath
        b.setArea(0.055, Math.max(0.3, (copy.offsetTop - 14) / cv.clientHeight));
      };
      b.write(...said.current, true);
      look();
      size();
      const ro = new ResizeObserver(size);
      ro.observe(cv);
      const tick = (_t: number, ms: number) => {
        if (live.current && !document.hidden) b.frame(Math.min(0.05, ms / 1000), motionIsOff());
      };
      gsap.ticker.add(tick);
      const move = (e: PointerEvent) => {
        const r = cv.getBoundingClientRect();
        b.pointer = { x: e.clientX - r.x, y: e.clientY - r.y };
      };
      const away = () => {
        b.pointer = null;
      };
      const lost = (e: Event) => e.preventDefault(); // = "yes, I'd like it back"
      const back = () => setRound((n) => n + 1);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', away);
      cv.addEventListener('webglcontextlost', lost);
      cv.addEventListener('webglcontextrestored', back);
      const off = onPrefs(look);
      return () => {
        ro.disconnect();
        gsap.ticker.remove(tick);
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerleave', away);
        cv.removeEventListener('webglcontextlost', lost);
        cv.removeEventListener('webglcontextrestored', back);
        off();
        b.dispose();
        board.current = null;
      };
    };
    let undo = () => {};
    const cancel = prepare(el, () => {
      undo = light();
    });
    return () => {
      cancel();
      undo();
    };
  }, [round]);

  useScene(root, LENGTH, ({ section, tl, staged, q }) => {
    step.current = -1;
    if (!staged) {
      put(ASKS.board[0]);
      return undefined;
    }
    const go = (i: number) => {
      const ask = ASKS.board[i];
      if (!ask || i === step.current || mine.current) return;
      step.current = i;
      type(ask);
    };
    tl.to({}, { duration: 1, onUpdate: () => go(Math.min(ASKS.board.length - 1, Math.floor(tl.progress() * ASKS.board.length))) });
    // the first question is already on its way while the panel comes up
    gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 45%', onEnter: () => go(0) } });
    gsap.from(q('.ask-copy > *'), {
      y: 60,
      opacity: 0,
      stagger: 0.08,
      duration: 0.9,
      ease: 'pact',
      scrollTrigger: { trigger: section, start: 'top 40%', toggleActions: 'play none none reverse' },
    });
    return () => typing.current?.kill();
  });

  return (
    <Tab id="ask" length={LENGTH} labelledBy="ask-title">
      <div ref={root} className="ask">
        <canvas ref={canvas} className="ask-board" aria-hidden="true" tabIndex={-1} />
        <p className="ask-plain" aria-hidden="true">
          {text}
          <b>{found}</b>
        </p>
        <div className="ask-copy">
          <div className="ask-words">
            <h2 id="ask-title">Ask the tab. Skip the search.</h2>
            <p>Sums, units, time zones, dates, coin flips. The answer is there before you press Enter, even with the wifi off.</p>
          </div>
          <div className="ask-try">
            <label className="ask-label" htmlFor="ask-input">
              This box runs pact’s real answer engine. Try it.
            </label>
            <div className="ask-box">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="m13.2 13.2 3.6 3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <input
                id="ask-input"
                type="text"
                value={text}
                placeholder={ASKS.hint}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={60}
                onFocus={() => {
                  if (mine.current) return;
                  mine.current = true;
                  typing.current?.kill();
                  put('');
                }}
                onChange={(e) => {
                  typing.current?.kill();
                  put(e.target.value);
                }}
              />
              <output htmlFor="ask-input">{found && <b>{found}</b>}</output>
            </div>
            <ul className="ask-chips">
              {ASKS.tries.map((c) => (
                <li key={c}>
                  <button
                    type="button"
                    onClick={() => {
                      mine.current = true;
                      type(c);
                    }}
                  >
                    {c}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Tab>
  );
}
