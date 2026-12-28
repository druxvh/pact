'use client';
import { useRef } from 'react';
import { Tab } from '~/components/shell/tab';
import { Shot } from '~/components/ui/shot';
import { TOOLS } from '~/lib/facts';
import { gsap, SplitText } from '~/lib/gsap';
import { useScene } from '~/lib/scene';
import './tools.css';

const LENGTH = 2.7;

const N = TOOLS.length;

export function Tools() {
  const root = useRef<HTMLDivElement>(null);

  useScene(root, LENGTH, ({ q, tl, staged, section }) => {
    if (!staged) return undefined;
    const rows = q('.tool-row');
    const names = q('.tool-name');
    const strikes = q('.tool-strike');
    const pics = q('.tool-pic');
    const count = q('.tools-n')[0] as HTMLElement;
    const at = { i: 0 };
    let front = -1;
    let z = 1;

    const place = () => {
      const near = Math.round(at.i);
      rows.forEach((row, i) => {
        const d = i - at.i;
        const a = Math.abs(d);
        if (a > 5.2) {
          row.style.opacity = '0';
          return;
        }
        // rows sit on a drum: they lean away and thin out with distance
        const angle = d * 15.5;
        const r = row.offsetHeight / (2 * Math.tan(((15.5 / 2) * Math.PI) / 180));
        row.style.transform = `translateY(-50%) translateZ(${-r}px) rotateX(${-angle}deg) translateZ(${r}px)`;
        row.style.opacity = String(Math.max(0, 1 - a * 0.23));
        const on = Math.max(0, 1 - a * 1.7);
        const name = names[i] as HTMLElement;
        name.style.fontWeight = String(Math.round(200 + 500 * on));
        name.style.fontStretch = `${100 + 12 * on}%`;
        (strikes[i] as HTMLElement).style.transform = `scaleX(${gsap.utils.clamp(0, 1, 1.2 - a * 1.6)})`;
      });
      if (near !== front) {
        const down = near > front;
        const pic = pics[near] as HTMLElement;
        z += 1;
        pic.style.zIndex = String(z);
        gsap.fromTo(
          pic,
          { clipPath: down ? 'inset(100% 0 0 0)' : 'inset(0 0 100% 0)', autoAlpha: 1 },
          { clipPath: 'inset(0% 0 0% 0)', duration: front < 0 ? 0 : 0.6, ease: 'pact', overwrite: true },
        );
        gsap.fromTo(pic.firstElementChild, { yPercent: down ? 14 : -14 }, { yPercent: 0, duration: front < 0 ? 0 : 0.7, ease: 'pact', overwrite: true });
        front = near;
        count.textContent = String(near + 1);
      }
    };
    // step to a tool, rest on it, step to the next
    for (let i = 1; i < N; i++) tl.to(at, { i, duration: 0.55, ease: 'power2.inOut', onUpdate: place }, i - 0.55);
    tl.to({}, { duration: 0.6 });
    place();

    const split = SplitText.create(q('.tools-title')[0] as HTMLElement, { type: 'words', mask: 'words', wordsClass: 'sw' });
    gsap.from(split.words, {
      yPercent: 110,
      stagger: 0.05,
      duration: 0.9,
      ease: 'pact',
      scrollTrigger: { trigger: section, start: 'top 45%', toggleActions: 'play none none reverse' },
    });
    gsap.from(q('.tools-rule'), {
      scaleX: 0,
      duration: 1.2,
      ease: 'pact',
      scrollTrigger: { trigger: section, start: 'top 45%', toggleActions: 'play none none reverse' },
    });
    gsap.from(q('.tools-frame'), {
      clipPath: 'inset(0 0 100% 0)',
      duration: 1,
      ease: 'pact',
      scrollTrigger: { trigger: section, start: 'top 35%', toggleActions: 'play none none reverse' },
    });
    return () => {
      split.revert();
      // what `place` wrote by hand is not GSAP's to take back: left there, most of the list stays invisible once motion is switched off
      for (const e of [...rows, ...names, ...strikes]) e.removeAttribute('style');
      const moved = [...pics, ...pics.map((p) => p.firstElementChild)];
      gsap.killTweensOf(moved);
      gsap.set(moved, { clearProps: 'all' });
    };
  });

  return (
    <Tab id="tools" length={LENGTH} labelledBy="tools-title">
      <div ref={root} className="tools">
        <div className="tools-head">
          <h2 id="tools-title" className="tools-title">
            {N} small tools you keep googling.
          </h2>
          <p>They run on your own device. Nothing is uploaded, so there’s no sign-up, no queue and no stranger’s server in the middle.</p>
        </div>
        <span className="tools-rule" aria-hidden="true" />
        <div className="tools-body">
          <ol className="tools-drum" aria-label="The tools">
            {TOOLS.map((t) => (
              <li key={t.id} className="tool-row">
                <span className="tool-search" aria-hidden="true">
                  {t.search}
                  <i className="tool-strike" />
                </span>
                <span className="tool-name">{t.name}</span>
              </li>
            ))}
          </ol>
          <div className="tools-frame" aria-hidden="true">
            {TOOLS.map((t) => (
              <div key={t.id} className="tool-pic">
                <div>
                  <Shot name={`tool-${t.id}`} alt="" w={960} h={651} sizes="(max-width: 899px) 92vw, 48vw" />
                </div>
              </div>
            ))}
          </div>
          <p className="tools-count" aria-hidden="true">
            <span className="tools-n">1</span>/{N}
          </p>
        </div>
      </div>
    </Tab>
  );
}
