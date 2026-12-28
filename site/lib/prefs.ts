'use client';
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

/**
 * Light or dark, and motion on or off. Both live as attributes on <html> (set before the first paint by the script in app/layout.tsx), so CSS, canvases and
 * React all read the same thing. Motion follows the system until someone uses the switch in the footer.
 */
export type Theme = 'light' | 'dark';

const subs = new Set<() => void>();
const tell = () => {
  for (const s of [...subs]) s();
};
const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private window: it lasts until the page closes */
  }
};

/** The pinned, stacked version of the page needs motion and a window tall enough for a scene (phones on their side get the plain page). */
const SHORT = '(max-height: 559px)';
const syncStage = () => document.documentElement.toggleAttribute('data-stage', document.documentElement.dataset.motion !== 'off' && !matchMedia(SHORT).matches);
if (typeof window !== 'undefined')
  matchMedia(SHORT).addEventListener('change', () => {
    syncStage();
    tell();
  });

export const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export const motionIsOff = (): boolean => document.documentElement.dataset.motion === 'off';

/** Calls back on every theme or motion change (canvases use this; components use the hooks). */
export function onPrefs(cb: () => void): () => void {
  subs.add(cb);
  return () => void subs.delete(cb);
}

/** Switch the theme; with motion on, the new one opens as a circle from (x, y). */
export function setTheme(theme: Theme, x = innerWidth, y = 0): void {
  const html = document.documentElement;
  const apply = () => {
    html.dataset.theme = theme;
    save('pact-site-theme', theme);
    flushSync(tell);
  };
  if (!document.startViewTransition || motionIsOff()) {
    apply();
    return;
  }
  html.style.setProperty('--vx', `${x}px`);
  html.style.setProperty('--vy', `${y}px`);
  html.classList.add('theming');
  const vt = document.startViewTransition(apply);
  vt.ready.catch(() => {}); // (a second press skips the first circle: not an error)
  void vt.finished.finally(() => html.classList.remove('theming'));
}

export function setMotion(on: boolean): void {
  document.documentElement.dataset.motion = on ? 'on' : 'off';
  save('pact-site-motion', on ? 'on' : 'off');
  syncStage();
  tell();
}

export const useTheme = (): Theme => useSyncExternalStore(onPrefs, currentTheme, () => 'dark');
export const useMotionOff = (): boolean => useSyncExternalStore(onPrefs, motionIsOff, () => false);
