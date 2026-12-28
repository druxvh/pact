import { StickyNote } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { colorOf } from './logic';

export const meta: WidgetMeta = {
  id: 'sticky',
  label: 'Sticky note',
  description: 'A scrap of paper for whatever is on your mind. Click and write.',
  category: 'plan',
  icon: StickyNote,
  keywords: 'note post-it paper memo reminder write',
  size: { w: 8, h: 7 },
  limits: { minW: 4, minH: 3 },
  title: false,
  fields: [
    { key: 'color', type: 'custom', parse: (v) => colorOf(v) ?? undefined, default: 'yellow' },
    { key: 'name', label: 'Name', hint: 'Shown when the title is on', type: 'text', placeholder: 'Ideas', max: 40, default: '' },
  ],
};
