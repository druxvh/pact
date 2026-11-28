import { describe, expect, it } from 'vitest';
import { TOOLS } from '@/features/tools/registry';
import { EVENT_NAMES } from '@/lib/analytics/events';
import { THEME_STYLES } from '@/lib/appearance/themeStyle';
import { EVENT_LABELS, eventGroup, eventLabel, FEATURE_GROUPS, tidy, valueLabel } from './labels';

describe('labels', () => {
  it('every event in the catalog has a label in a known group (a new event without one fails the build and this test)', () => {
    expect(Object.keys(EVENT_LABELS).sort()).toEqual([...EVENT_NAMES].sort());
    for (const name of EVENT_NAMES) {
      expect(EVENT_LABELS[name].label.length, name).toBeGreaterThan(2);
      expect(FEATURE_GROUPS, name).toContain(EVENT_LABELS[name].group);
    }
  });

  it('tidies an id nobody has named', () => {
    expect(tidy('dot_matrix')).toBe('Dot matrix');
    expect(tidy('pdf-merge')).toBe('Pdf merge');
    expect(tidy('')).toBe('');
    expect(eventLabel('brand_new_event')).toBe('Brand new event');
    expect(eventGroup('brand_new_event')).toBe('The app');
  });

  it('names values by the app’s own names: tools, styles, pages, search groups, fixed lists', () => {
    expect(valueLabel('tool_used', TOOLS[0]?.id ?? 'calc')).toBe(TOOLS[0]?.title);
    expect(valueLabel('style_changed', THEME_STYLES[1]?.id ?? 'dusk')).toBe(THEME_STYLES[1]?.label);
    expect(valueLabel('section_view', 'notes')).toBe('Notes');
    expect(valueLabel('section_view', 'admin')).toBe('Usage metrics');
    expect(valueLabel('omnibox_action', 'tools')).toBe('Tools');
    expect(valueLabel('theme_changed', 'system')).toBe('System');
    expect(valueLabel('focus_completed', '60_plus')).toBe('60 min or more');
    expect(valueLabel('message_sent', 'chat')).toBe('Chat (demo)');
    expect(valueLabel('home_layout_changed', 'custom')).toBe('Custom');
  });

  it('falls back to a tidied id for a value newer than this build, and names the folded tail and errors', () => {
    expect(valueLabel('style_changed', 'midnight_oil')).toBe('Midnight oil');
    expect(valueLabel('tool_used', 'brand-new')).toBe('Brand new');
    expect(valueLabel('tool_used', '(other)')).toBe('Other (made-up or rare values)');
    expect(valueLabel('client_error', 'TypeError|NotesView-1.js')).toBe('TypeError · NotesView-1.js');
  });
});
