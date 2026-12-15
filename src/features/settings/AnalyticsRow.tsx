import { Switch } from '@/components/ui';
import { PrivacyLink } from '@/entrypoints/privacy/PrivacyLink';
import { useSettingsStore } from '@/store/useSettingsStore';
import { SettingsRow } from './ui';

/** Settings → Your data: the switch for pact's own anonymous usage counts. One honest sentence; the policy and docs/METRICS.md say the rest. */
export function AnalyticsRow() {
  const on = useSettingsStore((s) => s.analytics);
  const set = useSettingsStore((s) => s.set);
  return (
    <SettingsRow
      label="Anonymous usage statistics"
      htmlFor="set-analytics"
      description={
        <>
          Counts which features get used — never what you write, search or open, and never your IP address — to decide what to improve.{' '}
          {on ? null : <strong className="font-medium text-foreground">It’s off: nothing is counted or sent. </strong>}
          <PrivacyLink>Details</PrivacyLink>
        </>
      }
    >
      <Switch id="set-analytics" checked={on} onCheckedChange={(v) => set('analytics', v)} aria-label="Anonymous usage statistics" />
    </SettingsRow>
  );
}
