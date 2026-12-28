import './backdrop.css';
import type { CSSProperties } from 'react';
import { useWidgetPlace } from '../../frame';
import type { Kind } from './logic';

const RAINS: readonly Kind[] = ['drizzle', 'rain', 'snow', 'storm'];

/** The sky behind the numbers: colour, light and what falls from it. Purely a picture; the words say the same. */
export function Backdrop({ kind, day, disc = true }: { kind: Kind | 'dusk'; day: boolean /** The sun or the moon’s glow in the corner. */; disc?: boolean }) {
  const { w, h } = useWidgetPlace();
  const open = kind === 'clear' || kind === 'partly' || kind === 'dusk';
  const falls = (RAINS as readonly string[]).includes(kind);
  const night = day ? undefined : '';
  const size = { '--wx-size': `${Math.round(Math.min(340, w * 0.85, h * 1.5))}px` } as CSSProperties;
  return (
    <>
      <div className="wx-sky" data-kind={kind} data-night={night} aria-hidden="true" style={size}>
        {open && disc && <i className="wx-sun" />}
        {open && !day && <i className="wx-stars" />}
        {kind !== 'clear' && kind !== 'dusk' && <i className="wx-cloud" />}
        {!open && <i className="wx-cloud wx-far" />}
        {kind === 'fog' && <i className="wx-fog" />}
        {kind === 'storm' && <i className="wx-flash" />}
      </div>
      {/* on its own, so a style that draws its sky in dots or lines doesn't break up the drops */}
      {falls && (
        <div className="wx-sky wx-air" data-kind={kind} data-night={night} aria-hidden="true">
          <i className="wx-fall" />
          {kind !== 'drizzle' && <i className="wx-fall wx-far" />}
        </div>
      )}
    </>
  );
}
