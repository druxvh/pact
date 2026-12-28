import { Waves } from 'lucide-react';
import type { WidgetMeta } from '../../types';

export const SCENES = ['field', 'life', 'orbits'] as const;
export type Scene = (typeof SCENES)[number];
export const SCENE_LABEL: Record<Scene, string> = { field: 'Flow field', life: 'Game of Life', orbits: 'Orbits' };

export const meta: WidgetMeta = {
  id: 'flow',
  label: 'Flow',
  description: 'Generative art in your colours that drifts all day and notices your pointer.',
  category: 'fun',
  icon: Waves,
  keywords: 'art ambient generative conway life orbits planets particles calm',
  size: { w: 14, h: 9 },
  limits: { minW: 4, minH: 3 },
  title: false,
  fields: [
    { key: 'scene', label: 'Scene', type: 'select', options: SCENES.map((value) => ({ value, label: SCENE_LABEL[value] })), default: 'field' },
    {
      key: 'pace',
      label: 'Pace',
      type: 'select',
      options: [
        { value: 'slow', label: 'Slow' },
        { value: 'calm', label: 'Calm' },
        { value: 'lively', label: 'Lively' },
      ],
      default: 'calm',
    },
  ],
};
