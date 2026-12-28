import { Check, CircleAlert, CircleDashed, ListTodo, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Badge, Button, IconButton } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { rowsFor } from '@/features/home/widgets/canvasLogic';
import { FitText } from '@/features/home/widgets/FitText';
import { type TodayBucket, type TodayTask, todayTasks } from '@/features/home/widgets/today';
import { useRoom } from '@/features/home/widgets/useRoom';
import { OpenLink, WidgetCard } from '@/features/home/widgets/WidgetCard';
import { type Task, useKanbanStore } from '@/features/kanban/store';
import { cn } from '@/lib/cn';
import { isImeEvent } from '@/lib/hotkeys';
import { notify } from '@/lib/toast';
import { useDayKey } from '@/lib/useDayKey';
import { useNavStore } from '@/store/useNavStore';

const demo = (title: string, bucket: TodayBucket): TodayTask => ({ task: { id: title, title } as Task, bucket });
const DEMO: readonly TodayTask[] = [
  demo('Send the invoice', 'overdue'),
  demo('Book the dentist', 'today'),
  demo('Buy a birthday card', 'today'),
  demo('Draft the talk', 'progress'),
  demo('Reply to Sam', 'upnext'),
  demo('Plan the weekend', 'upnext'),
  demo('Back up the photos', 'upnext'),
];

const TAG: Record<TodayBucket, { text: string; tone: 'destructive' | 'brand' | 'neutral' } | null> = {
  overdue: { text: 'Overdue', tone: 'destructive' },
  today: { text: 'Today', tone: 'brand' },
  progress: { text: 'In progress', tone: 'neutral' },
  upnext: null,
};

function Tag({ bucket, narrow }: { bucket: TodayBucket; narrow: boolean }) {
  const tag = TAG[bucket];
  if (!tag) return null;
  if (!narrow) return <Badge tone={tag.tone}>{tag.text}</Badge>;
  if (bucket === 'today') return <span className="sr-only">{tag.text}</span>; // (what the widget is called)
  const Icon = bucket === 'overdue' ? CircleAlert : CircleDashed;
  return (
    <span className="shrink-0" title={tag.text}>
      <Icon aria-hidden="true" className={cn('size-3.5', bucket === 'overdue' ? 'text-destructive-text' : 'text-muted-foreground')} />
      <span className="sr-only">{tag.text}</span>
    </span>
  );
}

function Row({ item, height, narrow, onDone }: { item: TodayTask; height: number; narrow: boolean; onDone: (task: Task) => void }) {
  const { task, bucket } = item;
  const large = height >= 34;
  return (
    <motion.li
      layout="position"
      data-bucket={bucket}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="flex min-w-0 items-center gap-2.5 rounded-md px-1 hover:bg-accent/60"
      style={{ height }}
    >
      <button
        type="button"
        aria-label={`Mark “${task.title}” as done`}
        onClick={() => onDone(task)}
        className={cn(
          'group relative grid shrink-0 place-items-center rounded-md border border-input transition-colors hover:border-brand hover:bg-brand-soft',
          large ? 'size-5' : 'size-[18px]',
          // the box stays small; its target grows to 28px and more
          "after:absolute after:-inset-[5px] after:content-['']",
        )}
      >
        <Check className="size-3 text-brand-text opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </button>
      <span dir="auto" className={cn('min-w-0 flex-1 truncate', large ? 'text-sm' : 'text-[13px]')} title={task.title}>
        {task.title}
      </span>
      <Tag bucket={bucket} narrow={narrow} />
    </motion.li>
  );
}

