/**
 * Two devices and one server, end to end through the real model and uploader (only the network is fake):
 * the scenarios where the old last-write-wins sync silently threw an edit away — and the ones where a device's own clock (late uploads,
 * the wrong time) hid its rows from the others. The fake server stamps every write with ITS clock, in Postgres's spelling
 * (`…T12:00:07.5+00:00`: microseconds, no trailing zeros, `+00:00`), keeps `modified_at` no more than five minutes ahead of itself, drops the
 * text of what is deleted and enforces a note quota, like supabase/migrations/20261221000000_notes_sync_fixes.sql. `legacy` is a server
 * that hasn't had that migration (no server stamp at all): everything must still work, as it always did.
 */
import { describe, expect, it } from 'vitest';
import {
  emptySyncState,
  LIMITS,
  mergeRemote,
  type NotebookRow,
  type NoteRow,
  pendingCount,
  type SyncState,
  settleAtStart,
  stampMicros,
  trackChanges,
} from '@/features/notes/sync/model';
import { type SendOutcome, uploadPending } from '@/features/notes/sync/uploader';
import type { Note, Notebook } from '@/features/notes/types';

type Row = (NoteRow | NotebookRow) & { owner_id?: string };

const BASE = Date.UTC(2026, 10, 17, 12, 0, 0);
const iso = (sec: number) => new Date(BASE + sec * 1000).toISOString();
/** Postgres's spelling of an instant (microseconds since 1970): `2026-11-17T12:00:07.5+00:00` — fraction without trailing zeros, `+00:00`. */
const pgTs = (micros: number) => {
  const whole = Math.floor(micros / 1_000_000);
  const sub = String(micros - whole * 1_000_000)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return `${new Date(whole * 1000).toISOString().slice(0, 19)}${sub ? `.${sub}` : ''}+00:00`;
};
/** The stamp a pull is cut by on this server. */
const stampOf = (r: Row, legacy: boolean) => (legacy ? r.modified_at : (r.server_modified_at as string));

type Options = { legacy?: boolean; maxNotes?: number };

