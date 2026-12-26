/**
 * The one door between this site and the extension's code. What comes through it is the real thing, imported from ../src: the animated wallpapers
 * (features/stylewall) and the search-bar effects (features/home/effects). The answer engine is imported where it is used (components/ask).
 */
import { PLATES } from '@/features/stylewall/plates';
import { loadScene } from '@/features/stylewall/registry';
import type { Scene, SceneFactory, SceneOptions } from '@/features/stylewall/types';

export type SceneId = 'dusk' | 'petal' | 'ultramarine' | 'daygrid';
export type { Scene, SceneFactory, SceneOptions };

// Vite gives an imported PNG as its address, Next as an object: put the addresses in, once
for (const p of Object.values(PLATES)) {
  const src = p.src as unknown as string | { src: string };
  if (typeof src !== 'string') p.src = src.src;
}

export const scene = (id: SceneId): Promise<SceneFactory | null> => loadScene(id);
