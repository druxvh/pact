import { Check, Plus, Repeat } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { CONSENT, hasDataConsent } from '@/lib/dataConsent';
import { notify } from '@/lib/toast';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetPlace } from '../../frame';
import { useApiKey } from '../../keys';
import { NeedsKey, RemoteView } from '../../RemoteView';
import { type Ask, askWith, type Remote, RemoteError, useRemote, writeCache } from '../../remote';
import type { WidgetProps } from '../../types';
import { useRoom } from '../weather/useRoom';
import { useTimes } from '../weather/zone';
import {
  belongs,
  closeTask,
  colourOf,
  DEMO_PROJECTS,
  demoTasks,
  dueText,
  groupTasks,
  HEAD_H,
  isProjects,
  isTasks,
  KEEP,
  loadProjects,
  loadTasks,
  movedOn,
  NEW_H,
  type Plan,
  type Projects,
  planFor,
  quickAdd,
  reopenTask,
  type Show,
  surelyNot,
  type Task,
  type Tasks,
  taskUrl,
  tickKey,
} from './logic';
import { meta } from './meta';

const TTL = 5 * 60_000;
const PROJECTS_TTL = 6 * 3_600_000;
/** How long the finished tick stays to be seen. */
const SEEN = 550;
/** A list asked for while a change was still travelling, which may not know of it yet, is in within this time. */
const LAG = 20_000;

export default function Widget({ id, config: { show } }: WidgetProps<{ show: Show }>) {
  const { preview } = useWidgetPlace();
  const token = useApiKey('todoist');
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {token || preview ? <Connected key={`${token}${show}`} id={id} token={token ?? ''} show={show} /> : <NeedsKey id={id} provider="todoist" />}
    </WidgetCard>
  );
}

function Connected({ id, token, show }: { id: string; token: string; show: Show }) {
  const [demo] = useState(() => demoTasks(new Date()));
  const me = token.slice(-4);
  const cacheKey = `todoist:${show}:${me}`;
  const tasks = useRemote<Tasks>({
    key: cacheKey,
    ttl: TTL,
    load: (ask) => loadTasks(ask, token, show),
    check: isTasks,
    demo,
    consent: CONSENT.widgetKey,
  });
  const projects = useRemote<Projects>({
    key: `todoist:projects:${me}`,
    ttl: PROJECTS_TTL,
    load: (ask) => loadProjects(ask, token),
    check: isProjects,
    demo: DEMO_PROJECTS,
    consent: CONSENT.widgetKey,
  });
  return (
    <RemoteView remote={tasks} id={id} provider="todoist" consent={CONSENT.widgetKey} staleAfter={TTL * 6}>
      {(data) => <List data={data} remote={tasks} cacheKey={cacheKey} projects={projects.data ?? {}} token={token} show={show} />}
    </RemoteView>
  );
}

/** Asks before each change as `useRemote` does before each question: a permission can be taken back at any time. */
async function asker(): Promise<Ask> {
  if (!(await hasDataConsent(CONSENT.widgetKey))) throw new RemoteError('consent');
  return askWith(new AbortController().signal);
}
const whyNot = (e: unknown): string => {
  const p = e instanceof RemoteError ? e.problem : 'failed';
  return p === 'offline'
    ? 'You’re offline.'
    : p === 'refused' || p === 'forbidden'
      ? 'Todoist didn’t accept your key.'
      : p === 'limited'
        ? 'Todoist asked for a short break.'
        : p === 'consent'
          ? 'Firefox needs your permission for this.'
          : p === 'missing'
            ? 'Todoist couldn’t find it.'
            : 'Todoist didn’t answer.';
};

type ListProps = { data: Tasks; remote: Remote<Tasks>; cacheKey: string; projects: Projects; token: string; show: Show };

/**
 * What Todoist said last, with the person's own changes laid over it: a tick shows at once, and is taken back if Todoist refuses. Once a change is through,
 * the list is asked for again.
 */
