import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/features/home/layout';
import { TOOLS } from '@/features/tools/registry';
import { OMNI_EFFECT_IDS } from '@/lib/appearance/omniEffect';
import { RADIUS_IDS } from '@/lib/appearance/radius';
import { THEME_STYLE_IDS } from '@/lib/appearance/themeStyle';
import { GROUPS } from '@/lib/omnibox/types';
import { SECTION_IDS } from '@/store/useNavStore';
import { cleanEvent, EVENT_CATALOG, EVENT_NAMES, FOCUS_BUCKETS, focusBucket, isEventName, type PropSpec, propKeys } from './events';

const root = resolve(__dirname, '../../..');
const sql = readFileSync(resolve(root, 'supabase/migrations/20261122000000_metrics.sql'), 'utf8');

/** The `values (…)` list of `private.metrics_catalog()` in the migration, as { name → keys }. */
function dbCatalog(): Record<string, string[]> {
  const body = /create or replace function private\.metrics_catalog\(\)[\s\S]*?as \$\$([\s\S]*?)\$\$;/.exec(sql)?.[1] ?? '';
  const out: Record<string, string[]> = {};
  for (const m of body.matchAll(/\('([a-z_]+)',\s*array\[([^\]]*)\](?:::text\[\])?\)/g)) {
    out[m[1] as string] = [...(m[2] ?? '').matchAll(/'([a-z_]+)'/g)].map((k) => k[1] as string);
  }
  return out;
}

describe('the event catalog and the database allow-list', () => {
  it('list exactly the same events with the same props keys, in the same order', () => {
    const db = dbCatalog();
    expect(Object.keys(db)).toEqual(EVENT_NAMES);
    for (const name of EVENT_NAMES) expect(db[name], name).toEqual(propKeys(name));
  });

  it('is the ~40 events the owner asked for, and no more', () => {
    expect(EVENT_NAMES).toHaveLength(40);
    for (const name of [
      'app_open',
      'section_view',
      'sign_in',
      'sign_out',
      'omnibox_open',
      'omnibox_action',
      'client_error',
      'ext_install',
      'ext_update',
      'focus_completed',
    ]) {
      expect(isEventName(name), name).toBe(true);
    }
  });

  it('has at most four short keys per event and no key that could hold text (no query, url, title, name, message…)', () => {
    for (const name of EVENT_NAMES) {
      const keys = propKeys(name);
      expect(keys.length, name).toBeLessThanOrEqual(4);
      for (const k of keys) {
        expect(k, `${name}.${k}`).toMatch(/^[a-z][a-z0-9_]{0,15}$/);
        expect(k, `${name}.${k}`).not.toMatch(/^(query|q|url|href|title|text|message|body|name|email|username|stack|path|address)$/);
      }
    }
  });

  it('only allows values the database would also accept: fixed lists of [A-Za-z0-9_.:-], at most 40 characters', () => {
    for (const name of EVENT_NAMES) {
      for (const [key, spec] of Object.entries(EVENT_CATALOG[name] as Record<string, PropSpec>)) {
        if (spec.kind !== 'oneOf') continue;
        for (const v of spec.values) expect(v, `${name}.${key}`).toMatch(/^[A-Za-z0-9_.:-]{1,40}$/);
      }
    }
  });
});

