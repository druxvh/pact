/**
 * The sync engine against a fake PostgREST (nothing leaves the machine): what it asks for at start-up, what it does when the server hasn't had
 * the migration with the server clock, and what it does — and says — when the account is full. The rules themselves are tested in model /
 * uploader / devices; this is the I/O around them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown> & { id: string };
type Reply = { data: unknown; error: { code?: string; message?: string } | null; status: number };
type Read = { table: string; cols: string; filter: string | null; rows: string[] };

/** What the test controls: a server with a clock, a switch for the migration, and a notes quota. */
const srv = vi.hoisted(() => {
  const state = {
    hasStamps: true,
    maxLiveNotes: Number.POSITIVE_INFINITY,
    clock: Date.UTC(2026, 10, 17, 12, 0, 0) * 1000, // microseconds
    tables: { notes: new Map<string, Row>(), notebooks: new Map<string, Row>() },
    reads: [] as Read[],
    writes: [] as Array<{ table: string; ids: string[]; returning: boolean; error: string | null }>,
  };
  return state;
});

const pgTs = (micros: number) => {
  const whole = Math.floor(micros / 1_000_000);
  const sub = String(micros - whole * 1_000_000)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return `${new Date(whole * 1000).toISOString().slice(0, 19)}${sub ? `.${sub}` : ''}+00:00`;
};
const micros = (s: string) => {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?/.exec(s);
  return Date.parse(`${m?.[1]}Z`) * 1000 + Number((m?.[2] ?? '').padEnd(6, '0').slice(0, 6));
};
const MISSING = { code: '42703', message: 'column notes.server_modified_at does not exist' };

function stamp(table: 'notes' | 'notebooks', row: Row, patch: Partial<Row> | null = null): Row {
  srv.clock += 1000;
  const merged: Row = { ...(srv.tables[table].get(row.id) ?? { id: row.id }), ...row, ...patch };
  const out: Row = srv.hasStamps ? { ...merged, server_modified_at: pgTs(srv.clock) } : merged;
  delete (out as Record<string, unknown>).owner_id;
  srv.tables[table].set(row.id, out);
  return out;
}

