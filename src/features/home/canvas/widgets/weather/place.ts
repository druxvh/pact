import type { Json } from '../../model';
import type { Ask } from '../../remote';
import { isZone } from './zone';

export type Place = { name: string; admin?: string; country?: string; lat: number; lon: number; tz: string };

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined);
const within = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
/** About a kilometre: plenty for a forecast or a sunset, and no more exact than it needs to be. */
const coarse = (n: number) => Math.round(n * 100) / 100;

export function toPlace(v: unknown): Place | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const r = v as Record<string, unknown>;
  const name = text(r.name);
  if (!name || !within(r.lat, 90) || !within(r.lon, 180) || !isZone(r.tz)) return undefined;
  const [admin, country] = [text(r.admin), text(r.country)];
  return { name, ...(admin && { admin }), ...(country && { country }), lat: coarse(r.lat), lon: coarse(r.lon), tz: r.tz };
}
/** For `meta.fields`: null is "no place yet". */
export const parsePlace = (v: Json | undefined): Json | undefined => (v === null ? null : toPlace(v));

/** "Lisbon District, Portugal": tells two Lisbons apart. */
export const whereabouts = (p: Place): string => [p.admin === p.name ? undefined : p.admin, p.country].filter(Boolean).join(', ');

export const MIN_QUERY = 2;
export async function searchPlaces(ask: Ask, query: string, language: string): Promise<Place[]> {
  const lang = /^[a-z]{2}/i.exec(language)?.[0].toLowerCase() ?? 'en';
  const r = await ask<{ results?: unknown }>(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=${lang}&format=json`,
  );
  if (!Array.isArray(r?.results)) return [];
  return r.results.flatMap((x: Record<string, unknown> | null) => {
    const p = toPlace(x && { name: x.name, admin: x.admin1, country: x.country, lat: x.latitude, lon: x.longitude, tz: x.timezone });
    return p ? [p] : [];
  });
}
