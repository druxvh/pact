import { Timer } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'stopwatch',
  label: 'Stopwatch & timer',
  description: 'Laps for a run, or a quick countdown for the kettle.',
  category: 'time',
  icon: Timer,
  keywords: 'countdown laps alarm minutes',
  size: { w: 11, h: 9 },
  limits: { minW: 6, minH: 5 },
  title: false, // the two tabs name it
  fields: [],
};
