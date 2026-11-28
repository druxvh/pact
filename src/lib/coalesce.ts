/**
 * Turns a burst of "please run this" calls into one run: the run happens `wait` ms after the LAST call (a trailing debounce),
 * but never later than `maxWait` ms after the FIRST call of the burst, so a long stretch of steady activity (typing for a
 * minute) still gets written out regularly instead of never. Used for the writes pact sends to the server (notes sync).
 */
export type Coalescer = {
  /** Ask for a run. `ms` overrides the usual wait for this call (a shorter one pulls the run closer; it never pushes it past `maxWait`). */
  schedule(ms?: number): void;
  /** Run now if one is waiting. */
  flush(): void;
  /** Forget a waiting run. */
  cancel(): void;
  readonly pending: boolean;
};

export function createCoalescer(run: () => void, opts: { wait: number; maxWait: number }): Coalescer {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = 0;

  const fire = () => {
    timer = undefined;
    first = 0;
    run();
  };

  return {
    schedule(ms = opts.wait) {
      const now = Date.now();
      if (timer === undefined) first = now;
      clearTimeout(timer);
      const untilCap = Math.max(0, first + opts.maxWait - now);
      timer = setTimeout(fire, Math.min(ms, untilCap));
    },
    flush() {
      if (timer === undefined) return;
      clearTimeout(timer);
      fire();
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      first = 0;
    },
    get pending() {
      return timer !== undefined;
    },
  };
}
