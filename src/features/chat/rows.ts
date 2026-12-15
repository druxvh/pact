import type { Message } from '@/features/chat/types';
import { ME_ID } from '@/store/useUserStore';

/** Messages from one sender this close together (the same day) share a run: tight spacing, joined corners, one avatar and one time. */
export const RUN_GAP_MS = 5 * 60_000;

/** Where a bubble sits in a run of consecutive messages from one sender. */
export type RunPosition = 'single' | 'first' | 'middle' | 'last';

/**
 * What `buildRows` needs to know of a message: who sent it and when. The simulated chats' messages and a real person's activity messages both
 * have it. An entry that stands for several messages in a row (a run of likes) starts at `createdAt` and ends at `endsAt`.
 */
export type RowItem = { id: string; senderId: string; createdAt: string; endsAt?: string };

export type Row<T extends RowItem = Message> =
  | { kind: 'date'; key: string; label: string }
  | { kind: 'msg'; key: string; m: T; position: RunPosition; showName: boolean };

export function dayLabel(d: Date, now = new Date()): string {
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

/** Do these two messages (`a` first) belong to one run? Same sender, same calendar day, less than five minutes from where `a` ends to where `b` starts. */
export function joinsRun(a: RowItem | undefined, b: RowItem | undefined): boolean {
  if (!a || !b || a.senderId !== b.senderId) return false;
  const end = a.endsAt ?? a.createdAt;
  return new Date(end).toDateString() === new Date(b.createdAt).toDateString() && Math.abs(+new Date(b.createdAt) - +new Date(end)) < RUN_GAP_MS;
}

/**
 * Insert date separators and work out each bubble's place in a run of same-sender messages. `isMine` says which side a message is on (the
 * simulated chats' "me" is `ME_ID`; a real person's thread passes the account id); sender names show only for others' messages in groups.
 */
export function buildRows<T extends RowItem>(msgs: readonly T[], isGroup: boolean, isMine: (m: T) => boolean = (m) => m.senderId === ME_ID): Row<T>[] {
  const rows: Row<T>[] = [];
  let prevDay = '';
  msgs.forEach((m, i) => {
    const d = new Date(m.createdAt);
    const day = d.toDateString();
    if (day !== prevDay) {
      rows.push({ kind: 'date', key: `d-${day}`, label: dayLabel(d) });
      prevDay = day;
    }
    const up = joinsRun(msgs[i - 1], m);
    const down = joinsRun(m, msgs[i + 1]);
    rows.push({
      kind: 'msg',
      key: m.id,
      m,
      position: up && down ? 'middle' : up ? 'last' : down ? 'first' : 'single',
      showName: isGroup && !isMine(m) && !up,
    });
  });
  return rows;
}