class Query implements PromiseLike<Reply> {
  private mode: 'select' | 'upsert' | 'update' = 'select';
  private cols = '';
  private returning = false;
  private after: { col: string; value: string; inclusive: boolean } | null = null;
  private orderCol = '';
  private max = Number.POSITIVE_INFINITY;
  private rows: Row[] = [];
  private patch: Partial<Row> = {};
  private ids: string[] = [];
  constructor(private readonly table: 'notes' | 'notebooks') {}
  select(cols: string) {
    this.cols = cols;
    if (this.mode !== 'select') this.returning = true;
    return this;
  }
  upsert(rows: Row[]) {
    this.mode = 'upsert';
    this.rows = rows;
    return this;
  }
  update(patch: Partial<Row>) {
    this.mode = 'update';
    this.patch = patch;
    return this;
  }
  eq() {
    return this;
  }
  in(_col: string, ids: string[]) {
    this.ids = ids;
    return this;
  }
  gt(col: string, value: string) {
    this.after = { col, value, inclusive: false };
    return this;
  }
  gte(col: string, value: string) {
    this.after = { col, value, inclusive: true };
    return this;
  }
  order(col: string) {
    this.orderCol ||= col;
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  // biome-ignore lint/suspicious/noThenProperty: a PostgREST query builder is awaited directly — it is a thenable on purpose
  then<A = Reply, B = never>(ok?: ((v: Reply) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(ok, no);
  }
  private project(r: Row): Row {
    const want = this.cols.split(',').map((c) => c.trim());
    return Object.fromEntries(want.filter((c) => c in r).map((c) => [c, r[c]])) as Row;
  }
  private run(): Reply {
    const names = `${this.cols} ${this.orderCol} ${this.after?.col ?? ''}`;
    if (!srv.hasStamps && names.includes('server_modified_at')) {
      srv.writes.push(...(this.mode === 'select' ? [] : [{ table: this.table, ids: [], returning: true, error: 'missing column' }]));
      return { data: null, error: MISSING, status: 400 };
    }
    if (this.mode === 'select') {
      const col = this.orderCol || 'modified_at';
      let rows = [...srv.tables[this.table].values()];
      if (this.after) {
        const a = this.after;
        rows = rows.filter((r) => (a.inclusive ? micros(r[a.col] as string) >= micros(a.value) : micros(r[a.col] as string) > micros(a.value)));
      }
      rows.sort((x, y) => micros(x[col] as string) - micros(y[col] as string) || x.id.localeCompare(y.id));
      rows = rows.slice(0, this.max);
      srv.reads.push({
        table: this.table,
        cols: this.cols,
        filter: this.after ? `${this.after.inclusive ? '>=' : '>'} ${this.after.col}` : null,
        rows: rows.map((r) => r.id),
      });
      return { data: rows.map((r) => this.project(r)), error: null, status: 200 };
    }
    const ids = this.mode === 'upsert' ? this.rows.map((r) => r.id) : this.ids;
    if (this.mode === 'upsert' && this.table === 'notes') {
      let live = [...srv.tables.notes.values()].filter((r) => !r.deleted_at).length;
      for (const r of this.rows) {
        if (srv.tables.notes.has(r.id)) continue;
        if (live >= srv.maxLiveNotes) {
          srv.writes.push({ table: this.table, ids, returning: this.returning, error: 'quota_notes' });
          return { data: null, error: { code: 'P0001', message: 'quota_notes' }, status: 400 };
        }
        live++;
      }
    }
    srv.writes.push({ table: this.table, ids, returning: this.returning, error: null });
    const stored =
      this.mode === 'upsert'
        ? this.rows.map((r) => stamp(this.table, r))
        : this.ids.flatMap((id) => (srv.tables[this.table].has(id) ? [stamp(this.table, { id }, this.patch)] : []));
    return { data: this.returning ? stored.map((r) => this.project(r)) : null, error: null, status: 200 };
  }
}

const toasts = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign((...a: unknown[]) => toasts.info(...a), { success: toasts.success, error: toasts.error }) }));
vi.mock('@/lib/supabase/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/supabase/client')>()),
  supabase: { from: (t: 'notes' | 'notebooks') => new Query(t) },
}));
vi.mock('@/lib/supabase/realtimeGate', () => ({ realtimeHub: { listen: () => () => {} } }));
vi.mock('@/lib/supabase/owner', async (orig) => ({ ...(await orig<typeof import('@/lib/supabase/owner')>()), isAccountCurrent: () => account.current }));
const account = vi.hoisted(() => ({ current: true }));

const ME = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';

/** A fresh page: modules are loaded again (localStorage, like a real reload, is kept) and the engine is started for a signed-in person. */
async function openPage() {
  vi.resetModules();
  const engine = await import('@/features/notes/sync/engine');
  const { useNotesStore } = await import('@/features/notes/store');
  const { useAuthStore } = await import('@/store/useAuthStore');
  const { useNotificationStore } = await import('@/store/useNotificationStore');
  useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: 'github', name: null } });
  return { engine, useNotesStore, useNotificationStore, start: () => engine.startNotesSync() };
}

const serverNote = (id: string, over: Row | null = null): Row =>
  stamp('notes', {
    id,
    notebook_id: 'nb-personal',
    number: 1,
    title: id,
    body: `body of ${id}`,
    pinned: false,
    created_at: '2026-11-01T10:00:00.000Z',
    updated_at: '2026-11-01T10:00:00.000Z',
    modified_at: '2026-11-01T10:00:00.000Z',
    deleted_at: null,
    ...over,
  });
const serverNotebook = () =>
  stamp('notebooks', {
    id: 'nb-personal',
    name: 'Personal',
    next_number: 1,
    created_at: '2026-11-01T10:00:00.000Z',
    modified_at: '2026-11-01T10:00:00.000Z',
    deleted_at: null,
  });

