import { describe, expect, it } from 'vitest';
import {
  addMinute,
  clean,
  elapsed,
  lap,
  lapList,
  MAX_LAPS,
  NEW_WATCH,
  parseLength,
  pauseTimer,
  pauseWatch,
  phaseOf,
  RING_WITHIN,
  remaining,
  resetTimer,
  setLength,
  shouldRing,
  startTimer,
  startWatch,
  stepPreset,
  timerText,
  watchText,
} from './logic';

const T = 1_800_000_000_000;
const M = 60_000;

describe('clean', () => {
  it('makes something valid of anything', () => {
    for (const junk of [
      undefined,
      null,
      'x',
      [],
      5,
      { watch: 3, timer: [] },
      { watch: { since: 'a', before: -4, laps: ['x', Number.NaN] }, timer: { total: 1e99, ends: -1, left: -2 } },
    ]) {
      const d = clean(junk);
      expect(d.mode).toBe('watch');
      expect(d.watch).toEqual(NEW_WATCH);
      expect(phaseOf(d.timer, T)).toBe('ready');
      expect(clean(d)).toEqual(d);
    }
  });
  it('keeps laps in order and bounded', () => {
    expect(clean({ watch: { laps: [5, 3, 9] } }).watch.laps).toEqual([5, 9]);
    expect(clean({ watch: { laps: Array.from({ length: 999 }, (_, i) => i) } }).watch.laps).toHaveLength(MAX_LAPS);
  });
});

describe('stopwatch', () => {
  it('adds up over pauses, and a clock set back takes nothing away', () => {
    let w = startWatch(NEW_WATCH, T);
    expect(startWatch(w, T + 50)).toBe(w);
    w = pauseWatch(w, T + 1000);
    expect(elapsed(w, T + 99_999)).toBe(1000);
    w = startWatch(w, T + 5000);
    expect(elapsed(w, T + 6000)).toBe(2000);
    expect(elapsed(w, T)).toBe(1000);
  });
  it('laps only while running, up to the most', () => {
    expect(lap(NEW_WATCH, T)).toBe(NEW_WATCH);
    const full = { since: T, before: 0, laps: Array.from({ length: MAX_LAPS }, () => 1) };
    expect(lap(full, T + 5)).toBe(full);
  });
  it('marks one fastest and one slowest, newest first', () => {
    expect(lapList([10, 30, 35]).map((l) => [l.n, l.time, l.mark])).toEqual([
      [3, 5, 'best'],
      [2, 20, 'worst'],
      [1, 10, null],
    ]);
    expect(lapList([10, 20]).every((l) => l.mark === null)).toBe(true);
    expect(lapList([])).toEqual([]);
  });
  it('writes hundredths', () => {
    expect([watchText(83_450), watchText(3_600_009), watchText(-5)]).toEqual([
      ['01:23', '45'],
      ['1:00:00', '00'],
      ['00:00', '00'],
    ]);
  });
});

describe('countdown', () => {
  const ready = clean({}).timer;
  it('runs, pauses, resumes and ends by the clock', () => {
    const run = startTimer(ready, T);
    expect(remaining(run, T + M)).toBe(4 * M);
    const p = pauseTimer(run, T + M);
    expect([phaseOf(p, T + 99 * M), remaining(p, T + 99 * M)]).toEqual(['paused', 4 * M]);
    const again = startTimer(p, T + 10 * M);
    expect(again).toMatchObject({ ends: T + 14 * M, span: 5 * M });
    expect(phaseOf(again, T + 14 * M)).toBe('done');
    expect(resetTimer(again)).toMatchObject({ ends: null, left: null, total: 5 * M });
  });
  it('adds a minute in every state without changing what Reset goes back to', () => {
    const run = startTimer(ready, T);
    expect(addMinute(run, T)).toMatchObject({ ends: T + 6 * M, span: 6 * M, total: 5 * M });
    expect(addMinute(run, T + 9 * M)).toMatchObject({ ends: T + 10 * M, span: M, total: 5 * M });
    expect(addMinute(ready, T).total).toBe(6 * M);
    expect(addMinute(pauseTimer(run, T), T).left).toBe(6 * M);
  });
  it('rings once, and not long after', () => {
    const run = startTimer(ready, T);
    const end = T + 5 * M;
    expect(shouldRing(run, end - 1)).toBe(false);
    expect(shouldRing(run, end)).toBe(true);
    expect(shouldRing({ ...run, rang: end }, end)).toBe(false);
    expect(shouldRing(run, end + RING_WITHIN)).toBe(false);
  });
  it('steps through the presets', () => {
    expect([stepPreset(5 * M, 1), stepPreset(4 * M, -1), stepPreset(25 * M, 1), stepPreset(M, -1)]).toEqual([10 * M, 3 * M, 30 * M, M]);
    expect(setLength(ready, 1).total).toBe(1000);
  });
  it('shows a started second in full', () => {
    expect([timerText(300_000), timerText(299_001), timerText(1), timerText(0)]).toEqual(['05:00', '05:00', '00:01', '00:00']);
  });
  it('reads lengths as people type them', () => {
    expect(['7', '7:30', '1:05:00', '90s', '1h 10m', '1.5', ':45', '2 min'].map(parseLength)).toEqual([
      7 * M,
      7.5 * M,
      65 * M,
      1.5 * M,
      70 * M,
      1.5 * M,
      45_000,
      2 * M,
    ]);
    expect(['', '0', 'abc', '-5', '99999', '25:00:00', '1:2:3:4'].map(parseLength)).toEqual([null, null, null, null, null, null, null]);
  });
});