/** The day's tasks on the custom Home: as many as fit, with the line to add one always there. */
export function TodayCanvas() {
  const { preview, title: titled } = useWidgetPlace();
  const { w, h } = useRoom();
  const tasks = useKanbanStore((s) => s.tasks);
  const updateTask = useKanbanStore((s) => s.updateTask);
  const addTask = useKanbanStore((s) => s.addTask);
  const go = useNavStore((s) => s.go);
  const [draft, setDraft] = useState('');
  const today = useDayKey();
  const all = preview ? DEMO : todayTasks(tasks, today, Number.POSITIVE_INFINITY).items;
  const now = all.filter((i) => i.bucket === 'today' || i.bucket === 'overdue').length;
  const late = all.filter((i) => i.bucket === 'overdue').length;

  const add = () => {
    const title = draft.trim();
    if (!title || preview) return;
    if (addTask(useKanbanStore.getState().activeBoardId, 'todo', title, { due: today })) {
      setDraft('');
      notify.success('Added to today', title);
    }
  };
  const finish = (task: Task) => {
    if (preview) return;
    updateTask(task.id, { columnId: 'done' });
    notify.undo('Done', () => updateTask(task.id, { columnId: task.columnId }), task.title);
  };

  // low and wide: the list on the left in columns, the count and the field beside it
  const band = w >= 420 && h < 120;
  const panel = band ? Math.min(230, Math.round(w * 0.38)) : 0;
  const listW = band ? w - panel - 20 : w;
  const hero = !band && h >= 250 && w >= 200 && all.length > 0;
  const heroH = hero ? 72 : 0;
  const addH = h < 60 ? 24 : h < 220 ? 30 : 34;
  const columns = listW >= 460 || (band && listW >= 340) ? 2 : 1;
  const min = h < 60 ? 20 : h < 220 ? 26 : 30;
  const list = band ? h : h - addH - heroH;
  const { rows, height } = rowsFor(list, all.length, columns, min, h >= 220 ? 38 : 32);
  const shown = all.slice(0, rows * columns);
  const narrow = listW / columns < 230;
  const hidden = all.length - shown.length;

  const field = (
    <div className={cn('flex shrink-0 items-center', !band && 'mt-auto')} style={{ height: addH }}>
      <label className="group/add flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-md px-1 text-muted-foreground focus-within:bg-accent/60 hover:bg-accent/60">
        <span className={cn('grid shrink-0 place-items-center', height >= 34 ? 'w-5' : 'w-[18px]')}>
          <Plus aria-hidden="true" className="size-4" />
        </span>
        <input
          aria-label="Add a task for today"
          dir="auto"
          placeholder={w < 200 || band ? 'Add a task' : 'Add a task for today'}
          value={draft}
          maxLength={120}
          enterKeyHint="done"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !isImeEvent(e.nativeEvent) && add()}
          className="h-6 w-full min-w-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>
      {draft.trim() !== '' && (
        <IconButton label="Add" size="icon-xs" variant="soft" tooltip={false} onClick={add}>
          <Plus />
        </IconButton>
      )}
      {!titled && hidden > 0 && draft.trim() === '' && (
        <Button size="xs" variant="ghost" onClick={() => go('kanban')} aria-label={`${hidden} more on the board`}>
          +{hidden}
        </Button>
      )}
    </div>
  );
  const count = (size: number) => (
    <div className="flex min-w-0 items-end gap-2.5">
      <FitText line display fit={String(now)} w={120} h={size} max={size} leading={1} />
      <p className="min-w-0 truncate pb-0.5 text-[13px] leading-tight text-muted-foreground">
        {now === 0 ? 'due today' : 'to do today'}
        {late > 0 && <span className="text-destructive-text"> · {late} overdue</span>}
      </p>
    </div>
  );
  const items = (
    <ul className="-ml-1 grid min-w-0 content-start gap-x-4" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      <AnimatePresence initial={false} mode="popLayout">
        {shown.map((item) => (
          <Row key={item.task.id} item={item} height={height} narrow={narrow} onDone={finish} />
        ))}
      </AnimatePresence>
    </ul>
  );

  return (
    <WidgetCard icon={ListTodo} title="Today" action={all.length > 0 ? <OpenLink to="kanban" label={`All ${all.length}`} /> : undefined}>
      {band ? (
        <div className="flex flex-1 items-center gap-5">
          <div className="min-w-0 flex-1">
            {shown.length > 0 ? (
              items
            ) : (
              <p className="text-[13px] text-muted-foreground">{all.length ? 'Open the board to see them.' : 'Nothing on your plate. Enjoy the quiet.'}</p>
            )}
          </div>
          <div className="flex shrink-0 flex-col justify-center gap-1 border-l pl-4" style={{ width: panel }}>
            {h >= 66 && count(28)}
            {field}
          </div>
        </div>
      ) : (
        <>
          {hero && <div style={{ height: heroH }}>{count(52)}</div>}
          {all.length === 0 && list >= 20 ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
              {list >= 90 && (
                <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand-text">
                  <Check aria-hidden="true" className="size-5" />
                </span>
              )}
              <p className={cn('text-balance text-[13px] leading-snug text-muted-foreground', list < 40 && 'w-full truncate text-left leading-5')}>
                {list < 40 ? 'Nothing on your plate' : 'Nothing on your plate. Enjoy the quiet.'}
              </p>
            </div>
          ) : (
            items
          )}
          <div className={cn('-ml-1', (all.length === 0 || h < 220) && 'mt-auto')}>{field}</div>
        </>
      )}
    </WidgetCard>
  );
}
