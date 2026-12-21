import { describe, expect, it, vi } from 'vitest';
import { emptySyncState, LIMITS, ownKey, pendingCount, type SyncState, trackChanges } from '@/features/notes/sync/model';
import { AccountChanged, classifyError, type SendError, type UploadDeps, UploadFailure, uploadPending } from '@/features/notes/sync/uploader';
import type { Note, Notebook } from '@/features/notes/types';

const T = (n: number) => new Date(Date.UTC(2026, 10, 16, 12, 0, n)).toISOString();
const nb = (id: string): Notebook => ({ id, name: id, memberIds: ['local-user'], nextNumber: 1, createdAt: T(0) });
const note = (id: string, over: Partial<Note> = {}): Note => ({
  id,
  notebookId: 'nb1',
  number: 1,
  title: id,
  body: id,
  pinned: false,
  assigneeId: null,
  createdAt: T(0),
  updatedAt: T(0),
  ...over,
});

type Sent = { table: string; rows: Array<Record<string, unknown>> };

/** A tiny in-memory "app + server": the local store, the bookkeeping, and a fake upsert endpoint. */
function setup(initial: { notes: Note[]; dirty: Record<string, string>; chunk?: number; stamp?: SyncState }) {
  const app = { notebooks: [nb('nb1')], notes: initial.notes };
  let state: SyncState = { ...(initial.stamp ?? emptySyncState('u')), dirtyNotebooks: { nb1: T(1) }, dirtyNotes: initial.dirty };
  const sent: Sent[] = [];
  const serverRows = new Map<string, Record<string, unknown>>();
  const ownWrites = new Set<string>();
  const hooks = { onUpsert: undefined as undefined | ((s: Sent) => void), reject: (_s: Sent): SendError | null => null, guard: () => {} };
  const deps: UploadDeps = {
    owner: 'u',
    local: () => ({ notebooks: app.notebooks, notes: app.notes }),
    state: () => state,
    setState: (s) => {
      state = s;
    },
    guard: () => hooks.guard(),
    ownWrites,
    chunk: initial.chunk,
    onQuarantine: vi.fn(),
    upsert: async (table, rows) => {
      const s = { table, rows };
      sent.push(s);
      await Promise.resolve();
      hooks.onUpsert?.(s);
      const err = hooks.reject(s);
      if (err) return err;
      for (const r of rows) serverRows.set(`${table}:${String(r.id)}`, r);
      return null;
    },
    softDelete: vi.fn(async () => null),
  };
  /** The user edits a note while a request is in flight (the store changes and the engine's subscriber records it). */
  const edit = (id: string, body: string, at: string) => {
    const prev = { notebooks: app.notebooks, notes: app.notes };
    app.notes = app.notes.map((n) => (n.id === id ? { ...n, body, updatedAt: at } : n));
    state = trackChanges(state, prev, { notebooks: app.notebooks, notes: app.notes }, at);
  };
  return { app, deps, sent, serverRows, ownWrites, hooks, edit, state: () => state };
}

