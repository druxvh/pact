import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import type { ProviderId } from './keys';
import type { Config, Frame, Json, Limits } from './model';

export const CATEGORIES = ['essentials', 'time', 'plan', 'wellbeing', 'info', 'money', 'fun'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
  essentials: 'Essentials',
  time: 'Time',
  plan: 'Plan & write',
  wellbeing: 'Wellbeing',
  info: 'Live info',
  money: 'Numbers & money',
  fun: 'Fun',
};

/** One setting of a widget. The settings panel draws it; `configOf` (catalog.ts) makes sure the widget only ever sees a valid value. */
export type Field =
  | { key: string; label: string; hint?: string; type: 'toggle'; default: boolean }
  | { key: string; label: string; hint?: string; type: 'select'; options: ReadonlyArray<{ value: string; label: string }>; default: string }
  | { key: string; label: string; hint?: string; type: 'text'; placeholder?: string; max: number; default: string }
  | { key: string; label: string; hint?: string; type: 'number'; min: number; max: number; step?: number; unit?: string; default: number }
  /** Anything richer: the widget's own `Settings` component edits it. `parse` returns undefined for an unusable value. */
  | { key: string; type: 'custom'; parse: (v: Json | undefined) => Json | undefined; default: Json };

export type WidgetMeta = {
  id: string;
  label: string;
  /** One short sentence, for the gallery. */
  description: string;
  category: Category;
  icon: LucideIcon;
  keywords?: string;
  /** Default size in cells of the wide grid (a cell is about 28 × 27 px). */
  size: { w: number; h: number };
  limits: Limits;
  frame?: Frame;
  /** Off for things whose title would only repeat what they show. */
  title?: boolean;
  /** At most one on the canvas. */
  single?: boolean;
  fields: readonly Field[];
  /** It asks servers on the internet: which, and what is sent (the end of a sentence beginning "sends"). Shown in its settings, and named in PRIVACY.md. */
  online?: { hosts: readonly string[]; sends: string };
  /** An API key it can use, and whether it does nothing without one. */
  key?: { provider: ProviderId; required: boolean };
};

export type WidgetProps<C = Config> = {
  /** This instance (the key of its data). */
  id: string;
  config: C;
  setConfig: (patch: Partial<C>) => void;
};

// biome-ignore lint/suspicious/noExplicitAny: each widget declares the shape of its own settings; `configOf` is what makes the values match it
type AnyWidget = ComponentType<WidgetProps<any>>;
export type WidgetModule = {
  default: AnyWidget;
  /** Extra controls for the settings panel (what `custom` fields need). */
  Settings?: AnyWidget;
};
