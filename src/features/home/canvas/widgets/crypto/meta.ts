import { Bitcoin } from 'lucide-react';
import type { WidgetMeta } from '../../types';
import { POPULAR, parseCoins } from './logic';

export const meta: WidgetMeta = {
  id: 'crypto',
  label: 'Crypto',
  description: 'Prices with a week of history behind them.',
  category: 'money',
  icon: Bitcoin,
  keywords: 'bitcoin ethereum coin price coingecko',
  size: { w: 12, h: 9 },
  limits: { minW: 7, minH: 5 },
  online: { hosts: ['api.coingecko.com'], sends: 'the coins you follow' },
  key: { provider: 'coingecko', required: false },
  fields: [
    { key: 'coins', type: 'custom', parse: parseCoins, default: POPULAR.slice(0, 3).map((c) => ({ ...c })) },
    {
      key: 'currency',
      label: 'Currency',
      type: 'select',
      options: ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD', 'CAD', 'CHF', 'BRL', 'KRW'].map((label) => ({ value: label.toLowerCase(), label })),
      default: 'usd',
    },
  ],
};