describe('uploadPending', () => {
  it('sends notebooks before notes, then clears what was dirty and remembers the server stamps', async () => {
    const t = setup({ notes: [note('a'), note('b')], dirty: { a: T(2), b: T(3) } });
    await uploadPending(t.deps);
    expect(t.sent.map((s) => s.table)).toEqual(['notebooks', 'notes']);
    expect(t.sent[1]?.rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(t.sent[1]?.rows[0]).toMatchObject({ owner_id: 'u', modified_at: T(2), deleted_at: null });
    expect(pendingCount(t.state())).toBe(0);
    expect(t.state().revNotes).toEqual({ a: T(2), b: T(3) });
    expect(t.ownWrites.has(ownKey('note', 'a', T(2)))).toBe(true);
  });

  describe('never sends a stale snapshot', () => {
    it('an edit made while an EARLIER chunk is in flight goes out as the new text, not the old text under the new stamp', async () => {
      const t = setup({ notes: [note('a'), note('b')], dirty: { a: T(2), b: T(3) }, chunk: 1 });
      // notebook request, then note "a" in its own chunk — while "a" is in flight the user edits "b"
      t.hooks.onUpsert = (s) => {
        if (s.table === 'notes' && s.rows[0]?.id === 'a') t.edit('b', 'b EDITED', T(10));
      };
      await uploadPending(t.deps);
      const bRows = t.sent.filter((s) => s.table === 'notes' && s.rows[0]?.id === 'b').flatMap((s) => s.rows);
      expect(bRows).toHaveLength(1);
      expect(bRows[0]).toMatchObject({ body: 'b EDITED', modified_at: T(10) }); // text and stamp belong together
      expect(t.serverRows.get('notes:b')).toMatchObject({ body: 'b EDITED' });
      expect(pendingCount(t.state())).toBe(0);
    });

    it('an edit made while a note is itself in flight keeps it dirty, so the newer text uploads next', async () => {
      const t = setup({ notes: [note('a')], dirty: { a: T(2) } });
      t.hooks.onUpsert = (s) => {
        if (s.table === 'notes') t.edit('a', 'a EDITED', T(10));
      };
      await uploadPending(t.deps);
      expect(t.state().dirtyNotes.a).toBe(T(10)); // not cleared: the stamp changed under the request
      expect(t.serverRows.get('notes:a')).toMatchObject({ body: 'a' }); // the server has the older text so far…
      t.hooks.onUpsert = undefined;
      await uploadPending(t.deps);
      expect(t.serverRows.get('notes:a')).toMatchObject({ body: 'a EDITED', modified_at: T(10) }); // …and then the newer one
      expect(pendingCount(t.state())).toBe(0);
    });
  });

  describe('one bad note cannot block the rest', () => {
    it('a note over the size limit is set aside before sending, and everything else syncs', async () => {
      const big = note('big', { body: 'x'.repeat(LIMITS.body + 1) });
      const t = setup({ notes: [note('a'), big, note('b')], dirty: { a: T(2), big: T(3), b: T(4) } });
      await uploadPending(t.deps);
      expect(t.sent.flatMap((s) => (s.table === 'notes' ? s.rows.map((r) => r.id) : []))).toEqual(['a', 'b']);
      expect(t.state().localOnlyNotes.big).toMatchObject({ reason: 'too-large' });
      expect(pendingCount(t.state())).toBe(0);
      expect(t.deps.onQuarantine).toHaveBeenCalledWith([expect.objectContaining({ id: 'big', reason: 'too-large' })]);
    });

    it('a batch the server refuses for one row is split until only that row is set aside', async () => {
      const notes = Array.from({ length: 9 }, (_, i) => note(`n${i}`));
      const t = setup({ notes, dirty: Object.fromEntries(notes.map((n, i) => [n.id, T(2 + i)])) });
      t.hooks.reject = (s) => (s.rows.some((r) => r.id === 'n4') ? { kind: 'permanent', message: 'violates check constraint' } : null);
      await uploadPending(t.deps);
      expect([...t.serverRows.keys()].filter((k) => k.startsWith('notes:')).sort()).toEqual(
        notes
          .filter((n) => n.id !== 'n4')
          .map((n) => `notes:${n.id}`)
          .sort(),
      );
      expect(t.state().localOnlyNotes.n4).toMatchObject({ reason: 'rejected' });
      expect(t.state().dirtyNotes).toEqual({});
      expect(t.sent.length).toBeLessThan(20); // bisecting, not one request per note
      expect(t.deps.onQuarantine).toHaveBeenCalledWith([expect.objectContaining({ id: 'n4', reason: 'rejected' })]);
    });

    it('a failure that is not about the rows (network, server, schema) is retried later and quarantines nothing', async () => {
      for (const err of [
        { kind: 'transient', message: 'Failed to fetch' },
        { kind: 'auth', message: 'JWT expired' },
      ] as const) {
        const t = setup({ notes: [note('a'), note('b')], dirty: { a: T(2), b: T(3) } });
        t.hooks.reject = (s) => (s.table === 'notes' ? err : null);
        await expect(uploadPending(t.deps)).rejects.toBeInstanceOf(UploadFailure);
        expect(t.state().dirtyNotes).toEqual({ a: T(2), b: T(3) });
        expect(t.state().localOnlyNotes).toEqual({});
      }
    });
  });

  describe('a full account', () => {
    const quota = (q: 'notes' | 'bytes' | 'notebooks'): SendError => ({ kind: 'quota', quota: q, message: `quota_${q}` });

    it('sets aside the notes that do not fit (and only those), reports them as "for want of room", and syncs the rest', async () => {
      const notes = Array.from({ length: 6 }, (_, i) => note(`n${i}`));
      const t = setup({ notes, dirty: Object.fromEntries(notes.map((n, i) => [n.id, T(2 + i)])) });
      let room = 2; // the account has room for two more notes
      t.hooks.reject = (s) => {
        if (s.table !== 'notes') return null;
        if (s.rows.length > room) return quota('notes'); // (the whole request is refused when it doesn't fit)
        room -= s.rows.length;
        return null;
      };
      await uploadPending(t.deps); // does not throw: nothing to retry in a loop
      expect([...t.serverRows.keys()].filter((k) => k.startsWith('notes:'))).toHaveLength(2);
      const held = Object.entries(t.state().localOnlyNotes);
      expect(held).toHaveLength(4);
      expect(held.every(([, o]) => o.reason === 'quota' && o.quota === 'notes')).toBe(true);
      expect(t.state().dirtyNotes).toEqual({});
      expect(pendingCount(t.state())).toBe(0); // nothing is "waiting": no retry loop, no spinner
      expect(t.deps.onQuarantine).toHaveBeenCalledWith([expect.objectContaining({ reason: 'quota', quota: 'notes' })]);
    });

    it('once the count is known to be full, the remaining NEW notes are set aside without a request each — edits of notes the server has still go through', async () => {
      const notes = [...Array.from({ length: 30 }, (_, i) => note(`new${i}`)), note('old')];
      const t = setup({
        notes,
        dirty: Object.fromEntries(notes.map((n, i) => [n.id, T(2 + i)])),
        stamp: { ...emptySyncState('u'), revNotes: { old: T(1) } }, // the server already has "old"
      });
      t.hooks.reject = (s) => (s.table === 'notes' && s.rows.some((r) => String(r.id).startsWith('new')) ? quota('notes') : null);
      await uploadPending(t.deps);
      expect(t.serverRows.has('notes:old')).toBe(true);
      expect(Object.keys(t.state().localOnlyNotes)).toHaveLength(30);
      expect(t.sent.filter((s) => s.table === 'notes').length).toBeLessThanOrEqual(9); // ~log2(31) to find the wall, then no more asking
    });

    it('a note too big for the account’s text allowance is set aside on its own, smaller ones still go', async () => {
      const notes = [note('small1'), note('big', { body: 'x'.repeat(5000) }), note('small2')];
      const t = setup({ notes, dirty: { small1: T(2), big: T(3), small2: T(4) } });
      t.hooks.reject = (s) => (s.rows.some((r) => r.id === 'big') ? quota('bytes') : null);
      await uploadPending(t.deps);
      expect(Object.keys(t.state().localOnlyNotes)).toEqual(['big']);
      expect(t.state().localOnlyNotes.big).toMatchObject({ reason: 'quota', quota: 'bytes' });
      expect(t.serverRows.has('notes:small1') && t.serverRows.has('notes:small2')).toBe(true);
    });

    it('a deletion still goes through while notes are being refused, and the room it makes is used in the same run', async () => {
      const notes = [note('a'), note('b')];
      const t = setup({
        notes,
        dirty: { a: T(2), b: T(3) },
        stamp: { ...emptySyncState('u'), goneNotes: { old: T(1) }, revNotes: { old: T(0) } },
      });
      let deleted = false;
      t.hooks.reject = (s) => (s.table === 'notes' && !deleted ? quota('notes') : null); // full until "old" is deleted
      (t.deps.softDelete as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        deleted = true;
        return null;
      });
      await uploadPending(t.deps);
      expect(t.deps.softDelete).toHaveBeenCalledWith('notes', ['old'], T(1));
      expect(t.serverRows.has('notes:a') && t.serverRows.has('notes:b')).toBe(true); // held first, sent after the deletion
      expect(t.state().localOnlyNotes).toEqual({});
      expect(t.state().goneNotes).toEqual({});
    });

    it('a notebook over the account’s notebook allowance is set aside as a notebook, not as a note', async () => {
      const t = setup({ notes: [], dirty: {} });
      t.hooks.reject = (s) => (s.table === 'notebooks' ? quota('notebooks') : null);
      await uploadPending(t.deps);
      expect(t.state().localOnlyNotebooks.nb1).toMatchObject({ reason: 'quota', quota: 'notebooks' });
      expect(t.state().dirtyNotebooks).toEqual({});
    });
  });

  it('remembers the server’s own stamp for what it stored (not the device’s), and counts the server’s spelling of modified_at as an echo of our own', async () => {
    const t = setup({ notes: [note('a')], dirty: { a: T(2) } });
    t.deps.upsert = async (table, rows) => {
      t.sent.push({ table, rows });
      return {
        ok: true,
        stored: rows.map((r) => ({ id: String(r.id), modified_at: '2026-11-16T12:00:02.5+00:00', server_modified_at: '2026-11-16T12:00:09.25+00:00' })),
      };
    };
    await uploadPending(t.deps);
    expect(t.state().revNotes.a).toBe('2026-11-16T12:00:09.25+00:00');
    expect(t.state().revNotebooks.nb1).toBe('2026-11-16T12:00:09.25+00:00');
    expect(t.ownWrites.has(ownKey('note', 'a', '2026-11-16T12:00:02.500Z'))).toBe(true);
  });

  it('checks the account before every request and sends nothing once it has changed', async () => {
    const t = setup({ notes: [note('a')], dirty: { a: T(2) } });
    let calls = 0;
    t.hooks.guard = () => {
      if (++calls > 2) throw new AccountChanged(); // fine for the first request, then another tab signs in as someone else
    };
    await expect(uploadPending(t.deps)).rejects.toBeInstanceOf(AccountChanged);
    expect(t.sent.map((s) => s.table)).toEqual(['notebooks']); // the notes were never sent
    expect(t.state().dirtyNotes.a).toBe(T(2));
  });

  it('sends nothing at all if the account is already wrong', async () => {
    const t = setup({ notes: [note('a')], dirty: { a: T(2) } });
    t.hooks.guard = () => {
      throw new AccountChanged();
    };
    await expect(uploadPending(t.deps)).rejects.toBeInstanceOf(AccountChanged);
    expect(t.sent).toHaveLength(0);
  });

  describe('deletions', () => {
    it('are reported with their stamp and cleared when acknowledged', async () => {
      const t = setup({ notes: [], dirty: {} });
      t.deps.setState({ ...t.state(), dirtyNotebooks: {}, goneNotes: { x: T(5), y: T(7) } });
      await uploadPending(t.deps);
      expect(t.deps.softDelete).toHaveBeenCalledWith('notes', ['x', 'y'], T(7));
      expect(t.state().goneNotes).toEqual({});
      expect(t.state().revNotes).toEqual({ x: T(7), y: T(7) });
    });

    it('a failed report is retried, not forgotten', async () => {
      const t = setup({ notes: [], dirty: {} });
      t.deps.setState({ ...t.state(), dirtyNotebooks: {}, goneNotes: { x: T(5) } });
      (t.deps.softDelete as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ kind: 'transient', message: 'offline' });
      await expect(uploadPending(t.deps)).rejects.toBeInstanceOf(UploadFailure);
      expect(t.state().goneNotes).toEqual({ x: T(5) });
    });
  });
});

