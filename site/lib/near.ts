'use client';

/**
 * Work that has to be done before a tab is seen, but not while the first one is loading: baking a wallpaper, compiling a shader, fetching a clip. `prepare`
 * runs `init` once: when the element comes within a screen and a half, or earlier, one job at a time, when the page has been quiet for a while.
 */
type Job = { init: () => void; done: boolean };
const queue: Job[] = [];
let ticking = false;
let lastScroll = 0;
if (typeof window !== 'undefined')
  window.addEventListener(
    'scroll',
    () => {
      lastScroll = performance.now();
    },
    { passive: true },
  );

const run = (j: Job) => {
  if (j.done) return;
  j.done = true;
  queue.splice(queue.indexOf(j), 1);
  j.init();
};
const idle = (cb: () => void) => {
  const w = window as Window & { requestIdleCallback?: (cb: (d: { timeRemaining: () => number }) => void) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(() => cb());
  else setTimeout(cb, 300);
};
const next = () => {
  if (!queue.length) {
    ticking = false;
    return;
  }
  // never in the middle of a scroll: a bake can take a tenth of a second
  if (performance.now() - lastScroll < 400) {
    setTimeout(next, 250);
    return;
  }
  idle(() => {
    const j = queue[0];
    if (j) run(j);
    setTimeout(next, 220);
  });
};
const start = () => {
  if (ticking) return;
  ticking = true;
  const go = () => setTimeout(next, 3200);
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
};

export function prepare(el: Element, init: () => void): () => void {
  const j: Job = { init, done: false };
  queue.push(j);
  start();
  const io = new IntersectionObserver(
    (es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        run(j);
      }
    },
    { rootMargin: '150% 0px' },
  );
  io.observe(el);
  return () => {
    io.disconnect();
    if (!j.done) {
      j.done = true;
      queue.splice(queue.indexOf(j), 1);
    }
  };
}
