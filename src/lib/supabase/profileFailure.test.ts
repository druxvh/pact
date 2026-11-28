import { describe, expect, it } from 'vitest';
import { classifyPullFailure, hasCachedProfile, isNetworkFailureMessage } from './profileFailure';

describe('a failed profile read', () => {
  it('with no connection is quiet, whatever the device has', () => {
    expect(classifyPullFailure({ offline: true, message: '', hasCachedProfile: false })).toBe('wait-online');
    expect(classifyPullFailure({ offline: true, message: 'whatever', hasCachedProfile: true })).toBe('wait-online');
  });

  it('that never got an answer is quiet even when the browser still says online (a network without internet)', () => {
    for (const message of ['TypeError: Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'network error']) {
      expect(classifyPullFailure({ offline: false, message, hasCachedProfile: false })).toBe('wait-online');
    }
  });

  it('answered badly, with the profile already on this device: keeps the cached profile and tries again later, saying nothing', () => {
    expect(classifyPullFailure({ offline: false, message: 'JSON.parse: unexpected character', hasCachedProfile: true })).toBe('retry-later');
    expect(classifyPullFailure({ offline: false, message: 'upstream connect error', hasCachedProfile: true })).toBe('retry-later');
  });

  it('answered badly with nothing on this device: this one is worth a message', () => {
    expect(classifyPullFailure({ offline: false, message: 'permission denied for table profiles', hasCachedProfile: false })).toBe('toast');
  });
});

describe('hasCachedProfile', () => {
  it('needs the welcome form to have been completed and a chosen username', () => {
    expect(hasCachedProfile({ username: 'ada_l' }, true)).toBe(true);
    expect(hasCachedProfile({ username: 'ada_l' }, false)).toBe(false);
    expect(hasCachedProfile({ username: 'you' }, true)).toBe(false);
    expect(hasCachedProfile({}, true)).toBe(false);
  });
});

describe('isNetworkFailureMessage', () => {
  it('reads a failed write the same way', () => {
    expect(isNetworkFailureMessage('TypeError: Failed to fetch')).toBe(true);
    expect(isNetworkFailureMessage('duplicate key value violates unique constraint')).toBe(false);
    expect(isNetworkFailureMessage(undefined)).toBe(false);
  });
});
