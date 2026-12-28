/**
 * Notes ⇄ Supabase, local-first.
 *
 * The notes store stays the source the UI reads, so everything is instant and works offline. This engine watches it,
 * uploads changes in the background (debounced, with retry/backoff), pulls the server's copy on sign-in/focus and
 * applies other devices' changes live through Realtime. The rules live in `model.ts` (what to keep, conflict copies,
 * size limits) and `uploader.ts` (how a batch is sent); this file is the I/O around them.
 *
 * Only ONE tab runs the engine (a Web Lock), otherwise several new-tab pages would upload the same edits at once.
 * Edits made in other tabs reach the leader through the store's cross-tab rehydrate; the tab that made them also writes them down in the
 * bookkeeping, in case there is no leader left to see them. A tab that is being looked at asks the leader (often in the background, with
 * Realtime closed) to read what is new.
 *
 * Account safety: before every request and every merge the engine checks that the signed-in account still owns the
 * data on this device (`isAccountCurrent`). If another tab signed in as someone else, the engine stops dead — it never
 * uploads one account's notes into another's.
 *
 * What a pull reads. Rows carry `server_modified_at`, the DATABASE's clock, and a pull asks for what came after the newest one this device
 * has seen (less a few seconds: a write that committed just after a later one carries the earlier stamp, and is read again — merging the same
 * row twice changes nothing). So a device that edits offline and uploads an hour later is seen by every other device, and a device with the
 * wrong time can't hide its rows. After the first full read, starting up reads only what changed; everything is read again once a week as a
 * safety net. A server that hasn't had the migration has no such column — the first read says so, and the engine goes back to the device
 * clock (and a full read at every start), exactly as it always worked.
 */

import { create } from 'zustand';
import { savePendingEdits } from '@/features/notes/pendingEdits';
import { useNotesStore } from '@/features/notes/store';
import {
  type Conflict,
  emptySyncState,
  type LocalOnlyReason,
  localOnlyCount,
  mergeRemote,
  type NotebookRow,
  type NoteRow,
  normalizeSyncState,
  pendingCount,
  type QuotaKind,
  SYNC_STATE_KEY,
  type SyncState,
  settleAtStart,
  stampMicros,
  trackChanges,
} from '@/features/notes/sync/model';
import { quotaNotice } from '@/features/notes/sync/quota';
import { AccountChanged, classifyError, type SendOutcome, type StoredRow, uploadPending } from '@/features/notes/sync/uploader';
import { createCoalescer } from '@/lib/coalesce';
import { isOffline } from '@/lib/offline';
import { onDeviceWiped, persistenceFrozen } from '@/lib/persist';
import { failureKind, retryDelay } from '@/lib/retry';
import { isQuotaError, reportStorageFull, reportStorageOk } from '@/lib/storageFull';
import { supabase } from '@/lib/supabase/client';
import { isAccountCurrent } from '@/lib/supabase/owner';
import { realtimeHub } from '@/lib/supabase/realtimeGate';
import { storedSessionUserId } from '@/lib/supabase/stored';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { useNotificationStore } from '@/store/useNotificationStore';

const PAGE = 1000;
/**
 * Edits are uploaded this long after the last keystroke, but never more than FLUSH_MAX_MS after the first unsent one — one request
 * per burst of editing instead of one per pause, and a long stretch of typing is still saved regularly. Local data is written at once.
 */