function useTasks({ data, remote, cacheKey, token, show }: ListProps, today: string) {
  const { preview } = useWidgetPlace();
  /** Ticked: still in view with its tick, then gone, since when (ms). */
  const [ticks, setTicks] = useState<Record<string, 'ticked' | number>>({});
  /** The same, without waiting for the next drawing. */
  const marks = useRef(ticks);
  /** Added or brought back here, until the next list has them. */
  const [extra, setExtra] = useState<Array<{ task: Task; at: number }>>([]);
  /** Tasks with a request under way: never two for one task. */
  const busy = useRef(new Set<string>());
  const latest = useRef({ data, remote });
  latest.current = { data, remote };
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** One fresh list for a burst of changes. */
  const refreshSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => (busy.current.size ? refreshSoon() : latest.current.remote.refresh()), 1200);
  };
  /** The kept answer learns of each change too, and counts as old: a tab opened next shows it at once and asks again. */
  const kept = useRef({ of: data, list: data.list });
  const keep = (change: (list: Task[]) => Task[]) => {
    const { data: d, remote: r } = latest.current;
    const list = change(kept.current.of === d ? kept.current.list : d.list).slice(0, KEEP);
    kept.current = { of: d, list };
    writeCache(cacheKey, { ...d, list }, Math.min(r.at ?? Date.now(), Date.now() - TTL));
  };
  /** Ticked, and the list at hand can't have it back yet. A later one can: someone reopened it. */
  const isGone = (t: Task) => {
    const mark = marks.current[tickKey(t)];
    return typeof mark === 'number' && (latest.current.remote.at ?? 0) - mark < LAG;
  };
  const setTick = (t: Task, to: 'ticked' | number | null) => {
    const { [tickKey(t)]: _, ...rest } = marks.current;
    marks.current = to ? { ...rest, [tickKey(t)]: to } : rest;
    setTicks(marks.current);
  };

  const reopen = async (t: Task) => {
    if (busy.current.has(t.id)) return;
    busy.current.add(t.id);
    try {
      await reopenTask(await asker(), token, t.id);
      setExtra((x) => [...x.filter((e) => e.task.id !== t.id), { task: t, at: Date.now() }]);
      keep((list) => [...list.filter((x) => x.id !== t.id), t]);
      setTick(t, null);
    } catch (e) {
      notify.error('Couldn’t bring it back', whyNot(e));
    } finally {
      busy.current.delete(t.id);
      refreshSoon();
    }
  };
  const close = async (t: Task, button: HTMLElement) => {
    // a second click on a finished tick must not close it again: a repeating task would skip a date
    if (preview || busy.current.has(t.id) || marks.current[tickKey(t)] === 'ticked' || isGone(t)) return;
    busy.current.add(t.id);
    setTick(t, 'ticked');
    const seen = new Promise((r) => setTimeout(r, SEEN));
    let sent = false;
    try {
      const ask = await asker();
      const moved = t.repeats && (await movedOn(ask, token, t));
      if (!moved) {
        sent = true;
        await closeTask(ask, token, t.id);
      }
      const at = Date.now();
      keep((list) => list.filter((x) => tickKey(x) !== tickKey(t)));
      busy.current.delete(t.id);
      if (moved) notify.info('Not ticked off again', `“${t.text}” already has another date in Todoist.`);
      else if (t.repeats) notify.info('Done for now', `“${t.text}” moves to its next date.`);
      else notify.undo('Task completed', () => void reopen(t), t.text);
      await seen;
      // undone in the meantime
      if (marks.current[tickKey(t)] !== 'ticked') return;
      if (document.activeElement === button) nextTo(button)?.focus();
      setTick(t, at);
      setExtra((x) => x.filter((e) => e.task.id !== t.id));
    } catch (e) {
      busy.current.delete(t.id);
      setTick(t, null);
      notify.error('Not ticked off', `${whyNot(e)}${!sent || surelyNot(e) ? '' : ' The list will show whether it went through.'}`);
    } finally {
      refreshSoon();
    }
  };
  /** true = the words can be cleared. */
  const add = async (text: string): Promise<boolean> => {
    if (preview) return false;
    try {
      const t = await quickAdd(await asker(), token, text);
      if (t && belongs(t, show, today)) {
        setExtra((x) => [...x, { task: t, at: Date.now() }]);
        keep((list) => [t, ...list.filter((x) => x.id !== t.id)]);
      } else notify.success('Added to Todoist', t && !t.due ? 'It has no date, so it isn’t in this list.' : undefined);
      return true;
    } catch (e) {
      if (surelyNot(e)) notify.error('Not added', whyNot(e));
      else notify.error('It may not have been added', 'Todoist didn’t answer. Look at the list before you add it again.');
      return false;
    } finally {
      refreshSoon();
    }
  };

  const at = remote.at ?? 0;
  const known = new Set(data.list.map((t) => t.id));
  const fresh = extra.filter((e) => !known.has(e.task.id) && at - e.at < LAG).map((e) => e.task);
  const list = [...data.list, ...fresh].filter((t) => {
    const mark = ticks[tickKey(t)];
    return typeof mark !== 'number' || at - mark >= LAG;
  });
  return { list, ticked: (t: Task) => ticks[tickKey(t)] === 'ticked', close, add };
}

