/**
 * The upload half of notes sync, with every outside dependency injected so it can be tested without a network.
 *
 * Three guarantees the old inline version didn't give:
 *   1. No stale snapshots. Local content and its dirty stamp are read together, in one tick, *per request* — never once
 *      before a series of awaits. (Otherwise an edit made while an earlier chunk was in flight would be uploaded as
 *      the old text under the new stamp, then marked "clean", and the newer text would never be sent.)
 *   2. One bad note can't block the rest. Notes the server's limits would refuse are moved to "local only" up front;
 *      if a batch is still refused for a reason attributable to its rows, it is split until the culprit is alone, and
 *      only that note is set aside. Network / server / auth failures are *not* the note's fault and still abort the
 *      whole upload for a retry.
 *      A FULL ACCOUNT (the server's note, text or notebook quota) is the same kind of refusal but not the note's fault either:
 *      what doesn't fit is set aside "for want of room" — everything else, and every deletion, still syncs — and it is put back in
 *      the queue by itself once a deletion has made room (or on the next start). Asking again note by note would be pointless once the
 *      server has said the count is full, so the rest of the new notes are set aside without a request.
 *   3. The account is re-checked before every request, so data from another account can never be sent.
 */

import {
  ackDeleted,
  ackUpload,
  buildNoteBatch,
  buildNotebookBatch,
  hasQuotaHeld,
  type Local,
  ownKey,
  type Quarantined,
  type QuotaKind,
  quarantineQuota,
  quarantineRejected,
  retryQuotaHeld,
  type SyncState,
} from '@/features/notes/sync/model';
import { quotaMessage } from '@/features/notes/sync/quota';

/**
 * `permanent` = the server refused these particular rows (row-level data/constraint error); `quota` = the account is full (see `quota`).
 * Everything else is retried later.
 */
export type SendError = { kind: 'transient' | 'permanent' | 'auth' | 'quota'; message: string; quota?: QuotaKind };

/** What the server stored: its own stamp for each row (and the `modified_at` it kept, which it may have brought back from the future). */
export type StoredRow = { id: string; modified_at?: string | null; server_modified_at?: string | null };
/** A successful request. `stored` is there when the server has its own clock (a server without the migration has none, and says nothing). */
export type SendOk = { ok: true; stored?: readonly StoredRow[] };
export type SendOutcome = SendError | SendOk | null;

const isError = (o: SendOutcome | undefined): o is SendError => !!o && 'kind' in o;
const versionsOf = (o: SendOutcome | undefined): Map<string, string> | undefined => {
  if (!o || !('ok' in o) || !o.stored) return undefined;
  const out = new Map<string, string>();
  for (const r of o.stored) if (r.server_modified_at) out.set(r.id, r.server_modified_at);
  return out;
};

export class UploadFailure extends Error {
  constructor(
    message: string,
    readonly kind: 'transient' | 'auth',
  ) {
    super(message);
    this.name = 'UploadFailure';
  }
}

/** Thrown by `guard` when the signed-in account no longer owns this data. */
export class AccountChanged extends Error {
  constructor() {
    super('The signed-in account changed.');
    this.name = 'AccountChanged';
  }
}

export type UploadDeps = {
  owner: string;
  /** A *fresh* read of the notes store — called again for every request. */
  local: () => Local;
  state: () => SyncState;
  setState: (s: SyncState) => void;
  upsert: (table: 'notebooks' | 'notes', rows: Array<Record<string, unknown>>) => Promise<SendOutcome>;
  softDelete: (table: 'notebooks' | 'notes', ids: string[], stamp: string) => Promise<SendOutcome>;
  /** Throws (e.g. `AccountChanged`) if it is no longer safe to send this account's data. */
  guard: () => void;
  onQuarantine?: (items: Quarantined[]) => void;
  /** Collects `ownKey`s of what we send, so Realtime echoes of our own writes aren't treated as another device's edits. */
  ownWrites?: Set<string>;
  chunk?: number;
};

/** The server's quota triggers raise `P0001` with one of these as the message (supabase/migrations/20261201… and 20261221…). */
const QUOTA_MESSAGES: Record<string, QuotaKind> = { quota_notes: 'notes', quota_bytes: 'bytes', quota_notebooks: 'notebooks' };

/**
 * Postgres error classes that point at the *row* (22 data exception, 23 integrity violation, 54 program limit) and HTTP 413 — and the
 * account's quotas, which are a refusal of the row too but a different story (nothing is wrong with the note: there is no room).
 */
export function classifyError(error: { code?: string; message?: string; status?: number } | null | undefined): SendError | null {
  if (!error) return null;
  const message = error.message || 'The server refused the request.';
  const code = error.code ?? '';
  const quota = code === 'P0001' ? QUOTA_MESSAGES[message.trim()] : undefined;
  if (quota) return { kind: 'quota', message, quota };
  if (/^(22|23|54)/.test(code) || error.status === 413) return { kind: 'permanent', message };
  if (error.status === 401 || error.status === 403 || code === '42501' || code === 'PGRST301' || /jwt/i.test(message)) return { kind: 'auth', message };
  return { kind: 'transient', message };
}

