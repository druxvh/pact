import { useEffect, useRef } from 'react';

/**
 * Tiny global hotkey engine. Supports:
 *   - single keys:           '?', '/', 'n'
 *   - modifier combos:       'mod+k'  (mod = ⌘ on macOS, Ctrl elsewhere)
 *   - Gmail-style sequences: 'g n'    (press g, then n within 1s)
 *   - the Space key:         'space'
 * Bindings are ignored while typing in inputs unless `allowInInput` is set
 * (so `n` doesn't hijack a text field, but `mod+k` still works everywhere).
 */
export type Binding = {
  keys: string;
  handler: (e: KeyboardEvent) => void;
  allowInInput?: boolean;
  /** Skip the binding (e.g. when a dialog is open). */
  enabled?: boolean;
  /** Don't fire while a button/link/tab/etc. has focus (so Space doesn't double-activate it). */
  ignoreInteractive?: boolean;
};

const SEQUENCE_TIMEOUT_MS = 1000;
const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

/** Label for the platform's primary modifier key. */
export const MOD_KEY = isMac ? '⌘' : 'Ctrl';
export const IS_MAC = isMac;

/** The platform's shortcut as prose — `⌘K` on a Mac, `Ctrl+K` elsewhere (key caps use MOD_KEY and the key as separate labels). */
export const modCombo = (key: string, mac: boolean = isMac): string => (mac ? `⌘${key}` : `Ctrl+${key}`);

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el?.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

function isInteractiveTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return Boolean(el?.closest?.('button, a[href], summary, [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="switch"]'));
}

/** Keys that only change what the next key means (Shift for `?`, Ctrl for a combo): pressing one in the middle of `g n` must not cancel it. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

/**
 * Is this keydown part of text being composed with an input method (Japanese, Chinese, Korean…)? Enter then *confirms the candidate*; it
 * must not also submit the field. `isComposing` is false on the Enter that ends a composition in Safari, which reports keyCode 229 instead.
 */
export function isImeEvent(e: { isComposing?: boolean; keyCode?: number }): boolean {
  return e.isComposing === true || e.keyCode === 229;
}

/**
 * The name a hotkey binding is written with for this key press: lower-case, so `G` and `g` are the same, `' '` for Space, `'enter'`.
 *
 * Letters and digits follow what the key *types*, as its label says (so on Dvorak or AZERTY the key labelled G is `g`). Only when the
 * key types something no binding can be written with — a Cyrillic, Greek, Arabic or Hebrew letter, a dead key — does it fall back to the
 * physical key (`event.code`: KeyG, Digit1), so `g n` and `mod+k` still work on a Russian or Greek layout.
 */
export function keyToken(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const key = e.key.toLowerCase();
  const wide = e.key.length > 1 && e.key !== 'Unidentified' && e.key !== 'Dead' && e.key !== 'Process';
  if (wide) return key; // Enter, Escape, ArrowUp…
  if (/^[\x20-\x7e]$/.test(e.key) || /^\p{Script=Latin}$/u.test(e.key)) return key; // typed characters, accents included
  const physical = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code);
  return physical ? (physical[1] ?? physical[2] ?? key).toLowerCase() : key;
}

function matchesCombo(combo: string, e: KeyboardEvent): boolean {
  const parts = combo.toLowerCase().split('+');
  const key = parts[parts.length - 1] ?? '';
  const wantMod = parts.includes('mod');
  const wantShift = parts.includes('shift');
  const wantAlt = parts.includes('alt');
  const hasMod = isMac ? e.metaKey : e.ctrlKey;
  if (wantMod !== hasMod) return false;
  if (!wantMod && (e.metaKey || e.ctrlKey)) return false;
  if (wantAlt !== e.altKey) return false;
  // Shift is implicit for characters like '?' — only enforce when explicitly requested.
  if (wantShift && !e.shiftKey) return false;
  // 'space' is the token for the literal Space key (a real space in `keys` means a sequence like 'g n')
  return keyToken(e) === (key === 'space' ? ' ' : key);
}

/**
 * Every `useHotkeys` on the page shares one listener and one "pending chord". Separate listeners could not agree about who owns a key:
 * `g` then `n` goes to Notes (a chord of the app shell), but the Notes page's own `n` ("new note") is a listener too, and both saw the
 * second keystroke. Here a completed chord is handled once, by whoever bound it, and the key goes no further.
 */
type Group = { current: readonly Binding[] };
const groups = new Set<Group>();
let pending: string | null = null;
let pendingTimer: number | undefined;

function clearPending(): void {
  pending = null;
  window.clearTimeout(pendingTimer);
}

function onKeyDown(e: KeyboardEvent): void {
  if (!e.key) return; // Chrome's autofill sends a "keydown" that isn't a key press and has no `key`
  if (isImeEvent(e) || e.repeat) return;
  if (MODIFIER_KEYS.has(e.key)) return; // not a key of its own
  const typing = isTypingTarget(e.target);
  const interactive = isInteractiveTarget(e.target);
  const live = [...groups].map((g) => g.current.filter((b) => b.enabled !== false && (!typing || b.allowInInput) && !(interactive && b.ignoreInteractive)));
  const token = keyToken(e);
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey;

  // 1) finish a pending sequence ("g" then "n"): the chord takes the key; nothing else sees it as a key of its own
  if (pending) {
    const seq = `${pending} ${token}`;
    const hit = plain ? live.flat().find((b) => b.keys.toLowerCase() === seq) : undefined;
    clearPending();
    if (hit) {
      e.preventDefault();
      e.stopImmediatePropagation();
      hit.handler(e);
      return;
    }
  }

  // 2) direct combos / single keys: the first match of each component's own list
  let handled = false;
  for (const bindings of live) {
    const b = bindings.find((x) => !x.keys.includes(' ') && matchesCombo(x.keys, e));
    if (!b) continue;
    e.preventDefault();
    b.handler(e);
    handled = true;
  }
  if (handled) return;

  // 3) start a sequence if any binding begins with this key
  if (plain && live.some((bindings) => bindings.some((b) => b.keys.toLowerCase().startsWith(`${token} `)))) {
    pending = token;
    pendingTimer = window.setTimeout(clearPending, SEQUENCE_TIMEOUT_MS);
  }
}

export function useHotkeys(bindings: Binding[]): void {
  const ref = useRef<readonly Binding[]>(bindings);
  ref.current = bindings;

  useEffect(() => {
    if (groups.size === 0) window.addEventListener('keydown', onKeyDown);
    groups.add(ref);
    return () => {
      groups.delete(ref);
      if (groups.size === 0) {
        window.removeEventListener('keydown', onKeyDown);
        clearPending();
      }
    };
  }, []);
}
