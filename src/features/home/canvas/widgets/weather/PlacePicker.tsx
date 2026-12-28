import { MapPin, Search, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Button, GroupLabel, IconButton, InputGroup, Spinner } from '@/components/ui';
import { cn } from '@/lib/cn';
import { CONSENT, hasDataConsent, requestDataConsent } from '@/lib/dataConsent';
import { askWith } from '../../remote';
import { MIN_QUERY, type Place, searchPlaces, whereabouts } from './place';

type Found = { places: Place[] } | { error: true } | null;
const PAUSE = 350;

/** Type a town, pick it from the list. Never asks where the person is. */
export function PlacePicker({ value, onChange }: { value: Place | null; onChange: (p: Place | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  /** Firefox: may what is typed be sent? null = not known yet. */
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  const id = useId();
  const query = text.trim();

  useEffect(() => {
    let live = true;
    void hasDataConsent(CONSENT.widgetPlace).then((ok) => live && setAllowed(ok));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    setFound(null);
    setActive(0);
    setBusy(false);
    if (query.length < MIN_QUERY || allowed !== true) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        // asked again at the moment of sending: it can be withdrawn while this panel is open
        if (!(await hasDataConsent(CONSENT.widgetPlace))) return setAllowed(false);
        const places = await searchPlaces(askWith(stop.signal), query, navigator.language);
        if (!stop.signal.aborted) setFound({ places });
      } catch {
        if (!stop.signal.aborted) setFound({ error: true });
      } finally {
        if (!stop.signal.aborted) setBusy(false);
      }
    }, PAUSE);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [query, allowed]);

  const places = found && 'places' in found ? found.places : [];
  // what had the focus is gone after each of these: it goes on to what stands there now, not back to the top of the page
  const focusNext = () => requestAnimationFrame(() => (input.current ?? change.current)?.focus());
  const pick = (p: Place) => {
    onChange(p);
    setText('');
    setEditing(false);
    focusNext();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // Enter, Escape and the arrows belong to the input method while it is open
    if (e.nativeEvent.isComposing) return e.stopPropagation();
    const chosen = places[active];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!places.length) return;
      e.preventDefault();
      setActive((n) => (n + (e.key === 'ArrowDown' ? 1 : -1) + places.length) % places.length);
    } else if (e.key === 'Enter' && chosen) {
      e.preventDefault();
      pick(chosen);
    } else if (e.key === 'Escape' && (text || editing)) {
      // closes the search, not the settings round it
      e.preventDefault();
      e.stopPropagation();
      setText('');
      setEditing(false);
      focusNext();
    }
  };

  if (value && !editing) {
    return (
      <div>
        <GroupLabel>Place</GroupLabel>
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 py-1.5 pl-2.5 pr-1.5 text-[13px]">
          <MapPin className="size-3.5 shrink-0 text-brand-text" aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate font-medium">{value.name}</span>
            {whereabouts(value) && <span className="block truncate text-xs text-muted-foreground">{whereabouts(value)}</span>}
          </span>
          <Button
            ref={change}
            size="xs"
            variant="ghost"
            onClick={() => {
              setEditing(true);
              focusNext();
            }}
          >
            Change
          </Button>
          <IconButton
            label="Remove the place"
            size="icon-xs"
            onClick={() => {
              onChange(null);
              focusNext();
            }}
          >
            <X />
          </IconButton>
        </div>
      </div>
    );
  }
  if (allowed === false) {
    return (
      <div className="space-y-2">
        <GroupLabel>Place</GroupLabel>
        <p className="text-xs leading-snug text-muted-foreground">Searching sends what you type to Open-Meteo. Firefox asks you first.</p>
        <Button size="sm" variant="outline" onClick={() => void requestDataConsent(CONSENT.widgetPlace).then(setAllowed)}>
          <Search />
          Search for a place
        </Button>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-muted-foreground">
        Place
      </label>
      <InputGroup
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={places.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={places[active] ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        maxLength={60}
        leading={<Search />}
        trailing={busy ? <Spinner /> : undefined}
        placeholder="Search for a town or city"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div id={`${id}-list`} role="listbox" aria-label="Places found" className={cn(places.length > 0 && 'mt-1.5 rounded-md border p-1')}>
        {places.map((p, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: two results can have one name and, rounded, one place; a line keeps no state
            key={i}
            id={`${id}-${i}`}
            type="button"
            role="option"
            aria-selected={i === active}
            tabIndex={-1}
            onClick={() => pick(p)}
            onPointerMove={() => setActive(i)}
            className={cn('flex w-full min-w-0 items-baseline gap-2 rounded-sm px-2 py-1 text-left text-[13px]', i === active && 'bg-accent')}
          >
            <span className="max-w-[60%] shrink-0 truncate font-medium">{p.name}</span>
            <span className="truncate text-xs text-muted-foreground">{whereabouts(p)}</span>
          </button>
        ))}
      </div>
      <p role="status" className="mt-1.5 text-xs text-muted-foreground empty:hidden">
        {found && 'error' in found
          ? navigator.onLine === false
            ? 'You’re offline. Searching needs a connection.'
            : 'The search didn’t answer. Change a letter to try again.'
          : found && !places.length
            ? `Nothing found for “${query}”.`
            : ''}
      </p>
    </div>
  );
}
