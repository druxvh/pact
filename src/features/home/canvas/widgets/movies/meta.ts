import { Clapperboard } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'movies',
  label: 'Trending films',
  description: 'A wall of posters: the films or series people are talking about.',
  category: 'fun',
  icon: Clapperboard,
  keywords: 'movies cinema series tv shows posters tmdb watch',
  size: { w: 16, h: 11 },
  limits: { minW: 7, minH: 6 },
  online: { hosts: ['api.themoviedb.org', 'image.tmdb.org'], sends: 'your key, film or series, day or week' },
  key: { provider: 'tmdb', required: true },
  fields: [
    {
      key: 'kind',
      label: 'Show',
      type: 'select',
      options: [
        { value: 'movie', label: 'Films' },
        { value: 'tv', label: 'Series' },
      ],
      default: 'movie',
    },
    {
      key: 'span',
      label: 'Trending',
      type: 'select',
      options: [
        { value: 'day', label: 'Today' },
        { value: 'week', label: 'This week' },
      ],
      default: 'week',
    },
  ],
};
