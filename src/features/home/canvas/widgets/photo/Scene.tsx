import { useId } from 'react';

/** The gallery's sample picture: hills at dusk, drawn in the style's own accent. */
export function Scene() {
  const id = useId();
  const mix = (brand: number, base: string) => `color-mix(in oklab, var(--brand) ${brand}%, ${base})`;
  return (
    <svg viewBox="0 0 320 260" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: mix(30, '#232a4d') }} />
          <stop offset="0.45" style={{ stopColor: mix(62, '#8c6f9c') }} />
          <stop offset="0.8" style={{ stopColor: mix(38, '#ffe9cf') }} />
        </linearGradient>
      </defs>
      <rect width="320" height="260" fill={`url(#${id})`} />
      <circle cx="214" cy="128" r="46" fill="#fff6e6" opacity="0.18" />
      <circle cx="214" cy="128" r="27" fill="#fff6e6" />
      <path d="M0 168 48 132l34 24 52-54 58 58 36-22 92 48v74H0Z" style={{ fill: mix(38, '#6d6a94') }} opacity="0.75" />
      <path d="M0 196q50-34 104-14t104-8 112 6v80H0Z" style={{ fill: mix(24, '#3d4168') }} />
      <path d="M0 226q70-32 150-10t170-12v56H0Z" style={{ fill: mix(12, '#1d2140') }} />
      <path d="m58 224 9-30 9 30Zm17 3 7-23 7 23Zm174-8 9-32 9 32Z" fill="#141730" />
    </svg>
  );
}
