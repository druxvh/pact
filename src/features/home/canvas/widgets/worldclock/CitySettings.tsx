import { ArrowDown, ArrowUp, Plus, Search, X } from 'lucide-react';
import { type KeyboardEvent, useId, useMemo, useState } from 'react';
import { GroupLabel, IconButton, Input, InputGroup } from '@/components/ui';
import { cn } from '@/lib/cn';
import { isImeEvent } from '@/lib/hotkeys';
import { useSettingsStore } from '@/store/useSettingsStore';
import type { WidgetProps } from '../../types';
import { type City, MAX_CITIES, MAX_LABEL, nameOf } from './cities';
import { timeParts } from './logic';
import { searchCities } from './search';

type Config = { cities: City[] };
const same = (a: City, b: City) => a.zone === b.zone && a.label === b.label;

/** The name is kept while typing and saved when it is left: an emptied one falls back to the city's own. */
function Name({ city, onSave }: { city: City; onSave: (label: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft !== null) onSave(draft.trim() || nameOf(city.zone));
    setDraft(null);
  };
  return (
    <Input
      dir="auto"
      aria-label={`Name of ${city.label}`}
      value={draft ?? city.label}
      maxLength={MAX_LABEL}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && !isImeEvent(e.nativeEvent) && save()}
      className="h-7 min-w-0 flex-1 px-2"
    />
  );
}

export function CitySettings({ config, setConfig }: WidgetProps<Config>) {
  const { cities } = config;
  const clock = useSettingsStore((s) => s.clock);
  const list = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const found = useMemo(() => searchCities(query).filter((c) => !cities.some((o) => same(o, c))), [query, cities]);
  const full = cities.length >= MAX_CITIES;
  const now = Date.now();

  const add = (c: City | undefined) => {
    if (!c || full) return;
    setConfig({ cities: [...cities, c] });
    setQuery('');
    setActive(0);
  };
  const move = (i: number, by: number) => {
    const next = [...cities];
    const [c] = next.splice(i, 1);
    if (c) next.splice(i + by, 0, c);
    setConfig({ cities: next });
  };
  const onKey = (e: KeyboardEvent) => {
    if (isImeEvent(e.nativeEvent)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!found.length) return;
      setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
    } else if (e.key === 'Enter') add(found[active]);
    else if (e.key === 'Escape' && query) {
      setQuery('');
      e.stopPropagation(); // the first Escape only empties the box
    } else return;
    e.preventDefault();
  };

  return (
    <div>
      <GroupLabel>{`Cities (${cities.length} of ${MAX_CITIES})`}</GroupLabel>
      <ul className="space-y-1">
        {cities.map((c, i) => (
          // (not by its name: a row that is renamed must stay the same row, or the focus and the click that ended the typing are lost)
          <li key={`${c.zone}|${cities.slice(0, i).filter((o) => o.zone === c.zone).length}`} className="flex items-center gap-0.5">
            <Name
              city={c}
              onSave={(label) => {
                const next = { ...c, label };
                if (!cities.some((o) => same(o, next))) setConfig({ cities: cities.map((o, j) => (j === i ? next : o)) });
              }}
            />
            <IconButton size="icon-xs" className="ml-1" tooltip={false} label={`Move ${c.label} up`} disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp />
            </IconButton>
            <IconButton size="icon-xs" tooltip={false} label={`Move ${c.label} down`} disabled={i === cities.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown />
            </IconButton>
            <IconButton size="icon-xs" tooltip={false} label={`Remove ${c.label}`} onClick={() => setConfig({ cities: cities.filter((_, j) => j !== i) })}>
              <X />
            </IconButton>
          </li>
        ))}
      </ul>
      {full ? (
        <p className="mt-2 text-xs text-muted-foreground">Eight is the most. Remove one to add another.</p>
      ) : (
        <InputGroup
          className="mt-2"
          leading={<Search />}
          role="combobox"
          aria-label="Add a city"
          aria-expanded={found.length > 0}
          aria-controls={list}
          aria-activedescendant={found.length ? `${list}-${active}` : undefined}
          placeholder="Add a city"
          value={query}
          maxLength={40}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
        />
      )}
      {!full && query.trim() && (
        <div id={list} role="listbox" aria-label="Cities found" className="mt-1 space-y-px">
          {found.map((c, i) => {
            const t = timeParts(now, c.zone, clock);
            return (
              <div
                key={`${c.zone}|${c.label}`}
                id={`${list}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === active}
                onPointerMove={() => setActive(i)}
                // (the box keeps the focus, so several can be added in a row)
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => add(c)}
                onKeyDown={undefined}
                className={cn('flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px]', i === active && 'bg-accent')}
              >
                <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  {c.label} <span className="text-xs text-muted-foreground">{c.zone.split('/')[0]}</span>
                </span>
                <span className="tabular text-xs text-muted-foreground">{[t.time, t.period].filter(Boolean).join(' ')}</span>
              </div>
            );
          })}
          {found.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No city by that name. Try a bigger one nearby.</p>}
        </div>
      )}
    </div>
  );
}
