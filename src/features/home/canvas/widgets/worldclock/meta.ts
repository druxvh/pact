import { Globe } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { cleanCities } from './cities';

export const meta: WidgetMeta = {
  id: 'worldclock',
  label: 'World clocks',
  description: 'The time where your people are. Drag along the day to plan a call.',
  category: 'time',
  icon: Globe,
  keywords: 'time zone city meeting planner timezone',
  size: { w: 14, h: 9 },
  limits: { minW: 6, minH: 5 },
  fields: [
    {
      key: 'cities',
      type: 'custom',
      parse: cleanCities,
      default: [
        { zone: 'Europe/London', label: 'London' },
        { zone: 'America/New_York', label: 'New York' },
        { zone: 'Asia/Tokyo', label: 'Tokyo' },
      ],
    },
    { key: 'from', label: 'Working hours from', type: 'number', min: 0, max: 23, unit: 'h', default: 9 },
    { key: 'to', label: 'Working hours to', type: 'number', min: 1, max: 24, unit: 'h', default: 17 },
  ],
};
