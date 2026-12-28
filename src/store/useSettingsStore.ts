import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { syncAcrossTabs } from '@/lib/persist';
import { safeJSONStorage } from '@/lib/storageFull';

export type ClockFormat = 'auto' | '12h' | '24h';
/** How animations behave: follow the OS preference, always on, or minimised. */
export type MotionPreference = 'system' | 'full' | 'reduced';
/** Home's Activity section (notes and music of the people in your communities): follow the layout, or always show / hide it. */
export type ActivityFeedPref = 'auto' | 'on' | 'off';

export type SettingsState = {
  clock: ClockFormat;
  showGreeting: boolean;
  /** Show Chrome's most-visited sites on Home (needs the topSites permission). */
  showTopSites: boolean;
  sounds: boolean;
  motion: MotionPreference;
  /** Show Activity on Home. "auto": yes, except in the Minimal, Zen and Focus layouts (see features/activity/feedPref). */
  activityFeed: ActivityFeedPref;
  /**
   * Slide the rail away until the pointer rests at the window's left edge (see app/autoHide). Only on a window wide enough for the rail
   * and a pointer that can hover: narrow windows (bottom tab bar) and touch screens keep it, since there is no edge to point at.
   */
  autoHideSidebar: boolean;
  /** Same for the top bar, at the top edge. */
  autoHideTopBar: boolean;
  /**
   * pact counts anonymous usage (which features are used, never what you write — see lib/analytics and docs/METRICS.md). On by default;
   * switching it off empties anything waiting to be sent and sends nothing from then on.
   */
  analytics: boolean;
  set: <K extends keyof Omit<SettingsState, 'set'>>(key: K, value: SettingsState[K]) => void;
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      clock: 'auto',
      showGreeting: true,
      showTopSites: true,
      sounds: true,
      motion: 'system',
      activityFeed: 'auto',
      autoHideSidebar: false,
      autoHideTopBar: false,
      analytics: true,
      set: (key, value) => set({ [key]: value } as Partial<SettingsState>),
    }),
    {
      name: 'pact-settings',
      storage: safeJSONStorage(),
      version: 1,
      // An install from before these two existed has no value for them (the defaults above stay); anything that is not exactly `true`
      // (a hand-edited file, a string) means "off", so a bad value can never hide the navigation.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        // (`analytics` is on unless it is exactly `false`: a missing value — an install from before it existed — keeps the default)
        return {
          ...current,
          ...p,
          autoHideSidebar: p.autoHideSidebar === true,
          autoHideTopBar: p.autoHideTopBar === true,
          analytics: typeof p.analytics === 'boolean' ? p.analytics : true,
        };
      },
    },
  ),
);

syncAcrossTabs('pact-settings', useSettingsStore);