function world(opts: Options = {}) {
  let t = 0; // real time, in seconds
  const nowMicros = () => stampMicros(iso(t));
  const tables: Record<'notes' | 'notebooks', Map<string, Row>> = { notes: new Map(), notebooks: new Map() };
  let nextMicro = 0;

  function store(table: 'notes' | 'notebooks', row: Row, patch: Partial<Row> = {}): { id: string; modified_at: string; server_modified_at?: string } {
    const prev = tables[table].get(row.id);
    const merged = { ...row, ...patch } as Row;
    if (opts.legacy) {
      tables[table].set(row.id, merged);
      return { id: row.id, modified_at: merged.modified_at };
    }
    const prevStamp = prev?.server_modified_at ? stampMicros(prev.server_modified_at) : 0;
    const stamp = Math.max(nowMicros() + ++nextMicro, prevStamp + 1);
    const modified = Math.min(stampMicros(merged.modified_at), nowMicros() + 5 * 60 * 1_000_000);
    const stored = { ...merged, modified_at: pgTs(modified), server_modified_at: pgTs(stamp) } as Row;
    tables[table].set(row.id, stored);
    return { id: row.id, modified_at: stored.modified_at, server_modified_at: stored.server_modified_at as string };
  }

  const liveNotes = () => [...tables.notes.values()].filter((r) => !r.deleted_at).length;

  const server = {
    upsert: async (table: 'notes' | 'notebooks', rows: Array<Record<string, unknown>>): Promise<SendOutcome> => {
      if (table === 'notes' && rows.some((r) => String(r.body).length > LIMITS.body))
        return { kind: 'permanent', message: 'check constraint notes_body_length' };
      if (table === 'notes' && opts.maxNotes !== undefined) {
        let live = liveNotes(); // the whole batch is refused at the first note that doesn't fit
        for (const r of rows) {
          const prev = tables.notes.get(String(r.id));
          if (prev && !prev.deleted_at) continue;
          if (live >= opts.maxNotes) return { kind: 'quota', quota: 'notes', message: 'quota_notes' };
          live++;
        }
      }
      const stored = rows.map((r) => store(table, r as unknown as Row));
      return opts.legacy ? null : { ok: true, stored };
    },
    softDelete: async (table: 'notes' | 'notebooks', ids: string[], stamp: string): Promise<SendOutcome> => {
      const stored: Array<{ id: string; modified_at: string; server_modified_at?: string }> = [];
      for (const id of ids) {
        const row = tables[table].get(id);
        if (row)
          stored.push(store(table, row, { deleted_at: stamp, modified_at: stamp, ...(table === 'notes' ? { title: '', body: '' } : null) } as Partial<Row>));
      }
      return opts.legacy ? null : { ok: true, stored };
    },
    /** What a pull from `cursor` returns. */
    since: (cursor: string | null) => {
      const after = (r: Row) => {
        if (!cursor) return true;
        return stampMicros(stampOf(r, !!opts.legacy)) > stampMicros(cursor);
      };
      return {
        notebooks: [...tables.notebooks.values()].filter(after) as NotebookRow[],
        notes: [...tables.notes.values()].filter(after) as NoteRow[],
      };
    },
  };
  function device({ skew = 0, notebookId = 'nb1' }: { skew?: number; notebookId?: string } = {}) {
    const dclock = () => iso(++t + skew); // this device's clock: real time, plus however wrong it is
    let notebooks: Notebook[] = [{ id: notebookId, name: 'Personal', memberIds: ['local-user'], nextNumber: 1, createdAt: dclock() }];
    let notes: Note[] = [];
    let state: SyncState = emptySyncState('u');
    const own = new Set<string>();
    const conflicts: string[] = [];
    const apply = (next: { notebooks: Notebook[]; notes: Note[] }) => {
      const prev = { notebooks, notes };
      notebooks = next.notebooks;
      notes = next.notes;
      state = trackChanges(state, prev, next, dclock());
    };
    return {
      get notes() {
        return notes;
      },
      get notebooks() {
        return notebooks;
      },
      get state() {
        return state;
      },
      conflicts,
      clock: dclock,
      add(id: string, title: string, body: string) {
        const stamp = dclock();
        apply({
          notebooks,
          notes: [...notes, { id, notebookId, number: notes.length + 1, title, body, pinned: false, assigneeId: null, createdAt: stamp, updatedAt: stamp }],
        });
      },
      edit(id: string, body: string) {
        apply({ notebooks, notes: notes.map((n) => (n.id === id ? { ...n, body, updatedAt: dclock() } : n)) });
      },
      remove(id: string) {
        apply({ notebooks, notes: notes.filter((n) => n.id !== id) });
      },
      /** Signing in on this device: the account's bookkeeping starts empty (whatever is here was never uploaded to it). */
      signIn() {
        state = emptySyncState('u');
      },
      /** The engine's own start: nothing to ask of the server. */
      startUp(queueUnknown = true) {
        state = settleAtStart({ notebooks, notes }, state, dclock(), { queueUnknown });
      },
      /** Reading is incremental once this device has read everything (the engine's rule), with the same few seconds of overlap. */
      async pull(full = false) {
        const cursor = opts.legacy ? state.cursor : state.serverCursor;
        const readAll = full || cursor === null;
        const from = readAll ? null : opts.legacy ? cursor : new Date(stampMicros(cursor as string) / 1000 - 15_000).toISOString();
        const m = mergeRemote({ notebooks, notes }, state, server.since(from), { full: readAll, now: dclock(), ownWrites: own, label: () => 'Nov 17' });
        state = m.state;
        notebooks = m.local.notebooks;
        notes = m.local.notes;
        conflicts.push(...m.conflicts.map((c) => `${c.kind}:${c.noteId}`));
      },
      /** A row handed over by Realtime, on its own. */
      realtime(table: 'notes' | 'notebooks', row: Row) {
        const remote = table === 'notes' ? { notebooks: [], notes: [row as NoteRow] } : { notebooks: [row as NotebookRow], notes: [] };
        const m = mergeRemote({ notebooks, notes }, state, remote, { full: false, now: dclock(), ownWrites: own, advanceCursor: false });
        state = m.state;
        notebooks = m.local.notebooks;
        notes = m.local.notes;
      },
      async push() {
        await uploadPending({
          owner: 'u',
          local: () => ({ notebooks, notes }),
          state: () => state,
          setState: (s) => {
            state = s;
          },
          guard: () => {},
          ownWrites: own,
          upsert: server.upsert,
          softDelete: server.softDelete,
        });
      },
      async sync() {
        await this.pull();
        await this.push();
      },
    };
  }
  return { device, tables, server, tick: (s = 1) => (t += s) };
}

