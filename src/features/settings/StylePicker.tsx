import { Check } from 'lucide-react';
import { useEffect } from 'react';
import { Segmented } from '@/components/ui';
import { StyleWallThumb } from '@/features/stylewall/StyleWallThumb';
import { swatchHex } from '@/lib/appearance/accent';
import { ensureFont } from '@/lib/appearance/fontLoader';
import { fontById, fontStack } from '@/lib/appearance/fonts';
import { RADIUS_SCALE } from '@/lib/appearance/radius';
import { coerceTone, stylePreview, styleTones, THEME_STYLES, type ThemeStyleDef, themeStyleById } from '@/lib/appearance/themeStyle';
import { cn } from '@/lib/cn';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useThemeStore } from '@/store/useThemeStore';
import { ScrollX, SettingsRow } from './ui';

/** Keys for the preview's 24-cell strip. */
const BURN_CELLS = Array.from({ length: 24 }, (_, h) => `h${h}`);

const choiceHex = (def: ThemeStyleDef) => (def.bundle.accent.kind === 'custom' ? def.bundle.accent.hex : swatchHex(def.bundle.accent));

/**
 * A tiny picture of Home in a style — drawn from the registry entry (palette, texture, display font, accent, roundness), not a
 * screenshot, so it can't drift from the real thing and a style added later gets a preview for free. It always shows the
 * *current* light or dark, whichever style is switched on. `tone` is the style's colour treatment (the picker passes the chosen one
 * for the style in use, nothing — its own look — for the others).
 */
export function StylePreview({ style, tone, className }: { style: ThemeStyleDef; tone?: string; className?: string }) {
  const dark = useThemeStore((s) => s.resolved) === 'dark';
  const look = stylePreview(style.id, tone);
  const pal = dark ? look.dark : look.light;
  // a style drawn in its own ink has no accent colour to show: the colon and the little control take the ink
  const bare = Boolean(look.bare);
  const accent = bare ? pal.ink : choiceHex(style);
  const display = look.displayFont ? fontById(look.displayFont) : undefined;
  const r = RADIUS_SCALE[style.bundle.radius];
  const radius = Math.max(0, Math.round(r.lg * 0.55));
  const small = Math.max(0, Math.round(r.md * 0.5));
  // printed-plate geometry: solid 2px frames and a hard offset shadow instead of hairlines
  const plate = Boolean(look.plate);

  useEffect(() => {
    if (display) void ensureFont(display.id);
  }, [display]);

  return (
    <div
      aria-hidden="true"
      className={cn(
        'relative flex h-[104px] flex-col justify-center gap-2 overflow-hidden rounded-md border',
        look.art ? 'items-start gap-1.5 pl-3 pt-3' : 'items-center',
        plate && 'gap-[5px]',
        bare && 'gap-2.5',
        className,
      )}
      style={{
        background: pal.bg,
        borderColor: pal.line,
        borderWidth: plate ? 2 : undefined,
        color: pal.ink,
        boxShadow: look.frame ? `inset 0 0 0 2px ${accent}` : undefined,
      }}
    >
      {look.wallpaperStill && style.wallpaper && (
        <>
          <StyleWallThumb scene={style.wallpaper.scene} dark={dark} accent={accent} tone={tone ?? ''} width={152} height={104} />
          {/* a veil of the page colour, as the real page has, so the little clock and search box stay readable over the picture */}
          <span className="absolute inset-0" style={{ background: pal.bg, opacity: 0.5 }} />
        </>
      )}
      {look.art === 'halo' && (
        // an engraved plate (features/ultramarine/plates.ts, generated into styles/ultramarine-plates.css): cobalt ground, lavender hairlines
        // (greys in the Black tone)
        <span
          className="absolute right-2.5 top-2.5 size-9"
          style={{
            backgroundImage: 'var(--um-plate-halo)',
            backgroundSize: 'cover',
            boxShadow: `0 0 0 1px ${pal.line}`,
            filter: look.greyArt ? 'grayscale(1)' : undefined,
          }}
        />
      )}
      {look.eyebrow && (
        <span
          className="relative -mb-0.5 text-[8px] font-medium uppercase leading-none tracking-[0.2em]"
          style={{ fontFamily: display ? fontStack(display) : undefined, color: pal.muted }}
        >
          {look.eyebrow}
        </span>
      )}
      {look.texture === 'dots' && (
        <span
          className="absolute inset-0"
          style={{ backgroundImage: `radial-gradient(circle, ${pal.line} 0.7px, transparent 1.1px)`, backgroundSize: '7px 7px' }}
        />
      )}
      {look.texture === 'grid' && (
        // graph paper: a hairline every 9px
        <span
          className="absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(color-mix(in srgb, ${pal.line} 14%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, ${pal.line} 14%, transparent) 1px, transparent 1px)`,
            backgroundSize: '9px 9px',
          }}
        />
      )}
      <span
        className={cn('relative leading-none tracking-tight tabular', plate ? 'text-[32px]' : bare ? 'text-[30px] tracking-[-0.045em]' : 'text-[26px]')}
        style={{
          fontFamily: display ? fontStack(display) : undefined,
          // a one-weight display face is drawn in its own weight, not a faux bold; a light display face (Oswald) says its own
          fontWeight: display ? (display.source === 'static' ? (display.weights?.[0] ?? 400) : (look.displayWeight ?? 600)) : 300,
        }}
      >
        10<span style={{ color: plate && !dark ? pal.ink : accent }}>:</span>24
      </span>
      {look.burn ? (
        // the day-burn strip: 24 hours, the first few burned
        <span className="relative flex w-[76%] gap-px border p-px" style={{ background: pal.card, borderColor: pal.line, borderWidth: 1.5 }}>
          {BURN_CELLS.map((k, i) => (
            <span key={k} className="h-[5px] flex-1" style={{ background: i < (look.burn ?? 0) ? (dark ? accent : pal.ink) : 'transparent' }} />
          ))}
        </span>
      ) : null}
      <span
        className={cn('relative flex h-[18px] items-center gap-1 border px-1.5', look.art ? 'w-[52%]' : 'w-[76%]', bare && 'px-0')}
        style={{
          background: bare ? 'transparent' : pal.card,
          borderColor: pal.line,
          borderRadius: look.pill ? 999 : radius,
          ...(plate ? { borderWidth: 2, borderBottomWidth: 3, boxShadow: `2px 2px 0 ${pal.line}` } : null),
          // a bare search box is a single line under the words
          ...(bare ? { borderWidth: '0 0 1px 0', borderRadius: 0, borderColor: pal.ink } : null),
        }}
      >
        <span className="size-1.5 rounded-full" style={{ background: pal.muted }} />
        <span className="h-[3px] w-9 rounded-full" style={{ background: pal.muted, opacity: 0.55 }} />
        {look.button ? (
          // the style's primary button: white on dark, the accent on light
          <span className="ml-auto h-[11px] w-6" style={{ background: dark ? '#fafaff' : accent, borderRadius: Math.min(small, 2) + 1 }} />
        ) : (
          <span
            className={cn('ml-auto', look.pill ? 'h-[11px] w-[17px]' : 'size-[11px]')}
            style={{ background: accent, borderRadius: look.pill ? 999 : small, ...(plate ? { border: `1.5px solid ${pal.line}` } : null) }}
          />
        )}
      </span>
      <span className="relative flex gap-1">
        {['a', 'b', 'c', 'd', 'e'].map((k) => (
          <span
            key={k}
            className="size-3.5 border"
            style={{
              background: bare ? 'transparent' : pal.card,
              borderColor: pal.line,
              borderRadius: small,
              ...(plate ? { borderWidth: 1.5, boxShadow: `1.5px 1.5px 0 ${pal.line}` } : null),
            }}
          />
        ))}
      </span>
      {look.hazard && (
        // the hazard bar: yellow and black at 45°, as the style draws it where something is overdue
        <span
          className="absolute inset-x-0 bottom-0 h-[5px]"
          style={{ backgroundImage: 'repeating-linear-gradient(-45deg, #f5c400 0 4px, #0b0b0b 4px 8px)', borderTop: `1.5px solid ${pal.line}` }}
        />
      )}
    </div>
  );
}