const FLUSH_WAIT_MS = 2500;
const FLUSH_MAX_MS = 15_000;
const NOTEBOOK_COLS = 'id, name, next_number, created_at, modified_at, deleted_at';
const NOTE_COLS = 'id, notebook_id, number, title, body, pinned, created_at, updated_at, modified_at, deleted_at';
/** What a write asks back: the server's stamp for what it stored. */
const STORED_COLS = 'id, modified_at, server_modified_at';
/** A pull reads this much before the newest stamp it has seen (see the header). */
export const PULL_OVERLAP_MS = 15_000;
/** Everything is read again this often, even when each start only reads what changed. */
export const FULL_PULL_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
/** An upload overwrites what the server has, so one that comes this long after the last read reads first (Realtime may be closed or broken). */
const READ_BEFORE_SEND_MS = 30_000;
/** A page that is being looked at reads again when the last read is older than this. */
const REFRESH_MS = 120_000;

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
/** A note or notebook that stays on this device because the server can't take it. */
export type LocalOnlyItem = { kind: 'note' | 'notebook'; id: string; title: string; message: string; reason: LocalOnlyReason; quota?: QuotaKind };

export const useNotesSync = create<{ status: SyncStatus; pending: number; lastSyncedAt: number | null; localOnly: LocalOnlyItem[] }>(() => ({
  status: 'idle',
  pending: 0,
  lastSyncedAt: null,
  localOnly: [],
}));

// ── persisted bookkeeping ────────────────────────────────────────────────────

