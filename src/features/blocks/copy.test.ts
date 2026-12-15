import { describe, expect, it } from 'vitest';
import { safetyItems, spoken, standing, summary, triggerLabel } from './copy';
import { explainBlocksError } from './types';

describe('what the menu offers', () => {
  it('someone I have no list entry for: mute and block', () => {
    expect(safetyItems('none', 'Alex').map((i) => i.action)).toEqual(['mute', 'block']);
  });
  it('someone I muted: unmute, or block', () => {
    expect(safetyItems('muted', 'Alex').map((i) => i.action)).toEqual(['unmute', 'block']);
  });
  it('someone I blocked: only the way back', () => {
    expect(safetyItems('blocked', 'Alex').map((i) => i.action)).toEqual(['unblock']);
  });
  it('only Block asks first, in one sentence that says what it does — and that nobody is told', () => {
    const items = [...safetyItems('none', 'Alex'), ...safetyItems('muted', 'Alex'), ...safetyItems('blocked', 'Alex')];
    for (const i of items) expect(Boolean(i.confirm), i.action).toBe(i.action === 'block');
    const block = items.find((i) => i.action === 'block');
    expect(block?.confirm?.title).toBe('Block Alex?');
    expect(block?.confirm?.description).toContain('They aren’t told');
    expect(block?.confirm?.description).toContain('removed');
    expect(block?.confirm?.description).toContain('Settings');
    expect(block?.destructive).toBe(true);
  });
  it('every item says what happened and what failed, with the name', () => {
    for (const rel of ['none', 'muted', 'blocked'] as const)
      for (const i of safetyItems(rel, 'Alex')) {
        expect(i.done.title).toContain('Alex');
        expect(i.failed).toContain('Alex');
      }
  });
  it('a name is cleaned and cut, and never empty', () => {
    expect(spoken('  Al‮ex ')).toBe('Al ex');
    expect(spoken('')).toBe('this person');
    expect(spoken(undefined)).toBe('this person');
    expect(spoken('x'.repeat(200))).toHaveLength(40);
  });
  it('the button names the person and, when there is one, how I stand with them', () => {
    expect(triggerLabel('none', 'Alex')).toBe('More options for Alex');
    expect(triggerLabel('muted', 'Alex')).toBe('More options for Alex (muted)');
    expect(triggerLabel('blocked', 'Alex')).toBe('More options for Alex (blocked)');
    expect(standing('none')).toBeNull();
  });
  it('the Settings line counts each kind, or says how to start', () => {
    expect(summary({ muted: 0, blocked: 0 })).toMatch(/^Nobody\./);
    expect(summary({ muted: 2, blocked: 0 })).toBe('2 muted');
    expect(summary({ muted: 0, blocked: 1 })).toBe('1 blocked');
    expect(summary({ muted: 2, blocked: 1 })).toBe('2 muted · 1 blocked');
  });
  it('an error is a sentence a person can act on, and never says a block is why', () => {
    for (const code of ['unavailable', 'not_signed_in', 'limit', 'rate_limited', 'network', 'invalid', 'not_allowed', 'nonsense']) {
      const text = explainBlocksError({ code });
      expect(text.length, code).toBeGreaterThan(10);
      expect(text).not.toMatch(/blocked you|they blocked|has blocked/i);
    }
  });
});
