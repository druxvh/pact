import { useEffect } from 'react';
import { toast } from 'sonner';
import { useSettingsStore } from '@/store/useSettingsStore';
import { clearAnalyticsQueue, countingAvailable, startAnalytics } from './index';
import { startInstrumentation } from './instrument';
import { NOTICE_COPY, type NoticeDeps, startUsageNotice } from './notice';
import { useUsageNoticeStore } from './noticeState';

/** The real notice: a corner toast that stays until it is dismissed, with a one-click opt-out. */
const realNoticeDeps = (): NoticeDeps => ({
  applicable: countingAvailable,
  seen: () => useUsageNoticeStore.getState().seenAt > 0,
  markSeen: () => useUsageNoticeStore.getState().markSeen(),
  setCountingOff: () => useSettingsStore.getState().set('analytics', false),
  show: ({ turnOff, dismiss }) => {
    toast(NOTICE_COPY.title, {
      description: NOTICE_COPY.body,
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: NOTICE_COPY.turnOff,
        onClick: () => {
          turnOff();
          toast.success('Usage statistics are off', { description: 'Nothing is counted or sent from now on.' });
        },
      },
      cancel: { label: NOTICE_COPY.ok, onClick: dismiss },
    });
  },
  visible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  onVisible: (cb) => {
    const on = () => {
      if (document.visibilityState === 'visible') cb();
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  },
});

/**
 * Mount once in the app shell: starts counting (what the stores and the router report, see instrument.ts) and sending (every minute
 * while the page is visible, and when it hides or closes), and shows the first-run notice (notice.ts) — counting only begins once it has
 * been shown. Switching the setting off — here or in another tab — empties the queue.
 */
export function useAnalytics(): void {
  useEffect(() => {
    const stopSending = startAnalytics();
    const stopListening = startInstrumentation();
    const stopNotice = startUsageNotice(realNoticeDeps());
    const stopSetting = useSettingsStore.subscribe((s, prev) => {
      if (prev.analytics !== false && s.analytics === false) clearAnalyticsQueue();
    });
    return () => {
      stopSetting();
      stopNotice();
      stopListening();
      stopSending();
    };
  }, []);
}
