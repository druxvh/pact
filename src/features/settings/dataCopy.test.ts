import { describe, expect, it } from 'vitest';
import { eraseCopy, eraseRowDescription, importModeText, replaceDeletesNotesWarning, sampleWorkspaceCopy } from '@/features/settings/dataCopy';

describe('loading the sample workspace', () => {
  it('a guest is told it replaces what is on this device (true: nothing else is touched)', () => {
    const c = sampleWorkspaceCopy({ signedIn: false, notes: 3, hasData: true });
    expect(c.description).toMatch(/on this device/);
    expect(c.description).not.toMatch(/account/);
    expect(c.confirmLabel).toBe('Replace with samples');
  });

  it('someone signed in with notes is told their notes are deleted from the account and other devices, and the samples added to it', () => {
    const c = sampleWorkspaceCopy({ signedIn: true, notes: 12, hasData: true });
    expect(c.description).toMatch(/12 notes are also deleted from your account and your other devices/);
    expect(c.description).toMatch(/example notes are added/);
    expect(c.description).toMatch(/safety snapshot/i);
    expect(c.description).not.toMatch(/on this device with example data/); // no "this device only" claim
  });

  it('someone signed in with no notes is not told their notes are deleted, but that the samples reach the account', () => {
    const c = sampleWorkspaceCopy({ signedIn: true, notes: 0, hasData: true });
    expect(c.description).not.toMatch(/deleted/);
    expect(c.description).toMatch(/added to your account/);
    const empty = sampleWorkspaceCopy({ signedIn: true, notes: 0, hasData: false });
    expect(empty.confirmLabel).toBe('Load samples');
    expect(empty.description).toMatch(/added to your account/);
  });

  it('an empty guest device just fills it', () => {
    expect(sampleWorkspaceCopy({ signedIn: false, notes: 0, hasData: false })).toMatchObject({ confirmLabel: 'Load samples' });
  });
});

describe('erasing everything', () => {
  it('a guest: gone for good', () => {
    const d = eraseCopy({ signedIn: false, unsynced: 0, onlyHere: 0 });
    expect(d).toMatch(/can’t be undone/);
    expect(d).not.toMatch(/account/);
  });

  it('signed in: the notes come back, the rest cannot', () => {
    const d = eraseCopy({ signedIn: true, unsynced: 0, onlyHere: 0 });
    expect(d).toMatch(/Your notes stay in your account and come back/);
    expect(d).toMatch(/Everything else exists only on this device and can’t be recovered/);
  });

  it('says what will really be lost: changes that never reached the account, and notes the account could not take', () => {
    const d = eraseCopy({ signedIn: true, unsynced: 2, onlyHere: 1 });
    expect(d).toMatch(/2 recent note changes couldn’t be saved to your account yet/);
    expect(d).toMatch(/1 note can’t be saved to your account/);
    expect(eraseCopy({ signedIn: true, unsynced: 1, onlyHere: 0 })).toMatch(/1 recent note change couldn’t/);
  });

  it('the row under the button agrees', () => {
    expect(eraseRowDescription(true)).toMatch(/come back from your account/);
    expect(eraseRowDescription(false)).not.toMatch(/account/);
  });
});

describe('importing a backup', () => {
  it('Replace says, for someone signed in, that notes change in the account too', () => {
    expect(importModeText('replace', true)).toMatch(/changes them there and on your other devices/);
    expect(importModeText('replace', false)).not.toMatch(/account/);
    expect(importModeText('merge', true)).toMatch(/sync to your account/);
    expect(importModeText('merge', false)).not.toMatch(/account/);
  });

  it('warns about the deleted notes only when signed in and there are some', () => {
    expect(replaceDeletesNotesWarning(true, 3)).toMatch(/3 notes here aren’t in the backup.*deletes them from your account and your other devices/);
    expect(replaceDeletesNotesWarning(true, 1)).toMatch(/1 note here isn’t in the backup.*deletes it from your account/);
    expect(replaceDeletesNotesWarning(true, 0)).toBeNull();
    expect(replaceDeletesNotesWarning(false, 5)).toBeNull();
  });
});
