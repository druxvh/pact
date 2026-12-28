import { Bookmark } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'links',
  label: 'Links',
  description: 'A folder of links, always open. Drop one on it to add it.',
  category: 'plan',
  icon: Bookmark,
  keywords: 'bookmarks folder sites shortcuts favourites open all',
  size: { w: 10, h: 10 },
  limits: { minW: 5, minH: 4 },
  fields: [
    { key: 'name', label: 'Name', type: 'text', placeholder: 'Work', max: 40, default: '' },
    {
      key: 'look',
      label: 'Show as',
      type: 'select',
      options: [
        { value: 'list', label: 'List' },
        { value: 'icons', label: 'Icons' },
      ],
      default: 'list',
    },
  ],
};