const settled = (page: Awaited<ReturnType<typeof openPage>>) =>
  vi.waitFor(() => {
    expect(page.engine.useNotesSync.getState().status).toBe('synced');
  });
const notesReads = () => srv.reads.filter((r) => r.table === 'notes');

beforeEach(() => {
  account.current = true;
  srv.hasStamps = true;
  srv.maxLiveNotes = Number.POSITIVE_INFINITY;
  srv.tables.notes.clear();
  srv.tables.notebooks.clear();
  srv.reads.length = 0;
  srv.writes.length = 0;
  toasts.info.mockClear();
  toasts.error.mockClear();
});

describe('what a start-up reads', () => {
  it('the first time, everything; every later start, only what changed since (and a note written offline in another tab is still sent)', async () => {
    serverNotebook();
    for (const id of ['n1', 'n2', 'n3']) {
      srv.clock += 3600 * 1_000_000; // (written hours apart)
      serverNote(id);
    }
    const first = await openPage();
    first.start();
    await settled(first);
    expect(
      first.useNotesStore
        .getState()
        .notes.map((n) => n.id)
        .sort(),
    ).toEqual(['n1', 'n2', 'n3']);
    expect(notesReads()[0]).toMatchObject({ filter: null, rows: ['n1', 'n2', 'n3'] }); // everything
    first.engine.haltNotesSync();

    // an hour later, another device wrote n4; and a tab that wasn't syncing wrote a note here
    srv.clock += 3600 * 1_000_000;
    serverNote('n4');
    srv.reads.length = 0;
    const second = await openPage();
    const local = second.useNotesStore.getState().addNote({ title: 'written in a tab that was not syncing', body: 'x' });
    second.start();
    await settled(second);
    await vi.waitFor(() => expect([...srv.tables.notes.keys()]).toContain(local));
    // only what changed — n4 — and the newest one it already had, which the overlap reads again (a harmless repeat)
    expect(notesReads()[0]).toMatchObject({ filter: '> server_modified_at', rows: ['n3', 'n4'] });
    expect(second.useNotesStore.getState().notes.map((n) => n.id)).toContain('n4');
    expect(second.useNotesStore.getState().notes).toHaveLength(5);
  });

  it('reads everything again when the last full read is more than a week old (the safety net)', async () => {
    serverNotebook();
    serverNote('n1');
    const first = await openPage();
    first.start();
    await settled(first);
    first.engine.haltNotesSync();
    const raw = JSON.parse(localStorage.getItem('pact-sync-notes') as string);
    raw.fullAt = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString();
    localStorage.setItem('pact-sync-notes', JSON.stringify(raw));
    srv.clock += 3600 * 1_000_000;
    srv.reads.length = 0;
    const second = await openPage();
    second.start();
    await settled(second);
    expect(notesReads()[0]).toMatchObject({ filter: null, rows: ['n1'] });
  });
});

describe('a server that has not had the clock migration yet', () => {
  it('says so once, then reads and writes the way it always did — and the notes still sync both ways', async () => {
    srv.hasStamps = false;
    serverNotebook();
    serverNote('n1');
    const page = await openPage();
    const local = page.useNotesStore.getState().addNote({ title: 'mine', body: 'typed here' });
    page.start();
    await settled(page);
    await vi.waitFor(() => expect([...srv.tables.notes.keys()].sort()).toEqual(['n1', local].sort()));
    expect(page.useNotesStore.getState().notes.map((n) => n.id)).toContain('n1');
    // the first attempt asked for the column and was refused, everything after left it out
    expect(srv.reads.some((r) => r.cols.includes('server_modified_at'))).toBe(false); // (a refused read isn't logged: it never reached the data)
    expect(srv.writes.filter((w) => w.error === 'missing column').length).toBeLessThanOrEqual(1);
    expect(page.engine.useNotesSync.getState().status).toBe('synced');
    expect(page.engine.useNotesSync.getState().localOnly).toEqual([]);
    expect(toasts.error).not.toHaveBeenCalled();
  });
});

