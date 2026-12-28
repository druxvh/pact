import { Rocket } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'launches',
  label: 'Rocket launches',
  description: 'The next launch, counting down.',
  category: 'info',
  icon: Rocket,
  keywords: 'space rocket spacex nasa esa countdown lift-off webcast',
  size: { w: 14, h: 8 },
  limits: { minW: 7, minH: 5 },
  online: { hosts: ['ll.thespacedevs.com'], sends: 'nothing about you' },
  fields: [],
};
