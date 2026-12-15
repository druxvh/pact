/**
 * Remote kill switches: one boolean per risky feature, read from the owner's own Supabase (`rpc('feature_flags')`), so a problem found after launch can be
 * switched off without waiting for a store review. This is configuration, never code: MV3 forbids remote code, and a yes/no the owner flips is allowed
 * (and is disclosed in the privacy policy). Everything is ON until the owner says otherwise — a failed or missing answer never switches anything off.
 */
export const FLAG_KEYS = ['party', 'nowPlaying', 'activity', 'communities', 'gifs', 'discover', 'signUps'] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export type Flags = Record<FlagKey, boolean>;

/** What every flag is until the server says otherwise (and what a missing key, a wrong type or an unreadable answer means). */
export const FLAG_DEFAULTS: Readonly<Flags> = Object.freeze({
  party: true,
  nowPlaying: true,
  activity: true,
  communities: true,
  gifs: true,
  discover: true,
  signUps: true,
});

/** A stored answer older than this is not believed any more (the page's copy and the extension's copy alike). */
export const FLAGS_CACHE_MAX_AGE_MS = 7 * 24 * 3_600_000;

export type FlagInfo = {
  /** The name on the owner's switch. */
  label: string;
  /** What the switch controls, in plain words (the owner's panel). */
  description: string;
  /** What a person sees in place of the feature while it is off. */
  off: string;
};

export const FLAG_INFO: Readonly<Record<FlagKey, FlagInfo>> = {
  party: {
    label: 'VibeParty (watch together)',
    description: 'The VibeParty page, the toolbar popup’s “Watch together”, the panel on YouTube and the “Join the party” buttons in chat.',
    off: 'Watch together is switched off for now. It will be back soon.',
  },
  nowPlaying: {
    label: 'Now playing',
    description: 'Detecting the song you play, publishing it, and showing what people listen to (badges, profile cards, the Home widget).',
    off: 'Now playing is switched off for now. It will be back soon.',
  },
  activity: {
    label: 'Activity (notes, hearts, comments)',
    description: 'The Activity handle and sheet on Home, notes on profile cards, and the live connection behind them.',
    off: 'Activity is switched off for now. It will be back soon.',
  },
  communities: {
    label: 'Communities',
    description: 'Chat’s Communities tab and the live connection behind it.',
    off: 'Communities are switched off for now. They will be back soon.',
  },
  gifs: {
    label: 'GIF search',
    description: 'The GIF buttons in direct messages and in Communities.',
    off: 'GIFs are switched off for now.',
  },
  discover: {
    label: 'Discover',
    description: 'The Discover news reader.',
    off: 'Discover is switched off for now. It will be back soon.',
  },
  signUps: {
    label: 'New sign-ups',
    description:
      'Shows a notice on the sign-in dialog and the welcome form. It cannot stop an account being created: the sign-in providers decide that, not this app.',
    off: 'New sign-ups are paused. If you already have an account, sign in as usual.',
  },
};

export const isFlagKey = (v: unknown): v is FlagKey => typeof v === 'string' && (FLAG_KEYS as readonly string[]).includes(v);