/**
 * Settings → Appearance → Style: a whole look — palette, texture, type — next to Light / Dark / System. Picking one applies its
 * accent, fonts and roundness; each can still be changed afterwards and the style stays on. "Reset" (top right) goes back to Default.
 */
export function StyleRow() {
  const style = useAppearanceStore((s) => s.style);
  const tone = useAppearanceStore((s) => s.styleTone);
  const setStyle = useAppearanceStore((s) => s.setStyle);
  const current = themeStyleById(style);

  return (
    <div className="py-3">
      <div className="mb-2.5 min-w-0">
        <p className="text-[13px] font-medium leading-5">Style</p>
        <p className="text-xs leading-snug text-muted-foreground">
          {current.description} A style sets its accent, fonts and roundness too; change any of them afterwards and the style stays.
        </p>
      </div>
      <fieldset className="m-0 grid min-w-0 grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 border-0 p-0">
        <legend className="sr-only">Style</legend>
        {THEME_STYLES.map((s) => {
          const selected = style === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={selected}
              title={s.description}
              onClick={() => setStyle(s.id)}
              className={cn(
                'flex min-w-0 flex-col gap-1.5 rounded-lg border p-1.5 text-left outline-offset-2 transition-[border-color,background-color,transform] duration-150 active:scale-[0.98]',
                selected ? 'border-brand/60 bg-brand-soft' : 'hover:border-foreground/25 hover:bg-accent/50',
              )}
            >
              <StylePreview style={s} tone={selected ? tone : undefined} />
              <span className="flex items-center justify-between px-0.5 text-[13px] font-medium">
                {s.label}
                {selected && <Check className="size-3.5 text-brand-text" aria-hidden="true" />}
              </span>
            </button>
          );
        })}
      </fieldset>
    </div>
  );
}

/** "blue or black", "a, b or c": the tones of a style as words. */
const orList = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`);

/**
 * Settings → Appearance → Tone: the active style's colour treatment (Ultramarine's Blue | Black), a compact switch right under the Style picker.
 * The whole layout, the wallpaper scene and the picker's previews follow it. Nothing at all for a style with one look.
 */
export function ToneRow() {
  const style = useAppearanceStore((s) => s.style);
  const tone = useAppearanceStore((s) => s.styleTone);
  const setStyleTone = useAppearanceStore((s) => s.setStyleTone);
  const tones = styleTones(style);
  if (tones.length < 2) return null;
  const current = themeStyleById(style);
  return (
    <SettingsRow
      label="Tone"
      description={`${current.label} in ${orList(tones.map((t) => t.label.toLowerCase()))}. It recolours the whole layout, the wallpaper included.`}
    >
      <ScrollX>
        <Segmented<string>
          aria-label="Tone"
          value={coerceTone(style, tone)}
          onValueChange={setStyleTone}
          options={tones.map((t) => ({ value: t.id, label: t.label }))}
        />
      </ScrollX>
    </SettingsRow>
  );
}
