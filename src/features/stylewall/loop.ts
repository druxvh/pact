/**
 * One requestAnimationFrame loop shared by every running wallpaper (and anything else that wants a capped tick). It stops by itself when
 * nothing is subscribed or the tab is hidden, and wakes on `visibilitychange`. Each subscriber gets the frame's timestamp and applies its own fps cap.
 */
type Tick = (now: number) => void;

const subs = new Set<Tick>();
let raf = 0;

function loop(now: number) {
  raf = 0;
  if (document.hidden || subs.size === 0) return;
  for (const s of [...subs]) {
    try {
      s(now);
    } catch (err) {
      // one subscriber's bug must not stop every other animation: drop the failing one, keep the loop going
      subs.delete(s);
      console.error(err);
    }
  }
  if (subs.size > 0) raf = requestAnimationFrame(loop);
}

function kick() {
  if (!raf && subs.size > 0 && !document.hidden) raf = requestAnimationFrame(loop);
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', kick);

export function subscribe(tick: Tick): () => void {
  subs.add(tick);
  kick();
  return () => {
    subs.delete(tick);
    if (subs.size === 0 && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

/** Number of live subscribers (tests and debugging). */
export const activeCount = (): number => subs.size;

/**
 * The time step for a frame. A hidden or throttled tab can hand us a gap of seconds; simulating it would make everything hop, so a long
 * gap just resumes at one normal frame, and ordinary slow frames are capped at 100 ms. A scene that runs slower than that on purpose
 * (`fps`: the Day Grid's 4) has longer normal frames, and its gaps are measured against those.
 */
export function frameDt(now: number, last: number, fps = 30): number {
  const frame = Math.max(1 / 30, fps < 10 ? 1 / fps : 0);
  if (!last) return frame;
  const gap = (now - last) / 1000;
  return gap > Math.max(0.25, frame * 2) ? frame : Math.min(Math.max(0.1, frame * 1.5), Math.max(0, gap));
}
