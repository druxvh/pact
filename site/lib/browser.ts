'use client';
import { useEffect, useState } from 'react';
import type { StoreId } from './site';

export type Visitor = { store: StoreId; name: string; canInstall: boolean; phone: boolean };

/** What to offer: the visitor's own browser by name, or "send it to my computer" where an extension can't be installed. */
export function detect(ua: string, brands: string[], touchMac: boolean): Visitor {
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || touchMac;
  if (/Firefox\//.test(ua)) return { store: 'firefox', name: 'Firefox', canInstall: !phone, phone };
  if (/Edg\//.test(ua)) return { store: 'edge', name: 'Edge', canInstall: !phone, phone };
  const chromium = /Chrome\//.test(ua) || brands.includes('Chromium');
  // (Brave takes extensions from the Chrome store and lets them have the new tab. Others are told "Chrome", which is what has been tried.)
  const name = brands.includes('Brave') ? 'Brave' : 'Chrome';
  return { store: 'chrome', name, canInstall: chromium && !phone, phone };
}

export function useVisitor(): Visitor {
  // the server (and the first paint) assume the most common case
  const [v, set] = useState<Visitor>({ store: 'chrome', name: 'Chrome', canInstall: true, phone: false });
  useEffect(() => {
    const nav = navigator as Navigator & { userAgentData?: { brands?: Array<{ brand: string }> } };
    set(detect(nav.userAgent, nav.userAgentData?.brands?.map((b) => b.brand) ?? [], /Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1));
  }, []);
  return v;
}
