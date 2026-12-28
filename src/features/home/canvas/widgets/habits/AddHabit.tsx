import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton, Input } from '@/components/ui';
import type { Save } from './HabitForm';
import { ICONS } from './icons';
import { add, guessIcon, type Habits, MAX_HABITS, MAX_NAME } from './logic';

const IDEAS = ['Read', 'Walk', 'Stretch', 'Drink water', 'Journal', 'Sleep by eleven'];

/** A line to type a habit into, and a few to start from. */
export function AddHabit({ all, save, ideas = 0 }: { all: Habits; save: Save; ideas?: number }) {
  const [draft, setDraft] = useState('');
  const full = all.habits.length >= MAX_HABITS;
  const put = (name: string) => {
    if (!name.trim() || full) return;
    save((s) => add(s, name, guessIcon(name)));
    setDraft('');
  };
  if (full) return <p className="text-xs text-muted-foreground">{MAX_HABITS} habits is the most this widget holds.</p>;
  const names = new Set(all.habits.map((h) => h.name.toLowerCase()));
  const offers = IDEAS.filter((i) => !names.has(i.toLowerCase())).slice(0, ideas);
  return (
    <div className="space-y-2">
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          put(draft);
        }}
      >
        <Input aria-label="New habit" dir="auto" placeholder="A new habit" value={draft} maxLength={MAX_NAME} onChange={(e) => setDraft(e.target.value)} />
        <IconButton label="Add" type="submit" variant="secondary" tooltip={false} disabled={!draft.trim()}>
          <Plus />
        </IconButton>
      </form>
      {offers.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {offers.map((name) => {
            const { icon: Icon } = ICONS[guessIcon(name)];
            return (
              <Button key={name} size="xs" variant="outline" onClick={() => put(name)}>
                <Icon aria-hidden="true" />
                {name}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