export function readSyncState(): SyncState | null {
  try {
    const raw = localStorage.getItem(SYNC_STATE_KEY);
    return raw ? normalizeSyncState(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Unsynced changes recorded on this device (readable from any tab). */
export const pendingNotesChanges = (): number => {
  const s = readSyncState();
  return s ? pendingCount(s) : 0;
};

const nowIso = () => new Date().toISOString();
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function localOnlyItems(s: SyncState): LocalOnlyItem[] {
  const { notes, notebooks } = useNotesStore.getState();
  return [
    ...Object.entries(s.localOnlyNotes).map(([id, o]) => ({
      kind: 'note' as const,
      id,
      title: notes.find((n) => n.id === id)?.title.trim() || 'Untitled',
      message: o.message,
      reason: o.reason,
      ...(o.quota ? { quota: o.quota } : null),
    })),
    ...Object.entries(s.localOnlyNotebooks).map(([id, o]) => ({
      kind: 'notebook' as const,
      id,
      title: notebooks.find((b) => b.id === id)?.name ?? 'Notebook',
      message: o.message,
      reason: o.reason,
      ...(o.quota ? { quota: o.quota } : null),
    })),
  ];
}

function publish(s: SyncState) {
  const localOnly = localOnlyCount(s) > 0 ? localOnlyItems(s) : [];
  useNotesSync.setState({ pending: pendingCount(s), localOnly });
  if (!localOnly.some((i) => i.reason === 'quota')) clearQuotaNotice();
}

// ── engine state (leader tab only) ───────────────────────────────────────────

let state: SyncState = emptySyncState();
let userId: string | null = null;
let applying = false;
let halted = false;
let flushing: Promise<void> | null = null;
let retryTimer: number | undefined;
/** Failed attempts in a row (0 after a success): how long to wait before the next try, and for what kind of failure, is `retryDelay`'s call. */
let failStreak = 0;
let unlisten: Array<() => void> = [];
let running: Promise<void> | null = null;
let lastPull = 0;
let leader = false;
/** What this device has sent (see `ownKey`), so Realtime echoes of our own writes aren't mistaken for another device's edit. */
const ownWrites = new Set<string>();
/** Local-only notes already announced this session (the badge keeps showing them). */
const warned = new Set<string>();

function persist() {
  if (halted || persistenceFrozen()) return;
  try {
    localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
    reportStorageOk(SYNC_STATE_KEY);
  } catch (err) {
    // storage full — the engine goes on from memory; what is waiting to upload is rebuilt from a full pull next time
    if (isQuotaError(err)) reportStorageFull(SYNC_STATE_KEY);
  }
  publish(state);
}

function setStatus(status: SyncStatus) {
  useNotesSync.setState({ status, ...(status === 'synced' ? { lastSyncedAt: Date.now() } : null) });
}

const localNow = () => {
  const { notebooks, notes } = useNotesStore.getState();
  return { notebooks, notes };
};

function applyLocal(next: { notebooks: ReturnType<typeof localNow>['notebooks']; notes: ReturnType<typeof localNow>['notes'] }) {
  applying = true;
  try {
    useNotesStore.setState((s) => ({
      notebooks: next.notebooks,
      notes: next.notes,
      activeNotebookId: next.notebooks.some((b) => b.id === s.activeNotebookId) ? s.activeNotebookId : (next.notebooks[0]?.id ?? s.activeNotebookId),
      selectedId: s.selectedId && next.notes.some((n) => n.id === s.selectedId) ? s.selectedId : null,
    }));
  } finally {
    applying = false;
  }
}

/** Throws `AccountChanged` unless the signed-in account still owns this device's data. */
function guard() {
  if (halted || !userId || !isAccountCurrent(userId)) throw new AccountChanged();
}

/** Another account took over this device (or sign-in state changed under us): stop, send nothing more. */
function stopForAccountChange() {
  halted = true;
  disconnect();
}

function onOffline(err: unknown) {
  if (err instanceof AccountChanged) {
    // Signed out (or the server ended the session) is not another account: stop, but let the same person sign in again in this page.
    if (userId && storedSessionUserId() !== null) stopForAccountChange();
    else disconnect();
    return;
  }
  // a network failure is expected whenever the person is offline: a quiet debug line, not a warning three times a run
  if (failureKind(err) === 'network') console.debug('[pact] notes sync:', err);
  else console.warn('[pact] notes sync:', err);
  setStatus(isOffline() ? 'offline' : 'error');
  window.clearTimeout(retryTimer);
  failStreak++;
  // Offline → the usual short back-off (the `online` event also brings it back at once). A refused session or a missing table is not
  // fixed by asking again in five seconds: wait minutes (with jitter, so several devices don't retry in step).
  const kind = isOffline() ? 'network' : failureKind(err);
  retryTimer = window.setTimeout(() => void run(), retryDelay(kind, failStreak));
}

// ── telling the person ───────────────────────────────────────────────────────

const quote = (t: string) => `“${t.trim() || 'Untitled'}”`;

/** One toast + one notification per merge, so a backlog of conflicts doesn't become a wall of popups. */
function announceConflicts(conflicts: Conflict[]) {
  if (conflicts.length === 0) return;
  let title: string;
  let body: string;
  if (conflicts.length === 1) {
    const c = conflicts[0] as Conflict;
    if (c.kind === 'copy') {
      title = `Kept both versions of ${quote(c.title)}`;
      body = `It was edited in two places. The other version is saved as ${quote(c.copyTitle)}.`;
    } else if (c.why === 'deleted-elsewhere') {
      title = `${quote(c.title)} was kept`;
      body = 'You edited it here but it was deleted on another device, so your edit won and the note is back.';
    } else if (c.why === 'edited-elsewhere') {
      title = `${quote(c.title)} is back`;
      body = 'You deleted it here, but it was edited on another device — that edit was kept.';
    } else {
      title = `${quote(c.title)} was kept`;
      body = 'Its notebook was deleted on another device, but you had unsaved edits here, so the notebook and note stay.';
    }
  } else {
    const copies = conflicts.filter((c) => c.kind === 'copy').length;
    title = `${conflicts.length} notes needed a decision — nothing was lost`;
    body =
      copies > 0
        ? `${copies} ${copies === 1 ? 'was' : 'were'} edited in two places; the other version is saved as “(conflict copy, …)” next to it. The rest were edits that survived a deletion on another device.`
        : 'These were edited on one device and deleted on another. The edits were kept.';
  }
  notify.info(title, body);
  useNotificationStore.getState().add({ title, body, kind: 'system', link: { section: 'notes' } });
}

const QUOTA_NOTICE_KEY = 'notes-quota';
let quotaAnnounced = false;

/** The account is full: ONE calm message (what is full, how to make room), however many notes are set aside — not a toast each. */
function announceQuota() {
  const notice = quotaNotice(useNotesSync.getState().localOnly);
  if (!notice) return;
  // (the bell entry has a key, so it is dropped on sign-out and replaced, not stacked, when it is raised again)
  useNotificationStore.getState().upsert(QUOTA_NOTICE_KEY, { title: notice.title, body: notice.body, kind: 'system', link: { section: 'notes' } });
  if (quotaAnnounced) return;
  quotaAnnounced = true;
  notify.info(notice.title, notice.body);
}

/** Room again (or nothing held any more): take the standing message away and let a future "full" be announced afresh. */
function clearQuotaNotice() {
  quotaAnnounced = false;
  if (useNotificationStore.getState().notifications.some((n) => n.key === QUOTA_NOTICE_KEY)) {
    useNotificationStore.setState((st) => ({ notifications: st.notifications.filter((n) => n.key !== QUOTA_NOTICE_KEY) }));
  }
}

function announceLocalOnly(items: Array<{ kind: 'note' | 'notebook'; id: string; title: string; message: string; reason?: LocalOnlyReason }>) {
  if (items.some((i) => i.reason === 'quota')) announceQuota();
  for (const it of items) {
    if (it.reason === 'quota') continue; // (said above, once)
    if (warned.has(it.id)) continue;
    warned.add(it.id);
    notify.error(
      `${quote(it.title || (it.kind === 'note' ? 'Untitled' : 'Notebook'))} can’t be synced`,
      `${it.message} It stays on this device only; everything else keeps syncing.`,
    );
  }
}

// ── upload ───────────────────────────────────────────────────────────────────

/** True when the server told us it has no such column (its migration isn't applied yet). */
const isMissingColumn = (e: { code?: string; message?: string } | null | undefined): boolean =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /column .* does not exist|could not find the .* column/i.test(e.message ?? ''));

type Reply = { data: unknown; error: { code?: string; message?: string } | null; status: number };

/** Run a write. With the server's own clock it asks the stored stamps back; if the server turns out not to have one, it asks again without. */
async function write(op: (askStamps: boolean) => PromiseLike<Reply>): Promise<SendOutcome> {
  let res = await op(serverStamps);
  if (serverStamps && isMissingColumn(res.error)) {
    serverStamps = false;
    res = await op(false);
  }
  const err = classifyError(res.error ? { code: res.error.code, message: res.error.message, status: res.status } : null);
  if (err) return err;
  return { ok: true, ...(serverStamps && Array.isArray(res.data) ? { stored: res.data as StoredRow[] } : null) };
}

async function upload(): Promise<void> {
  const client = supabase;
  if (!client || !userId) return;
  const owner = userId;
  await uploadPending({
    owner,
    local: localNow,
    state: () => state,
    setState: (s) => {
      state = s;
      persist();
    },
    guard,
    ownWrites,
    onQuarantine: announceLocalOnly,
    upsert: (table, rows) =>
      write((ask) => {
        const q = client.from(table).upsert(rows, { onConflict: 'owner_id,id' });
        return ask ? q.select(STORED_COLS) : q;
      }),
    softDelete: (table, ids, stamp) =>
      write((ask) => {
        const q = client.from(table).update({ deleted_at: stamp, modified_at: stamp }).eq('owner_id', owner).in('id', ids);
        return ask ? q.select(STORED_COLS) : q;
      }),
  });
  if (ownWrites.size > 5000) ownWrites.clear(); // echoes arrive within seconds; this only bounds memory
}

function flush(): Promise<void> {
  if (flushing) return flushing;
  if (halted || !supabase || !userId || pendingCount(state) === 0) return Promise.resolve();
  setStatus('syncing');
  flushing = (async () => {
    try {
      await upload();
      failStreak = 0;
      setStatus('synced');
    } catch (err) {
      onOffline(err);
    } finally {
      flushing = null;
      // edits that arrived while uploading
      if (!halted && pendingCount(state) > 0 && useNotesSync.getState().status === 'synced') scheduleFlush(300);
    }
  })();
  return flushing;
}

/** Upload what is pending — after reading what changed elsewhere, unless that was done just now (see READ_BEFORE_SEND_MS). */
function send(): Promise<void> {
  if (pendingCount(state) > 0 && Date.now() - lastPull > READ_BEFORE_SEND_MS) return run(false);
  return flush();
}

const flushSoon = createCoalescer(() => void send(), { wait: FLUSH_WAIT_MS, maxWait: FLUSH_MAX_MS });
function scheduleFlush(ms = FLUSH_WAIT_MS) {
  flushSoon.schedule(ms);
}

// ── download ─────────────────────────────────────────────────────────────────

/**
 * Whether the server stamps every write with its own clock (see the header). Optimistic until it says otherwise; asked again on every page load,
 * so a person who pastes the migration sees it take effect without any setting.
 */
let serverStamps = true;

const withStamp = (cols: string) => (serverStamps ? `${cols}, server_modified_at` : cols);

/**
 * Everything newer than `since` (all of it when null), oldest first, a page at a time. Pages are cut by the stamp itself rather than by an
 * offset, so a row that is written while the pull is under way can't shift its neighbours out of the window; the rows that share the
 * last stamp of a page are read again at the top of the next one and dropped as duplicates.
 */
async function fetchAll<T extends { id: string }>(table: 'notebooks' | 'notes', cols: string, since: string | null): Promise<T[]> {
  if (!supabase) return [];
  const col = serverStamps ? 'server_modified_at' : 'modified_at';
  const out: T[] = [];
  const got = new Set<string>();
  let after = since;
  let inclusive = false;
  for (;;) {
    let q = supabase.from(table).select(cols).order(col, { ascending: true }).order('id', { ascending: true }).limit(PAGE);
    if (after) q = inclusive ? q.gte(col, after) : q.gt(col, after);
    const { data, error } = await q;
    if (error) throw error;
    const page = (data ?? []) as unknown as Array<T & Record<string, string>>;
    let added = 0;
    for (const r of page) {
      const key = `${r.id}@${r[col]}`;
      if (got.has(key)) continue;
      got.add(key);
      out.push(r);
      added++;
    }
    if (page.length < PAGE) return out;
    after = (page[page.length - 1] as Record<string, string>)[col] as string;
    inclusive = added > 0; // (a whole page of repeats means the stamp itself is what repeats: step past it)
  }
}

/** The stamp to read from: the newest seen, less the overlap (see the header). */
function sinceCursor(): string | null {
  const cursor = serverStamps ? state.serverCursor : state.cursor;
  if (!cursor) return null;
  if (!serverStamps) return cursor;
  const ms = stampMicros(cursor) / 1000;
  return Number.isFinite(ms) ? new Date(ms - PULL_OVERLAP_MS).toISOString() : null;
}

/** Nothing recorded to read from, or the weekly full read is due. */
const needsFullPull = (): boolean =>
  (serverStamps ? state.serverCursor : state.cursor) === null || !state.fullAt || Date.now() - Date.parse(state.fullAt) > FULL_PULL_EVERY_MS;

/** Merge server rows into the store — synchronously, so nothing can slip in between reading local state and writing it. */
function mergeAndApply(remote: { notebooks: NotebookRow[]; notes: NoteRow[] }, full: boolean, advanceCursor = true) {
  guard();
  savePendingEdits(); // (what is being typed right now is an edit too)
  const merged = mergeRemote(localNow(), state, remote, { full, now: nowIso(), ownWrites, label: dayLabel, advanceCursor });
  state = merged.state;
  if (merged.changed) applyLocal(merged.local);
  persist();
  announceConflicts(merged.conflicts);
  if (pendingCount(state) > 0) scheduleFlush(300); // conflict copies / resurrected edits need uploading
}

async function pull(full: boolean): Promise<void> {
  const since = full ? null : sinceCursor();
  const stamped = serverStamps;
  let notebooks: NotebookRow[];
  let notes: NoteRow[];
  try {
    [notebooks, notes] = await Promise.all([
      fetchAll<NotebookRow>('notebooks', withStamp(NOTEBOOK_COLS), since),
      fetchAll<NoteRow>('notes', withStamp(NOTE_COLS), since),
    ]);
  } catch (err) {
    if (!stamped || !isMissingColumn(err as { code?: string; message?: string })) throw err;
    serverStamps = false; // no migration yet: the device clock, read in full (as before)
    return pull(true);
  }
  mergeAndApply({ notebooks, notes }, full);
  lastPull = Date.now();
}

function onRealtime(table: 'notebooks' | 'notes', row: unknown) {
  const r = row as Partial<NoteRow & NotebookRow> | null;
  // Rows too big for a Realtime message arrive without their columns; fall back to asking the server.
  if (!r || typeof r.id !== 'string' || typeof r.modified_at !== 'string' || (table === 'notes' && typeof r.body !== 'string')) {
    void run(false);
    return;
  }
  try {
    // (not a reason to start the next read later: see `MergeOptions.advanceCursor`)
    mergeAndApply(table === 'notes' ? { notebooks: [], notes: [r as NoteRow] } : { notebooks: [r as NotebookRow], notes: [] }, false, false);
  } catch (err) {
    onOffline(err);
  }
}

/** Pull then push. `full` on sign-in / start; incremental otherwise (and an incremental run asked for while one is under way joins it). */
function run(full = false): Promise<void> {
  if (!full && running) return running;
  const p = runOnce(full).finally(() => {
    if (running === p) running = null;
  });
  running = p;
  return p;
}

async function runOnce(full: boolean): Promise<void> {
  if (halted || !supabase || !userId) return;
  try {
    guard();
    setStatus('syncing');
    await pull(full || needsFullPull());
    await flush();
    if (pendingCount(state) === 0) {
      failStreak = 0; // (a pull that worked with nothing to send: the last failure is over)
      setStatus('synced');
    }
  } catch (err) {
    onOffline(err);
  }
}

function connect(id: string) {
  disconnect();
  if (halted || !isAccountCurrent(id)) return; // not (or no longer) the account that owns this device's data
  userId = id;
  const saved = readSyncState();
  state = saved && saved.owner === id ? saved : emptySyncState(id); // someone else's bookkeeping is meaningless here
  const full = needsFullPull();
  state = settleAtStart(localNow(), state, nowIso(), { queueUnknown: !full });
  persist();
  void run(full);
  if (!supabase) return;
  // Optional stream (shared "core" channel, closed while the page is hidden for a minute): coming back — or going live after the
  // first pull — catches up with one incremental pull, which is a no-op when nothing changed.
  const catchUp = () => {
    if (Date.now() - lastPull > 5000) void run(false);
  };
  const opts = { onOpen: catchUp, onResume: () => void run(false) };
  unlisten = [
    realtimeHub.listen<{ new: unknown }>('core', { event: '*', table: 'notebooks', filter: `owner_id=eq.${id}` }, (p) => onRealtime('notebooks', p.new), opts),
    realtimeHub.listen<{ new: unknown }>('core', { event: '*', table: 'notes', filter: `owner_id=eq.${id}` }, (p) => onRealtime('notes', p.new), opts),
  ];
}

function disconnect() {
  flushSoon.cancel();
  window.clearTimeout(retryTimer);
  for (const off of unlisten) off();
  unlisten = [];
  userId = null;
  setStatus('idle');
}

/** Stop syncing for good in this page (used right before the page rewrites notes and reloads — restore, sign-out). */
export function haltNotesSync(): void {
  halted = true;
  disconnect();
}

/** Upload everything pending now (used before signing out). Resolves when done or failed. */
export async function flushNotesNow(): Promise<void> {
  flushSoon.cancel();
  if (leader) await send();
}

/** Wait (up to `ms`) for the leader tab to report nothing pending; returns what is still pending. */
export async function drainNotes(ms = 5000): Promise<number> {
  await flushNotesNow();
  const end = Date.now() + ms;
  while (pendingNotesChanges() > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 250));
  return pendingNotesChanges();
}

// ── start ────────────────────────────────────────────────────────────────────

function runEngine() {
  leader = true;
  let current: string | null = null;
  const onUser = (id: string | null) => {
    if (id === current) return;
    current = id;
    if (id) connect(id);
    else disconnect();
  };
  useAuthStore.subscribe((s) => onUser(s.user?.id ?? null));
  onUser(useAuthStore.getState().user?.id ?? null);

  useNotesStore.subscribe((s, prev) => {
    if (applying || !userId || halted || persistenceFrozen()) return;
    if (s.notes === prev.notes && s.notebooks === prev.notebooks) return;
    state = trackChanges(state, prev, s, nowIso());
    persist();
    scheduleFlush();
  });

  const refresh = () => {
    if (userId && Date.now() - lastPull > REFRESH_MS) void run(false);
  };
  window.addEventListener('online', () => void run(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  tabs?.addEventListener('message', refresh);
}

// ── tabs that don't run the engine ───────────────────────────────────────────

const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pact-notes-sync');

/** A tab that waits to become the leader: while it is being looked at, the leader is asked to read what is new. */
function askLeaderToRefresh() {
  const ask = () => {
    if (!leader && !halted && document.visibilityState === 'visible') tabs?.postMessage('refresh');
  };
  ask();
  document.addEventListener('visibilitychange', ask);
  const timer = window.setInterval(() => (leader ? window.clearInterval(timer) : ask()), REFRESH_MS);
}

/**
 * Edits the engine isn't watching — made in a tab that doesn't run it, or while nobody is signed in — go straight into the bookkeeping of
 * the account that owns the notes. A leader that is there sees the same edit itself and writes its own record over this one; without
 * one (the browser was closed right after typing) this is what the next start finds. What is merely read back from another tab is not an edit.
 */
function recordUnwatchedEdits() {
  let rehydrating = false;
  useNotesStore.persist.onHydrate(() => {
    rehydrating = true;
    queueMicrotask(() => {
      rehydrating = false; // (localStorage is synchronous: by now it has been read, or has failed to be)
    });
  });
  useNotesStore.persist.onFinishHydration(() => {
    rehydrating = false;
  });
  useNotesStore.subscribe((s, prev) => {
    if ((leader && userId) || rehydrating || halted || persistenceFrozen()) return;
    if (s.notes === prev.notes && s.notebooks === prev.notebooks) return;
    const saved = readSyncState();
    if (!saved?.owner) return; // never synced: the first read finds everything here by itself
    try {
      localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(trackChanges(saved, prev, s, nowIso())));
    } catch {
      /* storage full: the note itself could not be saved either */
    }
  });
}

/** Every tab (leader or not) mirrors the bookkeeping into its sync badge: pending count and anything kept local-only. */
function watchBookkeeping() {
  const read = () => {
    const s = readSyncState();
    if (s) publish(s);
  };
  read();
  window.addEventListener('storage', (e) => {
    if (e.key === SYNC_STATE_KEY && !leader) read();
  });
}

let started = false;

export function startNotesSync(): void {
  if (started || !supabase) return;
  started = true;
  onDeviceWiped(haltNotesSync); // another tab signed out / erased everything: send nothing more from here
  watchBookkeeping();
  recordUnwatchedEdits();
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) {
    runEngine();
    return;
  }
  // Becomes leader when it gets the lock — immediately if no other pact tab is open, otherwise when the leader closes.
  void locks.request('pact-notes-sync', () => {
    runEngine();
    return new Promise<void>(() => {});
  });
  if (!leader) askLeaderToRefresh();
}
