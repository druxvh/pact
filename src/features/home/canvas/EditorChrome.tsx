import { LayoutGrid, Link2, Monitor, Plus, Redo2, Smartphone, Sparkles, Tablet, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, IconButton, Segmented } from '@/components/ui';
import { modCombo, useHotkeys } from '@/lib/hotkeys';
import { notify } from '@/lib/toast';
import { limitsFor, metaOf } from './catalog';
import { duplicate } from './EditorLayer';
import { useEditor } from './editor';
import { Gallery } from './Gallery';
import { CLASS_LABEL, CLASSES, type SizeClass } from './model';
import { followWide, removeItem, tidyClass } from './ops';
import { whatChanged } from './words';

const ICON = { wide: <Monitor />, medium: <Tablet />, small: <Smartphone /> };

/** The bar at the foot of the page while editing, the side panel, and the editor's keys. */
export default function EditorChrome({ cls, natural }: { cls: SizeClass; natural: SizeClass }) {
  const s = useEditor();
  const { draft, selected, panel, settings, drag } = s;

  const finish = () => {
    s.done();
    notify.success('Home saved');
  };
  const cancel = () => {
    const changed = s.past.length > 0;
    const back = s.cancel();
    // one slip shouldn't cost ten minutes of arranging
    if (changed) notify.undo('Changes discarded', back);
  };
  const item = draft?.items.find((i) => i.id === selected);
  const idle = !settings && !drag;

  useHotkeys([
    { keys: 'mod+shift+z', handler: s.redo },
    { keys: 'mod+z', handler: s.undo },
    { keys: 'mod+y', handler: s.redo },
    { keys: 'mod+s', allowInInput: true, handler: finish },
    { keys: 'mod+d', enabled: idle && Boolean(item) && !metaOf(item?.type ?? '')?.single, handler: () => item && duplicate(item, cls) },
    { keys: 'delete', enabled: idle && Boolean(item), handler: () => item && s.change((c) => removeItem(c, item.id)) },
    { keys: 'backspace', enabled: idle && Boolean(item), handler: () => item && s.change((c) => removeItem(c, item.id)) },
    { keys: 'escape', enabled: idle, handler: () => (selected ? s.select(null) : s.setPanel(null)) },
  ]);

  // an item that moved, came or went, said aloud (its own name changes too, but a screen reader doesn't read that again)
  const [said, setSaid] = useState('');
  const last = useRef(draft);
  useEffect(() => {
    const was = last.current;
    last.current = draft;
    if (was && draft && was !== draft) setSaid(whatChanged(was, draft, cls, selected));
  }, [draft, cls, selected]);

  if (!draft) return null;
  const follows = cls !== 'wide' && draft[cls] === null;
  return (
    <>
      <p id="home-editor-help" className="sr-only">
        Arrow keys move, Shift and arrow keys resize, Alt for finer steps, Enter opens settings, Delete removes.
      </p>
      <p role="status" className="sr-only">
        {said}
      </p>
      {panel && <Gallery panel={panel} cls={cls} />}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-50 flex justify-center px-3">
        <div
          role="toolbar"
          aria-label="Customise Home"
          className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-lg border bg-popover p-1.5 shadow-pop"
        >
          <Button
            size="sm"
            variant={panel === 'widgets' ? 'secondary' : 'primary'}
            aria-expanded={panel === 'widgets'}
            onClick={() => s.setPanel(panel === 'widgets' ? null : 'widgets')}
          >
            <Plus />
            Widgets
          </Button>
          <Button size="sm" variant="ghost" aria-expanded={panel === 'layouts'} onClick={() => s.setPanel(panel === 'layouts' ? null : 'layouts')}>
            <LayoutGrid />
            Layouts
          </Button>
          <IconButton label="Close the gaps" size="icon-sm" onClick={() => s.change((c) => tidyClass(c, cls, limitsFor(c.items)))}>
            <Sparkles />
          </IconButton>
          <Segmented<SizeClass>
            size="sm"
            aria-label="Arrange for"
            value={cls}
            onValueChange={(v) => s.setDevice(v === natural ? null : v)}
            options={CLASSES.map((value) => ({ value, label: ICON[value], ariaLabel: CLASS_LABEL[value] }))}
          />
          {cls !== 'wide' &&
            (follows ? (
              <span className="hidden max-w-44 text-xs leading-tight text-muted-foreground lg:block">Follows the desktop layout until you change it.</span>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => s.change((c) => followWide(c, cls))}>
                <Link2 />
                Follow desktop
              </Button>
            ))}
          <IconButton label="Undo" shortcut={modCombo('Z')} size="icon-sm" disabled={s.past.length === 0} onClick={s.undo}>
            <Undo2 />
          </IconButton>
          <IconButton label="Redo" size="icon-sm" disabled={s.future.length === 0} onClick={s.redo}>
            <Redo2 />
          </IconButton>
          <Button size="sm" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" onClick={finish}>
            Done
          </Button>
        </div>
      </div>
    </>
  );
}