describe('a full account', () => {
  it('says so ONCE and calmly, keeps what does not fit on this device, never retries it in a loop, and sends it by itself when there is room', async () => {
    serverNotebook();
    srv.maxLiveNotes = 1;
    const page = await openPage();
    const ids = ['a', 'b', 'c'].map((t) => page.useNotesStore.getState().addNote({ title: t, body: t }));
    page.start();
    await settled(page);
    const stored = () => [...srv.tables.notes.values()].filter((r) => !r.deleted_at).length;
    await vi.waitFor(() => expect(stored()).toBe(1));
    await vi.waitFor(() => expect(page.engine.useNotesSync.getState().localOnly).toHaveLength(2));

    const held = page.engine.useNotesSync.getState().localOnly;
    expect(held.every((i) => i.reason === 'quota' && i.quota === 'notes')).toBe(true);
    expect(page.engine.useNotesSync.getState().status).toBe('synced'); // not "error", not "retrying"
    expect(page.engine.useNotesSync.getState().pending).toBe(0);
    // one toast (not one per note), plain words, and none of the "can't be synced" error toasts
    expect(toasts.info).toHaveBeenCalledTimes(1);
    expect(String(toasts.info.mock.calls[0]?.[0])).toMatch(/full/i);
    expect(String(toasts.info.mock.calls[0]?.[1]?.description)).toMatch(/3,000 notes|Delete notes/);
    expect(toasts.error).not.toHaveBeenCalled();
    expect(page.useNotificationStore.getState().notifications.filter((n) => n.key === 'notes-quota')).toHaveLength(1);
    // all three are still here
    expect(
      page.useNotesStore
        .getState()
        .notes.map((n) => n.id)
        .sort(),
    ).toEqual([...ids].sort());
    // and it did not keep asking
    const writesAfterSettling = srv.writes.length;
    await new Promise((r) => setTimeout(r, 50));
    expect(srv.writes.length).toBe(writesAfterSettling);
    page.engine.haltNotesSync();

    // room is made (the limit is raised here; in real life notes were deleted): the next start sends what was set aside
    srv.maxLiveNotes = 10;
    srv.clock += 3600 * 1_000_000;
    const again = await openPage();
    again.start();
    await settled(again);
    await vi.waitFor(() => expect(stored()).toBe(3));
    expect(again.engine.useNotesSync.getState().localOnly).toEqual([]);
    expect(again.useNotificationStore.getState().notifications.filter((n) => n.key === 'notes-quota')).toHaveLength(0); // the standing notice goes away
  });
});

/** Web Locks as the browser has them: the first page to ask becomes the leader, the others wait. */
function withLocks() {
  let held = false;
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (_name: string, cb: () => Promise<void>) => {
        if (held) return new Promise<void>(() => {});
        held = true;
        return cb();
      },
    },
  });
  return {
    leaderGone: () => {
      held = false;
    },
    restore: () => Reflect.deleteProperty(navigator, 'locks'),
  };
}

/** Another device rewrites a note on the server (its own later edit). */
const editedElsewhere = (id: string, body: string) => {
  srv.clock += 3600 * 1_000_000;
  return serverNote(id, { id, body, modified_at: new Date().toISOString() });
};

describe('an upload after a long quiet time', () => {
  it('reads first: an edit made on another device that was never handed to this page is kept, not overwritten', async () => {
    serverNotebook();
    serverNote('n1');
    const page = await openPage();
    page.start();
    await settled(page);
    editedElsewhere('n1', 'written on the other device'); // (Realtime closed: the page was in the background)
    const real = Date.now;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + 10 * 60_000);
    try {
      page.useNotesStore.getState().updateNote('n1', { body: 'written here' });
      await page.engine.flushNotesNow();
    } finally {
      clock.mockRestore();
    }
    const bodies = page.useNotesStore.getState().notes.map((n) => n.body);
    expect(bodies).toContain('written here');
    expect(bodies).toContain('written on the other device');
    page.engine.haltNotesSync();
  });
});

