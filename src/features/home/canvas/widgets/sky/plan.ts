/** What of the sky fits in a box, px. Every height that is handed out here adds up to at most the box. */
export type SkyPlan = {
  /** `tiny`: one line about the sun beside a small moon. `strip`: everything in one row. `stack` / `side`: sun and moon under or beside each other. `moon`: no place. */
  shape: 'tiny' | 'strip' | 'stack' | 'side' | 'moon';
  /** Diameter of the moon. */
  moon: number;
  /** The moon stands above its words instead of beside them. */
  tall: boolean;
  arcW: number;
  arcH: number;
  /** Width of the moon's part (`side`, `strip`). */
  moonW: number;
  /** Nights in the row of small moons; 0 = no row. */
  nights: number;
  /** The row of nights stands beside the moon, larger, instead of under it. */
  beside: boolean;
  /** Room for the sentence about the length of the day. */
  words: boolean;
  /** Room for "Add a place" inside. */
  invite: boolean;
};
export const GAP = 12;
export const NIGHTS_H = 26;
export const WORDS_H = 42;
export const INVITE_H = 24;
export const TEXT_H = 72;
const NIGHT_W = 19;
const nightsFor = (w: number) => Math.max(7, Math.min(30, Math.floor(w / NIGHT_W)));

export function skyPlan(w: number, h: number, place: boolean): SkyPlan {
  const p: SkyPlan = { shape: 'moon', moon: 0, tall: false, arcW: 0, arcH: 0, moonW: w, nights: 0, beside: false, words: false, invite: false };
  if (!place) {
    if (h < 118 && w >= 420) return { ...p, beside: true, moon: Math.min(h, 110), moonW: 230, nights: Math.min(15, Math.floor((w - 254) / 34)) };
    let left = h;
    if (h >= 118) {
      p.nights = nightsFor(w);
      left -= NIGHTS_H + GAP;
    }
    if (left >= 72 + INVITE_H + GAP) {
      p.invite = true;
      left -= INVITE_H + GAP;
    }
    p.tall = left > w * 0.75 && left >= 64 + GAP + TEXT_H;
    p.moon = Math.round(p.tall ? Math.min(w * 0.8, left - GAP - TEXT_H, 260) : Math.min(left, w * 0.42, 220));
    return p;
  }
  if (h < 130) {
    if (w < 330) return { ...p, shape: 'tiny', moon: Math.min(h, 72, Math.round(w * 0.34)) };
    const moonW = Math.min(230, Math.round(w * 0.36));
    return { ...p, shape: 'strip', moon: Math.min(h, 84, Math.round(moonW * 0.42)), moonW, arcW: w - moonW - 24, arcH: h };
  }
  if (w >= 440 && h < w * 0.5) {
    const moonW = Math.min(300, Math.round(w * 0.38));
    const own = h - (h >= 190 ? NIGHTS_H + GAP : 0);
    const tall = own >= 90 + GAP + TEXT_H && moonW < own;
    return {
      ...p,
      shape: 'side',
      moonW,
      tall,
      moon: Math.round(tall ? Math.min(moonW * 0.72, own - GAP - TEXT_H, 220) : Math.min(own, moonW * 0.42)),
      nights: h >= 190 ? nightsFor(moonW) : 0,
      words: true,
      arcW: w - moonW - 28,
      arcH: Math.min(Math.round((w - moonW) * 0.6), h - WORDS_H - GAP),
    };
  }
  // stacked: the sun's words and arc, then the moon in a row
  let left = h - WORDS_H - GAP;
  const moon = Math.round(Math.min(w * 0.36, Math.max(52, Math.min(150, h * 0.26))));
  if (left < 60 + GAP + moon) return { ...p, shape: 'stack', words: true, arcW: w, arcH: left, moon: 0 };
  left -= moon + GAP;
  if (left >= 84 + NIGHTS_H + GAP) {
    p.nights = nightsFor(w);
    left -= NIGHTS_H + GAP;
  }
  const arcH = Math.min(left, Math.round(w * (w > 300 ? 0.44 : 0.7)));
  // a tall box has room for a large moon with its words under it
  const roomy = moon + left - arcH - GAP - TEXT_H;
  if (roomy >= 80) return { ...p, shape: 'stack', words: true, tall: true, moon: Math.round(Math.min(roomy, w * 0.72, 220)), arcW: w, arcH };
  return { ...p, shape: 'stack', words: true, moon, arcW: w, arcH };
}
