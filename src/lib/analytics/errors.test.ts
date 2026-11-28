import { describe, expect, it, vi } from 'vitest';
import { baseName, createErrorReporter, describeError, installErrorReporting, topFrameFile } from './errors';

describe('baseName', () => {
  it('keeps only the file name of a script address — no path, query, hash or host', () => {
    expect(baseName('chrome-extension://abcdef/chunks/NotesView-3f9a2b.js')).toBe('NotesView-3f9a2b.js');
    expect(baseName('https://x.test/a/b/app.js?v=2#frag')).toBe('app.js');
    expect(baseName('C:\\Users\\me\\secret folder\\app.js')).toBe('app.js');
  });
  it('is "unknown" for anything that is not usable, and cuts a long name to its last 40 characters', () => {
    for (const bad of [undefined, null, 5, '', '/', '?x=1', {}]) expect(baseName(bad)).toBe('unknown');
    expect(baseName(`https://x.test/${'a'.repeat(80)}.js`)).toHaveLength(40);
    expect(baseName('https://x.test/we ird.js')).toBe('we_ird.js');
  });
});

describe('topFrameFile', () => {
  it('reads the file of the first frame of a Chrome or Firefox stack', () => {
    expect(topFrameFile('TypeError: x\n    at f (chrome-extension://id/chunks/NotesView-3f9a2b.js:10:20)\n    at g (https://x/b.js:1:1)')).toBe(
      'NotesView-3f9a2b.js',
    );
    expect(topFrameFile('f@moz-extension://id/chunks/app.js:5:6\ng@moz-extension://id/b.js:1:1')).toBe('app.js');
    expect(topFrameFile('Error\n    at https://x.test/c.js:3:4')).toBe('c.js');
  });
  it('is "unknown" without a stack or a recognisable frame', () => {
    for (const s of [undefined, null, 5, '', 'Error: nothing here', 'at <anonymous>']) expect(topFrameFile(s)).toBe('unknown');
  });
});

describe('describeError', () => {
  it('is the error class and the file — never the message, the stack or anything else', () => {
    const e = new TypeError('Cannot read properties of undefined (reading "secret note text")');
    e.stack = 'TypeError: Cannot read properties of undefined\n    at render (chrome-extension://id/chunks/NotesView-3f9a2b.js:1:1)';
    const d = describeError(e);
    expect(d).toEqual({ kind: 'TypeError', where: 'NotesView-3f9a2b.js' });
    expect(JSON.stringify(d)).not.toMatch(/secret|undefined|reading/);
  });
  it('prefers the file the browser reported, and copes with what is not an Error', () => {
    expect(describeError(new RangeError('x'), 'https://x/y/app-1.js').where).toBe('app-1.js');
    expect(describeError('a string was thrown')).toEqual({ kind: 'NonError', where: 'unknown' });
    expect(describeError(undefined)).toEqual({ kind: 'NonError', where: 'unknown' });
    expect(describeError({ name: 'Weird Name!', stack: 'x' }).kind).toBe('Error');
    expect(describeError({ name: 'ScriptError' })).toEqual({ kind: 'ScriptError', where: 'unknown' });
  });
});

describe('the reporter', () => {
  it('counts an error once per kind and file up to 3 times, and at most 10 in a page', () => {
    const emit = vi.fn();
    const report = createErrorReporter(emit);
    for (let i = 0; i < 20; i++) report(new TypeError('x'), 'a.js');
    expect(emit).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 20; i++) report(new TypeError('x'), `b${i}.js`);
    expect(emit).toHaveBeenCalledTimes(10);
  });
  it('skips the failures the app already treats as normal (offline, a cancelled request, an expired session)', () => {
    const emit = vi.fn();
    const report = createErrorReporter(emit);
    report(new TypeError('Failed to fetch'));
    report(Object.assign(new Error('x'), { name: 'AbortError' }));
    report(Object.assign(new Error('x'), { name: 'AuthApiError' }));
    expect(emit).not.toHaveBeenCalled();
    report(new RangeError('a real bug'));
    expect(emit).toHaveBeenCalledWith('client_error', { kind: 'RangeError', where: 'unknown' });
  });
  it('never throws, even if emitting does', () => {
    const report = createErrorReporter(() => {
      throw new Error('queue broke');
    });
    expect(() => report(new Error('x'))).not.toThrow();
  });
});

describe('installErrorReporting', () => {
  it('reports uncaught errors (with their file) and unhandled rejections, and stops when told to', () => {
    const win = new EventTarget() as unknown as Window;
    const report = vi.fn();
    const stop = installErrorReporting(report, win);
    const err = new Error('boom');
    const ev = Object.assign(new Event('error'), { error: err, filename: 'https://x/app.js', message: 'boom' });
    win.dispatchEvent(ev);
    expect(report).toHaveBeenLastCalledWith(err, 'https://x/app.js');
    const rej = Object.assign(new Event('unhandledrejection'), { reason: new TypeError('nope') });
    win.dispatchEvent(rej);
    expect(report).toHaveBeenLastCalledWith(rej.reason);
    const noObject = Object.assign(new Event('error'), { error: null, filename: 'https://x/z.js' });
    win.dispatchEvent(noObject);
    expect(report).toHaveBeenLastCalledWith({ name: 'ScriptError' }, 'https://x/z.js');
    stop();
    win.dispatchEvent(Object.assign(new Event('error'), { error: err }));
    expect(report).toHaveBeenCalledTimes(3);
  });
});
