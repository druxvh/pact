import { ScrollText } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'onthisday',
  label: 'On this day',
  description: 'Slide through the centuries: what happened on today’s date.',
  category: 'info',
  icon: ScrollText,
  keywords: 'history wikipedia events births deaths anniversary timeline',
  size: { w: 14, h: 10 },
  limits: { minW: 8, minH: 6 },
  online: { hosts: ['api.wikimedia.org', 'upload.wikimedia.org'], sends: 'today’s date' },
  fields: [
    {
      key: 'kind',
      label: 'Show',
      type: 'select',
      options: [
        { value: 'events', label: 'Events' },
        { value: 'births', label: 'Births' },
        { value: 'deaths', label: 'Deaths' },
      ],
      default: 'events',
    },
  ],
};
