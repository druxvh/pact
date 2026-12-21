/**
 * `bun scripts/redirect-urls.ts` — prints the sign-in redirect URL of each build target (the ones to add to Supabase → Authentication →
 * URL Configuration → Redirect URLs). `WXT_GECKO_ID=<id>` adds the Firefox one; `WXT_EXTENSION_KEY=<key>` overrides the pinned key.
 * The derivation and its limits are documented in scripts/release/redirectUrls.ts.
 */
import { formatRedirectUrls, redirectUrlLines } from './release/redirectUrls';

console.log(formatRedirectUrls(redirectUrlLines({ key: process.env.WXT_EXTENSION_KEY?.trim() || undefined, geckoId: process.env.WXT_GECKO_ID })));
