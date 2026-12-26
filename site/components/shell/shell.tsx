'use client';
import { useEffect } from 'react';
import { goTo, startStage } from '~/lib/stage';
import { Strip } from './strip';

/** Every `#…` link on the page goes through here, so it lands at the start of a scene instead of half a screen past it. */
function follow(e: MouseEvent): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const id = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]')?.hash.slice(1);
  if (!id || !goTo(id)) return;
  e.preventDefault();
  history.replaceState(null, '', id === 'top' ? location.pathname + location.search : `#${id}`);
  if (id !== 'get') return;
  // "Add to Chrome" before there is a listing: point at the line that says so
  const stores = document.querySelector<HTMLElement>('.stores');
  stores?.classList.remove('nudge');
  void stores?.offsetWidth;
  stores?.classList.add('nudge');
}

export function Shell() {
  useEffect(() => {
    const stop = startStage();
    document.addEventListener('click', follow);
    return () => {
      stop();
      document.removeEventListener('click', follow);
    };
  }, []);
  return <Strip />;
}
