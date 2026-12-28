import { describe, expect, it } from 'vitest';
import { aliasIndex, type CustomCommand } from '@/features/commands/model';
import { dateAnswer, parseDateText } from '@/lib/omnibox/answers/dates';
import { convertAnswer } from '@/lib/omnibox/answers/units';
import { resolveZone } from '@/lib/omnibox/answers/zones';
import { runOmnibox } from '@/lib/omnibox/engine';
import { emptyUsage } from '@/lib/omnibox/frecency';
import { matchesHotkey } from '@/lib/omnibox/keys';
import { useOmniStore } from '@/lib/omnibox/store';
import { expandUrlTemplate } from '@/lib/omnibox/templates';
import type { OmniCtx } from '@/lib/omnibox/types';

const ctx: OmniCtx = { surface: 'home', now: new Date(2026, 11, 28, 12), signedIn: true, refresh: () => {}, scope: null, pinned: [] };
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);
const iso = (q: string, now: Date) => dateAnswer(q, now, 'en-US')?.rows?.find((r) => r.label === 'ISO')?.value;

describe('words that are also names on Object.prototype', () => {
  it('typing "constructor" is an ordinary search, not a crash', () => {
    expect(runOmnibox('constructor', ctx, [], emptyUsage(), { aliases: {} }).results).toEqual([]);
    expect(runOmnibox('constructor', ctx, [], emptyUsage(), { aliases: aliasIndex([]) }).results).toEqual([]);
  });

  it('"constructor" can be an alias', () => {
    const c: CustomCommand = { id: 'a', kind: 'alias', name: 'Focus', alias: 'constructor', target: 'page:timer', createdAt: '', updatedAt: '' };
    expect(aliasIndex([c]).constructor).toEqual(['page:timer']);
  });
});

describe('dates', () => {
  it('goes back past the year 100 without landing in the 1900s', () => {
    expect(iso('2000 years ago', at(2026, 12, 28))).toBe('0026-12-28');
    expect(dateAnswer('2000 years ago', at(2026, 12, 28), 'en-US')?.value).toContain('Dec 28, 26');
  });
  it('looks back to the last real Feb 29', () => {
    expect(parseDateText('feb 29', { y: 2028, m: 0, d: 10 }, 'past')).toEqual({ y: 2024, m: 1, d: 29 });
  });
  it('"last friday" is behind us', () => {
    // Monday 28 Dec 2026
    expect(iso('last friday + 3 days', at(2026, 12, 28))).toBe('2026-12-28');
    expect(iso('friday + 3 days', at(2026, 12, 28))).toBe('2027-01-04');
  });
});

describe('conversions and places', () => {
  it('never rounds away whole digits', () => {
    expect(convertAnswer('1 gib in bytes')?.value).toBe('1,073,741,824 B');
    expect(convertAnswer('123456789 bytes in mb')?.expression).toBe('123,456,789 B');
    expect(convertAnswer('10 km in mi')?.value).toBe('6.213712 mi');
  });
  it('title-cases accented names', () => {
    expect(resolveZone('são paulo')?.label).toBe('São Paulo');
    expect(resolveZone('new york')?.label).toBe('New York');
  });
});

it('⌘C works on a layout whose C key types another letter', () => {
  const e = { key: 'с', code: 'KeyC', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }; // Cyrillic es
  expect(matchesHotkey('mod+c', e, true)).toBe(true);
});

it('a stray half of an emoji does not take the whole ones with it', () => {
  expect(expandUrlTemplate('https://x.com/{query}', { query: '😀\ud83d' })).toBe(`https://x.com/${encodeURIComponent('😀')}`);
});

it('junk in the stored usage is dropped instead of breaking the box', async () => {
  localStorage.setItem('pact-omnibox', JSON.stringify({ state: { entries: { a: { n: 2, t: 5 }, b: null, c: { n: 'x', t: 1 } }, pinned: null }, version: 1 }));
  await useOmniStore.persist.rehydrate();
  expect(useOmniStore.getState()).toMatchObject({ entries: { a: { n: 2, t: 5 } }, pinned: [] });
  expect(Object.keys(useOmniStore.getState().entries)).toEqual(['a']);
});
