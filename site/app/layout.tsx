import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { fontVariables } from '~/lib/fonts';
import { PREFS_SCRIPT } from '~/lib/prefs-script';
import { DESCRIPTION, SITE_URL, TITLE } from '~/lib/site';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: 'pact',
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName: 'pact', title: TITLE, description: DESCRIPTION, url: '/' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#dedad6' },
    { media: '(prefers-color-scheme: dark)', color: '#242120' },
  ],
  colorScheme: 'light dark',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVariables} data-theme="dark" data-motion="on" suppressHydrationWarning>
      <head>
        {/* theme and motion have to be known before the first paint */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: our own constant text (lib/prefs-script.ts) */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
