/**
 * What the Data settings say will happen — one place for the words, and the words are about what REALLY happens:
 *
 * Notes sync. Anything that changes them on this device (loading the sample workspace, restoring a backup in Replace mode) is uploaded, and a
 * note that is gone from here is deleted from the account and from every other signed-in device. So for someone who is signed in, "on this
 * device" is the wrong way to describe it; for a guest it is exactly right. Everything else (boards, chats, timer history, snapshots) really
 * does stay on this device.
 */
import { pluralize } from '@/lib/format';

export type DataCopy = { description: string; confirmLabel: string };

/** The question before "Load the sample workspace". */
export function sampleWorkspaceCopy(o: { signedIn: boolean; notes: number; hasData: boolean }): DataCopy {
  const { signedIn, notes, hasData } = o;
  if (!signedIn) {
    return hasData
      ? {
          description:
            'This replaces your current notes, boards, chats and friends on this device with example data. Export a backup first if you want to keep what you have.',
          confirmLabel: 'Replace with samples',
        }
      : { description: 'Fills pact with example notes, a board, chats and friends so you can explore everything.', confirmLabel: 'Load samples' };
  }
  if (notes > 0) {
    return {
      description: `This replaces your current notes, boards, chats and friends with example data. Your notes sync, so your ${pluralize(notes, 'note')} are also deleted from your account and your other devices, and the example notes are added to it. A safety snapshot is saved first (Settings → Data safety); export a backup if you want a copy to keep.`,
      confirmLabel: 'Replace with samples',
    };
  }
  return hasData
    ? {
        description:
          'This replaces your boards, chats and friends on this device with example data. The example notes are added to your account too, because notes sync.',
        confirmLabel: 'Replace with samples',
      }
    : {
        description:
          'Fills pact with example notes, a board, chats and friends so you can explore everything. The example notes are added to your account too, because notes sync.',
        confirmLabel: 'Load samples',
      };
}

/**
 * The question before "Erase everything". `unsynced` = note changes that never reached the account, `onlyHere` = notes the account can't take
 * (too big, or no room): the erase takes those with it, and the person should hear it.
 */
export function eraseCopy(o: { signedIn: boolean; unsynced: number; onlyHere: number }): string {
  const base = 'Notes, boards, chats, attachments, timer history, settings, your profile and every saved snapshot will be deleted from this device.';
  if (!o.signedIn) return `${base} This can’t be undone.`;
  const lines = [
    base,
    'Your notes stay in your account and come back as soon as pact reloads. Everything else exists only on this device and can’t be recovered.',
  ];
  if (o.unsynced > 0) lines.push(`${pluralize(o.unsynced, 'recent note change')} couldn’t be saved to your account yet and will be lost.`);
  if (o.onlyHere > 0)
    lines.push(
      `${pluralize(o.onlyHere, 'note')} can’t be saved to your account (too big, or no room) and ${o.onlyHere === 1 ? 'exists' : 'exist'} only here, so ${o.onlyHere === 1 ? 'it goes' : 'they go'} too.`,
    );
  lines.push('This can’t be undone.');
  return lines.join(' ');
}

/** The line under the "Erase everything" row. */
export const eraseRowDescription = (signedIn: boolean): string =>
  signedIn ? 'Resets pact to a fresh install on this device. Your notes come back from your account.' : 'Resets pact to a fresh install on this device.';

/** What the Merge / Replace switch says it does. */
export function importModeText(mode: 'merge' | 'replace', signedIn: boolean): string {
  if (mode === 'merge') {
    return `Adds what’s new, updates items where the backup’s copy is newer, and keeps everything else. Preferences stay as they are.${signedIn ? ' New and updated notes sync to your account.' : ''}`;
  }
  return `Makes this device match the backup for everything inside it. Things here that aren’t in it are removed, and older copies can overwrite newer edits.${signedIn ? ' Notes are part of your account, so this changes them there and on your other devices too.' : ''}`;
}

/** Shown on the import preview when Replace would delete notes and the person is signed in (where "removed" means removed everywhere). */
export function replaceDeletesNotesWarning(signedIn: boolean, removed: number): string | null {
  if (!signedIn || removed <= 0) return null;
  return `${pluralize(removed, 'note')} here ${removed === 1 ? 'isn’t' : 'aren’t'} in the backup. You’re signed in, so Replace deletes ${removed === 1 ? 'it' : 'them'} from your account and your other devices too. The safety copy saved first (Settings → Data safety) can bring ${removed === 1 ? 'it' : 'them'} back.`;
}
