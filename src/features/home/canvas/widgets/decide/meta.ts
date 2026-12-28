import { Dices } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { cleanOptions, DEFAULT_OPTIONS } from './options';

export const meta: WidgetMeta = {
  id: 'decide',
  label: 'Decide for me',
  description: 'Spin a wheel of your own options, roll dice or flip a coin.',
  category: 'fun',
  icon: Dices,
  keywords: 'wheel spin random picker choose dice coin flip roll lunch names draw',
  size: { w: 10, h: 12 },
  limits: { minW: 7, minH: 9 },
  fields: [{ key: 'options', type: 'custom', parse: (v) => (Array.isArray(v) ? cleanOptions(v) : undefined), default: [...DEFAULT_OPTIONS] }],
};
