import { shot, shotFallback } from '~/lib/shots';

/** A product picture in the current theme. Both themes are in the page; the hidden one is never downloaded (lazy images without a box aren't fetched). */
export function Shot({
  name,
  alt,
  w,
  h,
  sizes,
  className,
  eager = false,
}: {
  name: string;
  alt: string;
  w: number;
  h: number;
  sizes?: string;
  className?: string;
  eager?: boolean;
}) {
  return (
    <>
      {(['dark', 'light'] as const).map((theme) => (
        <picture key={theme} className={`only-${theme} ${className ?? ''}`}>
          <source
            type="image/avif"
            srcSet={`${shot(`${name}-${theme}`)} ${w}w, ${shot(`${name}-${theme}`, true)} ${Math.round(w * 1.5)}w`}
            sizes={sizes ?? `${w}px`}
          />
          <img src={shotFallback(`${name}-${theme}`)} alt={alt} width={w} height={h} loading={eager ? 'eager' : 'lazy'} decoding="async" />
        </picture>
      ))}
    </>
  );
}
