'use client';
import Lenis from 'lenis';
import { type RefObject, useEffect, useRef } from 'react';
import { gsap, ScrollTrigger } from './gsap';
import { motionIsOff, onPrefs } from './prefs';

/**
 * The page as a stack of tabs.
 *
 * On a normal screen every tab is pinned under the strip while its own scene plays, then the next one slides up over it (plain `position: sticky`, see
 * globals.css; nothing here moves a panel). This module only watches: it knows where every tab is, tells each one whether it is on screen (so its canvas can
 * sleep), and hands the numbers to the strip. With motion off, or on a very short window, <html> loses `data-stage` and the page is an ordinary long page.
 */
export type TabState = 'below' | 'live' | 'covered';
type Entry = { el: HTMLElement; top: number; state: TabState; cbs: Set<(s: TabState) => void> };

const entries: Entry[] = [];
const watchers = new Set<(tops: number[], vh: number) => void>();
let lenis: Lenis | null = null;
let queued = false;

export const STRIP = 52;
export const staged = (): boolean => document.documentElement.hasAttribute('data-stage');

const measure = () => {
  for (const e of entries) e.top = e.el.getBoundingClientRect().top + window.scrollY;
};
const read = () => {
  const y = window.scrollY;
  const vh = window.innerHeight;
  const tops = entries.map((e) => e.top - y);
  entries.forEach((e, i) => {
    const next = tops[i + 1];
    const top = tops[i] as number;
    const bottom = top + e.el.offsetHeight;
    const state: TabState = top >= vh ? 'below' : (staged() && next !== undefined && next <= STRIP + 0.5) || bottom < 0 ? 'covered' : 'live';
    if (state !== e.state) {
      e.state = state;
      e.el.dataset.state = state;
      for (const cb of e.cbs) cb(state);
    }
  });
  for (const w of watchers) w(tops, vh);
};
const queue = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    read();
  });
};

export function registerTab(el: HTMLElement): () => void {
  const e: Entry = { el, top: 0, state: 'below', cbs: new Set() };
  entries.push(e);
  entries.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return () => void entries.splice(entries.indexOf(e), 1);
}
export function watchTabs(cb: (tops: number[], vh: number) => void): () => void {
  watchers.add(cb);
  return () => void watchers.delete(cb);
}
const entryOf = (el: Element | null) => entries.find((e) => e.el === el?.closest('.tab'));

/** Calls `cb(true)` when the tab around `ref` comes on screen and `cb(false)` when it is covered or below. */
export function useTabLive(ref: RefObject<Element | null>, cb: (live: boolean) => void): void {
  const latest = useRef(cb);
  latest.current = cb;
  useEffect(() => {
    let off = () => {};
    // the tab registers itself in its own effect, which runs after its children's
    const id = requestAnimationFrame(() => {
      const e = entryOf(ref.current);
      if (!e) return;
      const f = (s: TabState) => latest.current(s === 'live');
      e.cbs.add(f);
      f(e.state);
      off = () => e.cbs.delete(f);
    });
    return () => {
      cancelAnimationFrame(id);
      off();
    };
  }, [ref]);
}

const scrollTo = (y: number, quick = false) => {
  if (lenis) lenis.scrollTo(y, quick ? { immediate: true } : { duration: 1.4, easing: (t) => 1 - (1 - t) ** 4 });
  else window.scrollTo({ top: y, behavior: quick || motionIsOff() ? 'auto' : 'smooth' });
};

/** Follows an in-page link: to the start of a tab's scene, or to a block of the last tab. False if there is no such place. */
export function goTo(id: string): boolean {
  const el = document.getElementById(id);
  if (!el?.closest('.tab') || !(el.matches('.tab') || el.closest('[data-last]'))) return false;
  scrollTo(id === 'top' ? 0 : el.getBoundingClientRect().top + window.scrollY - STRIP + 1);
  // as a real jump would: whoever presses Tab next carries on from there
  el.tabIndex = -1;
  el.focus({ preventScroll: true });
  return true;
}

/**
 * Keyboard: whatever has the focus must be on screen, and in a pinned scene only the scrollbar can bring it there. `data-span="0.9 1"` around a control says at
 * which point of its tab's scene it is at rest; without one, any point will do.
 */
function showFocused(e: FocusEvent): void {
  const el = e.target as HTMLElement;
  const entry = entryOf(el);
  if (!staged() || !entry || el === entry.el || entry.el.hasAttribute('data-last') || !el.matches(':focus-visible')) return;
  const [from = 0, to = 1] = (el.closest<HTMLElement>('[data-span]')?.dataset.span ?? '0 1').split(' ').map(Number);
  // after the browser's own attempt, which can't know about scenes
  requestAnimationFrame(() => {
    const length = Number(getComputedStyle(entry.el).getPropertyValue('--len')) * window.innerHeight;
    const start = entry.top - STRIP;
    const at = (window.scrollY - start) / length;
    if (at < from - 0.02 || at > to + 0.02) scrollTo(start + Math.max(from, at > to ? to : from) * length + 2, true);
  });
}

/** Starts all of it; returns the clean-up. Called once, by <Shell>. */
export function startStage(): () => void {
  let tick: ((t: number) => void) | null = null;

  const setLenis = (on: boolean) => {
    if (on && !lenis) {
      lenis = new Lenis({ lerp: 0.115, wheelMultiplier: 1, autoRaf: false });
      lenis.on('scroll', ScrollTrigger.update);
      tick = (t) => lenis?.raf(t * 1000);
      gsap.ticker.add(tick, false, true);
      gsap.ticker.lagSmoothing(0);
    } else if (!on && lenis) {
      if (tick) gsap.ticker.remove(tick);
      lenis.destroy();
      lenis = null;
      gsap.ticker.lagSmoothing(500, 33);
    }
  };
  const apply = () => {
    setLenis(!motionIsOff() && window.matchMedia('(pointer: fine)').matches);
    ScrollTrigger.refresh();
    measure();
    queue();
  };
  apply();

  const ro = new ResizeObserver(() => {
    measure();
    queue();
  });
  ro.observe(document.body);
  const onRefresh = () => {
    measure();
    queue();
  };
  // Lenis moves the page inside its own frame: read right after it, so the ears never trail the panels
  const onScroll = () => read();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onRefresh);
  document.addEventListener('focusin', showFocused);
  ScrollTrigger.addEventListener('refresh', onRefresh);
  const offPrefs = onPrefs(apply);
  return () => {
    ro.disconnect();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onRefresh);
    document.removeEventListener('focusin', showFocused);
    ScrollTrigger.removeEventListener('refresh', onRefresh);
    offPrefs();
    setLenis(false);
  };
}
