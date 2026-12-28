import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button, GroupLabel, IconButton, Input } from '@/components/ui';
import { cn } from '@/lib/cn';
import { notify } from '@/lib/toast';
import { dayLetter, dayName, localWeekStart } from './days';
import { ICONS } from './icons';
import { daysNow, EVERY_DAY, type Habit, type Habits, ICON_IDS, MAX_NAME, move, remove, rename, restore, setDays, setIcon } from './logic';

export type Save = (f: (s: Habits) => Habits) => void;

export function deleteHabit(all: Habits, h: Habit, save: Save) {
  const at = all.habits.findIndex((x) => x.id === h.id);
  save((s) => remove(s, h.id));
  notify.undo(`Deleted “${h.name}”`, () => save((s) => restore(s, h, at)));
}

/** Name, icon, weekdays, place in the list, delete: the same form in the widget and in its settings. */
export function HabitForm({ habit, all, save, children }: { habit: Habit; all: Habits; save: Save; children?: ReactNode }) {
  // what is typed may be empty for a moment; the habit keeps its last real name
  const [name, setName] = useState(habit.name);
  const days = daysNow(habit);
  const first = localWeekStart();
  const at = all.habits.findIndex((h) => h.id === habit.id);
  return (
    <div className="space-y-3">
      <Input
        aria-label="Name"
        dir="auto"
        value={name}
        maxLength={MAX_NAME}
        onChange={(e) => {
          setName(e.target.value);
          if (e.target.value.trim()) save((s) => rename(s, habit.id, e.target.value));
        }}
        onBlur={() => !name.trim() && setName(habit.name)}
      />
      {children}
      <div>
        <GroupLabel>Icon</GroupLabel>
        <div className="grid grid-cols-9 gap-0.5">
          {ICON_IDS.map((id) => {
            const { icon: Icon, label } = ICONS[id];
            const on = habit.icon === id;
            return (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-pressed={on}
                onClick={() => save((s) => setIcon(s, habit.id, id))}
                className={cn(
                  'grid h-7 place-items-center rounded-md border border-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
                  on && 'border-brand bg-brand-soft text-brand-text',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <GroupLabel>{days === EVERY_DAY ? 'Every day' : 'On these days'}</GroupLabel>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 7 }, (_, i) => (first + i) % 7).map((d) => {
            const on = (days & (1 << d)) !== 0;
            return (
              <button
                key={d}
                type="button"
                aria-label={dayName(d)}
                aria-pressed={on}
                onClick={() => save((s) => setDays(s, habit.id, days ^ (1 << d)))}
                className={cn(
                  'h-7 rounded-md border text-xs font-medium',
                  on ? 'border-brand bg-brand text-brand-foreground' : 'border-input text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {dayLetter(d)}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex items-center gap-1">
        <IconButton label="Move up" size="icon-sm" disabled={at <= 0} onClick={() => save((s) => move(s, habit.id, -1))}>
          <ArrowUp />
        </IconButton>
        <IconButton label="Move down" size="icon-sm" disabled={at >= all.habits.length - 1} onClick={() => save((s) => move(s, habit.id, 1))}>
          <ArrowDown />
        </IconButton>
        <Button variant="danger" size="sm" className="ml-auto" onClick={() => deleteHabit(all, habit, save)}>
          <Trash2 />
          Delete
        </Button>
      </div>
    </div>
  );
}
