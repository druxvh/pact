/** pact's mark: the same drawing as the extension's icon (../public/icon.svg), in one colour so it can sit on any tab. */
export function Mark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 128 128" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect width="128" height="128" rx="30" fill="var(--mark, #ff6b12)" />
      <g transform="translate(-6 -3)" stroke="var(--mark-ink, #170903)" strokeLinecap="round" fill="none">
        <path d="M48 97V41" strokeWidth="15" />
        <circle cx="68" cy="59" r="20" strokeWidth="15" />
      </g>
      <circle cx="92" cy="92" r="8" fill="var(--mark-ink, #170903)" />
    </svg>
  );
}
