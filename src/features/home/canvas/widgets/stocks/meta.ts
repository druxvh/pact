import { ChartCandlestick } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { POPULAR, parseShares } from './logic';

export const meta: WidgetMeta = {
  id: 'stocks',
  label: 'Stocks',
  description: 'A watchlist of US shares and how the day is going.',
  category: 'money',
  icon: ChartCandlestick,
  keywords: 'shares market price ticker finnhub',
  size: { w: 12, h: 9 },
  limits: { minW: 7, minH: 5 },
  online: { hosts: ['finnhub.io'], sends: 'the symbols you follow and your key' },
  key: { provider: 'finnhub', required: true },
  fields: [{ key: 'symbols', type: 'custom', parse: parseShares, default: POPULAR.slice(0, 4).map((s) => ({ ...s })) }],
};
