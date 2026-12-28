import { Hourglass } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'progress',
  label: 'Year progress',
  description: 'How much of the year, month, week or day is gone, dot by dot.',
  category: 'time',
  icon: Hourglass,
  keywords: 'year month week day left percent dots',
  size: { w: 14, h: 9 },
  limits: { minW: 5, minH: 4 },
  title: false, // it says which year itself
  fields: [
    {
      key: 'span',
      label: 'Show',
      type: 'select',
      options: [
        { value: 'year', label: 'Year' },
        { value: 'month', label: 'Month' },
        { value: 'week', label: 'Week' },
        { value: 'day', label: 'Day' },
      ],
      default: 'year',
    },
    { key: 'monday', label: 'Weeks start on Monday', type: 'toggle', default: true },
  ],
};
