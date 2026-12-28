import { describe, expect, it } from 'vitest';
import { relativeTime } from './format';

const now = Date.parse('2026-12-28T12:00:00Z');
const ago = (s: number) => relativeTime(now - s * 1000, now);

describe('relativeTime', () => {
  it('rolls over to the bigger unit instead of saying "60m" or "24h"', () => {
    expect(ago(3590)).toBe(ago(3600));
    expect(ago(86_390)).toBe(ago(86_400));
    expect(relativeTime(now + 3590_000, now)).toBe(relativeTime(now + 3600_000, now));
  });
  it('keeps the smaller unit below that', () => {
    expect(ago(10)).toBe('now');
    expect(ago(59 * 60)).toMatch(/59/);
    expect(ago(5 * 3600)).toMatch(/5/);
    expect(ago(3 * 86_400)).toMatch(/3/);
    expect(relativeTime('nonsense', now)).toBe('now');
  });
});
