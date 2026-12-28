import { Calculator } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'calculator',
  label: 'Calculator',
  description: 'Keys, percentages and a running tape.',
  category: 'money',
  icon: Calculator,
  size: { w: 9, h: 12 },
  limits: { minW: 7, minH: 10 },
  fields: [],
};
