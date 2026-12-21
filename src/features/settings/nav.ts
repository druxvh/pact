/** The sections of the Settings page, in page order — the ids their `<section id>` and the side nav share. */
export const SETTINGS_SECTIONS = ['profile', 'appearance', 'home', 'commands', 'data', 'about'] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

/**
 * The section a `#/settings/<section>` link asks for — `null` when there is none (a plain `#/settings`) or when the name is not one of ours
 * (a typo, an old link): then the page simply opens at the top, as it always did, instead of guessing.
 */
export function settingsSectionFor(sub: string | null | undefined): SettingsSectionId | null {
  const wanted = sub?.trim().toLowerCase();
  return (SETTINGS_SECTIONS as readonly string[]).includes(wanted ?? '') ? (wanted as SettingsSectionId) : null;
}

/**
 * Which section is "in view": the last one whose top has passed the upper third of the scroller — or the last one, once
 * you've reached the bottom (a short final section could otherwise never get there).
 */
export function activeSection(tops: ReadonlyArray<{ id: string; top: number }>, line: number, atBottom: boolean): string {
  if (tops.length === 0) return '';
  if (atBottom) return (tops[tops.length - 1] as { id: string }).id;
  let current = (tops[0] as { id: string }).id;
  for (const t of tops) if (t.top <= line) current = t.id;
  return current;
}
