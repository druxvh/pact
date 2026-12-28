import { ArrowDown, ArrowUp, ExternalLink, MoreHorizontal, Pencil, Plus, SquareArrowOutUpRight, Trash2 } from 'lucide-react';
import { type DragEvent, type MouseEvent, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { Button, confirm, createDropdownHandle, DropdownContent, DropdownItem, DropdownMenu, DropdownSeparator, DropdownTrigger } from '@/components/ui';
import { brandFor } from '@/features/home/brandIcons';
import { SiteIcon } from '@/features/home/SiteIcon';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { openUrl } from '@/lib/ext';
import { pluralize, uid } from '@/lib/format';
import { notify } from '@/lib/toast';
import { hostnameOf } from '@/lib/url';
import { useWidgetData } from '../../data';
import { useBody, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { useSort } from '../checklist/sort';
import { LinkDialog } from './LinkDialog';
import {
  ASK_ABOVE,
  addLinks,
  cleanFolder,
  DROP_TYPES,
  dropLink,
  editLink,
  type Folder,
  type Found,
  type Link,
  linksFromDrop,
  listColumns,
  MAX_LINKS,
  mustBeIcons,
  putLink,
  sortLinks,
  tilesFor,
  titleFor,
} from './logic';
import { meta } from './meta';

type Config = { name: string; look: 'list' | 'icons' };

const demo = (title: string, url: string): Link => ({ id: title, title, url });
const DEMO: Folder = {
  links: [
    demo('Figma', 'https://www.figma.com/'),
    demo('GitHub', 'https://github.com/'),
    demo('Notion', 'https://www.notion.so/'),
    demo('Wikipedia', 'https://en.wikipedia.org/'),
    demo('Spotify', 'https://open.spotify.com/'),
  ],
};

/** Plain clicks use this tab, modifier and middle clicks a new one, as on the shortcuts. */
function onLink(e: MouseEvent, url: string) {
  e.preventDefault();
  openUrl(url, { newTab: e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1 });
}

export default function Widget({ id, config }: WidgetProps<Config>) {
  const [folder, set] = useWidgetData(id, cleanFolder, DEMO);
  const { title: titled } = useWidgetPlace();
  const { w, h } = useBody();
  const [menu] = useState(() => createDropdownHandle<Link>()); // one per widget: folders stand side by side
  const [dialog, setDialog] = useState<{ open: boolean; editing: Link | null }>({ open: false, editing: null });
  const [over, setOver] = useState(false);
  const { links } = folder;
  const sort = useSort(
    links.map((l) => l.id),
    (order) => set((now) => sortLinks(now, order)),
    useMotionOff(),
  );
  const by = new Map(links.map((l) => [l.id, l]));
  const icons = config.look === 'icons' || mustBeIcons(w, h);
  const tiles = tilesFor(w, h, links.length);
  const columns = icons ? tiles.columns : listColumns(w, h, links.length);
  const allInTitle = titled && links.length > 1 && w >= 130; // else it is in every link's menu
  const host = !icons && w / columns >= 230;
  const roomy = !icons && h / Math.max(1, Math.ceil(links.length / columns) + 1) >= 42;

  const add = (found: readonly Found[]) => {
    const named = found.map((f) => ({ url: f.url, title: titleFor(f.title, f.url, brandFor(f.url)?.title) }));
    let r: ReturnType<typeof addLinks> | null = null;
    set((now) => {
      const next = addLinks(now, named, () => uid('l'));
      r = next;
      return next.folder;
    });
    const { added, known, left } = r ?? { added: [], known: 0, left: 0 };
    if (left) notify.info(`A folder holds ${MAX_LINKS} links`, 'Remove one to add another.');
    else if (!added.length && known) notify.info('That link is already here');
  };
  const remove = (l: Link) => {
    const at = links.findIndex((x) => x.id === l.id);
    set((now) => dropLink(now, l.id));
    notify.undo(`Removed ${l.title}`, () => set((now) => putLink(now, l, at)));
  };
  const openAll = async () => {
    const n = links.length;
    if (n > ASK_ABOVE && !(await confirm({ title: `Open ${n} links?`, description: 'Each opens in a tab of its own.', confirmLabel: `Open ${n} tabs` })))
      return;
    for (const l of links) openUrl(l.url, { newTab: true });
  };
  const ask = () => setDialog({ open: true, editing: null });

  // (React also hands us what is dropped on our dialog, which stands elsewhere in the page)
  const here = (e: DragEvent) => e.currentTarget.contains(e.target as Node);
  const drop = {
    onDragOver: (e: DragEvent) => {
      if (!here(e) || !DROP_TYPES.some((t) => e.dataTransfer.types.includes(t))) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = e.dataTransfer.effectAllowed === 'link' ? 'link' : 'copy';
      setOver(true);
    },
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false),
    onDrop: (e: DragEvent) => {
      setOver(false);
      if (!here(e) || !DROP_TYPES.some((t) => e.dataTransfer.types.includes(t))) return;
      e.preventDefault();
      const found = linksFromDrop((t) => e.dataTransfer.getData(t));
      if (found.length) add(found);
      else notify.info('That isn’t a link', 'Drop a web address.');
    },
  };

  const more = (l: Link) => (
    <DropdownTrigger
      handle={menu}
      payload={l}
      data-fixed
      aria-label={`Options for ${l.title}`}
      className={cn(
        'absolute grid size-6 place-items-center rounded-md border bg-popover text-muted-foreground opacity-0 shadow-xs transition-opacity hover:text-foreground',
        'focus-visible:opacity-100 group-hover/row:opacity-100 data-[popup-open]:opacity-100 pointer-coarse:opacity-100',
        icons ? 'right-0 top-0' : 'right-1 top-1/2 -translate-y-1/2',
        sort.held && 'invisible',
      )}
    >
      <MoreHorizontal className="size-3.5" aria-hidden="true" />
    </DropdownTrigger>
  );

  return (
    <div className="relative h-full" {...drop}>
      <WidgetCard
        icon={meta.icon}
        title={config.name.trim() || meta.label}
        action={
          allInTitle ? (
            <Button size={w < 180 ? 'icon-xs' : 'xs'} variant="ghost" aria-label="Open all" onClick={() => void openAll()} className="-mr-1">
              <SquareArrowOutUpRight />
              {w >= 180 && 'Open all'}
            </Button>
          ) : undefined
        }
      >
        <div className="flex min-h-0 flex-1 flex-col">
          {links.length === 0 ? (
            <button
              type="button"
              onClick={ask}
              className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-foreground/25 p-1 text-center -outline-offset-2 transition-colors hover:border-brand hover:bg-brand-soft"
            >
              <span className="flex items-center gap-1.5 text-[13px] font-medium">
                <Plus className="size-4 shrink-0 text-brand-text" aria-hidden="true" />
                Add a link
              </span>
              {h >= 90 && w >= 150 && <span className="text-xs text-muted-foreground">Or drop one here</span>}
            </button>
          ) : (
            <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
              <ul
                ref={sort.list}
                aria-label={config.name.trim() || meta.label}
                className={cn('relative grid', icons ? 'justify-items-center gap-y-0' : 'gap-x-3')}
                style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
              >
                {sort.order.map((lid) => {
                  const l = by.get(lid);
                  if (!l) return null;
                  const held = sort.held === lid;
                  return (
                    <li
                      key={lid}
                      {...sort.row(lid)}
                      className={cn(
                        'group/row relative rounded-md transition-[background-color,box-shadow]',
                        icons ? 'w-full max-w-24' : 'w-full',
                        held ? 'z-10 bg-popover shadow-lg ring-1 ring-border ring-inset' : 'focus-within:bg-accent/60 hover:bg-accent/60',
                      )}
                    >
                      <a
                        href={l.url}
                        title={icons ? `${l.title}\n${hostnameOf(l.url)}` : l.url}
                        draggable={false}
                        onClick={(e) => onLink(e, l.url)}
                        onAuxClick={(e) => e.button === 1 && onLink(e, l.url)}
                        onKeyDown={(e) => {
                          if (!e.altKey || !e.key.startsWith('Arrow')) return;
                          e.preventDefault();
                          const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
                          sort.move(lid, links.indexOf(l) + (back ? -1 : 1));
                        }}
                        data-grip // keeps the focus when it is moved by keys
                        className={cn(
                          'flex min-w-0 select-none items-center rounded-md -outline-offset-2',
                          icons ? 'flex-col justify-center gap-1.5 px-0.5 py-1' : cn('gap-2.5 px-1', roomy ? 'h-10' : 'h-[31px]', 'pointer-coarse:pr-8'),
                        )}
                      >
                        <SiteIcon
                          url={l.url}
                          title={l.title}
                          size={icons ? tiles.size : roomy ? 28 : 22}
                          className={cn('transition-transform duration-200 ease-out-expo', !held && 'group-hover/row:scale-105')}
                        />
                        {(!icons || tiles.label) && (
                          <span
                            dir="auto"
                            className={cn(
                              'truncate',
                              icons ? 'w-full px-0.5 text-center text-xs text-muted-foreground' : cn('text-[13px] font-medium', host && 'max-w-3/4 shrink-0'),
                            )}
                          >
                            {l.title}
                          </span>
                        )}
                        {host && (
                          <span className="min-w-0 flex-1 truncate text-right pl-2 text-xs text-muted-foreground transition-opacity group-hover/row:opacity-0">
                            {hostnameOf(l.url)}
                          </span>
                        )}
                      </a>
                      {more(l)}
                    </li>
                  );
                })}
                {links.length < MAX_LINKS && (
                  <li className={icons ? 'w-full max-w-24' : 'w-full'}>
                    <button
                      type="button"
                      aria-label="Add a link"
                      onClick={ask}
                      className={cn(
                        'group/add flex w-full items-center rounded-md text-muted-foreground -outline-offset-2 transition-colors hover:bg-accent/60 hover:text-foreground',
                        icons ? 'flex-col justify-center gap-1.5 px-0.5 py-1' : cn('gap-2.5 px-1 text-[13px]', roomy ? 'h-10' : 'h-[31px]'),
                      )}
                    >
                      <span
                        className={cn(
                          'grid shrink-0 place-items-center',
                          icons && 'rounded-lg border border-dashed border-foreground/25 group-hover/add:border-brand',
                        )}
                        style={{ width: icons ? tiles.size : roomy ? 28 : 22, height: icons ? tiles.size : roomy ? 28 : 22 }}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </span>
                      {(!icons || tiles.label) && <span className={cn('truncate', icons && 'text-xs')}>{icons ? 'Add' : 'Add a link'}</span>}
                    </button>
                  </li>
                )}
              </ul>
              <p className="sr-only" aria-live="polite">
                {sort.said}
              </p>
            </div>
          )}
        </div>

        <DropdownMenu handle={menu}>
          {({ payload: l }) => {
            if (!l) return null;
            const at = links.findIndex((x) => x.id === l.id);
            return (
              <DropdownContent className="min-w-44">
                <DropdownItem icon={<ExternalLink />} onClick={() => openUrl(l.url, { newTab: true })}>
                  Open in a new tab
                </DropdownItem>
                {!allInTitle && links.length > 1 && (
                  <DropdownItem icon={<SquareArrowOutUpRight />} onClick={() => void openAll()}>
                    Open all {pluralize(links.length, 'link')}
                  </DropdownItem>
                )}
                <DropdownItem icon={<Pencil />} onClick={() => setDialog({ open: true, editing: l })}>
                  Edit
                </DropdownItem>
                {at > 0 && (
                  <DropdownItem icon={<ArrowUp />} onClick={() => sort.move(l.id, at - 1)}>
                    Move earlier
                  </DropdownItem>
                )}
                {at < links.length - 1 && (
                  <DropdownItem icon={<ArrowDown />} onClick={() => sort.move(l.id, at + 1)}>
                    Move later
                  </DropdownItem>
                )}
                <DropdownSeparator />
                <DropdownItem destructive icon={<Trash2 />} onClick={() => remove(l)}>
                  Remove
                </DropdownItem>
              </DropdownContent>
            );
          }}
        </DropdownMenu>
        <LinkDialog
          open={dialog.open}
          editing={dialog.editing}
          have={links}
          onClose={() => setDialog((d) => ({ ...d, open: false }))}
          onSave={(link) => {
            const { editing } = dialog;
            if (editing) set((now) => editLink(now, editing.id, { ...link, title: titleFor(link.title, link.url, brandFor(link.url)?.title) }));
            else add([link]);
          }}
        />
      </WidgetCard>
      {over && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-lg border-2 border-dashed border-brand bg-popover/90 text-[13px] font-medium">
          Drop to add
        </div>
      )}
    </div>
  );
}
