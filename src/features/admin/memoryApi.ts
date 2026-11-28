/**
 * An in-memory stand-in for the metrics backend: plausible, deterministic numbers for tests and the dev harness — never shipped (nothing in
 * the app imports it). `mode` picks what the page has to cope with: a busy project, a brand-new one, a failing server, a backlog being
 * caught up, or someone who isn't an admin.
 */

import { TOOLS } from '@/features/tools/registry';
import { EVENT_NAMES, propKeys } from '@/lib/analytics/events';
import { OMNI_EFFECT_IDS } from '@/lib/appearance/omniEffect';
import { THEME_STYLE_IDS } from '@/lib/appearance/themeStyle';
import { SECTION_IDS } from '@/store/useNavStore';
import type { AdminApi } from './api';
import {
  AdminError,
  type BreakdownRow,
  type CohortRow,
  type DayRow,
  type ErrorRow,
  type EventRow,
  type FeatureRow,
  type Overview,
  type SplitRow,
} from './types';

export type MemoryMode = 'demo' | 'empty' | 'error' | 'offline' | 'pending' | 'notAdmin' | 'unset';

/** mulberry32: a small seeded random generator, so the same seed draws the same dashboard. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDay(d);
};

const VALUES: Record<string, readonly string[]> = {
  section_view: SECTION_IDS.filter((s) => s !== 'admin'),
  tool_used: TOOLS.map((t) => t.id),
  style_changed: THEME_STYLE_IDS,
  effect_changed: OMNI_EFFECT_IDS,
  theme_changed: ['dark', 'light', 'system'],
  roundness_changed: ['none', 'sm', 'md', 'lg'],
  wallpaper_changed: ['none', 'solid', 'gradient', 'mesh', 'image', 'video'],
  home_layout_changed: ['classic', 'minimal', 'dashboard', 'zen', 'focus', 'custom'],
  omnibox_action: ['pages', 'actions', 'tools', 'notes', 'tasks', 'web', 'answer', 'commands'],
  focus_completed: ['under_15', '15_24', '25_34', '35_59', '60_plus'],
  quick_capture_saved: ['note', 'task', 'draft'],
  sign_in: ['github', 'google'],
  message_sent: ['community', 'chat'],
  heart_sent: ['note', 'listening'],
  nowplaying_shared: ['communities', 'everyone'],
};

export function createMemoryAdminApi({
  mode = 'demo',
  days = 90,
  today = isoDay(new Date()),
  seed = 7,
  delayMs = 150,
}: {
  mode?: MemoryMode;
  days?: number;
  today?: string;
  seed?: number;
  delayMs?: number;
} = {}): AdminApi {
  let pendingLeft = mode === 'pending' ? 31 : 0;

  const overview = (n: number): Overview => {
    const r = rng(seed + n);
    const empty = mode === 'empty';
    const from = addDays(today, -(n - 1));
    const growth = (i: number) => (empty ? 0 : 6 + (i / Math.max(1, n - 1)) * 38 + Math.sin(i / 2.2) * 4);
    const series: DayRow[] = Array.from({ length: n }, (_, i) => {
      const day = addDays(from, i);
      const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
      const dau = empty ? 0 : Math.max(0, Math.round(growth(i) * (weekend ? 0.72 : 1) + (r() - 0.5) * 5));
      const accounts = Math.round(dau * (0.55 + (i / n) * 0.2));
      const newInstalls = empty ? 0 : Math.round(dau * 0.16 + r() * 2);
      return {
        day,
        dau,
        wau: Math.round(dau * 2.7),
        mau: Math.round(dau * 4.1),
        installs: Math.round(dau * 1.08),
        accounts,
        guests: dau - accounts,
        sessions: empty ? 0 : Math.round(dau * 2.4 + r() * 6),
        events: empty ? 0 : Math.round(dau * 17 + r() * 40),
        newInstalls,
        newAccounts: Math.round(newInstalls * 0.55),
      };
    });
    const last = series.at(-1) as DayRow;
    const cohortDays = Math.max(n, 45);
    const retention: CohortRow[] = empty
      ? []
      : Array.from({ length: cohortDays }, (_, i) => {
          const day = addDays(today, -(cohortDays - 1 - i));
          const age = cohortDays - 1 - i;
          const size = 2 + Math.round(r() * 9);
          const known = (d: number, p: number) => (age > d ? Math.round(size * (p + (r() - 0.5) * 0.12)) : null);
          return { day, size, d1: known(1, 0.4), d7: known(7, 0.24), d30: known(30, 0.15) };
        });
    const features: FeatureRow[] = [];
    const breakdown: BreakdownRow[] = [];
    if (!empty) {
      EVENT_NAMES.forEach((name, k) => {
        const weight =
          name === 'app_open' ? 3 : name === 'section_view' ? 9 : name === 'client_error' ? 0.06 : name.startsWith('ext_') ? 0.05 : 0.2 + ((k * 37) % 11) / 4;
        const perDay = series.map((s) => Math.max(0, Math.round(s.dau * weight * (0.7 + r() * 0.6))));
        const total = perDay.reduce((a, b) => a + b, 0);
        if (total === 0) return;
        features.push({
          name,
          events: total,
          users: Math.min(last.mau, Math.max(1, Math.round(last.mau * Math.min(0.95, weight / 6)))),
          installs: Math.max(1, Math.round(last.mau * 0.8)),
          days: perDay,
        });
        const values = VALUES[name];
        if (values) {
          values.forEach((v, j) => {
            const share = 1 / (j + 1.6);
            const days = perDay.map((d) => Math.round(d * share * 0.5));
            const ev = days.reduce((a, b) => a + b, 0);
            if (ev > 0) breakdown.push({ name, key: v, events: ev, users: Math.max(1, Math.round(features.at(-1)?.users ?? 1) - j), installs: 1, days });
          });
        }
      });
      features.sort((a, b) => b.events - a.events);
      breakdown.sort((a, b) => b.events - a.events);
    }
    const errors: ErrorRow[] = empty
      ? []
      : [
          { kind: 'TypeError', where: 'NotesView-3f9a2b.js', events: 7, installs: 3, lastDay: addDays(today, -1), versions: ['0.1.0'] },
          { kind: 'ChunkLoadError', where: 'DiscoverView-a81c0d.js', events: 2, installs: 2, lastDay: addDays(today, -4), versions: ['0.1.0', '0.0.9'] },
        ];
    const split = (rows: Array<[string, number]>): SplitRow[] => rows.map(([value, installs]) => ({ value, installs, events: installs * 31 }));
    return {
      generatedAt: new Date().toISOString(),
      range: { from, to: today, days: n },
      totals: {
        accounts: empty ? 0 : 128,
        installsEver: empty ? 0 : 301,
        dau: last.dau,
        wau: last.wau,
        mau: last.mau,
        eventsToday: last.events,
        sessionsToday: last.sessions,
        newInstallsToday: last.newInstalls,
        newAccountsToday: last.newAccounts,
        activeAccounts30d: empty ? 0 : 74,
        activeGuests30d: empty ? 0 : 31,
        storedEvents: empty ? 0 : 48213,
        oldestEventDay: empty ? null : addDays(today, -88),
        rollupPending: pendingLeft,
      },
      series,
      retention,
      features,
      breakdown,
      errors,
      versions: empty
        ? []
        : split([
            ['0.1.0', 94],
            ['0.0.9', 11],
          ]),
      platforms: empty
        ? []
        : split([
            ['chrome', 88],
            ['firefox', 14],
            ['other', 3],
          ]),
      langs: empty
        ? []
        : split([
            ['en', 71],
            ['hi', 18],
            ['de', 9],
            ['pt', 7],
          ]),
      timezones: empty
        ? []
        : split([
            ['Asia/Kolkata', 34],
            ['America/New_York', 17],
            ['Europe/Berlin', 12],
            ['America/Sao_Paulo', 9],
          ]),
    };
  };

  return {
    async isAdmin() {
      if (mode === 'offline') throw new AdminError('network');
      return mode !== 'notAdmin' && mode !== 'unset';
    },
    async overview(n) {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (mode === 'error' || mode === 'offline') throw new AdminError('network');
      if (mode === 'unset') throw new AdminError('unavailable');
      if (mode === 'notAdmin') throw new AdminError('not_admin');
      const out = overview(Math.min(days, Math.max(1, n)));
      if (pendingLeft > 0) pendingLeft = Math.max(0, pendingLeft - 8);
      return out;
    },
    async events({ from, to, name }): Promise<EventRow[]> {
      const o = overview(30);
      return o.features
        .filter((f) => !name || f.name === name)
        .flatMap((f) =>
          o.series.map((s, i) => ({
            day: s.day,
            name: f.name,
            key: propKeys(f.name as never).length ? 'example' : '',
            events: f.days[i] ?? 0,
            installs: 1,
            users: 1,
          })),
        )
        .filter((r) => (!from || r.day >= from) && (!to || r.day <= to));
    },
  };
}
