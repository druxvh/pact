import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { GroupLabel, IconButton } from '@/components/ui';

export type Picked = { id: string; code: string; name?: string };

export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [x] = out.splice(from, 1);
  if (x !== undefined) out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/** Its button is about to go: the keyboard moves to the next line's, or the last one's, instead of back to the top of the page. */
function handOn(button: HTMLElement): void {
  const line = button.closest('li');
  const next = line?.nextElementSibling ?? line?.previousElementSibling;
  if (document.activeElement === button) next?.querySelector<HTMLElement>('button:last-of-type')?.focus();
}
// (at the ends the arrows only look disabled: a really disabled button would drop the keyboard's place the moment it did its work)
const END = 'aria-disabled:pointer-events-none aria-disabled:opacity-50';

/** The chosen coins, shares or currencies: their order is the order in the widget. */
export function PickList({ label, items, onChange, empty }: { label: string; items: readonly Picked[]; onChange: (ids: string[]) => void; empty: string }) {
  const ids = items.map((i) => i.id);
  return (
    <div>
      <GroupLabel>{label}</GroupLabel>
      {items.length === 0 && <p className="text-xs text-muted-foreground">{empty}</p>}
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li key={it.id} className="flex h-8 items-center gap-0.5 rounded-md border bg-muted/40 pl-2.5 pr-1 text-[13px]">
            <span className="shrink-0 font-medium">{it.code}</span>
            <span className="ml-1.5 min-w-0 flex-1 truncate text-xs text-muted-foreground">{it.name}</span>
            <IconButton
              size="icon-xs"
              tooltip={false}
              label={`Move ${it.code} up`}
              aria-disabled={i === 0}
              className={END}
              onClick={() => i > 0 && onChange(moved(ids, i, i - 1))}
            >
              <ChevronUp />
            </IconButton>
            <IconButton
              size="icon-xs"
              tooltip={false}
              label={`Move ${it.code} down`}
              aria-disabled={i === items.length - 1}
              className={END}
              onClick={() => i < items.length - 1 && onChange(moved(ids, i, i + 1))}
            >
              <ChevronDown />
            </IconButton>
            <IconButton
              size="icon-xs"
              tooltip={false}
              label={`Remove ${it.code}`}
              onClick={(e) => {
                handOn(e.currentTarget);
                onChange(ids.filter((x) => x !== it.id));
              }}
            >
              <X />
            </IconButton>
          </li>
        ))}
      </ul>
    </div>
  );
}
