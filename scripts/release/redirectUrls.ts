/**
 * The sign-in redirect URL of each build target — the exact strings the owner must have on Supabase's allow-list
 * (Dashboard → Authentication → URL Configuration → Redirect URLs) or "Sign in with GitHub / Google" fails with "redirect URL not allowed".
 *
 * The app asks the browser (`identity.getRedirectURL()`, src/lib/ext.ts → src/lib/supabase/auth.ts `authRedirectUrl()`), so the value is
 * whatever the BROWSER derives from the extension's id. That id differs per target and per kind of build:
 *
 *   Chrome, manual beta     the id derived from the pinned public `key` in the manifest (`bun run zip:manual`).
 *                           id = first 16 bytes of SHA-256(DER public key), each hex digit 0-f written as a-p  →  https://<id>.chromiumapp.org/
 *   Chrome Web Store        the id the store assigns on the first upload. It is NOT derivable here (store builds carry no `key`).
 *   Edge Add-ons            the id Partner Center assigns; it is a different store, so do NOT assume it equals Chrome's. Not derivable here.
 *                           (An unpacked Edge build WITH the pinned key has the pinned id, and the same URL shape.)
 *   Firefox                 https://<sha1(add-on id), 40 lowercase hex digits>.extensions.allizom.org/  — Firefox's `identity.getRedirectURL()`
 *                           (toolkit/components/extensions/child/ext-identity.js hashes the UTF-8 bytes of `browser_specific_settings.gecko.id`
 *                           with SHA-1; the domain is the default of the pref `extensions.webextensions.identity.redirectDomain`).
 *                           Read from Mozilla's source on 2026-12-21, NOT confirmed in a running Firefox here — the sign-in card's
 *                           "Trouble signing in?" panel shows what the browser really returns; compare it with this.
 *
 * Pure functions (node:crypto only), so the rules are tested and `bun run release:check` can print the list.
 */
import { createHash } from 'node:crypto';
import { GECKO_ID_PLACEHOLDER, isPlaceholderGeckoId, PINNED_EXTENSION_KEY } from './manifest';

/** Firefox's default `extensions.webextensions.identity.redirectDomain`. */
export const FIREFOX_REDIRECT_DOMAIN = 'extensions.allizom.org';

/** The Chromium extension id a public `key` (base64 DER, as in manifest.json) yields. */
export function chromiumExtensionId(base64Key: string): string {
  const der = Buffer.from(base64Key.replace(/\s+/g, ''), 'base64');
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode('a'.charCodeAt(0) + Number.parseInt(c, 16))).join('');
}

export const chromiumRedirectUrl = (extensionId: string): string => `https://${extensionId}.chromiumapp.org/`;

/** What Firefox's `identity.getRedirectURL()` returns for an add-on id. */
export function firefoxRedirectUrl(geckoId: string): string {
  return `https://${createHash('sha1').update(geckoId, 'utf8').digest('hex')}.${FIREFOX_REDIRECT_DOMAIN}/`;
}

/** What Supabase's allow-list needs: the entry is the URL plus `*`, so a path or query on the return still matches. */
export const allowListEntry = (url: string): string => `${url}*`;

export type RedirectLine = {
  /** Which build: a short label. */
  target: string;
  /** The URL to allow-list, or null when it cannot be known before the store has assigned the id. */
  url: string | null;
  /** How the owner gets/derives it. */
  how: string;
};

/**
 * Every redirect URL the owner must whitelist, for the current config.
 * `geckoId`: the real WXT_GECKO_ID (or undefined/placeholder — then no Firefox URL can be given yet).
 */
export function redirectUrlLines(opts: { key?: string; geckoId?: string } = {}): RedirectLine[] {
  const key = opts.key ?? PINNED_EXTENSION_KEY;
  const gecko = opts.geckoId?.trim();
  const lines: RedirectLine[] = [
    {
      target: 'Chrome / Edge / Brave — manual beta (bun run zip:manual, or an unpacked `bun run build`)',
      url: chromiumRedirectUrl(chromiumExtensionId(key)),
      how: 'Derived from the pinned `key` in scripts/release/manifest.ts (PINNED_EXTENSION_KEY).',
    },
    {
      target: 'Chrome Web Store build',
      url: null,
      how: 'The store assigns the id on the first upload (Developer Dashboard → the item → its id in the address bar). Then add https://<that id>.chromiumapp.org/*. Until you do, every store install fails to sign in.',
    },
    {
      target: 'Microsoft Edge Add-ons build',
      url: null,
      how: 'Partner Center assigns its own id (a different store, so it is NOT necessarily the Chrome one). Install the listed/hidden build, open the sign-in card → "Trouble signing in?" and copy the URL it shows; add it as https://<that id>.chromiumapp.org/*.',
    },
  ];
  lines.push(
    gecko && !isPlaceholderGeckoId(gecko)
      ? {
          target: `Firefox (add-on id ${gecko})`,
          url: firefoxRedirectUrl(gecko),
          how: 'SHA-1 (hex) of the add-on id + ".extensions.allizom.org". Confirm in a real Firefox: sign-in card → "Trouble signing in?" shows the real value.',
        }
      : {
          target: 'Firefox',
          url: null,
          how: `Needs the real add-on id first (WXT_GECKO_ID, now ${gecko ? `the placeholder ${GECKO_ID_PLACEHOLDER}` : 'unset'}); the URL is https://<sha1 hex of the id>.extensions.allizom.org/ — run \`WXT_GECKO_ID=<id> bun scripts/redirect-urls.ts\` to print it.`,
        },
  );
  return lines;
}

/** The plain-text block `bun run release:check` and `bun scripts/redirect-urls.ts` print. */
export function formatRedirectUrls(lines: RedirectLine[]): string {
  const out = ['Sign-in redirect URLs that must be on the Supabase allow-list (Authentication → URL Configuration → Redirect URLs):'];
  for (const l of lines) {
    out.push(`  - ${l.target}`);
    out.push(l.url ? `      add:  ${allowListEntry(l.url)}` : '      add:  (not derivable yet)');
    out.push(`      how:  ${l.how}`);
  }
  return out.join('\n');
}