describe('text still in the editor when another device’s version arrives', () => {
  it('is handed in first, so both versions are kept', async () => {
    serverNotebook();
    serverNote('n1');
    const page = await openPage();
    page.start();
    await settled(page);
    const { onBeforeRemoteMerge } = await import('@/features/notes/pendingEdits');
    let typed: string | null = 'still being typed';
    const off = onBeforeRemoteMerge(() => {
      if (typed === null) return;
      page.useNotesStore.getState().updateNote('n1', { body: typed });
      typed = null;
    });
    editedElsewhere('n1', 'written on the other device');
    window.dispatchEvent(new Event('online')); // a read
    await vi.waitFor(() => expect(page.useNotesStore.getState().notes).toHaveLength(2));
    expect(
      page.useNotesStore
        .getState()
        .notes.map((n) => n.body)
        .sort(),
    ).toEqual(['still being typed', 'written on the other device']);
    off();
    page.engine.haltNotesSync();
  });
});

describe('several tabs, one of them syncing', () => {
  it('an edit made in another tab is written down even if the syncing tab never saw it (the browser was closed right away)', async () => {
    const locks = withLocks();
    serverNotebook();
    serverNote('n1');
    const leader = await openPage();
    leader.start();
    await settled(leader);
    const other = await openPage();
    other.start();
    other.useNotesStore.getState().updateNote('n1', { body: 'typed, then the browser was closed' });
    leader.engine.haltNotesSync();
    other.engine.haltNotesSync();
    locks.leaderGone();

    const next = await openPage();
    next.start();
    await settled(next);
    await vi.waitFor(() => expect(srv.tables.notes.get('n1')?.body).toBe('typed, then the browser was closed'));
    next.engine.haltNotesSync();
    locks.restore();
  });

  it('what the syncing tab merged is not mistaken for an edit of the tab that reads it back', async () => {
    const locks = withLocks();
    serverNotebook();
    serverNote('n1');
    const leader = await openPage();
    leader.start();
    const other = await openPage();
    other.start();
    await settled(leader);
    await other.useNotesStore.persist.rehydrate();
    expect(other.useNotesStore.getState().notes.map((n) => n.id)).toEqual(['n1']);
    expect(other.engine.pendingNotesChanges()).toBe(0);
    leader.engine.haltNotesSync();
    other.engine.haltNotesSync();
    locks.restore();
  });

  it('looking at a tab that does not sync makes the one that does read what is new', async () => {
    const locks = withLocks();
    serverNotebook();
    serverNote('n1');
    const leader = await openPage();
    leader.start();
    await settled(leader);
    editedElsewhere('n1', 'written on the other device');
    const real = Date.now;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + 10 * 60_000);
    const other = await openPage();
    other.start(); // a new tab is opened; the syncing one is in the background
    try {
      await vi.waitFor(() => expect(leader.useNotesStore.getState().notes[0]?.body).toBe('written on the other device'));
    } finally {
      clock.mockRestore();
      leader.engine.haltNotesSync();
      other.engine.haltNotesSync();
      locks.restore();
    }
  });
});

describe('a session that ends while a read is under way', () => {
  it('does not switch sync off for good: signing in again in the same page syncs again', async () => {
    serverNotebook();
    serverNote('n1');
    const page = await openPage();
    const { useAuthStore } = await import('@/store/useAuthStore');
    page.start();
    account.current = false; // the server ended the session: it is gone from storage before the page hears of it
    await new Promise((r) => setTimeout(r, 20));
    useAuthStore.setState({ status: 'guest', user: null });

    account.current = true;
    useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: 'github', name: null } });
    await settled(page);
    expect(page.useNotesStore.getState().notes.map((n) => n.id)).toEqual(['n1']);
    page.engine.haltNotesSync();
  });
});
