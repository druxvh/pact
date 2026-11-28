import { useEffect } from 'react';
import { useSettingsStore } from '@/store/useSettingsStore';
import { clearAnalyticsQueue, startAnalytics } from './index';
import { startInstrumentation } from './instrument';

/**
 * Mount once in the app shell: starts counting (what the stores and the router report, see instrument.ts) and sending (every minute
 * while the page is visible, and when it hides or closes). Switching the setting off — here or in another tab — empties the queue.
 */
export function useAnalytics(): void {
  useEffect(() => {
    const stopSending = startAnalytics();
    const stopListening = startInstrumentation();
    const stopSetting = useSettingsStore.subscribe((s, prev) => {
      if (prev.analytics !== false && s.analytics === false) clearAnalyticsQueue();
    });
    return () => {
      stopSetting();
      stopListening();
      stopSending();
    };
  }, []);
}
