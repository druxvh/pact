import { Newspaper } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'hackernews',
  label: 'Hacker News',
  description: 'The front page, with what you’ve read dimmed.',
  category: 'info',
  icon: Newspaper,
  keywords: 'news tech programming startup ycombinator hn stories',
  size: { w: 16, h: 11 },
  limits: { minW: 9, minH: 7 },
  online: { hosts: ['hacker-news.firebaseio.com'], sends: 'which list you picked' },
  fields: [
    {
      key: 'list',
      label: 'List',
      type: 'select',
      options: [
        { value: 'top', label: 'Top' },
        { value: 'new', label: 'New' },
        { value: 'best', label: 'Best' },
        { value: 'ask', label: 'Ask' },
        { value: 'show', label: 'Show' },
      ],
      default: 'top',
    },
  ],
};
