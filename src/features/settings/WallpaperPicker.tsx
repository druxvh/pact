import { Film, ImagePlus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Segmented, Slider } from '@/components/ui';
import { StyleWallThumb } from '@/features/stylewall/StyleWallThumb';
import { activeStyleWallpaper, type StyleWallpaperDef, styleWallpaperDef, themeStyleById } from '@/lib/appearance/themeStyle';
import { useVideoWallpaperStatus, VIDEO_PROBLEM_SHORT, VIDEO_PROBLEM_TEXT } from '@/lib/appearance/videoStatus';
import {
  GRADIENTS,
  IMAGE_ASSET_ID,
  type Legibility,
  legibility,
  MESHES,
  NO_WALLPAPER,
  processWallpaperImage,
  SOLIDS,
  suggestDims,
  VIDEO_POSTER_ASSET_ID,
  type Wallpaper,
  type WallpaperKind,
  wallpaperBackground,
  wallpaperLuminance,
} from '@/lib/appearance/wallpaper';
import {
  MAX_VIDEO_LABEL,
  readStoredVideo,
  removeStoredVideo,
  type StoredVideo,
  saveWallpaperVideo,
  VIDEO_ACCEPT,
  VideoError,
} from '@/lib/appearance/wallpaperVideo';
import { deleteAsset, getAsset, putAsset } from '@/lib/assets';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';
import { notify } from '@/lib/toast';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useThemeStore } from '@/store/useThemeStore';
import { SettingsRow } from './ui';

/** The wallpaper "type" row: the usual kinds, plus the active style's own wallpaper when it has one. */
type PickerKind = WallpaperKind | 'style';

const KINDS: Array<{ value: WallpaperKind; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'solid', label: 'Solid' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'mesh', label: 'Mesh' },
  { value: 'image', label: 'Image' },
  { value: 'video', label: 'Video' },
];

function Swatch({ background, label, selected, onClick }: { background: string; label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={selected}
      title={label}
      className={cn(
        'h-10 rounded-md outline-offset-2 transition-[scale,box-shadow] duration-150 hover:scale-[1.04] active:scale-95',
        selected ? 'ring-2 ring-foreground ring-offset-2 ring-offset-card' : 'ring-1 ring-black/10 dark:ring-white/15',
      )}
      style={{ background }}
    />
  );
}

