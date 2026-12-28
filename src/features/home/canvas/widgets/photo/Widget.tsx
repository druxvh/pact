import { ChevronLeft, ChevronRight, ImageOff, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { type DragEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Button, Spinner } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { pluralize } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetData } from '../../data';
import { useBody, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { missingOf, removePicture, useAdder, useAssetUrl, useLayers } from './album';
import { type Album, cleanAlbum, type Every, firstOf, MAX_PICTURES, minuteOf, step } from './logic';
import { meta } from './meta';
import './photo.css';
import { Scene } from './Scene';

type Config = { every: Every; fit: boolean };
const DEMO: Album = { assets: [], last: '', day: '' };

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');

/** Without a frame the picture is the frame; in a card it fills it to the edge; under a title or on glass it is matted, like a print. */
function Shell({ children }: { children: ReactNode }) {
  const { frame, title } = useWidgetPlace();
  const edge = frame === 'card' && !title;
  return (
    <WidgetCard icon={meta.icon} title={meta.label} className={cn(edge && 'overflow-hidden p-0!')}>
      <div
        className={cn(
          'relative isolate min-h-0 flex-1 overflow-hidden',
          edge ? 'rounded-[calc(var(--radius-lg)-1px)]' : frame === 'bare' ? 'rounded-lg' : 'rounded-md',
        )}
      >
        {children}
      </div>
    </WidgetCard>
  );
}

function Picker({ onPick, children }: { onPick: (files: File[]) => void; children: (open: () => void) => ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Pick pictures"
        onChange={(e) => {
          onPick([...(e.target.files ?? [])]);
          e.target.value = ''; // the same file again is a change again
        }}
      />
      {children(() => input.current?.click())}
    </>
  );
}

const TOOL = 'grid size-7 shrink-0 place-items-center rounded-md text-white hover:bg-white/20 focus-visible:outline-white active:scale-95';

function Live({ id, config }: WidgetProps<Config>) {
  const { w, h, frame, title } = useWidgetPlace();
  const body = useBody();
  const [album, set] = useWidgetData(id, cleanAlbum, DEMO);
  const today = useDayKey();
  const [shown, setShown] = useState(() => firstOf(album, config.every, today, Date.now()));
  const [lost, setLost] = useState<readonly string[]>([]);
  const [over, setOver] = useState(false);
  const { busy, add } = useAdder(set, false);
  const root = useRef<HTMLElement>(null);
  const touched = useRef(false);

  const here = album.assets.filter((a) => !lost.includes(a));
  const current = here.includes(shown) ? shown : here.includes(album.last) ? album.last : (here[0] ?? '');
  const { layers, trouble } = useLayers(current);

  const show = (next: string) => {
    setShown(next);
    set((now) => ({ ...now, last: next, day: today }));
  };

  // a new tab, or a new day under an open one, is the next picture's turn: remember whose it was
  const opened = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once when it opens, then when the day or the setting changes
  useEffect(() => {
    const first = !opened.current;
    opened.current = true;
    if (!album.assets.length || config.every === '60') return;
    if (config.every === 'tab' ? first : album.day !== today) show(first ? shown : step(album.assets, album.last, 1));
    else if (config.every === 'day') setShown(album.last); // another tab has begun the day
  }, [config.every, today]);

  // every minute, on the minute; not while it is out of sight, nor under the pointer (the buttons act on the picture one sees)
  const count = here.length;
  const list = here.join(' ');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `list` stands for the pictures
  useEffect(() => {
    if (config.every !== '60' || count < 2) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let minute = minuteOf(Date.now());
    const tick = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      const passed = minuteOf(now) - minute;
      if (passed > 0 && !touched.current) {
        minute += passed;
        setShown((s) => step(here, here.includes(s) ? s : (here[0] ?? ''), passed));
      }
      timer = setTimeout(tick, 60_000 - (now % 60_000) + 20);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [config.every, count, list]);

  // one file is gone: find out about all of them at once, and pass them over
  useEffect(() => {
    if (!trouble?.missing || trouble.id !== current) return;
    let alive = true;
    void missingOf(album.assets).then((gone) => alive && setLost([...new Set([...gone, trouble.id])]));
    return () => {
      alive = false;
    };
  }, [trouble, current, album.assets]);

  const pick = (files: File[]) => {
    void add(
      files,
      (first) => {
        setShown(first);
        setLost([]);
      },
      lost,
    );
  };

  // a picture pasted while the pointer or the keyboard is in the frame
  const latest = useRef(pick);
  latest.current = pick;
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const el = root.current;
      const files = [...(e.clipboardData?.files ?? [])];
      if (!el || !files.length || (e.target as Element | null)?.closest?.('input, textarea, [contenteditable]')) return;
      if (!el.matches(':hover')) {
        // the focus counts only when the pointer is in no other frame
        const other = [...document.querySelectorAll('[data-pictures]')].some((f) => f.matches(':hover'));
        if (other || !el.contains(document.activeElement)) return;
      }
      e.preventDefault();
      latest.current(files);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, []);

  const small = w < 200 || h < 130;
  // the buttons there is room for; adding and removing are in the settings too
  const tools = Math.floor(((frame === 'bare' || (frame === 'card' && !title) ? w : body.w) - 8) / 28);
  const at = here.indexOf(current) + 1;
  const remove = () => {
    const next = step(here, current, 1);
    setShown(next === current ? '' : next);
    void removePicture(album, current, set);
  };

  return (
    <section
      ref={root}
      aria-label="Pictures"
      data-pictures
      className="group absolute inset-0"
      onPointerEnter={() => {
        touched.current = true;
      }}
      onPointerLeave={() => {
        touched.current = false;
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault(); // or the browser would leave the page for the file
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(false);
        pick([...e.dataTransfer.files]);
      }}
    >
      <Picker onPick={pick}>
        {(open) =>
          current ? (
            <>
              {layers.length === 0 && <div className="absolute inset-0 bg-muted" />}
              {layers.map((l) => (
                <div key={l.url} className="photo-in absolute inset-0">
                  {!config.fit && (
                    <img
                      src={l.url}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="absolute inset-0 size-full scale-125 object-cover blur-2xl brightness-75"
                    />
                  )}
                  <img
                    src={l.url}
                    alt={`Yours, ${here.indexOf(l.id) + 1} of ${here.length}`}
                    draggable={false}
                    className={cn('absolute inset-0 size-full', config.fit ? 'object-cover' : 'object-contain')}
                  />
                </div>
              ))}
              <div
                className={cn(
                  'absolute inset-x-0 bottom-0 z-10 flex items-center bg-linear-to-t from-black/70 to-transparent opacity-0 transition-opacity duration-200',
                  'focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100',
                  small ? 'justify-center p-1 pt-5' : 'gap-0.5 p-2 pt-10',
                )}
              >
                {here.length > 1 && (
                  <>
                    {tools >= 4 && (
                      <button type="button" aria-label="Previous picture" onClick={() => show(step(here, current, -1))} className={TOOL}>
                        <ChevronLeft className="size-4" aria-hidden="true" />
                      </button>
                    )}
                    <button type="button" aria-label="Next picture" onClick={() => show(step(here, current, 1))} className={TOOL}>
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button>
                  </>
                )}
                {!small && here.length > 1 && (
                  <span className="tabular px-1.5 text-xs font-medium text-white">
                    {at} / {here.length}
                  </span>
                )}
                {!small && <span className="flex-1" />}
                {tools >= (here.length > 1 ? 2 : 1) && (
                  <button type="button" aria-label="Add pictures" title="Add pictures" onClick={open} className={TOOL}>
                    <Plus className="size-4" aria-hidden="true" />
                  </button>
                )}
                {tools >= (here.length > 1 ? 3 : 2) && (
                  <button type="button" aria-label="Remove this picture" title="Remove this picture" onClick={remove} className={TOOL}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              {trouble && !trouble.missing && trouble.id === current && layers.length === 0 && (
                <p className="absolute inset-0 grid place-items-center p-3 text-center text-xs text-muted-foreground">
                  The picture couldn’t be read. Reload the page to try again.
                </p>
              )}
            </>
          ) : album.assets.length > 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-hidden bg-muted p-3 text-center">
              {!small && <ImageOff className="size-5 text-muted-foreground" aria-hidden="true" />}
              <p className="text-xs leading-snug text-muted-foreground">
                {small ? 'Not on this device' : `${pluralize(album.assets.length, 'picture')} not on this device. A backup leaves pictures out.`}
              </p>
              <Button size="xs" variant="outline" onClick={open}>
                Add pictures
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={open}
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-[inherit] border border-dashed border-foreground/25 bg-card/60 p-2 text-center -outline-offset-2 transition-colors hover:border-brand hover:bg-brand-soft"
            >
              <ImagePlus className={cn('text-brand-text', small ? 'size-5' : 'size-7')} strokeWidth={1.5} aria-hidden="true" />
              <span className="text-[13px] font-medium">Add pictures</span>
              {!small && <span className="text-xs text-muted-foreground">Or drop them here. They stay on this device.</span>}
            </button>
          )
        }
      </Picker>
      {(over || busy) && (
        <div
          className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[inherit] bg-black/60 p-2 text-center text-[13px] font-medium text-white"
          role="status"
        >
          {over ? (
            'Drop to add'
          ) : (
            <span className="flex items-center gap-2">
              <Spinner />
              {busy && busy.of > 1 ? `Adding ${busy.at} of ${busy.of}` : 'Adding'}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

export default function Widget(props: WidgetProps<Config>) {
  const { preview } = useWidgetPlace();
  return (
    <Shell>
      {preview ? (
        <div role="img" aria-label="A sample picture of hills at dusk">
          <Scene />
        </div>
      ) : (
        <Live {...props} />
      )}
    </Shell>
  );
}

function Thumb({ id, n, onRemove }: { id: string; n: number; onRemove: () => void }) {
  const url = useAssetUrl(id);
  return (
    <li className="group/thumb relative aspect-square overflow-hidden rounded-md bg-muted">
      {url ? (
        <img src={url} alt={`${n}`} loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />
      ) : (
        url === null && <ImageOff className="absolute inset-0 m-auto size-4 text-muted-foreground" role="img" aria-label={`${n}, not on this device`} />
      )}
      <button
        type="button"
        aria-label={`Remove picture ${n}`}
        onClick={onRemove}
        className="absolute right-0.5 top-0.5 grid size-6 place-items-center rounded-md bg-black/65 text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover/thumb:opacity-100 pointer-coarse:opacity-100"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

/** All of them at a glance, for the settings panel. */
export function Settings({ id }: WidgetProps<Config>) {
  const [album, set] = useWidgetData(id, cleanAlbum, DEMO);
  const { busy, add } = useAdder(set, false);
  const label = useId();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span id={label} className="text-[13px] font-medium">
          Pictures{' '}
          <span className="tabular font-normal text-muted-foreground">
            {album.assets.length} of {MAX_PICTURES}
          </span>
        </span>
        <Picker onPick={(files) => void add(files)}>
          {(open) => (
            <Button size="sm" variant="outline" loading={busy !== null} disabled={album.assets.length >= MAX_PICTURES} onClick={open}>
              <ImagePlus />
              Add
            </Button>
          )}
        </Picker>
      </div>
      {album.assets.length > 0 && (
        <ul aria-labelledby={label} className="grid grid-cols-5 gap-1.5">
          {album.assets.map((a, i) => (
            <Thumb key={a} id={a} n={i + 1} onRemove={() => void removePicture(album, a, set)} />
          ))}
        </ul>
      )}
    </div>
  );
}
