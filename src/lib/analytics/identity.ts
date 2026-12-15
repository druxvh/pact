/**
 * Who is sending: three small things, none of them derived from anything about the person or the machine.
 *
 *   install id   a random UUID v4, made the first time it is needed and kept in this extension's localStorage — and mirrored in
 *                `chrome.storage.local` so the service worker can see it and it survives the page storage being cleared.
 *                It identifies an install of the extension, nothing more; uninstalling it (or "Erase everything" in Settings) ends it.
 *   session id   another random UUID, per browser tab (`sessionStorage`), renewed after 30 minutes without an event.
 *   environment  the extension's version, which browser family it was built for, the browser's language (just "en", not "en-GB") and its
 *                IANA time zone name ("Asia/Kolkata"). No user-agent string, no screen size, no fonts, no addresses.
 */
import { browser } from 'wxt/browser';
import { appVersion } from '@/lib/ext';
import type { Platform } from './events';

export const INSTALL_KEY = 'pact-analytics-id';
export const SESSION_KEY = 'pact-analytics-session';
export const SESSION_IDLE_MS = 30 * 60_000;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isUuidV4 = (v: unknown): v is string => typeof v === 'string' && UUID_V4.test(v);

export function newUuid(): string {
  try {
    const id = crypto.randomUUID();
    if (isUuidV4(id)) return id;
  } catch {
    /* an old webview without randomUUID: build one from random bytes below */
  }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** A string store that never throws (localStorage and sessionStorage can be blocked, full, or missing). */
export type KV = {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
};

export const webKV = (area: () => Storage): KV => ({
  get: (key) => {
    try {
      return area().getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      area().setItem(key, value);
    } catch {
      /* storage unavailable: the id lives in memory for this page */
    }
  },
  remove: (key) => {
    try {
      area().removeItem(key);
    } catch {
      /* nothing to remove */
    }
  },
});

/** `chrome.storage.local`, when there is one (an extension page or the service worker). */
export type ExtStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

export const extStore = (): ExtStore => ({
  get: async (key) => {
    try {
      const area = browser?.storage?.local;
      if (!area) return null;
      const got = (await area.get(key)) as Record<string, unknown>;
      return typeof got[key] === 'string' ? (got[key] as string) : null;
    } catch {
      return null;
    }
  },
  set: async (key, value) => {
    try {
      await browser?.storage?.local?.set({ [key]: value });
    } catch {
      /* unavailable */
    }
  },
  remove: async (key) => {
    try {
      await browser?.storage?.local?.remove(key);
    } catch {
      /* unavailable */
    }
  },
});

export type IdentityDeps = {
  local: KV;
  session: KV;
  ext: ExtStore;
  now: () => number;
  uuid: () => string;
};

export type Identity = {
  /** The install id, made on first use. Resolves once it is safely stored. */
  installId(): Promise<string>;
  /** The install id if it is already known (this page has read or made it), without any waiting. */
  peekInstallId(): string | null;
  /** This tab's session id (renewed after 30 idle minutes). Cheap: call it for every event. */
  sessionId(): string;
  /** Forget the install id (Erase everything): the next use makes a new one. */
  reset(): Promise<void>;
};

export function createIdentity(deps: IdentityDeps): Identity {
  let cached: string | null = null;
  let pending: Promise<string> | null = null;
  let session: { id: string; at: number } | null = null;
  let savedAt = 0;

  const readSession = () => {
    try {
      const v = JSON.parse(deps.session.get(SESSION_KEY) ?? 'null') as { id?: unknown; at?: unknown } | null;
      if (v && isUuidV4(v.id) && typeof v.at === 'number') return { id: v.id, at: v.at };
    } catch {
      /* unreadable: start a new session */
    }
    return null;
  };

  return {
    peekInstallId: () => cached,

    installId() {
      if (cached) return Promise.resolve(cached);
      pending ??= (async () => {
        const stored = deps.local.get(INSTALL_KEY);
        let id: string;
        if (isUuidV4(stored)) id = stored;
        else {
          const fromExt = await deps.ext.get(INSTALL_KEY);
          id = isUuidV4(fromExt) ? fromExt : deps.uuid();
          // another page may have made one while the extension store was answering: theirs wins, so every page agrees
          const raced = deps.local.get(INSTALL_KEY);
          if (isUuidV4(raced)) id = raced;
          else deps.local.set(INSTALL_KEY, id);
        }
        void deps.ext.set(INSTALL_KEY, id);
        cached = id;
        return id;
      })().finally(() => {
        pending = null;
      });
      return pending;
    },

    sessionId() {
      const now = deps.now();
      session ??= readSession();
      if (!session || now - session.at > SESSION_IDLE_MS) {
        session = { id: deps.uuid(), at: now };
        deps.session.set(SESSION_KEY, JSON.stringify(session));
        savedAt = now;
      } else {
        session.at = now;
        // not on every event: a few writes a minute at most
        if (now - savedAt > 15_000) {
          deps.session.set(SESSION_KEY, JSON.stringify(session));
          savedAt = now;
        }
      }
      return session.id;
    },

    async reset() {
      cached = null;
      pending = null;
      deps.local.remove(INSTALL_KEY);
      await deps.ext.remove(INSTALL_KEY);
    },
  };
}

// ── what the install runs in ─────────────────────────────────────────────────

export type Environment = { app_version: string; platform: Platform; lang: string | null; tz: string | null };

type BuildEnv = { BROWSER?: string; FIREFOX?: boolean; CHROME?: boolean; EDGE?: boolean };

/** `chrome` means "a Chromium browser" (Chrome, Edge, Brave, Opera…): that is what the Chrome build runs in. */
export function detectPlatform(env: BuildEnv = import.meta.env as BuildEnv): Platform {
  if (env.FIREFOX || env.BROWSER === 'firefox') return 'firefox';
  if (env.CHROME || env.EDGE || env.BROWSER === 'chrome' || env.BROWSER === 'edge') return 'chrome';
  return 'other';
}

const VERSION_RE = /^[0-9A-Za-z._+-]{1,20}$/;
const LANG_RE = /^[a-z]{2,8}$/;
const TZ_RE = /^[A-Za-z0-9_+/-]{1,40}$/;

export function readEnvironment(src: { version?: string; language?: string; timeZone?: string; platform?: Platform } = {}): Environment {
  const version = src.version ?? appVersion();
  let language = src.language;
  let timeZone = src.timeZone;
  try {
    language ??= navigator.language;
  } catch {
    /* no navigator */
  }
  try {
    timeZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    /* no Intl */
  }
  const lang = (language ?? '').split('-')[0]?.toLowerCase() ?? '';
  return {
    app_version: VERSION_RE.test(version) ? version : 'unknown',
    platform: src.platform ?? detectPlatform(),
    lang: LANG_RE.test(lang) ? lang : null,
    tz: timeZone && TZ_RE.test(timeZone) ? timeZone : null,
  };
}

/** The real thing: this page's storage. */
export const realIdentity = (): Identity =>
  createIdentity({ local: webKV(() => localStorage), session: webKV(() => sessionStorage), ext: extStore(), now: Date.now, uuid: newUuid });
