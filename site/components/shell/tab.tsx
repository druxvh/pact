'use client';
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react';
import { registerTab } from '~/lib/stage';
import { type TabId, tabIndex } from '~/lib/tabs';

/**
 * One tab of the page: a panel that sticks under the strip for `length` screens of scrolling while its scene plays. The next tab then slides over it.
 * `length={0}` on the last tab means "just a normal, scrolling panel".
 */
export function Tab({
  id,
  length,
  labelledBy,
  children,
  className = '',
  last = false,
}: {
  id: TabId;
  length: number;
  labelledBy: string;
  children: ReactNode;
  className?: string;
  last?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => registerTab(ref.current as HTMLElement), []);
  return (
    <section
      ref={ref}
      id={id}
      className={`tab ${className}`}
      data-tone={id}
      data-last={last ? '' : undefined}
      aria-labelledby={labelledBy}
      style={{ '--i': tabIndex(id), '--len': length } as CSSProperties}
    >
      <div className="tab-pin">{children}</div>
    </section>
  );
}
