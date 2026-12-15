/**
 * What the dashboard calls things. Every event in the catalog needs a label and a group here (the type forces it: add an event to
 * `EVENT_CATALOG` and this file stops compiling until it has one). Values — a tool, a style, a section — are shown by the name the app
 * itself uses, taken from the same registries, and fall back to a tidied-up version of the raw id for anything newer than this build.
 */
import { SECTION_BY_ID } from '@/app/routes';
import { PRESETS } from '@/features/home/layout';
import { TOOLS } from '@/features/tools/registry';
import type { EventName } from '@/lib/analytics/events';
import { OMNI_EFFECTS } from '@/lib/appearance/omniEffect';
import { THEME_STYLES } from '@/lib/appearance/themeStyle';
import { GROUP_LABEL } from '@/lib/omnibox/types';

export type FeatureGroup = 'The app' | 'Search' | 'Work' | 'Look and feel' | 'People' | 'Reading and camera' | 'Trouble' | 'The extension';

export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  'The app',
  'Search',
  'Work',
  'Look and feel',
  'People',
  'Reading and camera',
  'Trouble',
  'The extension',
];

export const EVENT_LABELS: Record<EventName, { label: string; group: FeatureGroup }> = {
  app_open: { label: 'New tabs opened', group: 'The app' },
  section_view: { label: 'Pages viewed', group: 'The app' },
  sign_in: { label: 'Sign-ins', group: 'The app' },
  sign_out: { label: 'Sign-outs', group: 'The app' },
  onboarding_done: { label: 'Welcome form finished', group: 'The app' },
  tour_done: { label: 'Tour finished', group: 'The app' },
  tour_skipped: { label: 'Tour skipped', group: 'The app' },
  omnibox_open: { label: 'Search box opened (⌘K)', group: 'Search' },
  omnibox_action: { label: 'Search results used', group: 'Search' },
  note_created: { label: 'Notes created', group: 'Work' },
  task_created: { label: 'Tasks created', group: 'Work' },
  task_done: { label: 'Tasks finished', group: 'Work' },
  focus_started: { label: 'Focus sessions started', group: 'Work' },
  focus_completed: { label: 'Focus sessions completed', group: 'Work' },
  tool_used: { label: 'Tools opened', group: 'Work' },
  quick_capture_saved: { label: 'Quick captures saved', group: 'Work' },
  shortcut_added: { label: 'Shortcuts added', group: 'Work' },
  style_changed: { label: 'Style chosen', group: 'Look and feel' },
  theme_changed: { label: 'Light / dark chosen', group: 'Look and feel' },
  effect_changed: { label: 'Search bar effect chosen', group: 'Look and feel' },
  roundness_changed: { label: 'Roundness chosen', group: 'Look and feel' },
  wallpaper_changed: { label: 'Wallpaper chosen', group: 'Look and feel' },
  home_layout_changed: { label: 'Home layout chosen', group: 'Look and feel' },
  nowplaying_enabled: { label: 'Now playing turned on', group: 'People' },
  nowplaying_shared: { label: 'Now playing shared', group: 'People' },
  note_posted: { label: 'Activity notes posted', group: 'People' },
  heart_sent: { label: 'Hearts sent', group: 'People' },
  comment_sent: { label: 'Comments sent', group: 'People' },
  reply_sent: { label: 'Replies sent', group: 'People' },
  community_joined: { label: 'Communities joined', group: 'People' },
  community_created: { label: 'Communities created', group: 'People' },
  message_sent: { label: 'Messages sent', group: 'People' },
  vibeparty_created: { label: 'VibeParty rooms started', group: 'People' },
  vibeparty_joined: { label: 'VibeParty rooms joined', group: 'People' },
  discover_opened: { label: 'Discover opened', group: 'Reading and camera' },
  article_opened: { label: 'Articles opened', group: 'Reading and camera' },
  camera_opened: { label: 'Camera opened', group: 'Reading and camera' },
  client_error: { label: 'Errors', group: 'Trouble' },
  ext_install: { label: 'Extension installs', group: 'The extension' },
  ext_update: { label: 'Extension updates', group: 'The extension' },
};

/** `dot_matrix` / `pdf-merge` → `Dot matrix` / `Pdf merge`. */
export const tidy = (id: string): string => {
  const s = id.replace(/[_-]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : id;
};

export function eventLabel(name: string): string {
  return (EVENT_LABELS as Record<string, { label: string } | undefined>)[name]?.label ?? tidy(name);
}

export function eventGroup(name: string): FeatureGroup {
  return (EVENT_LABELS as Record<string, { group: FeatureGroup } | undefined>)[name]?.group ?? 'The app';
}

const BY_TOOL = new Map(TOOLS.map((t) => [t.id as string, t.title]));
const BY_STYLE = new Map(THEME_STYLES.map((s) => [s.id as string, s.label]));
const BY_EFFECT = new Map(OMNI_EFFECTS.map((e) => [e.id as string, e.label]));
const BY_PRESET = new Map(PRESETS.map((p) => [p.id as string, p.label]));
const FIXED: Record<string, Record<string, string>> = {
  theme_changed: { light: 'Light', dark: 'Dark', system: 'System' },
  nowplaying_shared: { communities: 'My communities', everyone: 'Everyone' },
  message_sent: { community: 'Communities', chat: 'Chat (demo)' },
  heart_sent: { note: 'On a note', listening: 'On a song' },
  quick_capture_saved: { note: 'As a note', task: 'As a task', draft: 'Into the Home quick note' },
  focus_completed: { under_15: 'Under 15 min', '15_24': '15–24 min', '25_34': '25–34 min', '35_59': '35–59 min', '60_plus': '60 min or more' },
  sign_in: { github: 'GitHub', google: 'Google', email: 'Email code', other: 'Other' },
  wallpaper_changed: { none: 'None', solid: 'Colour', gradient: 'Gradient', mesh: 'Mesh', image: 'Picture', video: 'Video' },
  roundness_changed: { none: 'Sharp', sm: 'Small', md: 'Medium', lg: 'Large' },
};

/** The name of one value of an event: a tool's title, a style's label, a page's name — or a tidied id for anything this build doesn't know. */
export function valueLabel(name: string, key: string): string {
  if (key === '(other)') return 'Other (made-up or rare values)';
  if (name === 'client_error') {
    const [kind, where] = key.split('|');
    return `${kind ?? ''} · ${where ?? ''}`;
  }
  const fixed = FIXED[name]?.[key];
  if (fixed) return fixed;
  if (name === 'section_view') return (SECTION_BY_ID as Record<string, { label: string } | undefined>)[key]?.label ?? tidy(key);
  if (name === 'tool_used') return BY_TOOL.get(key) ?? tidy(key);
  if (name === 'style_changed') return BY_STYLE.get(key) ?? tidy(key);
  if (name === 'effect_changed') return BY_EFFECT.get(key) ?? tidy(key);
  if (name === 'home_layout_changed') return key === 'custom' ? 'Custom' : (BY_PRESET.get(key) ?? tidy(key));
  if (name === 'omnibox_action') return (GROUP_LABEL as Record<string, string | undefined>)[key] ?? tidy(key);
  return tidy(key);
}
