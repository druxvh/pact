import type { MoodId } from './logic';

const EYES: Record<MoodId, string> = {
  5: 'M13.5 21q3-5 6 0M28.5 21q3-5 6 0',
  4: 'M16.5 18v3M31.5 18v3',
  3: 'M16.5 18.5v2M31.5 18.5v2',
  2: 'M16.5 20v2.5M31.5 20v2.5M12.5 16.5l5-1.8M35.5 16.5l-5-1.8',
  1: 'M13 18.5l6 2.5-6 2.5M35 18.5l-6 2.5 6 2.5',
};
const MOUTH: Record<MoodId, string> = {
  5: 'M13.5 27.5h21c-.8 6.3-5 9.8-10.5 9.8s-9.7-3.5-10.5-9.8Z',
  4: 'M15 28.5q9 8.5 18 0',
  3: 'M16.5 31.5h15',
  2: 'M16 34q8-6 16 0',
  1: 'M14.5 34.5q2.4-4.5 4.75-1.5t4.75 0t4.75 0t4.75 1',
};

/** A mood, drawn. The feature lines differ as much as the colours do. */
export function Face({ mood, size }: { mood: MoodId; size: number }) {
  return (
    <svg data-mood-face={mood} viewBox="0 0 48 48" width={size} height={size} className="block" aria-hidden="true">
      <circle cx={24} cy={24} r={22.5} fill={`var(--mood-${mood})`} stroke={`var(--mood-edge-${mood})`} strokeWidth={1.5} />
      <g fill="none" stroke={`var(--mood-ink-${mood})`} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <path d={EYES[mood]} />
        <path d={MOUTH[mood]} fill={mood === 5 ? `var(--mood-ink-${mood})` : 'none'} />
      </g>
    </svg>
  );
}
