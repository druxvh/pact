'use client';
import { setTheme, useTheme } from '~/lib/prefs';

/** Day and night. The sun's disc is bitten by the moon; the rays pull in. */
export function ThemeToggle() {
  const theme = useTheme();
  const to = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={`Switch to ${to} mode`}
      title={`Switch to ${to} mode`}
      onClick={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        setTheme(to, b.x + b.width / 2, b.y + b.height / 2);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <mask id="bite">
          <rect width="24" height="24" fill="#fff" />
          <circle className="bite" cx="17" cy="7" r="6.5" fill="#000" />
        </mask>
        <circle className="disc" cx="12" cy="12" r="5" fill="currentColor" mask="url(#bite)" />
        <g className="rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 2.2v2M12 19.8v2M2.2 12h2M19.8 12h2M5.07 5.07l1.42 1.42M17.51 17.51l1.42 1.42M5.07 18.93l1.42-1.42M17.51 6.49l1.42-1.42" />
        </g>
      </svg>
    </button>
  );
}
