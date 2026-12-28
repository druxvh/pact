import { createContext, useContext } from 'react';
import { type ClockStyle, useHomeLayoutStore } from '@/features/home/layout';
import { useSettingsStore } from '@/store/useSettingsStore';

/** What a Home clock shows. On the simple Home that is Settings → Home; a clock on the custom Home carries its own. */
export type ClockLook = {
  clockStyle: ClockStyle;
  showSeconds: boolean;
  showDate: boolean;
  showGreeting: boolean;
  align: 'start' | 'center' | 'end';
};

/** Set by the custom Home round each of its clocks. A clock inside it draws at its natural size: the item's box does the sizing (canvas/FitBox). */
export const ClockLookContext = createContext<ClockLook | null>(null);

export function useClockLook(): ClockLook {
  const own = useContext(ClockLookContext);
  const clockStyle = useHomeLayoutStore((s) => s.layout.clockStyle);
  const showSeconds = useHomeLayoutStore((s) => s.layout.showSeconds);
  const showDate = useHomeLayoutStore((s) => s.layout.showDate);
  const showGreeting = useSettingsStore((s) => s.showGreeting);
  return own ?? { clockStyle, showSeconds, showDate, showGreeting, align: 'center' };
}
