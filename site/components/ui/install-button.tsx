'use client';
import { type CSSProperties, type MouseEvent, useState } from 'react';
import { useVisitor } from '~/lib/browser';
import { DESCRIPTION, SITE_URL, STORES, TITLE } from '~/lib/site';
import { BrowserIcon } from './browser-icon';

const SLICES = Array.from({ length: 9 }, (_, i) => i);

/**
 * The one button that matters. It names the visitor's own browser and goes to that store (or to the list of stores at the end of the page, until the listing is
 * open). On a phone, where extensions can't be installed, it sends the page to their computer instead. On hover it turns over in slices, like the wall behind it.
 */
export function InstallButton({ size = 'large', back = 'Free, no ads' }: { size?: 'small' | 'large'; back?: string }) {
  const v = useVisitor();
  const [sent, setSent] = useState(false);
  const store = v.canInstall ? STORES[v.store].url : '';
  const front = v.phone ? (sent ? 'Link copied' : size === 'small' ? 'Send to laptop' : 'Send it to my laptop') : `Add to ${v.canInstall ? v.name : 'Chrome'}`;
  const icon = v.phone ? 'send' : !v.canInstall || v.name === 'Chrome' ? 'chrome' : v.store === 'chrome' ? 'chromium' : v.store;

  const send = async (e: MouseEvent) => {
    e.preventDefault();
    const link = { title: TITLE, text: DESCRIPTION, url: SITE_URL.startsWith('http://localhost') ? location.origin : SITE_URL };
    try {
      if (navigator.share) return await navigator.share(link);
      await navigator.clipboard.writeText(link.url);
      setSent(true);
      setTimeout(() => setSent(false), 2400);
    } catch {
      /* they closed the share sheet */
    }
  };
  const face = (text: string, withIcon: boolean) => (
    <span className="install-text">
      {withIcon && <BrowserIcon id={icon} />}
      {text}
    </span>
  );
  return (
    <a
      className="install"
      data-size={size}
      href={store || '#get'}
      target={store ? '_blank' : undefined}
      rel={store ? 'noopener' : undefined}
      onClick={v.phone ? send : undefined}
    >
      <span className="sr" aria-live={v.phone ? 'polite' : undefined}>
        {front}
      </span>
      <span className="install-size" aria-hidden="true">
        {face(front, true)}
      </span>
      <span className="install-rest" aria-hidden="true">
        {face(front, true)}
      </span>
      <span className="flaps" aria-hidden="true">
        {SLICES.map((s) => (
          <span key={s} className="flap" style={{ '--s': s } as CSSProperties}>
            <span className="flap-face">{face(front, true)}</span>
            <span className="flap-face flap-back">{face(back, false)}</span>
          </span>
        ))}
      </span>
    </a>
  );
}