/** Object URL for a stored asset (revoked on change/unmount). A new `rev` (any value) re-reads it: the asset under the same id was replaced. */
export function useAssetUrl(id: string | null, rev: unknown = 0): string | null {
  const [url, setUrl] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `rev` is the trigger (the asset under `id` was replaced), not a value the effect reads
  useEffect(() => {
    if (!id) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    let made: string | null = null;
    void getAsset(id)
      .then((blob) => {
        if (cancelled || !blob) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, rev]);
  return url;
}

function Hint({ level, ratio }: Legibility) {
  const text =
    level === 'good'
      ? 'Text will be easy to read over this wallpaper.'
      : level === 'fair'
        ? 'Text is readable but not crisp — raise Dim a little.'
        : 'Text will be hard to read here — raise Dim, or pick a calmer wallpaper.';
  return (
    <p
      className={cn(
        'flex items-center gap-2 text-xs',
        level === 'good' ? 'text-success-text' : level === 'fair' ? 'text-warning-text' : 'text-destructive-text',
      )}
      role="status"
    >
      <span className={cn('size-1.5 rounded-full', level === 'good' ? 'bg-success' : level === 'fair' ? 'bg-warning' : 'bg-destructive')} />
      {text} <span className="tabular text-subtle-foreground">({ratio.toFixed(1)}:1)</span>
    </p>
  );
}

/** Miniature of the app over the current wallpaper — what you pick is what you get, dim included. */
function Preview({
  background,
  imageUrl,
  dim,
  blur,
  scene,
}: {
  background: string | null;
  imageUrl: string | null;
  dim: number;
  blur: number;
  /** A style wallpaper's scene id: its still frame is the picture. */
  scene?: { id: string; plate: string; dark: boolean };
}) {
  return (
    <div className="relative isolate h-24 overflow-hidden rounded-lg border" aria-hidden="true">
      <div className="absolute inset-0 bg-background" />
      {background && <div className="absolute inset-0" style={{ background }} />}
      {scene && <StyleWallThumb scene={scene.id} plate={scene.plate} dark={scene.dark} width={208} height={96} />}
      {imageUrl && (
        <div
          className="absolute inset-0 scale-110 bg-cover bg-center"
          style={{ backgroundImage: `url(${imageUrl})`, filter: blur ? `blur(${blur / 2}px)` : undefined }}
        />
      )}
      <div className="absolute inset-0 bg-background" style={{ opacity: dim / 100 }} />
      <div className="absolute inset-y-0 left-0 w-6 border-r bg-background/70" />
      <div className="absolute left-10 top-4 h-2 w-16 rounded-sm bg-foreground/70" />
      <div className="absolute left-10 top-8 h-1.5 w-24 rounded-sm bg-foreground/30" />
      <div className="absolute bottom-3 left-10 right-4 h-9 rounded-md border bg-card/80 backdrop-blur-sm" />
    </div>
  );
}

/** The style wallpaper's variants (Ultramarine's engraving plates) as a small row of thumbnails; nothing at all for a style with just one. */
function StylePlates({ def, plate, onPick, dark }: { def: StyleWallpaperDef; plate: string; onPick: (id: string) => void; dark: boolean }) {
  const plates = def.plates;
  return (
    <div className="space-y-2.5">
      <p className="text-[13px] text-muted-foreground">
        <span className="font-medium text-foreground">{def.label}.</span> {def.description}
      </p>
      {plates && plates.length > 1 && (
        <fieldset className="m-0 grid min-w-0 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 border-0 p-0">
          <legend className="sr-only">Plate</legend>
          {plates.map((p) => {
            const selected = (plate || plates[0]?.id) === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onPick(p.id)}
                className={cn(
                  'flex min-w-0 flex-col gap-1 rounded-lg border p-1 text-left outline-offset-2 transition-[border-color,scale] duration-150 active:scale-[0.98]',
                  selected ? 'border-brand/60 bg-brand-soft' : 'hover:border-foreground/25',
                )}
              >
                <span className="relative block h-16 overflow-hidden rounded-md bg-muted">
                  <StyleWallThumb scene={def.scene} plate={p.id} dark={dark} width={192} height={128} />
                </span>
                <span className="px-0.5 text-xs font-medium">{p.label}</span>
              </button>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}

/** The full gallery and fine-tuning (kind, swatches, your own picture, dim and blur) — shown in the Wallpaper dialog. */
export function WallpaperPicker() {
  const wallpaper = useAppearanceStore((s) => s.wallpaper);
  const dims = useAppearanceStore((s) => s.dim);
  const blur = useAppearanceStore((s) => s.blur);
  const imageLuminance = useAppearanceStore((s) => s.imageLuminance);
  const style = useAppearanceStore((s) => s.style);
  const styleWallpaper = useAppearanceStore((s) => s.styleWallpaper);
  const plate = useAppearanceStore((s) => s.plate);
  const { setWallpaper, setDim, setDims, setBlur, setStyleWallpaper, setPlate } = useAppearanceStore.getState();
  const styleDef = themeStyleById(style).wallpaper;
  const styleOn = activeStyleWallpaper(style, wallpaper, styleWallpaper);
  const theme = useThemeStore((s) => s.resolved);
  const dim = dims[theme];
  const fileRef = useRef<HTMLInputElement>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  // (every picture is stored under the same id: a new one is a new `wallpaper` object)
  const imageUrl = useAssetUrl(wallpaper.kind === 'image' ? wallpaper.id : null, wallpaper);
  // The video lives in storage, not in the settings: what the settings keep is a description (name, brightness, a tiny tint). Its poster is the picture.
  const videoV = wallpaper.kind === 'video' ? wallpaper.v : 0;
  const posterUrl = useAssetUrl(wallpaper.kind === 'video' ? VIDEO_POSTER_ASSET_ID : null, videoV);
  const [stored, setStored] = useState<StoredVideo | null>(null);
  const refreshStored = useCallback(() => void readStoredVideo().then(setStored), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new video (a new `v`) is the reason to read what is stored again
  useEffect(refreshStored, [refreshStored, videoV]);
  /** "Video" was picked and nothing is saved yet: show its empty state (with the limits) instead of opening a file dialog on a blind click. */
  const [videoPanel, setVideoPanel] = useState(false);
  const videoProblem = useVideoWallpaperStatus((s) => s.problem);

  const kind: PickerKind = videoPanel ? 'video' : styleOn ? 'style' : wallpaper.kind;

  // When the strip has to scroll (a phone, or a style's extra tab), keep the chosen tab in view. (Not scrollIntoView: it moves every ancestor.)
  const stripRef = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `kind` is the trigger; the effect reads the DOM
  useEffect(() => {
    const list = stripRef.current?.querySelector<HTMLElement>('[role="tablist"]');
    const active = list?.querySelector<HTMLElement>('[data-active]');
    if (list && active && list.scrollWidth > list.clientWidth) list.scrollLeft = Math.max(0, active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2);
  }, [kind]);
  const kinds: Array<{ value: PickerKind; label: string }> = styleDef ? [{ value: 'style', label: 'Style' }, ...KINDS] : KINDS;

  /** Choose a wallpaper and let pact pick the dim that makes text readable; fine-tune with the slider afterwards. */
  const choose = (wp: Wallpaper, measured?: number | null) => {
    setWallpaper(wp, measured);
    const l = wallpaperLuminance(wp, measured ?? imageLuminance);
    if (l !== null) setDims(suggestDims(l));
  };
  const lum = wallpaperLuminance(wallpaper, imageLuminance);
  const background = wallpaperBackground(wallpaper);
  // Nothing to tune until a video is actually chosen (the empty "Video" tab only explains what it takes)
  const showTuning = kind !== 'none' && (kind !== 'video' || wallpaper.kind === 'video');

  // gradient builder state mirrors the current gradient (or sensible starting colours)
  const g = wallpaper.kind === 'gradient' ? wallpaper : { kind: 'gradient' as const, from: '#7f7fd5', to: '#86a8e7', angle: 135 };

  const pickKind = (next: PickerKind) => {
    if (next === kind) return;
    if (next !== 'video') setVideoPanel(false);
    switch (next) {
      case 'style':
        setWallpaper(NO_WALLPAPER);
        setStyleWallpaper(true);
        break;
      case 'none':
        // "None" is none at all: the style's own wallpaper is switched off too
        setWallpaper(NO_WALLPAPER);
        setStyleWallpaper(false);
        break;
      case 'solid':
        choose({ kind: 'solid', color: SOLIDS[0]?.color ?? '#0c0c10' });
        break;
      case 'gradient':
        choose({ kind: 'gradient', from: GRADIENTS[0]?.from ?? '#ff9a8b', to: GRADIENTS[0]?.to ?? '#6a5acd', angle: GRADIENTS[0]?.angle ?? 135 });
        break;
      case 'mesh':
        choose({ kind: 'mesh', id: MESHES[0]?.id ?? 'nebula' });
        break;
      case 'image':
        // keep the previously stored image if there is one
        void getAsset(IMAGE_ASSET_ID)
          .catch(() => undefined)
          .then((blob) => {
            if (blob) choose({ kind: 'image', id: IMAGE_ASSET_ID, name: 'Wallpaper' });
            else fileRef.current?.click();
          });
        break;
      case 'video':
        // a video already saved on this device is chosen again at once (its description is stored beside it)
        void readStoredVideo().then((saved) => {
          if (saved) {
            setVideoPanel(false);
            choose(saved.wallpaper);
          } else setVideoPanel(true);
        });
        break;
    }
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const processed = await processWallpaperImage(file);
      await putAsset(IMAGE_ASSET_ID, processed.blob);
      choose({ kind: 'image', id: IMAGE_ASSET_ID, name: file.name }, processed.luminance);
      notify.success('Wallpaper set', `${processed.width}×${processed.height} · ${(processed.blob.size / 1024).toFixed(0)} KB, stored on this device`);
    } catch (err) {
      notify.error('Couldn’t use that image', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const removeImage = async () => {
    await deleteAsset(IMAGE_ASSET_ID).catch(() => {});
    setWallpaper(NO_WALLPAPER);
  };

  const importVideo = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const saved = await saveWallpaperVideo(file);
      setVideoPanel(false);
      choose(saved.wallpaper);
      setStored(saved);
      notify.success(
        'Video wallpaper set',
        `${saved.width}×${saved.height} · ${formatBytes(saved.bytes)}, stored on this device${saved.heavy ? '. It’s bigger than 1080p, so it may play less smoothly.' : ''}`,
      );
    } catch (err) {
      notify.error('Couldn’t use that video', err instanceof VideoError ? err.message : 'Something went wrong while reading it.');
    } finally {
      setBusy(false);
    }
  };

  const removeVideo = async () => {
    setBusy(true);
    try {
      await removeStoredVideo();
    } catch {
      /* nothing to delete is the same as deleted */
    }
    setStored(null);
    setVideoPanel(false);
    if (wallpaper.kind === 'video') setWallpaper(NO_WALLPAPER);
    setBusy(false);
  };

  return (
    <div className="space-y-3.5">
      {/* six or seven choices don't fit a 375 px dialog. `w-0 min-w-full` keeps the strip's width out of the dialog's own sizing (a grid item
          would otherwise grow to hold it and spill off the screen); inside, it is tighter on a phone, and scrolls if it still doesn't fit. */}
      <div ref={stripRef} className="w-0 min-w-full">
        <Segmented<PickerKind>
          aria-label="Wallpaper type"
          value={kind}
          onValueChange={pickKind}
          options={kinds}
          className="max-w-full overflow-x-auto max-sm:[&>[role=tab]]:px-1.5"
        />
      </div>

      {kind === 'style' && styleDef && <StylePlates def={styleDef} plate={plate} onPick={setPlate} dark={theme === 'dark'} />}

      {kind === 'solid' && wallpaper.kind === 'solid' && (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {SOLIDS.map((s) => (
              <Swatch
                key={s.id}
                background={s.color}
                label={s.label}
                selected={wallpaper.color.toLowerCase() === s.color}
                onClick={() => choose({ kind: 'solid', color: s.color })}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input
              type="color"
              value={wallpaper.color}
              onChange={(e) => setWallpaper({ kind: 'solid', color: e.target.value })}
              className="h-8 w-10 cursor-pointer rounded-md border bg-transparent p-0.5"
            />
            Custom colour <span className="font-mono text-xs">{wallpaper.color}</span>
          </label>
        </div>
      )}

      {kind === 'gradient' && (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {GRADIENTS.map((p) => {
              const css = `linear-gradient(${p.angle}deg,${p.from},${p.to})`;
              const sel = wallpaper.kind === 'gradient' && wallpaper.from === p.from && wallpaper.to === p.to;
              return (
                <Swatch
                  key={p.id}
                  background={css}
                  label={p.label}
                  selected={sel}
                  onClick={() => choose({ kind: 'gradient', from: p.from, to: p.to, angle: p.angle })}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-background/40 p-3 text-[13px]">
            <span className="text-muted-foreground">Make your own</span>
            <input
              type="color"
              aria-label="Gradient start colour"
              value={g.from}
              onChange={(e) => setWallpaper({ ...g, from: e.target.value })}
              className="h-8 w-10 cursor-pointer rounded-md border bg-transparent p-0.5"
            />
            <input
              type="color"
              aria-label="Gradient end colour"
              value={g.to}
              onChange={(e) => setWallpaper({ ...g, to: e.target.value })}
              className="h-8 w-10 cursor-pointer rounded-md border bg-transparent p-0.5"
            />
            <div className="flex min-w-40 flex-1 items-center gap-3">
              <span className="tabular w-12 text-xs text-muted-foreground">{Math.round(g.angle)}°</span>
              <Slider aria-label="Gradient angle" value={g.angle} min={0} max={360} onValueChange={(angle) => setWallpaper({ ...g, angle })} />
            </div>
          </div>
        </div>
      )}

      {kind === 'mesh' && (
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {MESHES.map((m) => {
            const css = wallpaperBackground({ kind: 'mesh', id: m.id }) ?? m.base;
            return (
              <Swatch
                key={m.id}
                background={css}
                label={m.label}
                selected={wallpaper.kind === 'mesh' && wallpaper.id === m.id}
                onClick={() => choose({ kind: 'mesh', id: m.id })}
              />
            );
          })}
        </div>
      )}

      {kind === 'image' && (
        // biome-ignore lint/a11y/noStaticElementInteractions: a drag-and-drop target only; the "Choose image" button inside is the keyboard path
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void importFile(e.dataTransfer.files[0]);
          }}
          className={cn('flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3 transition-colors', dragging && 'border-brand bg-brand-soft')}
        >
          {imageUrl ? (
            <img src={imageUrl} alt="" className="h-14 w-24 rounded-md border object-cover" />
          ) : (
            <div className="grid h-14 w-24 place-items-center rounded-md border bg-muted text-muted-foreground">
              <ImagePlus className="size-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{wallpaper.kind === 'image' ? wallpaper.name : 'No image yet'}</p>
            <p className="text-xs text-muted-foreground">Drop an image here or choose one. It’s resized and stored on this device only.</p>
          </div>
          <Button variant="outline" size="sm" loading={busy} onClick={() => fileRef.current?.click()}>
            <ImagePlus /> {wallpaper.kind === 'image' ? 'Replace' : 'Choose image'}
          </Button>
          {wallpaper.kind === 'image' && (
            <Button variant="danger" size="sm" onClick={() => void removeImage()}>
              <Trash2 /> Remove
            </Button>
          )}
        </div>
      )}
      {kind === 'video' && (
        <div className="space-y-2">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a drag-and-drop target only; the "Choose video" button inside is the keyboard path */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void importVideo(e.dataTransfer.files[0]);
            }}
            className={cn('flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3 transition-colors', dragging && 'border-brand bg-brand-soft')}
          >
            {posterUrl ? (
              <img src={posterUrl} alt="" className="h-14 w-24 rounded-md border object-cover" />
            ) : (
              <div className="grid h-14 w-24 place-items-center rounded-md border bg-muted text-muted-foreground">
                <Film className="size-5" />
              </div>
            )}
            <div className="min-w-40 flex-1">
              <p className="truncate text-sm font-medium">{wallpaper.kind === 'video' ? wallpaper.name : 'No video yet'}</p>
              <p className="text-xs text-muted-foreground">
                {wallpaper.kind === 'video' && stored
                  ? `${stored.width}×${stored.height} · ${formatBytes(stored.bytes)} · stored on this device only`
                  : `Drop a video here or choose one: mp4, webm or mov, up to ${MAX_VIDEO_LABEL}.`}
              </p>
            </div>
            <Button variant="outline" size="sm" loading={busy} onClick={() => videoFileRef.current?.click()}>
              <Film /> {wallpaper.kind === 'video' ? 'Replace' : 'Choose video'}
            </Button>
            {(wallpaper.kind === 'video' || stored) && (
              <Button variant="danger" size="sm" disabled={busy} onClick={() => void removeVideo()}>
                <Trash2 /> Remove
              </Button>
            )}
          </div>
          {videoProblem && wallpaper.kind === 'video' && (
            <p role="status" className="text-xs text-warning-text">
              {VIDEO_PROBLEM_TEXT[videoProblem]}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            It plays muted and loops, and pauses while the tab is hidden. 1080p or smaller plays smoothest. With reduced motion you see its still frame instead.
            A video stays on this device: it is never uploaded and isn’t part of a backup.
          </p>
        </div>
      )}
      <input
        ref={videoFileRef}
        type="file"
        accept={VIDEO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a wallpaper video"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void importVideo(f);
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a wallpaper image"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void importFile(f);
        }}
      />

      {showTuning && (
        <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
          <Preview
            background={background}
            imageUrl={imageUrl ?? posterUrl}
            dim={dim}
            blur={blur}
            scene={kind === 'style' && styleDef ? { id: styleDef.scene, plate, dark: theme === 'dark' } : undefined}
          />
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 flex justify-between text-[13px]">
                <span className="font-medium">
                  Dim <span className="font-normal text-muted-foreground">· {theme} theme</span>
                </span>
                <span className="tabular text-muted-foreground">{dim}%</span>
              </div>
              <Slider aria-label={`Dim (${theme} theme)`} value={dim} min={0} max={80} onValueChange={(v) => setDim(theme, v)} />
            </div>
            {kind === 'image' && (
              <div>
                <div className="mb-1.5 flex justify-between text-[13px]">
                  <span className="font-medium">Blur</span>
                  <span className="tabular text-muted-foreground">{blur}px</span>
                </div>
                <Slider aria-label="Blur" value={blur} min={0} max={24} onValueChange={setBlur} />
              </div>
            )}
            {kind === 'style' && (
              <p className="text-xs text-muted-foreground">Moves slowly, and stills with reduced motion. Dim it if your text needs a calmer ground.</p>
            )}
            {kind === 'video' && (
              <p className="text-xs text-muted-foreground">Brightness is judged from five frames. Dim it more if text gets lost when a bright scene plays.</p>
            )}
            {lum !== null && <Hint {...legibility(lum, dim, theme)} />}
          </div>
        </div>
      )}
    </div>
  );
}

const SOLID_BY_COLOR = new Map(SOLIDS.map((x) => [x.color, x.label]));

/** Short words for what's behind the page right now. */
export function describeWallpaper(wp: Wallpaper, style?: StyleWallpaperDef | null): string {
  switch (wp.kind) {
    case 'none':
      return style ? `Style · ${style.label}` : 'None';
    case 'solid':
      return `Colour · ${SOLID_BY_COLOR.get(wp.color.toLowerCase()) ?? wp.color.toLowerCase()}`;
    case 'gradient':
      return `Gradient · ${GRADIENTS.find((g) => g.from === wp.from && g.to === wp.to)?.label ?? 'custom'}`;
    case 'mesh':
      return `Mesh · ${MESHES.find((m) => m.id === wp.id)?.label ?? 'custom'}`;
    case 'image':
      return `Picture · ${wp.name}`;
    case 'video':
      return `Video · ${wp.name}`;
  }
}

/** A thumbnail of the current wallpaper (or a hatched "nothing"). */
function Thumb({ style }: { style: StyleWallpaperDef | null }) {
  const wallpaper = useAppearanceStore((s) => s.wallpaper);
  const plate = useAppearanceStore((s) => s.plate);
  const dark = useThemeStore((s) => s.resolved) === 'dark';
  // (every picture is stored under the same id: a new one is a new `wallpaper` object)
  const imageUrl = useAssetUrl(wallpaper.kind === 'image' ? wallpaper.id : null, wallpaper);
  const posterUrl = useAssetUrl(wallpaper.kind === 'video' ? VIDEO_POSTER_ASSET_ID : null, wallpaper.kind === 'video' ? wallpaper.v : 0);
  const background = wallpaperBackground(wallpaper);
  const picture = imageUrl ?? posterUrl;
  return (
    <span
      aria-hidden="true"
      className="relative size-8 shrink-0 overflow-hidden rounded-md border bg-muted ring-1 ring-inset ring-black/5"
      style={picture ? { backgroundImage: `url(${picture})`, backgroundSize: 'cover', backgroundPosition: 'center' } : background ? { background } : undefined}
    >
      {wallpaper.kind === 'none' && style && <StyleWallThumb scene={style.scene} plate={plate} dark={dark} width={64} height={64} />}
      {wallpaper.kind === 'none' && !style && (
        <span className="absolute inset-0 grid place-items-center text-muted-foreground">
          <ImagePlus className="size-3.5" />
        </span>
      )}
    </span>
  );
}

/** Settings → Appearance → Wallpaper: a thumbnail and a name; "Choose…" opens the whole gallery in a dialog. */
export function WallpaperRow() {
  const wallpaper = useAppearanceStore((s) => s.wallpaper);
  const style = useAppearanceStore((s) => s.style);
  const styleWallpaper = useAppearanceStore((s) => s.styleWallpaper);
  const active = activeStyleWallpaper(style, wallpaper, styleWallpaper);
  const problem = useVideoWallpaperStatus((s) => s.problem);
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingsRow
        label="Wallpaper"
        description={
          wallpaper.kind === 'video' && problem
            ? `${describeWallpaper(wallpaper, active)} · ${VIDEO_PROBLEM_SHORT[problem]}`
            : describeWallpaper(wallpaper, active)
        }
      >
        <Thumb style={active} />
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Choose…
        </Button>
      </SettingsRow>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Wallpaper</DialogTitle>
            <DialogDescription>
              {styleWallpaperDef(style) ? 'Your style’s own wallpaper, a colour, a gradient' : 'A colour, a gradient'}, or your own picture or video behind
              everything. A dim layer keeps text readable.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <WallpaperPicker />
          </DialogBody>
          <DialogFooter>
            <Button variant="primary" onClick={() => setOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
