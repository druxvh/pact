import { MoonStar } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { parsePlace } from '../weather/place';

export const meta: WidgetMeta = {
  id: 'sky',
  label: 'Sun & moon',
  description: 'Tonight’s moon, and where the sun is right now.',
  category: 'time',
  icon: MoonStar,
  keywords: 'sunrise sunset moon phase full new daylight day length astronomy',
  size: { w: 12, h: 11 },
  limits: { minW: 6, minH: 5 },
  // the sky itself is worked out here; only looking up a town asks anybody
  online: { hosts: ['geocoding-api.open-meteo.com'], sends: 'the town you type, only while you search for one. The rest is worked out here' },
  fields: [{ key: 'place', type: 'custom', parse: parsePlace, default: null }],
};
