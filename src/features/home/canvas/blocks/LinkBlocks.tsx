import { ArrowUpRight, Search } from 'lucide-react';
import { useContext } from 'react';
import { boxScale, sizeVars } from '@/features/home/homeSize';
import { OmniSearch } from '@/features/home/OmniSearch';
import { ShortcutGrid } from '@/features/home/ShortcutGrid';
import { SiteIcon } from '@/features/home/SiteIcon';
import { useWidgetPlace } from '../frame';
import { HomeLinksContext } from '../homeLinks';
import { PlainFrame, plainRoom } from './PlainFrame';

export function SearchBlock() {
  const links = useContext(HomeLinksContext);
  const place = useWidgetPlace();
  const { preview } = place;
  const room = plainRoom(place);
  const box = { w: room.w, h: Math.min(96, room.h) };
  return (
    <PlainFrame label="Search" clip={false}>
      <div className="flex h-full items-center">
        {preview || !links ? (
          // a picture of the box: the real one registers itself as the page's search and takes the keyboard
          <div style={sizeVars('search', boxScale(box))} className="home-search w-full">
            <div className="relative flex h-(--search-h) items-center gap-3 rounded-lg border bg-card/80 px-4 shadow-md">
              <Search className="size-(--search-icon) text-muted-foreground" />
              <span className="flex-1 truncate text-(length:--search-text) text-subtle-foreground">Search the web or type a URL</span>
              <span className="grid size-(--search-submit) place-items-center rounded-lg bg-brand text-brand-foreground">
                <ArrowUpRight className="size-(--search-icon)" />
              </span>
            </div>
          </div>
        ) : (
          <OmniSearch links={links.links} box={box} />
        )}
      </div>
    </PlainFrame>
  );
}

export function ShortcutsBlock() {
  const links = useContext(HomeLinksContext);
  const { preview } = useWidgetPlace();
  if (!links) return <PlainFrame label="Shortcuts">{null}</PlainFrame>;
  if (preview) {
    // only the tiles: the grid's menu belongs to the real one
    return (
      <PlainFrame label="Shortcuts">
        <ul className="my-auto flex flex-wrap justify-center gap-x-1 gap-y-2">
          {links.tiles.map((t) => (
            <li key={t.id} className="flex w-[92px] flex-col items-center gap-2 px-1.5 pb-2 pt-3">
              <SiteIcon url={t.url} title={t.title} size={48} />
              <span className="tile-label w-full truncate text-center text-xs font-medium text-muted-foreground">{t.title}</span>
            </li>
          ))}
        </ul>
      </PlainFrame>
    );
  }
  return (
    <PlainFrame label="Shortcuts">
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden">
        <div className="my-auto">
          <ShortcutGrid tiles={links.tiles} top={links.top} ready={links.ready} fill />
        </div>
      </div>
    </PlainFrame>
  );
}