/** Where the keyboard goes when a ticked row leaves: the next circle, else the one before, else the line for a new task. */
function nextTo(button: HTMLElement): HTMLElement | null {
  const root = button.closest('[data-tasks]');
  const all = [...(root?.querySelectorAll<HTMLElement>('button[aria-pressed]') ?? [])];
  const i = all.indexOf(button);
  return all[i + 1] ?? all[i - 1] ?? root?.querySelector('input') ?? null;
}

const RING: Record<Task['p'], string> = { 1: '#e0483d', 2: '#e58a13', 3: '#4a86e8', 4: 'var(--muted-foreground)' };

function List(props: ListProps) {
  const { data, projects, show, token } = props;
  const { w, h } = useRoom();
  const today = useDayKey();
  const times = useTimes();
  const { list, ticked, close, add } = useTasks(props, today);
  const groups = useMemo(() => groupTasks(list, today), [list, today]);
  const left = list.filter((t) => !ticked(t) && !t.fixed).length;
  const plan = planFor(w, h, list.length, groups.length);
  const wide = w >= 250;
  return (
    <div data-tasks className="flex min-h-0 flex-1 flex-col">
      {list.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
          {h >= 150 && (
            <span className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-brand-text">
              <Check className="size-5" aria-hidden="true" />
            </span>
          )}
          <p className="text-[13px] text-muted-foreground">{show === 'today' ? 'Nothing left for today.' : 'No tasks. Add one below.'}</p>
        </div>
      ) : (
        <div className={cn('min-h-0 flex-1 overflow-y-auto overflow-x-hidden', plan.pair && 'grid grid-cols-2 content-start gap-x-8')}>
          {groups.map((g) => (
            <section key={g.key} aria-label={g.label} className={plan.pair ? 'contents' : undefined}>
              {plan.heads && (
                <h3
                  className={cn('tabular flex items-center gap-1.5 text-xs font-semibold', g.late ? 'text-destructive-text' : 'text-foreground')}
                  style={{ height: HEAD_H }}
                >
                  {g.label}
                  <span className="font-normal text-muted-foreground">{g.tasks.length}</span>
                </h3>
              )}
              <ul className={plan.pair ? 'contents' : undefined}>
                {g.tasks.map((t) => (
                  <Row
                    key={tickKey(t)}
                    task={t}
                    done={ticked(t)}
                    late={g.late}
                    due={dueText(t, g.key, today, times.time)}
                    project={projects[t.project]}
                    plan={plan}
                    wide={wide}
                    onTick={(button) => void close(t, button)}
                  />
                ))}
              </ul>
            </section>
          ))}
          {data.more && <p className="py-1 text-xs text-muted-foreground">There are more in Todoist.</p>}
        </div>
      )}
      <QuickAdd key={token} onAdd={add} short={!wide} />
      <p className="sr-only" role="status">
        {left} left
      </p>
    </div>
  );
}