const bodies = (d: { notes: Note[] }) => d.notes.map((n) => `${n.title}|${n.body}`).sort();

/** Both devices sync until nothing is left to exchange. */
async function settle(...devices: Array<ReturnType<ReturnType<typeof world>['device']>>) {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.sync();
}

describe.each([
  { name: 'a server with its own clock', opts: {} },
  { name: 'a server without the migration (device clocks only)', opts: { legacy: true } },
])('two devices, one server — $name', ({ opts }) => {
  it('both edit the same note offline: nothing is lost, and both devices end up identical', async () => {
    const w = world(opts);
    const a = w.device();
    const b = w.device();
    a.add('n1', 'Plan', 'v1');
    await settle(a, b);
    expect(bodies(b)).toEqual(['Plan|v1']);

    a.edit('n1', 'A was here'); // both go offline and edit…
    b.edit('n1', 'B was here');
    await a.sync(); // …A reconnects first
    await b.sync(); // …then B: its edit conflicts with what A already uploaded
    await settle(a, b);

    expect(bodies(a)).toEqual(bodies(b));
    const all = bodies(a).join('\n');
    expect(all).toContain('A was here');
    expect(all).toContain('B was here');
    expect(a.notes).toHaveLength(2);
    expect(a.notes.some((n) => n.title === 'Plan (conflict copy, Nov 17)')).toBe(true);
    expect(b.conflicts.length + a.conflicts.length).toBeGreaterThan(0);
    expect(pendingCount(a.state) + pendingCount(b.state)).toBe(0);
  });

  it('edit here, delete there: the edit survives on both devices (whoever syncs first)', async () => {
    for (const deleterFirst of [true, false]) {
      const w = world(opts);
      const a = w.device();
      const b = w.device();
      a.add('n1', 'Plan', 'v1');
      await settle(a, b);
      a.edit('n1', 'important edit');
      b.remove('n1');
      if (deleterFirst) {
        await b.sync();
        await a.sync();
      } else {
        await a.sync();
        await b.sync();
      }
      await settle(a, b);
      expect(bodies(a), `deleterFirst=${deleterFirst}`).toEqual(['Plan|important edit']);
      expect(bodies(b), `deleterFirst=${deleterFirst}`).toEqual(['Plan|important edit']);
    }
  });

  it('a delete that nobody contested still deletes everywhere', async () => {
    const w = world(opts);
    const a = w.device();
    const b = w.device();
    a.add('n1', 'Plan', 'v1');
    a.add('n2', 'Other', 'x');
    await settle(a, b);
    b.remove('n1');
    await settle(a, b);
    expect(bodies(a)).toEqual(['Other|x']);
    expect(bodies(b)).toEqual(['Other|x']);
  });

  it('an offline backlog on one device merges with changes on the other without losing either side', async () => {
    const w = world(opts);
    const a = w.device();
    const b = w.device();
    a.add('n1', 'One', '1');
    a.add('n2', 'Two', '2');
    a.add('n3', 'Three', '3');
    await settle(a, b);
    // A offline: edits One, deletes Two, creates Four.  B online: edits One and Three, creates Five.
    a.edit('n1', 'one (A)');
    a.remove('n2');
    a.add('n4', 'Four', '4');
    b.edit('n1', 'one (B)');
    b.edit('n3', 'three (B)');
    b.add('n5', 'Five', '5');
    await b.sync();
    await a.sync();
    await settle(a, b);
    expect(bodies(a)).toEqual(bodies(b));
    const all = bodies(a);
    expect(all).toContain('Four|4');
    expect(all).toContain('Five|5');
    expect(all).toContain('Three|three (B)');
    expect(all).not.toContain('Two|2');
    expect(all.join('\n')).toContain('one (A)');
    expect(all.join('\n')).toContain('one (B)');
  });

  it('a note over the server limit is kept on its device, warns, and never blocks the rest', async () => {
    const w = world(opts);
    const a = w.device();
    const b = w.device();
    a.add('small1', 'Small', 'a');
    a.add('huge', 'Huge', 'x'.repeat(LIMITS.body + 1));
    a.add('small2', 'Small too', 'b');
    await settle(a, b);
    expect(bodies(b)).toEqual(['Small too|b', 'Small|a']); // the rest synced
    expect(a.notes.map((n) => n.id)).toContain('huge'); // …and the big one is still on its own device
    expect(Object.keys(a.state.localOnlyNotes)).toEqual(['huge']);
    expect(pendingCount(a.state)).toBe(0); // so the badge doesn't claim there is something waiting forever
    a.edit('small1', 'a2');
    await settle(a, b);
    expect(bodies(b)).toContain('Small|a2'); // and syncing keeps working afterwards
  });
});

