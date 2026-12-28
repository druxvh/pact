import { Wind } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'breathe',
  label: 'Breathe',
  description: 'A minute of slow breathing, paced for you.',
  category: 'wellbeing',
  icon: Wind,
  keywords: 'breathing calm relax pause meditate',
  size: { w: 9, h: 10 },
  limits: { minW: 6, minH: 6 },
  fields: [
    {
      key: 'pattern',
      label: 'Pattern',
      type: 'select',
      options: [
        { value: 'box', label: 'Box · 4-4-4-4' },
        { value: 'calm', label: 'Calm · 4-7-8' },
        { value: 'even', label: 'Even · 5-5' },
        { value: 'long', label: 'Long out-breath · 4-6' },
      ],
      default: 'box',
    },
    {
      key: 'minutes',
      label: 'Length',
      type: 'select',
      options: [
        { value: '1', label: '1 min' },
        { value: '2', label: '2 min' },
        { value: '3', label: '3 min' },
        { value: '5', label: '5 min' },
      ],
      default: '1',
    },
  ],
};
