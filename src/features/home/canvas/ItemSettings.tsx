import { Globe } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { GroupLabel, Input, Segmented, Select, Slider, Switch } from '@/components/ui';
import { configOf, limitsFor, metaOf } from './catalog';
import { setItemConfig, useEditor } from './editor';
import { useWidgetModule } from './ItemView';
import { KeyField } from './KeyField';
import { type Config, FRAMES, type Frame, type Item, type Json, type Place, type Places, placesFor, quarter } from './model';
import { patchItem, placeItem, zoomItem } from './ops';
import type { Geo } from './stage';
import type { Field, WidgetMeta } from './types';

const FRAME_LABEL: Record<Frame, string> = { card: 'Card', glass: 'Glass', bare: 'None' };
/** The parts of the simple Home have no title row to switch. */
const NO_TITLE = new Set(['clock', 'search', 'shortcuts']);

function Row({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <label htmlFor={htmlFor} className="text-[13px]">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </label>
      {children}
    </div>
  );
}

function FieldRow({ field: f, value, onChange }: { field: Exclude<Field, { type: 'custom' }>; value: Json; onChange: (v: Json) => void }) {
  const id = useId();
  switch (f.type) {
    case 'toggle':
      return (
        <Row label={f.label} hint={f.hint} htmlFor={id}>
          <Switch id={id} checked={value === true} onCheckedChange={onChange} aria-label={f.label} />
        </Row>
      );
    case 'select':
      return (
        <Row label={f.label} hint={f.hint}>
          {f.options.length <= 3 && f.options.reduce((n, o) => n + o.label.length, 0) < 20 ? (
            <Segmented size="sm" aria-label={f.label} value={String(value)} onValueChange={onChange} options={f.options} />
          ) : (
            <Select size="sm" aria-label={f.label} value={String(value)} onValueChange={onChange} options={f.options} className="w-40" />
          )}
        </Row>
      );
    case 'text':
      return (
        <Row label={f.label} hint={f.hint} htmlFor={id}>
          <Input id={id} value={String(value)} maxLength={f.max} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} className="h-7 w-40" />
        </Row>
      );
    case 'number':
      return (
        <Row label={`${f.label}: ${value}${f.unit ? ` ${f.unit}` : ''}`} hint={f.hint}>
          <Slider aria-label={f.label} className="w-36" min={f.min} max={f.max} step={f.step ?? 1} value={Number(value)} onValueChange={onChange} />
        </Row>
      );
  }
}

const SPOT = [
  ['x', 'Left'],
  ['y', 'Top'],
  ['w', 'Width'],
  ['h', 'Height'],
] as const;

/** A number typed digit by digit: “12” is a 1 first, so what is typed stays as typed, and every step starts again from the places before it. */
function Spot({ label, axis, item, place, geo }: { label: string; axis: keyof Place; item: Item; place: Place; geo: Geo }) {
  const [text, setText] = useState<string | null>(null);
  const start = useRef<{ places: Places; place: Place } | null>(null);
  const { cls } = geo;
  return (
    <label className="text-xs text-muted-foreground">
      {label}
      <Input
        type="number"
        step={1}
        min={0}
        value={text ?? place[axis]}
        onFocus={() => {
          const { draft } = useEditor.getState();
          start.current = draft && { places: placesFor(draft, cls, limitsFor(draft.items)), place };
        }}
        onBlur={() => setText(null)}
        onChange={(e) => {
          const n = e.target.valueAsNumber;
          const from = start.current;
          setText(e.target.value);
          if (!Number.isFinite(n) || !from) return;
          const to = { ...from.place, [axis]: quarter(n) };
          useEditor.getState().change((c) => placeItem({ ...c, [cls]: from.places }, cls, item.id, to, limitsFor(c.items)), `spot:${item.id}:${axis}`);
        }}
        className="mt-0.5 h-7 px-1.5 text-foreground"
      />
    </label>
  );
}

export function ItemSettings({ item, place, geo }: { item: Item; place: Place; geo: Geo }) {
  const meta = metaOf(item.type) as WidgetMeta;
  const module = useWidgetModule(item.type);
  const change = useEditor((s) => s.change);
  const config = configOf(meta, item.config);
  const set = (patch: Config) => setItemConfig(item.id, patch);
  const patch = (p: Partial<Pick<Item, 'frame' | 'title' | 'zoom'>>) => change((c) => patchItem(c, item.id, p), `look:${item.id}:${Object.keys(p).join()}`);
  const Extra = module?.Settings;

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold tracking-tight">{meta.label}</p>
      {meta.key && <KeyField provider={meta.key.provider} />}
      {Extra && <Extra id={item.id} config={config} setConfig={set} />}
      {meta.fields.some((f) => f.type !== 'custom') && (
        <div>
          {meta.fields.map((f) =>
            f.type === 'custom' ? null : <FieldRow key={f.key} field={f} value={config[f.key] ?? null} onChange={(v) => set({ [f.key]: v })} />,
          )}
        </div>
      )}
      <div className="border-t pt-2">
        <Row label="Frame">
          <Segmented<Frame>
            size="sm"
            aria-label="Frame"
            value={item.frame}
            onValueChange={(frame) => patch({ frame })}
            options={FRAMES.map((value) => ({ value, label: FRAME_LABEL[value] }))}
          />
        </Row>
        {!NO_TITLE.has(item.type) && (
          <Row label="Title" htmlFor={`title-${item.id}`}>
            <Switch id={`title-${item.id}`} checked={item.title} onCheckedChange={(title) => patch({ title })} aria-label="Title" />
          </Row>
        )}
        {item.type !== 'clock' && (
          <Row label={`Text size: ${Math.round(item.zoom * 100)}%`}>
            <Slider
              aria-label="Text size"
              className="w-36"
              min={0.7}
              max={1.8}
              step={0.05}
              value={item.zoom}
              onValueChange={(zoom) => change((c) => zoomItem(c, item.id, Math.round(zoom * 100) / 100, limitsFor), `look:${item.id}:zoom`)}
            />
          </Row>
        )}
      </div>
      <div className="border-t pt-2.5">
        <GroupLabel className="mb-1.5">Position and size, in cells</GroupLabel>
        <div className="grid grid-cols-4 gap-1.5">
          {SPOT.map(([k, label]) => (
            <Spot key={k} label={label} axis={k} item={item} place={place} geo={geo} />
          ))}
        </div>
      </div>
      {meta.online && (
        <p className="flex gap-1.5 border-t pt-2.5 text-xs leading-snug text-muted-foreground">
          <Globe className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Asks {new Intl.ListFormat('en').format(meta.online.hosts)} directly, and sends {meta.online.sends}.
          </span>
        </p>
      )}
    </div>
  );
}
