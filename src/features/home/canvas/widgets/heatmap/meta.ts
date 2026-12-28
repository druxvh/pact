import { Grid3x3 } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'heatmap',
  label: 'Activity map',
  description: 'Your focus time and finished tasks, day by day.',
  category: 'plan',
  icon: Grid3x3,
  size: { w: 18, h: 8 },
  limits: { minW: 9, minH: 6 },
  fields: [
    {
      key: 'what',
      label: 'Count',
      type: 'select',
      options: [
        { value: 'both', label: 'Focus and tasks' },
        { value: 'focus', label: 'Focus time' },
        { value: 'tasks', label: 'Finished tasks' },
      ],
      default: 'both',
    },
  ],
};
