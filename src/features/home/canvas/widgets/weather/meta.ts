import { CloudSun } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { parsePlace } from './place';

export const meta: WidgetMeta = {
  id: 'weather',
  label: 'Weather',
  description: 'Now, the next hours and the week, under a sky that matches.',
  category: 'info',
  icon: CloudSun,
  keywords: 'temperature forecast rain snow wind air quality sun clouds',
  size: { w: 14, h: 12 },
  limits: { minW: 6, minH: 5 },
  online: {
    hosts: ['api.open-meteo.com', 'geocoding-api.open-meteo.com', 'air-quality-api.open-meteo.com', 'api.openweathermap.org'],
    sends: 'the place you pick and what you type to find it',
  },
  key: { provider: 'openweather', required: false },
  fields: [
    { key: 'place', type: 'custom', parse: parsePlace, default: null },
    {
      key: 'unit',
      label: 'Units',
      type: 'select',
      options: [
        { value: 'c', label: '°C, km/h' },
        { value: 'f', label: '°F, mph' },
      ],
      default: 'c',
    },
  ],
};
