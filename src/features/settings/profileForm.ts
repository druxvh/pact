/** The editable part of the profile in Settings (the username and email are locked, so they are not here). */
export type ProfileForm = { displayName: string; designation: string; bio: string };

/** What the form shows for a stored profile ("You" is the placeholder name, not something to edit). */
export function formFrom(me: { displayName: string; designation?: string; bio?: string }): ProfileForm {
  return { displayName: me.displayName === 'You' ? '' : me.displayName, designation: me.designation ?? '', bio: me.bio ?? '' };
}

export const sameForm = (a: ProfileForm, b: ProfileForm): boolean => a.displayName === b.displayName && a.designation === b.designation && a.bio === b.bio;

/**
 * The form after the stored profile changed from `prev` to `next` — it arrived from another device after Settings was opened, or a
 * save just landed. A form nobody has typed in follows the stored profile; one with edits keeps them (and is then "dirty" against
 * the new profile). Without this, a form opened on stale values would offer "Save changes" and write them over the newer ones.
 */
export function followStored(form: ProfileForm, prev: ProfileForm, next: ProfileForm): ProfileForm {
  return sameForm(form, prev) ? next : form;
}
