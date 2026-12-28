import { GlassWater } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'water',
  label: 'Water',
  description: 'A glass that fills as you drink, and starts empty every morning.',
  category: 'wellbeing',
  icon: GlassWater,
  keywords: 'drink hydration glasses',
  size: { w: 8, h: 9 },
  limits: { minW: 5, minH: 5 },
  fields: [{ key: 'goal', label: 'Goal', type: 'number', min: 1, max: 20, unit: 'glasses', default: 8 }],
};
