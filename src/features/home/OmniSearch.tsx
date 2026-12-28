import { ArrowUpRight, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SiteLink } from '@/app/paletteSources';
import { OmniField } from '@/components/omnibox/OmniField';
import { OmniFx } from '@/components/omnibox/OmniFx';
import { OmniLeadIcon } from '@/components/omnibox/OmniLeadIcon';
import { OmniPanel, useEntrance } from '@/components/omnibox/OmniList';
import { useOmnibox } from '@/components/omnibox/useOmnibox';
import { Kbd } from '@/components/ui';
import { boxScale, SEARCH_NARROW_QUERY, searchScale, sizeVars } from '@/features/home/homeSize';
import { selectSearchSize, useHomeLayoutStore } from '@/features/home/layout';
import { TypingPlaceholder } from '@/features/home/TypingPlaceholder';
import { cn } from '@/lib/cn';
import { isImeEvent, modCombo, useHotkeys } from '@/lib/hotkeys';
import { spring } from '@/lib/motion';
import { registerHomeOmnibox, startAutoFocus } from '@/lib/omnibox/focus';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import './homeSize.css';

export type SearchableLink = SiteLink;

const PLACEHOLDERS = [
  'Search the web or type a URL',
  'Try “12*(3+4)/2”',
  'Try “10 km in mi”',
  'Try “!yt lofi beats”',
  'Try “time in tokyo”',
  'Try “days until dec 25”',
  'Try “create quicklink” to add your own shortcut',
  'Try “cam” to take a photo',
  `${modCombo('K')} brings you back here from any page`,
];
const SIGNED_IN_PLACEHOLDERS = [...PLACEHOLDERS, 'Try “note: buy milk”', 'Try “timer 25”'];

/**
 * The Home search box. Behaviour (answers, bangs, ranking, action panel, keys) comes from the shared omnibox
 * (`useOmnibox` + `OmniPanel`, the same engine as ⌘K); this component is the big pill and its dropdown.
 */
/**
 * `box`: the room it has on the custom Home (px). There the box fills its width and its height sets the multiplier; without it, Settings does.
 */
