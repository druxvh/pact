/* Runs before the page's own code. Time in the page (Date, performance.now, timers, requestAnimationFrame) is ours: it follows the real clock until
   `__film.freeze()`, and after that moves only when `__film.step(ms)` says so. CSS and WAAPI animations are paused and put at the right moment by hand.
   That way every picture of a clip is exactly 1/fps after the last one, however long it takes to photograph. */
(() => {
  const real = {
    raf: window.requestAnimationFrame.bind(window),
    now: performance.now.bind(performance),
    Date: window.Date,
    st: window.setTimeout.bind(window),
  };
  const T0 = window.__T0 ?? real.Date.now();
  let t = 0;
  let id = 1;
  let live = true;
  let mark = real.now();
  const timers = new Map();
  let rafs = new Map();
  window.setTimeout = (fn, ms = 0, ...args) => {
    const n = id++;
    timers.set(n, { at: t + Math.max(0, Number(ms) || 0), fn, args });
    return n;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    const n = id++;
    const every = Math.max(4, Number(ms) || 0);
    timers.set(n, { at: t + every, every, fn, args });
    return n;
  };
  window.clearTimeout = window.clearInterval = (n) => void timers.delete(n);
  window.requestAnimationFrame = (fn) => {
    const n = id++;
    rafs.set(n, fn);
    return n;
  };
  window.cancelAnimationFrame = (n) => void rafs.delete(n);
  performance.now = () => t;
  class D extends real.Date {
    constructor(...a) {
      if (a.length) super(...a);
      else super(T0 + t);
    }
    static now() {
      return T0 + t;
    }
  }
  window.Date = D;
  const call = (fn, ...a) => {
    try {
      if (typeof fn === 'function') fn(...a);
    } catch (e) {
      console.error(e);
    }
  };
  const advance = (ms) => {
    const end = t + ms;
    for (let guard = 0; guard < 5000; guard++) {
      let next = null;
      for (const [n, x] of timers) if (x.at <= end && (!next || x.at < next[1].at)) next = [n, x];
      if (!next) break;
      const [n, x] = next;
      t = Math.max(t, x.at);
      if (x.every) x.at = t + x.every;
      else timers.delete(n);
      call(x.fn, ...x.args);
    }
    t = end;
    const now = rafs;
    rafs = new Map();
    for (const fn of now.values()) call(fn, t);
  };
  const loop = () => {
    if (!live) return;
    const n = real.now();
    advance(Math.min(100, n - mark));
    mark = n;
    real.raf(loop);
  };
  real.raf(loop);

  const seen = new WeakMap();
  const syncAnimations = () => {
    for (const a of document.getAnimations()) {
      let s = seen.get(a);
      if (!s) {
        s = { from: t - (Number(a.currentTime) || 0) };
        seen.set(a, s);
        try {
          a.pause();
        } catch {}
      }
      const at = (t - s.from) * (a.playbackRate || 1);
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
      try {
        if (Number.isFinite(end) && at >= end) a.finish();
        else a.currentTime = at;
      } catch {}
    }
  };
  const painted = () => new Promise((r) => real.raf(() => real.raf(r)));
  window.__film = {
    freeze: async () => {
      live = false;
      syncAnimations();
      await painted();
    },
    step: async (ms) => {
      advance(ms);
      await new Promise((r) => real.st(r, 0));
      syncAnimations();
      await painted();
      return t;
    },
    real,
  };
})();
