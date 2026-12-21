import { BarChart } from 'lucide-react';
import { scoreFields } from '@/lib/omnibox/engine';
import type { Provider } from '@/lib/omnibox/types';
import { notify } from '@/lib/toast';
import { useSettingsStore } from '@/store/useSettingsStore';

/**
 * "Turn off anonymous usage statistics" in the search box. A guest can't open Settings (it needs an account), so this is how they find the
 * switch without signing in: type "statistics", "analytics", "telemetry" or "tracking". It only appears when something like that is typed.
 */
export function usageStatsProvider(): Provider {
  return (q) => {
    if (!q.trim()) return [];
    const on = useSettingsStore.getState().analytics !== false;
    const title = on ? 'Turn off anonymous usage statistics' : 'Turn on anonymous usage statistics';
    const { score, matches } = scoreFields(q, title, [
      'analytics telemetry tracking privacy counting opt out opt-out stop collecting data usage statistics anonymous',
    ]);
    if (score <= 0) return [];
    return [
      {
        id: 'action:usage-stats',
        group: 'actions',
        title,
        subtitle: on
          ? 'pact counts which features are used — never what you write or search'
          : 'Anonymous counts of which features are used (no content; no IP address is stored)',
        icon: BarChart,
        score,
        matches,
        primary: {
          id: 'run',
          label: title,
          icon: BarChart,
          record: false,
          run: () => {
            useSettingsStore.getState().set('analytics', !on);
            notify.success(
              on ? 'Usage statistics are off' : 'Usage statistics are on',
              on ? 'Nothing is counted or sent from now on.' : 'Only anonymous counts — never content or your IP address.',
            );
          },
        },
        frecencyKey: null,
      },
    ];
  };
}
