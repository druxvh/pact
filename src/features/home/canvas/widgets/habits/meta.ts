import { Repeat } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'habits',
  label: 'Habits',
  description: 'Tick off what you want to do every day and keep the chain going.',
  category: 'wellbeing',
  icon: Repeat,
  keywords: 'routine streak tracker daily chain',
  size: { w: 15, h: 10 },
  limits: { minW: 9, minH: 5 },
  fields: [],
};
