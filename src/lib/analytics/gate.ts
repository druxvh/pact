/**
 * When may pact count at all? One pure rule, so the order of the conditions is written down and tested (gate.test.ts).
 *
 *   setting     the person has not switched it off (Settings → Your data, the sign-in card, ⌘K, the first-run notice's "Turn off")
 *   consent     Firefox's own "technical and interaction data" consent is granted (always true elsewhere)
 *   backend     the build has a project to count in (a guest-only build has none, and sends nothing)
 *   dev         a development build counts nothing, so the owner's own tinkering never lands in the numbers
 *   noticeSeen  THIS browser has been shown the first-run notice — a guest never opens Settings, so without it "on by default" would be a
 *               silent default. Until then nothing is queued, let alone sent.
 */
export type CountingFacts = { setting: boolean; consent: boolean; backend: boolean; dev: boolean; noticeSeen: boolean };

/** Everything except the notice: "would anything be counted if the person had been told?" (what the notice itself checks before it appears). */
export const countingAvailableFor = (f: Omit<CountingFacts, 'noticeSeen'>): boolean => f.setting && f.consent && f.backend && !f.dev;

export const countingAllowedFor = (f: CountingFacts): boolean => countingAvailableFor(f) && f.noticeSeen;
