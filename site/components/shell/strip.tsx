'use client';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { InstallButton } from '~/components/ui/install-button';
import { Mark } from '~/components/ui/logo';
import { STRIP, staged, watchTabs } from '~/lib/stage';
import { TABS } from '~/lib/tabs';
import { Glyph } from './glyph';
import { ThemeToggle } from './theme-toggle';

/**
 * The browser's tab strip, and the page's navigation. A tab isn't there until its panel starts to come up; then it rides on the panel's top edge and
 * clicks into its place. The "+" opens the next one.
 */
export function Strip() {
  const ears = useRef<Array<HTMLAnchorElement | null>>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(1);

  useEffect(() => {
    const last: number[] = [];
    return watchTabs((tops, vh) => {
      const stage = staged();
      let opened = 0;
      let current = 0;
      tops.forEach((top, i) => {
        const y = i === 0 ? 0 : Math.max(0, top - STRIP);
        const shown = top < vh;
        if (shown) opened = i + 1;
        if (y < (vh - STRIP) * 0.5) current = i;
        const ear = ears.current[i];
        if (!ear) return;
        // in normal flow the panels aren't stacked, so a tab just appears once its panel is reached
        const at = !shown ? -1 : stage ? Math.round(y * 10) / 10 : 0;
        if (last[i] === at) return;
        last[i] = at;
        ear.style.visibility = shown ? 'visible' : 'hidden';
        ear.style.setProperty('--ride', `${Math.max(0, at)}px`);
        ear.toggleAttribute('data-riding', at > 0);
      });
      setOpen(opened);
      setActive(current);
    });
  }, []);

  const next = TABS[Math.min(active + 1, TABS.length - 1)] ?? TABS[0];
  return (
    <header className="strip">
      <a className="skip" href="#main">
        Skip to the page
      </a>
      <a className="strip-logo" href="#top" aria-label="pact, back to the top">
        <Mark />
      </a>
      <nav className="ears" aria-label="Sections">
        {TABS.map((t, i) => (
          <a
            key={t.id}
            ref={(el) => {
              ears.current[i] = el;
            }}
            href={`#${t.id}`}
            className="ear"
            data-tone={t.id}
            data-active={i === active ? '' : undefined}
            aria-current={i === active ? 'true' : undefined}
            style={{ '--i': i, visibility: i === 0 ? 'visible' : 'hidden' } as CSSProperties}
          >
            <Glyph id={t.id} />
            <span className="ear-label">{t.label}</span>
          </a>
        ))}
        <a className="ear-plus" href={`#${next.id}`} style={{ '--i': open } as CSSProperties} data-end={open >= TABS.length ? '' : undefined}>
          <span className="sr">Open the next tab: {next.label}</span>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </a>
      </nav>
      <div className="strip-end">
        <ThemeToggle />
        <InstallButton size="small" />
      </div>
    </header>
  );
}