export function OmniSearch({ links, box }: { links: SearchableLink[]; box?: { w: number; h: number } }) {
  const signedIn = useAuthStore(selectSignedIn);
  const effect = useAppearanceStore((s) => s.omniEffect);
  // Settings → Home → Search bar size. The box, its text, its dropdown's width and the effect round it all follow one multiplier (homeSize.css).
  const size = useHomeLayoutStore(selectSearchSize);
  const narrow = useMediaQuery(SEARCH_NARROW_QUERY);
  const scale = box ? boxScale(box) : searchScale(size, narrow);
  const [focused, setFocused] = useState(false);
  // Focusing on load (below) must not throw suggestions at you; the box opens once you click, type or press `/`.
  const [engaged, setEngaged] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [room, setRoom] = useState(400);
  const [above, setAbove] = useState(false);
  const blur = useCallback(() => inputRef.current?.blur(), []);
  const omni = useOmnibox({ surface: 'home', links, active: focused, onDone: blur });
  const omniRef = useRef(omni);
  omniRef.current = omni;

  // Focus the box, select what is in it (typing replaces it) and open the dropdown. `/` and ⌘K both land here.
  const focusBox = useCallback((select: boolean) => {
    omniRef.current.closePanel();
    setEngaged(true);
    const el = inputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (select) el.select();
  }, []);

  useHotkeys([{ keys: '/', handler: () => focusBox(false) }]);

  // ⌘K / Ctrl+K means "the omnibox" everywhere: on Home that is this box. Registered while it is mounted, so a layout that
  // hides the search (or another page) falls back to the overlay palette.
  useEffect(() => registerHomeOmnibox({ focus: () => focusBox(true) }), [focusBox]);

  // Focus the box once the page is up (and keep politely trying for a couple of seconds, since browsers often hand focus to
  // their own address bar around a new tab). Never takes focus from a dialog or another field, nor after the person has clicked or typed.
  useEffect(() => {
    const el = inputRef.current;
    return el ? startAutoFocus(el) : undefined;
  }, []);

  const canFlip = box !== undefined;
  const typed = omni.query.trim().length > 0 || Boolean(omni.scope);
  const open = focused && omni.results.length > 0 && (typed || engaged);
  const entering = useEntrance(open);

  // Fit the list into what is left of the window below the box (the footer and a margin come off the top).
  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = formRef.current?.getBoundingClientRect();
      // (the box is measured on the window; its list is laid out inside the item's zoom)
      const zoom = formRef.current?.currentCSSZoom ?? 1;
      const below = (window.innerHeight - (rect?.bottom ?? 0)) / zoom - 8 - 40 - 16;
      // On the custom Home the box can stand at the foot of the page: then its list opens upwards.
      const over = ((rect?.top ?? 0) - 64) / zoom - 8 - 40 - 16;
      const up = canFlip && below < 240 && over > below;
      setAbove(up);
      setRoom(Math.max(150 / Math.max(1, zoom), Math.min(400, up ? over : below)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, canFlip]);

  return (
    <div data-search-size={size} style={sizeVars('search', scale)} className={cn('home-search relative w-full', !box && 'max-w-(--search-w)')}>
      {/* The focus "pop" is on this wrapper (not the form) so the effect around the box grows with it. */}
      <OmniFx effect={effect} scale={scale} className="transition-transform duration-300 ease-out-expo focus-within:scale-[1.012]">
        {/* biome-ignore lint/a11y/useSemanticElements: <form role=search> works everywhere we support; the <search> element only landed in Chrome 118 (we target Chrome 120+, MIN_CHROME_VERSION in scripts/release/manifest.ts) */}
        <form
          ref={formRef}
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            omni.activate(omni.selected);
          }}
          onPointerDown={() => setEngaged(true)}
          className={cn(
            'relative flex h-(--search-h) items-center rounded-lg border bg-card/80 shadow-md backdrop-blur-md',
            'transition-[border-color,box-shadow] duration-300 ease-out-expo',
            'focus-within:border-ring focus-within:shadow-[0_0_0_4px_var(--brand-soft),var(--elev-3)]',
          )}
        >
          <span className="pointer-events-none absolute left-(--search-lead) grid size-(--search-icon-box) place-items-center">
            <OmniLeadIcon omni={omni} size="size-(--search-icon)" />
          </span>

          <OmniField
            omni={omni}
            inputRef={inputRef}
            label="Search the web, calculate, or enter a URL"
            expanded={open}
            className="h-full pl-(--search-pad-l) pr-(--search-pad-r)"
            inputClassName="text-(length:--search-text)"
            overlay={
              omni.scope ? (
                <span className="pointer-events-none absolute inset-0 flex items-center text-(length:--search-text) text-subtle-foreground">
                  Search {omni.scope.name}
                </span>
              ) : (
                <TypingPlaceholder phrases={signedIn ? SIGNED_IN_PLACEHOLDERS : PLACEHOLDERS} />
              )
            }
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setEngaged(false);
            }}
            onKeyDown={(e) => {
              setEngaged(true);
              if (e.key === 'Escape' && !e.defaultPrevented && !isImeEvent(e.nativeEvent)) blur(); // (Esc while composing cancels the composition)
            }}
          />

          <div className="absolute right-(--search-inset) flex items-center gap-(--search-gap)">
            <AnimatePresence initial={false}>
              {typed ? (
                <motion.button
                  key="clear"
                  type="button"
                  aria-label="Clear search"
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  transition={spring.snappy}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    omni.reset();
                    inputRef.current?.focus();
                  }}
                  className="grid size-(--search-clear) place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="size-(--search-clear-icon)" />
                </motion.button>
              ) : (
                <motion.span
                  key="hint"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="hidden [zoom:var(--search-key)] sm:flex"
                >
                  <Kbd>/</Kbd>
                </motion.span>
              )}
            </AnimatePresence>
            <button
              type="submit"
              aria-label="Search"
              disabled={!typed}
              className="grid size-(--search-submit) place-items-center rounded-lg bg-brand text-brand-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.28)] transition-[transform,translate,scale,filter,opacity] duration-150 hover:brightness-110 active:scale-90 disabled:opacity-40"
            >
              <ArrowUpRight className="size-(--search-icon)" />
            </button>
          </div>
        </form>
      </OmniFx>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.99, transition: { duration: 0.1 } }}
            transition={spring.soft}
            style={{ transformOrigin: above ? 'bottom center' : 'top center' }}
            className={cn('absolute inset-x-0 z-20 rounded-lg border bg-popover shadow-pop', above ? 'bottom-full mb-2' : 'top-full mt-2')}
          >
            <OmniPanel omni={omni} entering={entering} maxHeight={room} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
