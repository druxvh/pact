import { Image } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'photo',
  label: 'Photos',
  description: 'Your own pictures, one after another. They stay on this device.',
  category: 'fun',
  icon: Image,
  keywords: 'picture frame album slideshow image',
  size: { w: 12, h: 10 },
  limits: { minW: 5, minH: 4 },
  title: false,
  frame: 'bare',
  fields: [
    {
      key: 'every',
      label: 'Change',
      type: 'select',
      options: [
        { value: 'tab', label: 'Every new tab' },
        { value: '60', label: 'Every minute' },
        { value: 'day', label: 'Every day' },
      ],
      default: 'tab',
    },
    { key: 'fit', label: 'Fill the frame', hint: 'Off shows the whole picture', type: 'toggle', default: true },
  ],
};
