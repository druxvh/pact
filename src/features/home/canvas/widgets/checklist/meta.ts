import { ListChecks } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'checklist',
  label: 'Checklist',
  description: 'A quick list that lives right here. Paste a few lines and each becomes an item.',
  category: 'plan',
  icon: ListChecks,
  keywords: 'todo tasks groceries packing list tick',
  size: { w: 10, h: 10 },
  limits: { minW: 7, minH: 5 },
  fields: [{ key: 'name', label: 'Name', type: 'text', placeholder: 'Groceries', max: 40, default: '' }],
};
