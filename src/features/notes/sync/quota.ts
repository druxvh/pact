/**
 * What to tell a person whose account is full — one place for the words, so the toast, the sync badge and the sign-out dialog agree.
 *
 * "Full" is the server's quota (3,000 notes, 30 MB of note text, 100 notebooks per account; see supabase/migrations/20261221…). It is nobody's
 * mistake and nothing is lost: what doesn't fit stays on this device, everything else keeps syncing, and the held items upload by themselves
 * once something has been deleted. So the voice is calm and says (1) WHAT is full and (2) what frees room.
 */
import type { QuotaKind } from '@/features/notes/sync/model';

export const QUOTA_LIMITS = { notes: 3000, bytes: 30, notebooks: 100 } as const;

/** What is full, and how to make room — shown next to the held items. */
export function quotaMessage(kind: QuotaKind): string {
  switch (kind) {
    case 'notes':
      return `Your account holds the most notes it can (${QUOTA_LIMITS.notes.toLocaleString('en-US')}). Delete notes you no longer need and these sync by themselves.`;
    case 'bytes':
      return `The text in your account's notes adds up to its ${QUOTA_LIMITS.bytes} MB limit. Delete or shorten big notes and these sync by themselves.`;
    case 'notebooks':
      return `Your account has the most notebooks it can (${QUOTA_LIMITS.notebooks}). Delete notebooks you no longer need and these sync by themselves.`;
  }
}

type Held = { kind: 'note' | 'notebook'; reason: string; quota?: QuotaKind };

/** The kinds of "full" among some held items, in a stable order. */
export function quotaKinds(items: ReadonlyArray<Held>): QuotaKind[] {
  const seen = new Set<QuotaKind>();
  for (const i of items) if (i.reason === 'quota') seen.add(i.quota ?? 'notes');
  return (['notes', 'bytes', 'notebooks'] as const).filter((k) => seen.has(k));
}

/** One calm title + body for the toast / the badge. `null` when nothing is held for want of room. */
export function quotaNotice(items: ReadonlyArray<Held>): { title: string; body: string } | null {
  const held = items.filter((i) => i.reason === 'quota');
  if (held.length === 0) return null;
  const kinds = quotaKinds(held);
  const what = held.length === 1 ? `1 ${held[0]?.kind === 'notebook' ? 'notebook' : 'note'} isn’t` : `${held.length.toLocaleString('en-US')} items aren’t`;
  const lead = `${what} saved to your account yet and ${held.length === 1 ? 'stays' : 'stay'} on this device.`;
  return {
    title: 'Your account is full',
    body: `${lead} ${kinds.map(quotaMessage).join(' ')} Nothing is lost; you can also export a backup from Settings.`,
  };
}
