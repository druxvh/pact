import { createContext } from 'react';
import type { useHomeLinks } from '@/features/home/ShortcutGrid';

/** The shortcuts and most visited sites, asked for once by the page and shared by the search box and the tiles. */
export const HomeLinksContext = createContext<ReturnType<typeof useHomeLinks> | null>(null);