type RowProps = {
  task: Task;
  done: boolean;
  late: boolean;
  due: string;
  project: Projects[string] | undefined;
  plan: Plan;
  wide: boolean;
  onTick: (button: HTMLElement) => void;
};
function Row({ task: t, done, late, due, project, plan, wide, onTick }: RowProps) {
  const dot = project && (
    <span className={cn('flex min-w-0 items-center gap-1.5', !plan.under && 'shrink-0')} title={project.name}>
      <span className="size-2 shrink-0 rounded-full" style={{ background: colourOf(project.colour) }} aria-hidden="true" />
      {plan.named ? <span className="max-w-28 truncate">{project.name}</span> : <span className="sr-only">{project.name}</span>}
    </span>
  );
  const about = (
    <span className={cn('tabular flex items-center gap-2 whitespace-nowrap text-[11px] leading-4 text-muted-foreground', plan.under ? 'min-w-0' : 'shrink-0')}>
      {t.repeats && <Repeat className="size-3 shrink-0" role="img" aria-label="Repeats" />}
      {due && <span className={cn('shrink-0', late && 'text-destructive-text')}>{due}</span>}
      {dot}
    </span>
  );
  return (
    <li className={cn('flex min-w-0 items-center gap-2 transition-opacity duration-300', done && 'opacity-55')} style={{ height: plan.rowH }}>
      {t.fixed ? (
        <span className="w-6 shrink-0" />
      ) : (
        <button
          type="button"
          aria-pressed={done}
          aria-label={`Complete: ${t.text}${t.p < 4 ? `, priority ${t.p}` : ''}`}
          onClick={(e) => onTick(e.currentTarget)}
          className="group -ml-0.5 flex size-6 shrink-0 items-center justify-center rounded-full focus-visible:-outline-offset-2"
        >
          <span
            className={cn(
              'flex size-[17px] items-center justify-center rounded-full border transition-transform duration-150 ease-spring group-hover:scale-110',
              done && 'scale-110',
            )}
            style={{
              borderColor: RING[t.p],
              borderWidth: t.p < 4 ? 2 : 1.5,
              background: done ? RING[t.p] : `color-mix(in oklab, ${RING[t.p]} ${t.p < 4 ? 14 : 0}%, transparent)`,
              color: done ? 'var(--card)' : RING[t.p],
            }}
          >
            <Check
              className={cn('size-2.5 transition-opacity', done ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}
              strokeWidth={3.5}
              aria-hidden="true"
            />
          </span>
        </button>
      )}
      <div className="min-w-0 flex-1">
        <a
          href={taskUrl(t.id)}
          target="_blank"
          rel="noreferrer noopener"
          title={t.text}
          dir="auto"
          className={cn('block truncate hover:text-(--brand-text) focus-visible:-outline-offset-2', done && 'line-through', t.fixed && 'font-semibold')}
          style={{ fontSize: plan.size, lineHeight: plan.under ? '18px' : '20px' }}
        >
          {t.text}
        </a>
        {plan.under && about}
      </div>
      {!plan.under && (wide ? about : dot)}
    </li>
  );
}

function QuickAdd({ onAdd, short }: { onAdd: (text: string) => Promise<boolean>; short: boolean }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  // state arrives with the next drawing; two fast Enters come before it
  const lock = useRef(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const words = text.trim();
    if (!words || lock.current) return;
    lock.current = true;
    setSending(true);
    const ok = await onAdd(words);
    lock.current = false;
    setSending(false);
    if (ok) setText('');
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex shrink-0 items-end" style={{ height: NEW_H }}>
      <div className="flex h-7 w-full items-center gap-2 rounded-md bg-muted/60 pl-1.5 pr-1 transition-shadow focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/60">
        {sending ? <Spinner className="size-3.5 shrink-0" /> : <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          readOnly={sending}
          maxLength={500}
          enterKeyHint="done"
          autoComplete="off"
          aria-label="Add a task. Dates, #projects and p1 to p4 are understood."
          placeholder={short ? 'Add a task' : 'Call Sam tomorrow 5pm p1'}
          className="h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
        />
      </div>
    </form>
  );
}
