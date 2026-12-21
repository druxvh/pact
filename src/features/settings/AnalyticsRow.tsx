import { useEffect, useState } from 'react';
import { Switch } from '@/components/ui';
import { PrivacyLink } from '@/entrypoints/privacy/PrivacyLink';
import { CONSENT, watchDataConsent } from '@/lib/dataConsent';
import { useSettingsStore } from '@/store/useSettingsStore';
import { SettingsRow } from './ui';

/** Is Firefox's own "technical and interaction data" consent granted right now? (Always true anywhere else.) */
function useUsageConsent(): boolean {
  const [granted, setGranted] = useState(true);
  useEffect(() => watchDataConsent(CONSENT.usage, setGranted), []);
  return granted;
}

/**
 * Settings → Your data: the switch for pact's own anonymous usage counts. It states what the counts hold and what they don't — the same
 * facts as PRIVACY.md §3a — because the switch is on by default. A guest can't open Settings, so they get the first-run notice
 * (lib/analytics/notice.ts), the sign-in card and ⌘K → "statistics" instead.
 */
export function AnalyticsRow() {
  const on = useSettingsStore((s) => s.analytics);
  const set = useSettingsStore((s) => s.set);
  const consent = useUsageConsent();
  return (
    <SettingsRow
      label="Anonymous usage statistics"
      htmlFor="set-analytics"
      description={
        <>
          On by default. Counts which features get used — never what you write, search or open. Each count carries a random install ID (not linked to your
          name), the pact version, browser type, language and time zone; while you’re signed in, your account ID too, so one person on three computers counts
          once. pact doesn’t store IP addresses, but the hosting provider’s own server logs see them, as for any web request.{' '}
          {on ? null : <strong className="font-medium text-foreground">It’s off: nothing is counted or sent. </strong>}
          {on && !consent ? (
            <strong className="font-medium text-foreground">
              Firefox is currently blocking it (about:addons → pact → Permissions), so nothing is counted.{' '}
            </strong>
          ) : null}
          <PrivacyLink>Details</PrivacyLink>
        </>
      }
    >
      <Switch id="set-analytics" checked={on} onCheckedChange={(v) => set('analytics', v)} aria-label="Anonymous usage statistics" />
    </SettingsRow>
  );
}
