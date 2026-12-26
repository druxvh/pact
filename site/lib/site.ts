/**
 * Everything about the page that is a fact to fill in rather than design.
 *
 * STORE LINKS: until a store has approved pact its `url` stays empty. The buttons then lead to the list of stores on the last screen, which says the listing isn't
 * open yet. Paste the address here (or set the NEXT_PUBLIC_… variable) and every button on the page goes straight to the store.
 */
import { TOOLS } from './facts';

export type StoreId = 'chrome' | 'edge' | 'firefox';

export const STORES: Record<StoreId, { name: string; url: string; note: string }> = {
  chrome: { name: 'Chrome', url: process.env.NEXT_PUBLIC_CHROME_URL ?? '', note: 'Version 120 or newer. Brave, too' },
  edge: { name: 'Edge', url: process.env.NEXT_PUBLIC_EDGE_URL ?? '', note: 'Version 120 or newer' },
  firefox: { name: 'Firefox', url: process.env.NEXT_PUBLIC_FIREFOX_URL ?? '', note: 'Version 140 or newer' },
};

/** Where the page will live (for link previews and the sitemap). */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3020';

const REPO = 'https://github.com/druxvh/pact';
export const LINKS = {
  source: REPO,
  privacy: `${REPO}/blob/main/PRIVACY.md`,
  terms: `${REPO}/blob/main/TERMS.md`,
  guidelines: `${REPO}/blob/main/COMMUNITY_GUIDELINES.md`,
  notices: `${REPO}/blob/main/public/third-party-notices.txt`,
};

export const TITLE = 'pact: stop opening nothing';
export const DESCRIPTION = `pact turns every new tab into your notes, tasks, a focus timer and ${TOOLS.length} small tools, in a style that looks like you. Watch YouTube in sync with friends, too. Free, with no ads.`;
