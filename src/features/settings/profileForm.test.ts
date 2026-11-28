import { describe, expect, it } from 'vitest';
import { followStored, formFrom, sameForm } from './profileForm';

describe('formFrom', () => {
  it('shows the placeholder name as an empty field and fills missing parts with empty text', () => {
    expect(formFrom({ displayName: 'You' })).toEqual({ displayName: '', designation: '', bio: '' });
    expect(formFrom({ displayName: 'Zoë', designation: 'Designer', bio: 'Hi' })).toEqual({ displayName: 'Zoë', designation: 'Designer', bio: 'Hi' });
  });
});

describe('followStored', () => {
  const stale = formFrom({ displayName: 'Old name', designation: 'Student', bio: 'old bio' });
  const fresh = formFrom({ displayName: 'New name', designation: 'Engineer', bio: 'new bio' });

  it('an untouched form follows a profile that arrives later (another device, a slow first fetch)', () => {
    expect(followStored(stale, stale, fresh)).toEqual(fresh);
  });

  it('a form with edits keeps them — and is dirty against the new profile instead of silently reverting', () => {
    const typing = { ...stale, bio: 'half a sentence' };
    const after = followStored(typing, stale, fresh);
    expect(after).toEqual(typing);
    expect(sameForm(after, fresh)).toBe(false);
  });

  it('right after a save the form already equals the new profile, so nothing is lost or doubled', () => {
    expect(followStored(fresh, stale, fresh)).toEqual(fresh);
  });

  it('does nothing when the stored profile did not change', () => {
    const typing = { ...stale, displayName: 'Typing' };
    expect(followStored(typing, stale, stale)).toEqual(typing);
    expect(followStored(stale, stale, stale)).toEqual(stale);
  });
});
