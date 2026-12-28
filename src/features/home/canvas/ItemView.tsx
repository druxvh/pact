import { PackageX, RotateCw } from 'lucide-react';
import { Component, type ErrorInfo, memo, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Button, Skeleton } from '@/components/ui';
import { reportClientError } from '@/lib/analytics/errors';
import { cn } from '@/lib/cn';
import { configOf, LOADERS, metaOf } from './catalog';
import { WidgetFrame } from './frame';
import type { Config, Item } from './model';
import type { WidgetModule } from './types';

// ── loading a widget's chunk ─────────────────────────────────────────────────

const loaded = new Map<string, WidgetModule>();
const loading = new Map<string, Promise<WidgetModule>>();

export function loadWidget(type: string): Promise<WidgetModule> {
  const load = LOADERS[type];
  if (!load) return Promise.reject(new Error('unknown widget'));
  let p = loading.get(type);
  if (!p) {
    p = load().then((m) => {
      loaded.set(type, m);
      return m;
    });
    p.catch(() => loading.delete(type)); // the next attempt asks again
    loading.set(type, p);
  }
  return p;
}

/** The widget's code: null while it is on its way. A failed fetch is thrown to the boundary round the item. */
export function useWidgetModule(type: string): WidgetModule | null {
  const [, arrived] = useState(0);
  const [failed, setFailed] = useState<unknown>(null);
  const known = type in LOADERS;
  useEffect(() => {
    if (!known || loaded.has(type)) return;
    let alive = true;
    loadWidget(type).then(
      () => alive && arrived((n) => n + 1),
      (e: unknown) => alive && setFailed(e ?? new Error('failed')),
    );
    return () => {
      alive = false;
    };
  }, [type, known]);
  if (failed) throw failed;
  return loaded.get(type) ?? null;
}

// ── one broken widget never takes the page with it ───────────────────────────

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border border-dashed [container-type:size] bg-card p-3 text-center text-xs text-muted-foreground">
      {children}
    </div>
  );
}

export class WidgetBoundary extends Component<{ label: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[pact] widget error', error, info.componentStack);
    reportClientError(error);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Notice>
        <p className="[@container(max-height:80px)]:sr-only">{this.props.label} stopped working.</p>
        <Button size="xs" variant="outline" onClick={() => this.setState({ failed: false })}>
          <RotateCw />
          Try again
        </Button>
      </Notice>
    );
  }
}

// ── the widget in its box ────────────────────────────────────────────────────

type Props = {
  item: Item;
  /** Its box, px. */
  w: number;
  h: number;
  preview?: boolean;
  setConfig: (id: string, patch: Config) => void;
};

export const ItemView = memo(function ItemView({ item, w, h, preview = false, setConfig }: Props) {
  const meta = metaOf(item.type);
  const { id, frame, title, zoom } = item;
  const place = useMemo(() => ({ canvas: true, frame, title, preview, w: Math.floor(w / zoom), h: Math.floor(h / zoom) }), [frame, title, preview, w, h, zoom]);
  const config = useMemo(() => (meta ? configOf(meta, item.config) : {}), [meta, item.config]);
  const set = useMemo(() => (patch: Config) => setConfig(id, patch), [setConfig, id]);
  if (!meta) {
    return (
      <Notice>
        <PackageX className="size-5" aria-hidden="true" />
        <p>This widget needs a newer version of pact.</p>
      </Notice>
    );
  }
  return (
    <WidgetFrame.Provider value={place}>
      <div className="relative" style={zoom === 1 ? { width: w, height: h } : { width: w / zoom, height: h / zoom, zoom }}>
        <WidgetBoundary label={meta.label}>
          <Body type={item.type} id={id} config={config} setConfig={set} bare={frame === 'bare'} />
        </WidgetBoundary>
      </div>
    </WidgetFrame.Provider>
  );
});

function Body({ type, bare, ...props }: { type: string; id: string; config: Config; setConfig: (patch: Config) => void; bare: boolean }) {
  const View = useWidgetModule(type)?.default;
  if (!View) return <Skeleton className={cn('size-full', bare && 'opacity-40')} />;
  return <View {...props} />;
}
