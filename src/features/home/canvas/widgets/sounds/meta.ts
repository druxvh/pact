import { AudioLines } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const meta: WidgetMeta = {
  id: 'sounds',
  label: 'Background sounds',
  description: 'Rain, waves, wind, a fire: mixed by you, made on the spot.',
  category: 'wellbeing',
  icon: AudioLines,
  keywords: 'noise rain waves ocean wind fire stream brown white crickets focus sleep ambient music',
  size: { w: 13, h: 8 },
  limits: { minW: 7, minH: 4 },
  fields: [],
};