describe('the server’s clock orders the pull, not the device’s', () => {
  it('a device that edits offline and uploads LATER is seen by a device that has already moved on', async () => {
    const w = world();
    const a = w.device();
    const b = w.device();
    a.add('n1', 'Plan', 'v1');
    b.add('n2', 'Other', 'x');
    await settle(a, b);
    a.edit('n1', 'edited on the train'); // stamped now … then A is offline for an hour
    w.tick(3600);
    b.edit('n2', 'B kept working'); // B uploads later by the clock on the wall, but its edit is NEWER than A's
    await b.sync();
    await b.sync(); // B's cursor is now an hour past A's edit
    await a.sync(); // A is back: its older edit goes up
    await b.sync();
    // by the device clock A's row is older than B's cursor and B would never ask for it again
    expect(bodies(b)).toEqual(['Other|B kept working', 'Plan|edited on the train']);
    expect(bodies(a)).toEqual(bodies(b));
  });

  it('…and the same for a note that did not exist before: created offline, uploaded an hour later', async () => {
    const w = world();
    const a = w.device();
    const b = w.device();
    await settle(a, b);
    a.add('late', 'Made on the plane', 'text'); // A offline
    w.tick(3600);
    b.add('fresh', 'Made later', 'y');
    await settle(b); // B moves on, incremental from here
    await a.sync();
    await b.sync();
    expect(bodies(b)).toEqual(['Made later|y', 'Made on the plane|text']);
  });

  it('a device whose clock is a day AHEAD cannot make others ignore it, and does not ignore them either', async () => {
    const w = world();
    const fast = w.device({ skew: 86_400 });
    const right = w.device();
    fast.add('n1', 'Plan', 'v1');
    await settle(fast, right);
    expect(bodies(right)).toEqual(['Plan|v1']);

    fast.edit('n1', 'fast edit'); // stamped a day in the future by its own clock…
    await fast.sync();
    await right.sync();
    expect(bodies(right)).toEqual(['Plan|fast edit']);
    // …but the server brought that stamp back to its own time, so a later edit on the right device is not "older":
    w.tick(60);
    right.edit('n1', 'right edit, later');
    await right.sync();
    await fast.sync(); // the fast device remembers the server's version, not its own day-ahead stamp: it takes the new text
    await settle(fast, right);
    expect(bodies(fast)).toEqual(['Plan|right edit, later']);
    expect(bodies(right)).toEqual(['Plan|right edit, later']);
    expect(fast.conflicts).toEqual([]);
    // and what it remembers is on the server's clock (not a day ahead)
    const seen = stampMicros(fast.state.revNotes.n1 as string);
    expect(seen).toBeLessThan(stampMicros(iso(3 * 3600)));
  });

  it('a device whose clock is a day BEHIND still has its edits seen', async () => {
    const w = world();
    const slow = w.device({ skew: -86_400 });
    const right = w.device();
    right.add('n1', 'Plan', 'v1');
    await settle(slow, right);
    slow.edit('n1', 'slow edit');
    await settle(slow, right);
    // (a clock a day behind loses a conflict it shouldn't have — but it is never invisible: the row is new on the server)
    expect(bodies(right).join('\n')).toContain('slow edit');
  });

  it('reading what was just read again (the overlap) changes nothing', async () => {
    const w = world();
    const a = w.device();
    const b = w.device();
    a.add('n1', 'Plan', 'v1');
    await settle(a, b);
    const before = JSON.stringify([b.notes, b.state.revNotes, b.conflicts]);
    for (let i = 0; i < 3; i++) await b.pull(); // incremental, each reads the last 15 s again
    expect(JSON.stringify([b.notes, b.state.revNotes, b.conflicts])).toBe(before);
    expect(b.conflicts).toEqual([]);
  });

  it('a row that was committed just after a later one (a stamp from before the cursor) is still read, thanks to the overlap', async () => {
    const w = world();
    const a = w.device();
    const b = w.device();
    await settle(a, b);
    a.add('slow', 'Committed late', 'x');
    await a.push();
    const slow = w.tables.notes.get('slow') as Row;
    w.tables.notes.delete('slow'); // (the server only makes A's row visible after B has already read the next one)
    b.add('quick', 'Quick', 'y');
    await settle(b); // B uploaded and read back its own row: its cursor is at that stamp
    const quick = w.tables.notes.get('quick') as Row;
    w.tables.notes.set('slow', { ...slow, server_modified_at: pgTs(stampMicros(quick.server_modified_at as string) - 5_000_000) });
    await b.pull(); // incremental: reads from 15 s before the cursor, so the 5 s older row is inside it
    expect(bodies(b)).toContain('Committed late|x');
  });

  it('a row handed over by Realtime does not hide an older row this device was never handed (a parked channel, a dropped connection)', async () => {
    const w = world();
    const a = w.device();
    const b = w.device();
    await settle(a, b);
    a.add('early', 'Written first', '1');
    await a.push();
    w.tick(60); // (a minute later: further back than the overlap reaches)
    a.add('late', 'Written second', '2');
    await a.push();
    b.realtime('notes', w.tables.notes.get('late') as Row); // only the second one reaches B live
    expect(bodies(b)).toEqual(['Written second|2']);
    await b.pull(); // the next read still starts before "early"
    expect(bodies(b)).toEqual(['Written first|1', 'Written second|2']);
  });

  it('an echo of your own write that beats the reply (Postgres’s spelling of the stamp) is not another device’s edit: no conflict copy of your own text', async () => {
    const w = world();
    const a = w.device();
    a.add('n1', 'Plan', 'first');
    const real = w.server.upsert;
    w.server.upsert = async (table, rows) => {
      const out = await real(table, rows); // the server has stored it …
      if (table === 'notes') {
        a.edit('n1', 'first and more'); // … typing goes on while the reply is on its way …
        await a.pull(); // … and Realtime hands the row back first: `…07.5+00:00`, not the `…07.500Z` we sent
      }
      return out;
    };
    await a.push();
    expect(a.conflicts).toEqual([]);
    expect(a.notes).toHaveLength(1);
    expect(bodies(a)).toEqual(['Plan|first and more']);
    w.server.upsert = real;
    await a.push(); // the newer text goes up
    await a.pull();
    expect(a.notes).toHaveLength(1);
    expect((w.tables.notes.get('n1') as NoteRow | undefined)?.body).toBe('first and more');
    expect(a.conflicts).toEqual([]);
  });
});

