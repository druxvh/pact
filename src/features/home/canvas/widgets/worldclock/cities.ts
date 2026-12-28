import type { Json } from '../../model';

export type City = { zone: string; label: string };
export const MAX_CITIES = 8;
export const MAX_LABEL = 40;

/** Browsers still list some places under the name they had when the zone was made. */
const RENAMED: Record<string, string> = {
  Calcutta: 'Kolkata',
  Katmandu: 'Kathmandu',
  Rangoon: 'Yangon',
  Saigon: 'Ho Chi Minh City',
  Ho_Chi_Minh: 'Ho Chi Minh City',
  Kiev: 'Kyiv',
  Godthab: 'Nuuk',
  Asmera: 'Asmara',
  Faeroe: 'Faroe Islands',
  Truk: 'Chuuk',
  Ponape: 'Pohnpei',
  Enderbury: 'Kanton',
  Coral_Harbour: 'Atikokan',
  Sao_Paulo: 'São Paulo',
  Bogota: 'Bogotá',
};

/** `America/Argentina/Buenos_Aires` → "Buenos Aires". */
export function nameOf(zone: string): string {
  const last = zone.split('/').pop() ?? zone;
  return RENAMED[last] ?? last.replaceAll('_', ' ');
}

export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The list as stored, by hand or by an older version (plain zone names) → valid cities. An empty list is a valid choice. */
export function cleanCities(raw: Json | undefined): City[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: City[] = [];
  for (const v of raw.slice(0, 50)) {
    const r = typeof v === 'string' ? { zone: v, label: '' } : v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    if (!r || typeof r.zone !== 'string' || !r.zone || r.zone.length > 60 || !isZone(r.zone)) continue;
    const label = (typeof r.label === 'string' ? r.label.slice(0, MAX_LABEL) : '') || nameOf(r.zone);
    if (!out.some((c) => c.zone === r.zone && c.label === label)) out.push({ zone: r.zone, label });
    if (out.length === MAX_CITIES) break;
  }
  return out;
}
