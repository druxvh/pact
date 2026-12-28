import { ArrowLeftRight } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { parseCode, parseTargets } from './logic';

export const meta: WidgetMeta = {
  id: 'currency',
  label: 'Currency',
  description: 'Today’s rates from the European Central Bank. Tap one to convert from it.',
  category: 'money',
  icon: ArrowLeftRight,
  keywords: 'exchange rate convert money euro dollar',
  size: { w: 11, h: 9 },
  limits: { minW: 7, minH: 6 },
  online: { hosts: ['api.frankfurter.dev'], sends: 'the currencies you convert between' },
  fields: [
    { key: 'from', type: 'custom', parse: parseCode, default: 'USD' },
    { key: 'to', type: 'custom', parse: parseTargets, default: ['EUR', 'GBP', 'INR'] },
  ],
};
