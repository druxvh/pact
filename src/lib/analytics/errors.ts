/**
 * Telling the owner that something broke — without telling anything else. A `client_error` event is the error's CLASS (`TypeError`) and
 * the base name of the script file it came from (`NotesView-3f9a2b.js`); never the message (which can quote what someone typed), the stack,
 * or a URL. Errors the app already treats as normal — offline, a cancelled request, an expired session — are not counted.
 */
import { isExpectedAsyncError } from '@/lib/asyncErrors';
import { FILE_RE, IDENT_RE } from './events';
import { track } from './index';

/** `https://x/chunks/NotesView-3f9a2b.js?v=2#h` → `NotesView-3f9a2b.js`; anything unusable → `unknown`. */
export function baseName(location: unknown): string {
  if (typeof location !== 'string' || !location) return 'unknown';
  const last = (location.split(/[?#]/)[0] ?? '').split(/[/\\]/).filter(Boolean).pop() ?? '';
  const clean = last.replace(/[^A-Za-z0-9_.-]/g, '_').slice(-40);
  return FILE_RE.test(clean) ? clean : 'unknown';
}

/** The file of the first frame of a stack (Chrome: `at f (url:1:2)`, Firefox: `f@url:1:2`). */
export function topFrameFile(stack: unknown): string {
  if (typeof stack !== 'string') return 'unknown';
  for (const line of stack.split('\n').slice(0, 8)) {
    const m = /(?:\(|@|\bat\s+)((?:https?|chrome-extension|moz-extension):\/\/[^\s)]+?):\d+:\d+\)?\s*$/.exec(line.trim());
    if (m?.[1]) return baseName(m[1]);
  }
  return 'unknown';
}

export type ErrorKey = { kind: string; where: string };

/** What an error is called and where it came from, from whatever was thrown. `fileHint`: the file the browser reported, if it did. */
export function describeError(reason: unknown, fileHint?: unknown): ErrorKey {
  const name = typeof reason === 'object' && reason !== null && 'name' in reason ? String((reason as { name: unknown }).name) : '';
  const kind = IDENT_RE.test(name) ? name : reason instanceof Error || (typeof reason === 'object' && reason !== null) ? 'Error' : 'NonError';
  let where = baseName(fileHint);
  if (where === 'unknown' && typeof reason === 'object' && reason !== null && 'stack' in reason) where = topFrameFile((reason as { stack: unknown }).stack);
  return { kind, where };
}

type Emit = (name: 'client_error', props: { kind: string; where: string }) => void;

/**
 * A reporter that counts at most `max` errors per page and `perKey` of one kind from one file — a render loop throwing every frame
 * is one thing to know about, not thousands.
 */
export function createErrorReporter(emit: Emit, { max = 10, perKey = 3 }: { max?: number; perKey?: number } = {}) {
  let total = 0;
  const seen = new Map<string, number>();
  return (reason: unknown, fileHint?: unknown): void => {
    try {
      if (isExpectedAsyncError(reason)) return;
      const key = describeError(reason, fileHint);
      const id = `${key.kind}|${key.where}`;
      const n = (seen.get(id) ?? 0) + 1;
      if (total >= max || n > perKey) return;
      seen.set(id, n);
      total++;
      emit('client_error', key);
    } catch {
      /* reporting an error must never be one */
    }
  };
}

/** For an error boundary (render errors are caught there and never reach `window`). */
export const reportClientError = createErrorReporter((name, props) => track(name, props));

/** Report what reaches `window` as an uncaught error or an unhandled rejection. Returns the function that stops. */
export function installErrorReporting(report: (reason: unknown, fileHint?: unknown) => void, win: Window = window): () => void {
  const onError = (e: ErrorEvent) => report(e.error ?? { name: 'ScriptError' }, e.filename);
  const onRejection = (e: PromiseRejectionEvent) => report(e.reason);
  win.addEventListener('error', onError);
  win.addEventListener('unhandledrejection', onRejection);
  return () => {
    win.removeEventListener('error', onError);
    win.removeEventListener('unhandledrejection', onRejection);
  };
}