export async function uploadPending(deps: UploadDeps): Promise<void> {
  const size = deps.chunk ?? 100;
  const report = (q: Quarantined[]) => {
    if (q.length) deps.onQuarantine?.(q);
  };

  /** One round of everything pending. Returns whether a deletion went through (which is what can make room in a full account). */
  async function pass(): Promise<boolean> {
    const tried = new Set<string>();
    /** The server said the NOTE COUNT is full: every new note would be refused one by one, so the rest are set aside without asking. */
    let countFull = false;
    let freed = false;

    /** Set a note or notebook aside because the account is full (not because of anything about it). */
    const hold = (kind: 'note' | 'notebook', id: string, quota: QuotaKind) => {
      const message = quotaMessage(quota);
      deps.setState(quarantineQuota(deps.state(), kind, id, quota, message));
      const title = kind === 'note' ? deps.local().notes.find((n) => n.id === id)?.title : deps.local().notebooks.find((b) => b.id === id)?.name;
      report([{ kind, id, title: title ?? '', reason: 'quota', quota, message }]);
    };
    const onServer = (kind: 'note' | 'notebook', id: string) => (kind === 'note' ? deps.state().revNotes[id] : deps.state().revNotebooks[id]) !== undefined;

    async function sendRows<R extends Record<string, unknown>>(
      kind: 'note' | 'notebook',
      table: 'notebooks' | 'notes',
      rows: Array<{ id: string; stamp: string; row: R }>,
    ): Promise<void> {
      if (rows.length === 0) return;
      deps.guard();
      if (kind === 'note' && countFull) {
        // (a note the server already has is an edit, which the count never refuses)
        for (const r of rows) if (!onServer(kind, r.id)) hold(kind, r.id, 'notes');
        rows = rows.filter((r) => onServer(kind, r.id));
        if (rows.length === 0) return;
      }
      for (const r of rows) deps.ownWrites?.add(ownKey(kind, r.id, r.stamp));
      const outcome = await deps.upsert(
        table,
        rows.map((r) => ({ owner_id: deps.owner, ...r.row })),
      );
      if (!isError(outcome)) {
        // Anything the server changed on the way in (a clock far ahead is brought back) is ours too: an echo of it isn't another device's edit.
        for (const st of outcome?.stored ?? []) if (st.modified_at) deps.ownWrites?.add(ownKey(kind, st.id, st.modified_at));
        deps.setState(
          ackUpload(
            deps.state(),
            kind,
            rows.map((r) => [r.id, r.stamp] as const),
            versionsOf(outcome),
          ),
        );
        return;
      }
      const err = outcome;
      if (err.kind !== 'permanent' && err.kind !== 'quota') throw new UploadFailure(err.message, err.kind);
      const only = rows[0];
      if (rows.length === 1 && only) {
        if (err.kind === 'quota') {
          // This one doesn't fit: set it aside (it comes back by itself once there is room); the rest syncs.
          if (kind === 'note' && err.quota === 'notes') countFull = true;
          hold(kind, only.id, err.quota ?? 'notes');
          return;
        }
        // This note, on its own, is refused: set it aside so everything else can sync.
        deps.setState(quarantineRejected(deps.state(), kind, only.id, `The server refused it: ${err.message}`));
        const title = kind === 'note' ? deps.local().notes.find((n) => n.id === only.id)?.title : deps.local().notebooks.find((b) => b.id === only.id)?.name;
        report([{ kind, id: only.id, title: title ?? '', reason: 'rejected', message: `The server refused it: ${err.message}` }]);
        return;
      }
      const mid = Math.ceil(rows.length / 2);
      await sendRows(kind, table, rows.slice(0, mid));
      await sendRows(kind, table, rows.slice(mid));
    }

    // 1. notebooks first (notes reference them), then 2. notes.
    for (const [kind, table] of [
      ['notebook', 'notebooks'],
      ['note', 'notes'],
    ] as const) {
      for (;;) {
        deps.guard();
        const dirty = kind === 'note' ? deps.state().dirtyNotes : deps.state().dirtyNotebooks;
        const ids = Object.keys(dirty)
          .filter((id) => !tried.has(`${kind}:${id}`))
          .slice(0, size);
        if (ids.length === 0) break;
        for (const id of ids) tried.add(`${kind}:${id}`);
        // content and stamp are read together, right now
        const built = kind === 'note' ? buildNoteBatch(deps.local(), deps.state(), ids) : buildNotebookBatch(deps.local(), deps.state(), ids);
        deps.setState(built.state);
        report(built.quarantined);
        await sendRows(kind, table, built.rows as Array<{ id: string; stamp: string; row: Record<string, unknown> }>);
      }
    }

    // 3. deletions (soft: the row stays, marked deleted, so other devices learn about it)
    for (const [kind, table] of [
      ['note', 'notes'],
      ['notebook', 'notebooks'],
    ] as const) {
      for (;;) {
        deps.guard();
        const gone = kind === 'note' ? deps.state().goneNotes : deps.state().goneNotebooks;
        const ids = Object.keys(gone)
          .filter((id) => !tried.has(`gone:${kind}:${id}`))
          .slice(0, size);
        if (ids.length === 0) break;
        for (const id of ids) tried.add(`gone:${kind}:${id}`);
        const sent = ids.map((id) => [id, gone[id] as string] as const);
        const stamp = sent.map(([, s]) => s).reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
        const outcome = await deps.softDelete(table, ids, stamp);
        if (isError(outcome)) throw new UploadFailure(outcome.message, outcome.kind === 'auth' ? 'auth' : 'transient');
        for (const st of outcome?.stored ?? []) if (st.modified_at) deps.ownWrites?.add(ownKey(kind, st.id, st.modified_at));
        deps.setState(ackDeleted(deps.state(), kind, sent, stamp, versionsOf(outcome)));
        freed = true;
      }
    }
    return freed;
  }

  // A deletion makes room: what was set aside for want of it gets one more try right away, in this same run.
  if ((await pass()) && hasQuotaHeld(deps.state())) {
    deps.setState(retryQuotaHeld(deps.state()));
    await pass();
  }
}
