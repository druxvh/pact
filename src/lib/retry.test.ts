import { describe, expect, it } from 'vitest';
import { backoffDelay, failureKind, retryDelay } from './retry';

describe('failureKind', () => {
  it('auth: refused sessions however they are reported', () => {
    expect(failureKind({ status: 401 })).toBe('auth');
    expect(failureKind({ code: 'PGRST301', message: 'JWT expired' })).toBe('auth');
    expect(failureKind({ message: 'Invalid JWT' })).toBe('auth');
    expect(failureKind({ kind: 'auth', message: 'x' })).toBe('auth');
    expect(failureKind({ code: '42501', message: 'permission denied for table notes' })).toBe('auth');
  });
  it('missing: a migration that is not applied', () => {
    expect(failureKind({ code: 'PGRST205' })).toBe('missing');
    expect(failureKind({ code: '42703', message: 'column x does not exist' })).toBe('missing');
    expect(failureKind({ message: 'Could not find the table in the schema cache' })).toBe('missing');
  });
  it('network: offline, timeouts, 5xx, 429', () => {
    expect(failureKind(new TypeError('Failed to fetch'))).toBe('network');
    expect(failureKind({ status: 503 })).toBe('network');
    expect(failureKind({ status: 429 })).toBe('network');
    expect(failureKind({ name: 'AbortError' })).toBe('network');
  });
  it('other: everything else, and nothing', () => {
    expect(failureKind({ code: '23505' })).toBe('other');
    expect(failureKind(null)).toBe('other');
    expect(failureKind('boom')).toBe('other');
  });
});

describe('backoff', () => {
  it('doubles up to the cap and is spread by ±20 %', () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4, 5, 6].map((n) => backoffDelay(n, { base: 5000, cap: 60_000, random: mid }))).toEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000]);
    expect(backoffDelay(3, { base: 5000, cap: 60_000, random: () => 0 })).toBe(16_000);
    expect(backoffDelay(3, { base: 5000, cap: 60_000, random: () => 0.999 })).toBeLessThanOrEqual(24_000);
    expect(Number.isFinite(backoffDelay(10_000, { base: 5000, cap: 60_000 }))).toBe(true);
  });
  it('waits longer for a refused session and much longer for a missing migration than for a flaky network', () => {
    const mid = () => 0.5;
    expect(retryDelay('network', 1, mid)).toBe(5000);
    expect(retryDelay('auth', 1, mid)).toBe(30_000);
    expect(retryDelay('auth', 9, mid)).toBe(300_000);
    expect(retryDelay('missing', 1, mid)).toBe(300_000);
  });
});
