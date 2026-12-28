import { hueFrom } from '@/lib/format';

const H = 300;
/**
 * A poster drawn from a film's number and name: for the gallery, and for films that have none. Colours are the content here, the same in every style; the title is written over
 * the lower part, which is always dark enough for white.
 */
export function PosterArt({ id: film, seed, className }: { id: number; seed: string; className?: string }) {
  const n = hueFrom(`${seed}·`);
  const hue = (n * 47) % 360;
  const kind = film % 6;
  const c = (l: number, ch: number, dh = 0) => `oklch(${l} ${ch} ${(hue + dh) % 360})`;
  const id = `sky-${n}-${film}`;
  return (
    <svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c(0.36, 0.1)} />
          <stop offset="0.62" stopColor={c(0.68, 0.15, 40)} />
          <stop offset="1" stopColor={c(0.4, 0.12, 60)} />
        </linearGradient>
      </defs>
      <rect width="200" height={H} fill={`url(#${id})`} />
      {kind === 0 && (
        <>
          <circle cx="100" cy="132" r="52" fill={c(0.9, 0.09, 60)} />
          {[150, 162, 174].map((y, i) => (
            <rect key={y} x="0" y={y} width="200" height={3 + i * 2} fill={c(0.6, 0.15, 40)} />
          ))}
          <path d="M0 186h200v114H0Z" fill={c(0.26, 0.08, 20)} />
        </>
      )}
      {kind === 1 && (
        <>
          <circle cx="142" cy="86" r="24" fill={c(0.94, 0.05, 80)} />
          <path d="M-10 214 52 118l38 54 34-40 86 92v90H-10Z" fill={c(0.42, 0.1, 20)} />
          <path d="M-10 246 40 190l46 34 58-46 66 64v72H-10Z" fill={c(0.25, 0.07)} />
        </>
      )}
      {kind === 2 && (
        <>
          <circle cx="100" cy="128" r="64" fill="none" stroke={c(0.92, 0.07, 70)} strokeWidth="2" opacity="0.55" />
          <circle cx="100" cy="128" r="42" fill={c(0.24, 0.07)} />
          <circle cx="152" cy="92" r="9" fill={c(0.92, 0.09, 70)} />
          <path d="M0 226q100-34 200 0v80H0Z" fill={c(0.24, 0.07)} />
        </>
      )}
      {kind === 3 && (
        <>
          {[22, 58, 94, 130, 164].map((x, i) => {
            const y = [128, 92, 142, 76, 116][i] as number;
            return <path key={x} d={`M${x - 14} ${y}h30v210h-30Z`} fill={c(0.32 - (i % 2) * 0.07, 0.08, i * 6)} />;
          })}
          {[
            [28, 144],
            [64, 112],
            [64, 136],
            [100, 160],
            [136, 98],
            [136, 122],
            [170, 140],
          ].map(([x, y]) => (
            <rect key={`${x}${y}`} x={(x as number) - 5} y={y} width="8" height="11" fill={c(0.92, 0.12, 70)} />
          ))}
        </>
      )}
      {kind === 4 &&
        [0, 1, 2, 3, 4].map((i) => <path key={i} d={`M-10 ${118 + i * 36}q35-26 70 0t70 0 70 0v220H-10Z`} fill={c(0.66 - i * 0.1, 0.12, 40 - i * 8)} />)}
      {kind === 5 && (
        <>
          <path d="M100 58c40 46 52 70 52 96a52 52 0 0 1-104 0c0-26 12-50 52-96Z" fill={c(0.86, 0.13, 60)} />
          <path d="M100 108c20 24 27 36 27 50a27 27 0 0 1-54 0c0-14 7-26 27-50Z" fill={c(0.5, 0.15, 20)} />
          <path d="M0 232q100-22 200 0v80H0Z" fill={c(0.24, 0.07)} />
        </>
      )}
    </svg>
  );
}
