import { resolveZone } from '@/lib/omnibox/answers/zones';
import { type City, nameOf } from './cities';

/** Big places that have no time zone of their own name. */
const PLACES: Record<string, string> = {
  'America/Los_Angeles': 'San Francisco|Seattle|San Diego|Las Vegas|Portland|San Jose|Sacramento',
  'America/Denver': 'Salt Lake City|Albuquerque',
  'America/Chicago': 'Austin|Dallas|Houston|San Antonio|New Orleans|Minneapolis|Nashville|St. Louis|Milwaukee',
  'America/New_York': 'Boston|Washington DC|Miami|Atlanta|Philadelphia|Charlotte|Orlando|Pittsburgh|Cleveland',
  'America/Toronto': 'Montreal|Ottawa|Quebec City',
  'America/Edmonton': 'Calgary',
  'America/Mexico_City': 'Guadalajara',
  'America/Sao_Paulo': 'Rio de Janeiro|Brasília|Belo Horizonte',
  'America/Bogota': 'Medellín',
  'America/Guayaquil': 'Quito',
  'Europe/London': 'Edinburgh|Manchester|Birmingham|Glasgow|Cardiff|Liverpool|Bristol|Leeds',
  'Europe/Lisbon': 'Porto',
  'Europe/Madrid': 'Barcelona|Valencia|Seville|Bilbao',
  'Europe/Paris': 'Lyon|Marseille|Nice|Toulouse',
  'Europe/Berlin': 'Munich|Hamburg|Frankfurt|Cologne|Stuttgart|Leipzig',
  'Europe/Rome': 'Milan|Naples|Turin|Florence|Venice',
  'Europe/Zurich': 'Geneva|Basel|Bern',
  'Europe/Amsterdam': 'Rotterdam|The Hague|Utrecht|Eindhoven',
  'Europe/Brussels': 'Antwerp|Ghent',
  'Europe/Stockholm': 'Gothenburg|Malmö',
  'Europe/Warsaw': 'Kraków|Wrocław|Gdańsk',
  'Europe/Prague': 'Brno',
  'Europe/Athens': 'Thessaloniki',
  'Europe/Istanbul': 'Ankara|Izmir',
  'Europe/Moscow': 'Saint Petersburg',
  'Africa/Johannesburg': 'Cape Town|Durban|Pretoria',
  'Africa/Lagos': 'Abuja',
  'Africa/Casablanca': 'Marrakesh|Rabat',
  'Africa/Cairo': 'Alexandria',
  'Asia/Jerusalem': 'Tel Aviv',
  'Asia/Dubai': 'Abu Dhabi|Sharjah',
  'Asia/Riyadh': 'Jeddah|Mecca',
  'Asia/Qatar': 'Doha',
  'Asia/Karachi': 'Lahore|Islamabad',
  'Asia/Kolkata': 'Mumbai|New Delhi|Bengaluru|Chennai|Hyderabad|Pune|Ahmedabad|Jaipur|Goa|Kochi|Bangalore',
  'Asia/Shanghai': 'Beijing|Shenzhen|Guangzhou|Chengdu|Hangzhou|Wuhan',
  'Asia/Tokyo': 'Osaka|Kyoto|Sapporo|Yokohama|Fukuoka',
  'Asia/Seoul': 'Busan',
  'Asia/Bangkok': 'Hanoi|Phuket|Chiang Mai',
  'Asia/Ho_Chi_Minh': 'Da Nang',
  'Asia/Jakarta': 'Bandung',
  'Asia/Makassar': 'Bali',
  'Asia/Manila': 'Cebu',
  'Asia/Kuala_Lumpur': 'Penang',
  'Australia/Sydney': 'Canberra',
  'Australia/Brisbane': 'Gold Coast',
  'Pacific/Auckland': 'Wellington|Christchurch|Queenstown',
  'Pacific/Honolulu': 'Hawaii',
};

export const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/[.'’]/g, '')
    .replace(/[_/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

type Entry = City & { name: string; all: string; big: boolean };
let index: Entry[] | null = null;

export function allCities(zones?: readonly string[]): Entry[] {
  if (index && !zones) return index;
  let list = zones ?? [];
  if (!zones) {
    try {
      list = Intl.supportedValuesOf('timeZone');
    } catch {
      /* an old browser: the places above are still there */
    }
  }
  const entry = (zone: string, label: string, big: boolean): Entry => ({ zone, label, name: fold(label), all: fold(`${label} ${zone}`), big });
  const out = [
    ...Object.entries(PLACES).flatMap(([zone, names]) => names.split('|').map((n) => entry(zone, n, true))),
    ...[...new Set([...list, ...Object.keys(PLACES), 'UTC'])].filter((z) => !z.startsWith('Etc/')).map((z) => entry(z, nameOf(z), z in PLACES)),
  ];
  const seen = new Set<string>();
  const unique = out.filter((e) => !seen.has(e.name) && seen.add(e.name));
  if (!zones) index = unique;
  return unique;
}

/** Names that begin with what was typed first, then those with a word that does, then a country, region or abbreviation ("PST", "uk"). */
export function searchCities(query: string, limit = 6, from: readonly Entry[] = allCities()): City[] {
  const q = fold(query);
  if (!q) return [];
  const rank = (e: Entry): number => (e.name === q ? 0 : e.name.startsWith(q) ? 1 : e.name.includes(` ${q}`) ? 2 : ` ${e.all}`.includes(` ${q}`) ? 4 : 9);
  const found = from
    .map((e) => ({ e, r: rank(e) }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || Number(b.e.big) - Number(a.e.big) || (a.e.name < b.e.name ? -1 : 1));
  const out: City[] = found.map(({ e }) => ({ zone: e.zone, label: e.label }));
  const known = found[0]?.r === 0 ? null : resolveZone(query);
  if (known && !out.slice(0, limit).some((c) => c.zone === known.tz)) out.unshift({ zone: known.tz, label: known.label.slice(0, 40) });
  return out.slice(0, limit);
}
