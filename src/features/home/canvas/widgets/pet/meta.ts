import { Cat } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'pet',
  label: 'Pocket pet',
  description: 'A small pixel friend who is happy when you get things done.',
  category: 'fun',
  icon: Cat,
  keywords: 'cat dog blob pixel animal friend treat focus companion tamagotchi',
  size: { w: 9, h: 8 },
  limits: { minW: 5, minH: 5 },
  title: false,
  fields: [
    {
      key: 'kind',
      label: 'Friend',
      type: 'select',
      options: [
        { value: 'cat', label: 'Cat' },
        { value: 'dog', label: 'Dog' },
        { value: 'blob', label: 'Blob' },
      ],
      default: 'cat',
    },
    { key: 'name', label: 'Name', type: 'text', placeholder: 'Mochi', max: 16, default: '' },
    { key: 'talks', label: 'Talks', hint: 'A few words now and then.', type: 'toggle', default: true },
  ],
};