describe('a first sign-in, with a guest’s notes', () => {
  it('keeps the notes the server has never heard of when the account deleted their notebook elsewhere, and uploads them', async () => {
    const w = world();
    // The account: its default notebook was deleted on another device, and it has one other notebook.
    const t0 = iso(1);
    const nbRow = (id: string, name: string) => ({ owner_id: 'u', id, name, next_number: 1, created_at: t0, modified_at: t0, deleted_at: null });
    await w.server.upsert('notebooks', [nbRow('nb-personal', 'Personal'), nbRow('nb-work', 'Work')]);
    await w.server.softDelete('notebooks', ['nb-personal'], iso(5));

    // This device: notes written as a guest, in the default notebook, never uploaded anywhere.
    const guest = w.device({ notebookId: 'nb-personal' });
    guest.add('g1', 'Guest note', 'written before signing in');
    guest.add('g2', 'Another', 'also local');
    guest.signIn();

    await guest.pull(true);
    expect(guest.notes.map((n) => n.id).sort()).toEqual(['g1', 'g2']); // not deleted along with the notebook
    expect(guest.notebooks.map((b) => b.id).sort()).toEqual(['nb-personal', 'nb-work']); // the notebook they live in comes back for them
    expect(Object.keys(guest.state.dirtyNotes).sort()).toEqual(['g1', 'g2']);
    expect(Object.keys(guest.state.dirtyNotebooks)).toContain('nb-personal');
    expect(guest.conflicts.sort()).toEqual(['kept-edit:g1', 'kept-edit:g2']);

    await guest.push();
    expect([...w.tables.notes.keys()].sort()).toEqual(['g1', 'g2']);
    expect(w.tables.notebooks.get('nb-personal')?.deleted_at).toBeNull(); // they have somewhere to live on the server too

    const other = w.device({ notebookId: 'nb-personal' }); // another device of the same account
    other.signIn();
    await settle(guest, other);
    expect(other.notes.map((n) => n.id).sort()).toEqual(['g1', 'g2']);
  });

  it('still removes the notes of a notebook that was deleted elsewhere, when the server knew them (nothing is rescued by accident)', async () => {
    const w = world();
    const a = w.device();
    const b = w.device();
    a.add('n1', 'Plan', 'v1');
    await settle(a, b);
    await w.server.softDelete('notebooks', ['nb1'], iso(500));
    await w.server.softDelete('notes', ['n1'], iso(500));
    await b.pull();
    expect(b.notes).toEqual([]);
    expect(b.conflicts).toEqual([]);
  });
});

