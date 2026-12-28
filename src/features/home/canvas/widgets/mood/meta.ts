import { Smile } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'mood',
  label: 'Mood',
  description: 'One tap a day; your year in colours.',
  category: 'wellbeing',
  icon: Smile,
  keywords: 'feeling diary journal year in pixels',
  size: { w: 14, h: 10 },
  limits: { minW: 8, minH: 5 },
  fields: [],
};
