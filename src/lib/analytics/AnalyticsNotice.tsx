import { cn } from '@/lib/cn';
import { useSettingsStore } from '@/store/useSettingsStore';

/**
 * The one-line notice that pact counts anonymous usage — shown in the welcome form and the sign-in card (the places a person is told
 * what pact does with their data), worded exactly like the policy. `canToggle`: where Settings can't be reached (a guest can't open it),
 * the switch is right here instead of a pointer to it.
 */
export function AnalyticsNotice({ canToggle = false, className }: { canToggle?: boolean; className?: string }) {
  const on = useSettingsStore((s) => s.analytics !== false);
  const set = useSettingsStore((s) => s.set);
  return (
    <p data-analytics-notice className={cn('text-xs leading-relaxed text-subtle-foreground', className)}>
      {on ? 'pact counts anonymous usage (no content; no IP address is stored).' : 'Anonymous usage counting is off.'}{' '}
      {canToggle ? (
        <button type="button" onClick={() => set('analytics', !on)} className="rounded-sm underline underline-offset-4 hover:text-foreground">
          {on ? 'Turn off' : 'Turn on'}
        </button>
      ) : (
        <>{on ? 'Turn off' : 'Turn on'} in Settings → Your data.</>
      )}
    </p>
  );
}