describe('classifyError', () => {
  it('blames the row only for data / integrity / limit errors', () => {
    expect(classifyError(null)).toBeNull();
    expect(classifyError({ code: '23514', message: 'check' })?.kind).toBe('permanent');
    expect(classifyError({ code: '22001', message: 'too long' })?.kind).toBe('permanent');
    expect(classifyError({ code: '23503', message: 'fk' })?.kind).toBe('permanent');
    expect(classifyError({ message: 'too big', status: 413 })?.kind).toBe('permanent');
    expect(classifyError({ code: '42501', message: 'rls' })?.kind).toBe('auth');
    expect(classifyError({ message: 'JWT expired', status: 401 })?.kind).toBe('auth');
    expect(classifyError({ code: '', message: 'TypeError: Failed to fetch' })?.kind).toBe('transient');
    expect(classifyError({ code: 'PGRST204', message: 'column missing' })?.kind).toBe('transient');
    expect(classifyError({ message: 'x', status: 503 })?.kind).toBe('transient');
  });

  it('recognises the account quotas (a refusal of the row that is not the row’s fault) and says which one', () => {
    expect(classifyError({ code: 'P0001', message: 'quota_notes' })).toMatchObject({ kind: 'quota', quota: 'notes' });
    expect(classifyError({ code: 'P0001', message: 'quota_bytes' })).toMatchObject({ kind: 'quota', quota: 'bytes' });
    expect(classifyError({ code: 'P0001', message: 'quota_notebooks' })).toMatchObject({ kind: 'quota', quota: 'notebooks' });
    expect(classifyError({ code: 'P0001', message: ' quota_notes ' })?.kind).toBe('quota');
  });

  it('does not take any other P0001 (a raised exception) for a quota — those stay retryable', () => {
    expect(classifyError({ code: 'P0001', message: 'something else broke' })?.kind).toBe('transient');
    expect(classifyError({ code: '', message: 'quota_notes' })?.kind).toBe('transient');
  });
});