describe('cleanEvent', () => {
  it('accepts an event with exactly its own values, and nothing else', () => {
    expect(cleanEvent('app_open')).toEqual({ name: 'app_open', props: {} });
    expect(cleanEvent('section_view', { section: 'notes' })).toEqual({ name: 'section_view', props: { section: 'notes' } });
    expect(cleanEvent('client_error', { kind: 'TypeError', where: 'NotesView-3f9a2b.js' })).toEqual({
      name: 'client_error',
      props: { kind: 'TypeError', where: 'NotesView-3f9a2b.js' },
    });
  });

  it('drops extra keys (they never reach the queue) but refuses a missing or invalid value', () => {
    expect(cleanEvent('app_open', { section: 'notes', email: 'a@b.co' })).toEqual({ name: 'app_open', props: {} });
    expect(cleanEvent('section_view', { section: 'notes', query: 'my secret' })).toEqual({ name: 'section_view', props: { section: 'notes' } });
    expect(cleanEvent('section_view')).toBeNull();
    expect(cleanEvent('section_view', {})).toBeNull();
    expect(cleanEvent('theme_changed', { mode: 'purple' })).toBeNull();
    expect(cleanEvent('sign_in', { provider: 'twitter' })).toBeNull();
  });

  it('refuses unknown names and anything that is not a string value (text, numbers, objects, urls, addresses, spaces)', () => {
    expect(cleanEvent('bogus')).toBeNull();
    expect(cleanEvent('__proto__')).toBeNull();
    expect(cleanEvent('constructor')).toBeNull();
    expect(cleanEvent(5)).toBeNull();
    expect(cleanEvent(null)).toBeNull();
    for (const bad of ['two words', 'https://x.test/a', 'a@b.co', 'UPPER', 'x'.repeat(33), '', '-lead', 'ünï', '../etc', 'a/b']) {
      expect(cleanEvent('section_view', { section: bad }), bad).toBeNull();
    }
    for (const bad of [5, true, null, undefined, { a: 1 }, ['notes']]) expect(cleanEvent('section_view', { section: bad as never }), String(bad)).toBeNull();
    expect(cleanEvent('client_error', { kind: 'Type Error', where: 'a.js' })).toBeNull();
    expect(cleanEvent('client_error', { kind: 'TypeError', where: 'C:\\Users\\me\\a.js' })).toBeNull();
    expect(cleanEvent('client_error', { kind: 'TypeError', where: 'x'.repeat(41) })).toBeNull();
  });
});

describe('values that come from a registry are accepted without listing them here (a new style, tool or section is counted)', () => {
  it('every section, tool, style, effect, roundness, home layout and search-box group is a valid value', () => {
    for (const section of SECTION_IDS) expect(cleanEvent('section_view', { section }), section).not.toBeNull();
    for (const t of TOOLS) expect(cleanEvent('tool_used', { tool: t.id }), t.id).not.toBeNull();
    for (const style of THEME_STYLE_IDS) expect(cleanEvent('style_changed', { style }), style).not.toBeNull();
    for (const effect of OMNI_EFFECT_IDS) expect(cleanEvent('effect_changed', { effect }), effect).not.toBeNull();
    for (const radius of RADIUS_IDS) expect(cleanEvent('roundness_changed', { radius }), radius).not.toBeNull();
    for (const p of [...PRESETS.map((x) => x.id), 'custom']) expect(cleanEvent('home_layout_changed', { preset: p }), p).not.toBeNull();
    for (const kind of GROUPS) expect(cleanEvent('omnibox_action', { kind }), kind).not.toBeNull();
  });

  it('a style added tomorrow (a new id in a registry) is accepted too', () => {
    expect(cleanEvent('style_changed', { style: 'midnight-oil' })).not.toBeNull();
    expect(cleanEvent('tool_used', { tool: 'pdf-redact2' })).not.toBeNull();
  });
});

describe('focusBucket', () => {
  it('puts a session length in its bucket', () => {
    expect([1, 14.9, 15, 24, 25, 34.9, 35, 59, 60, 240].map(focusBucket)).toEqual([
      'under_15',
      'under_15',
      '15_24',
      '15_24',
      '25_34',
      '25_34',
      '35_59',
      '35_59',
      '60_plus',
      '60_plus',
    ]);
    expect(focusBucket(Number.NaN)).toBe('under_15');
    for (const b of FOCUS_BUCKETS) expect(cleanEvent('focus_completed', { minutes_bucket: b })).not.toBeNull();
  });
});
