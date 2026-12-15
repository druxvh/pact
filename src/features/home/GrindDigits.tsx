import { useAppearanceStore } from '@/store/useAppearanceStore';

/**
 * The digits of the Home clock. Grind's stencil has proportional figures (a 1 is half the width of a 0), so each digit sits in a fixed
 * cell (styles/grind.css `[data-cell]`) and the clock never shifts as the minutes turn. In every other style this is the text, untouched.
 */
export function GrindDigits({ text }: { text: string }) {
  const grind = useAppearanceStore((s) => s.style === 'grind');
  if (!grind) return <>{text}</>;
  return (
    <>
      {Array.from(text).map((ch, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: positional by design — each cell is a fixed digit slot
        <span key={i} data-cell>
          {ch}
        </span>
      ))}
    </>
  );
}
