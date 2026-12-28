import { CircleCheckBig } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'todoist',
  label: 'Todoist',
  description: 'What’s due, a circle to tick it off and a line to add more.',
  category: 'plan',
  icon: CircleCheckBig,
  keywords: 'tasks todo due list reminders',
  size: { w: 12, h: 12 },
  limits: { minW: 7, minH: 6 },
  online: { hosts: ['api.todoist.com'], sends: 'your key, and the tasks you tick or add here' },
  key: { provider: 'todoist', required: true },
  fields: [
    {
      key: 'show',
      label: 'Show',
      type: 'select',
      options: [
        { value: 'today', label: 'Today and overdue' },
        { value: 'all', label: 'Everything' },
      ],
      default: 'today',
    },
  ],
};
