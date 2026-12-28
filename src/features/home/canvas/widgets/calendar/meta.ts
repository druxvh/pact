import { CalendarDays } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'calendar',
  label: 'Calendar',
  description: 'The month at a glance, with the days your tasks are due.',
  category: 'time',
  icon: CalendarDays,
  keywords: 'month week date due tasks agenda',
  size: { w: 11, h: 11 },
  limits: { minW: 5, minH: 4 },
  title: false, // the month is its title
  fields: [
    {
      key: 'start',
      label: 'Weeks start on',
      type: 'select',
      options: [
        { value: '1', label: 'Monday' },
        { value: '0', label: 'Sunday' },
        { value: '6', label: 'Saturday' },
      ],
      default: '1',
    },
    { key: 'weeks', label: 'Week numbers', type: 'toggle', default: false },
    { key: 'tasks', label: 'Tasks due', type: 'toggle', default: true },
  ],
};