describe('a full account', () => {
  it('sets the notes that do not fit aside, syncs everything else (edits, deletions), says so, and sends them by itself once there is room', async () => {
    const w = world({ maxNotes: 3 });
    const a = w.device();
    const b = w.device();
    a.add('n1', 'One', '1');
    a.add('n2', 'Two', '2');
    a.add('n3', 'Three', '3');
    await settle(a, b);
    expect(bodies(b)).toHaveLength(3);

    a.add('n4', 'Four', '4'); // does not fit
    a.add('n5', 'Five', '5'); // does not fit either
    a.edit('n1', 'one, edited'); // an edit of a note the server has: fine
    await a.sync();
    expect(Object.keys(a.state.localOnlyNotes).sort()).toEqual(['n4', 'n5']);
    expect(Object.values(a.state.localOnlyNotes).every((o) => o.reason === 'quota' && o.quota === 'notes')).toBe(true);
    expect(pendingCount(a.state)).toBe(0); // nothing is "waiting", nothing retries every few seconds
    await b.sync();
    expect(bodies(b)).toEqual(['One|one, edited', 'Three|3', 'Two|2']); // the edit went through; the two that don't fit are only on A

    // a further edit to an existing note, a new note, and a deletion, all in one run: the deletion is not blocked by the new note
    a.add('n6', 'Six', '6');
    a.edit('n2', 'two, edited');
    a.remove('n3'); // frees one place → one of the held notes goes up in the same run
    await a.sync();
    await settle(a, b);
    expect(bodies(b)).toContain('Two|two, edited');
    expect(bodies(b).some((x) => x.startsWith('Three|'))).toBe(false);
    const onServer = [...w.tables.notes.values()].filter((r) => !r.deleted_at).length;
    expect(onServer).toBe(3); // the room the deletion made was used (and no more)
    expect(Object.keys(a.state.localOnlyNotes).sort()).toEqual(['n5', 'n6']); // the two that still don't fit are still held
    // delete more: room for the rest
    a.remove('n1');
    a.remove('n2');
    await settle(a, b);
    expect(Object.keys(a.state.localOnlyNotes)).toEqual([]);
    expect(bodies(b).sort()).toEqual(bodies(a).sort());
    expect(bodies(b)).toHaveLength(3);
  });

  it('does not ask the server once per held note: once one is refused for the count, the rest of the new notes are set aside without asking', async () => {
    const w = world({ maxNotes: 1 });
    const a = w.device();
    a.add('n1', 'One', '1');
    await a.sync();
    for (let i = 2; i <= 40; i++) a.add(`n${i}`, `Note ${i}`, String(i));
    let requests = 0;
    const real = w.server.upsert;
    w.server.upsert = async (table, rows) => {
      requests++;
      return real(table, rows);
    };
    await a.push();
    expect(Object.keys(a.state.localOnlyNotes)).toHaveLength(39);
    expect(requests).toBeLessThanOrEqual(8); // ~log2(39) requests to find the wall, then the rest are set aside without asking
  });
});
