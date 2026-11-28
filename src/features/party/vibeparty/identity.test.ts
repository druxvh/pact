import { createClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { avatarSrc, handleOf, hostIdentity, identityFromProfile, parseStoredIdentity, parseStoredIdentityJson, sameStoredIdentity } from './identity';

const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const PATH = `${UID}/ab12cd34ef56ab12.webp`;
const stored = { v: 1, userId: UID, name: 'Alex Rivera', username: 'alex', avatar: PATH };

afterEach(() => vi.unstubAllEnvs());

describe('the published identity', () => {
  it('reads a valid record back, and only the fields it knows', () => {
    expect(parseStoredIdentity({ ...stored, email: 'a@b.c', token: 'secret' })).toStrictEqual(stored);
    expect(parseStoredIdentity({ v: 1, userId: UID, name: 'Sam' })).toStrictEqual({ v: 1, userId: UID, name: 'Sam' });
  });

  it('is nothing at all when it can’t be trusted: wrong version, no account, no name', () => {
    for (const bad of [
      null,
      'x',
      5,
      [],
      {},
      { ...stored, v: 2 },
      { ...stored, userId: '' },
      { ...stored, userId: 'a b c d e f g h' },
      { ...stored, userId: 7 },
      { ...stored, name: '', username: undefined },
    ]) {
      expect(parseStoredIdentity(bad)).toBeNull();
    }
  });

  it('shows a person with only a @username by it, drops a picture that is not a valid path, and cleans the name', () => {
    expect(parseStoredIdentity({ ...stored, name: '   ' })?.name).toBe('alex');
    expect(parseStoredIdentity({ ...stored, avatar: 'https://evil.example/a.png' })).toStrictEqual({
      v: 1,
      userId: UID,
      name: 'Alex Rivera',
      username: 'alex',
    });
    expect(parseStoredIdentity({ ...stored, username: 'NOT VALID' })).toStrictEqual({ v: 1, userId: UID, name: 'Alex Rivera', avatar: PATH });
  });

  it('is read from JSON text with a size cap, and never throws', () => {
    expect(parseStoredIdentityJson(JSON.stringify(stored))).toStrictEqual(stored);
    for (const bad of [null, undefined, '', '{', 'null', JSON.stringify({ ...stored, name: 'x'.repeat(5000) })])
      expect(parseStoredIdentityJson(bad)).toBeNull();
  });

  it('compares two records field by field', () => {
    const a = parseStoredIdentity(stored);
    expect(sameStoredIdentity(a, parseStoredIdentity({ ...stored }))).toBe(true);
    expect(sameStoredIdentity(a, parseStoredIdentity({ ...stored, avatar: undefined }))).toBe(false);
    expect(sameStoredIdentity(a, parseStoredIdentity({ ...stored, userId: '11111111-2222-4333-8444-555555555555' }))).toBe(false);
    expect(sameStoredIdentity(null, null)).toBe(true);
    expect(sameStoredIdentity(a, null)).toBe(false);
  });
});

describe('the account’s profile → an identity', () => {
  const profile = { userId: UID, displayName: 'Alex Rivera', username: 'alex', avatarPath: PATH };

  it('uses the display name, @username and picture path', () => {
    expect(identityFromProfile(profile)).toStrictEqual(stored);
  });

  it('"You" / @you is the app’s "not set up yet" placeholder — never published as somebody’s name', () => {
    expect(identityFromProfile({ ...profile, displayName: 'You', username: 'you', avatarPath: undefined })).toBeNull();
    expect(identityFromProfile({ ...profile, displayName: '', username: 'you', avatarPath: undefined })).toBeNull();
  });

  it('a person who has only a real @username is shown by it', () => {
    expect(identityFromProfile({ ...profile, displayName: 'You', username: 'user_ab12cd34' })?.name).toBe('user_ab12cd34');
  });

  it('is nothing without an account, and carries no picture when there is none', () => {
    expect(identityFromProfile({ ...profile, userId: null })).toBeNull();
    expect(identityFromProfile({ ...profile, userId: undefined })).toBeNull();
    expect(identityFromProfile({ ...profile, avatarPath: null })).toStrictEqual({ v: 1, userId: UID, name: 'Alex Rivera', username: 'alex' });
  });
});

describe('what the party host joins as', () => {
  const text = JSON.stringify(stored);

  it('is the published identity — but only for the account whose session is stored right now', () => {
    expect(hostIdentity(text, UID)).toStrictEqual({ name: 'Alex Rivera', username: 'alex', avatar: PATH }); // no userId leaks into the room
    expect(hostIdentity(text, '11111111-2222-4333-8444-555555555555')).toBeNull(); // a different account signed in since
    expect(hostIdentity(text, null)).toBeNull(); // signed out
    expect(hostIdentity(null, UID)).toBeNull(); // nothing published
    expect(hostIdentity('{"nope"', UID)).toBeNull();
  });
});

describe('how a person is shown', () => {
  it('@username, or nothing', () => {
    expect(handleOf({ username: 'alex' })).toBe('@alex');
    expect(handleOf({})).toBe('');
  });
});

describe('profile picture addresses are built here, from our project, for valid paths only', () => {
  const ORIGIN = 'https://abc.supabase.co';

  it('is exactly what supabase-js’s getPublicUrl returns for the avatars bucket', () => {
    const real = createClient(ORIGIN, 'publishable').storage.from('avatars').getPublicUrl(PATH).data.publicUrl;
    expect(avatarSrc(PATH, ORIGIN)).toBe(real);
    expect(real).toBe(`${ORIGIN}/storage/v1/object/public/avatars/${PATH}`);
  });

  it('is nothing for a path that is not valid (an address, a climb out of the folder…), or when there is nothing to show', () => {
    for (const bad of ['https://evil.example/a.png', `../${PATH}`, `${UID}/../x.webp`, '', null, undefined]) expect(avatarSrc(bad, ORIGIN)).toBeUndefined();
    expect(avatarSrc(PATH, '')).toBeUndefined(); // a build with no project
  });

  it('reads the project’s address from the build (https only, origin only) when none is given', () => {
    vi.stubEnv('WXT_SUPABASE_URL', 'https://abc.supabase.co/');
    expect(avatarSrc(PATH)).toBe(`${ORIGIN}/storage/v1/object/public/avatars/${PATH}`);
    vi.stubEnv('WXT_SUPABASE_URL', 'https://abc.supabase.co/some/path?x=1');
    expect(avatarSrc(PATH)).toBe(`${ORIGIN}/storage/v1/object/public/avatars/${PATH}`);
    for (const bad of ['http://abc.supabase.co', 'not a url', '', 'javascript:alert(1)']) {
      vi.stubEnv('WXT_SUPABASE_URL', bad);
      expect(avatarSrc(PATH)).toBeUndefined();
    }
  });
});
