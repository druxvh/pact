/** Who is playing. One engine for the page, one owner at a time; the widgets only ask. */
import { create } from 'zustand';
import { Engine } from './engine';
import type { Data } from './logic';

type MixerState = {
  /** The widget whose mix is on. */
  owner: string | null;
  /** When "stop after" ends it (ms). */
  endsAt: number | null;
  /** The browser refused to make sound. */
  blocked: boolean;
};
export const useMixer = create<MixerState>(() => ({ owner: null, endsAt: null, blocked: false }));

const make = () => new Engine({ create: () => new AudioContext({ latencyHint: 'playback' }) });
let engine: Engine | null = null;
const machine = (): Engine => {
  engine ??= make();
  return engine;
};
/** Tests bring their own. */
export function setEngine(e: Engine | null): void {
  engine = e;
  clearTimeout(timer);
  useMixer.setState({ owner: null, endsAt: null, blocked: false });
}

let timer: ReturnType<typeof setTimeout> | undefined;
const LAST_FADE = 6;
function arm(): void {
  clearTimeout(timer);
  const { endsAt } = useMixer.getState();
  if (endsAt === null) return;
  const left = endsAt - Date.now();
  if (left <= 0) quiet(LAST_FADE);
  else timer = setTimeout(arm, Math.min(left, 60_000)); // looks at the clock again: a laptop may have slept
}
function quiet(fade?: number): void {
  clearTimeout(timer);
  engine?.pause(fade);
  useMixer.setState({ owner: null, endsAt: null });
}

// two tabs raining out of step are no fun: the one started last wins
let channel: BroadcastChannel | null = null;
function announce(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  if (!channel) {
    channel = new BroadcastChannel('pact-sounds');
    channel.onmessage = () => quiet();
  }
  channel.postMessage('playing');
}

const endOf = (d: Data): number | null => (d.stop ? Date.now() + d.stop * 60_000 : null);

/** From a click only. */
export async function play(owner: string, d: Data): Promise<void> {
  useMixer.setState({ owner, endsAt: endOf(d), blocked: false });
  announce();
  arm();
  const ok = await machine().play(d.levels, d.volume);
  if (!ok && useMixer.getState().owner === owner) {
    clearTimeout(timer);
    useMixer.setState({ owner: null, endsAt: null, blocked: true });
  }
}
export function pause(owner: string): void {
  if (useMixer.getState().owner === owner) quiet();
}
/** The mix of whoever is playing changed. */
export function follow(owner: string, d: Data): void {
  if (useMixer.getState().owner === owner) engine?.set(d.levels, d.volume);
}
/** A new "stop after" counts from now. */
export function restop(owner: string, d: Data): void {
  if (useMixer.getState().owner !== owner) return;
  useMixer.setState({ endsAt: endOf(d) });
  arm();
}
export const bands = (n: number): number[] => engine?.bands(n) ?? Array.from({ length: n }, () => 0);
