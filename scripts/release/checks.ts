/**
 * The release gate's rules, as pure functions over plain data (manifests, file lists, file text) — scripts/check-release.ts reads the
 * disk and prints; checks.test.ts feeds these fixtures. Every function returns findings; any `error` fails the release.
 */
import { DATA_COLLECTION, DESCRIPTION, GECKO_STRICT_MIN_VERSION, isPlaceholderGeckoId, MIN_CHROME_VERSION } from './manifest';

export type Level = 'error' | 'warn';
export type Finding = { level: Level; code: string; message: string };
export type Manifest = Record<string, unknown>;
export type Kind = 'store' | 'manual';

const err = (code: string, message: string): Finding => ({ level: 'error', code, message });
const warn = (code: string, message: string): Finding => ({ level: 'warn', code, message });
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const sorted = (v: string[]): string[] => [...v].sort();

// ── placeholders in the documents the stores read ───────────────────────────────────────────────────────────────────────

export const OWNER_DOCS = ['PRIVACY.md', 'TERMS.md', 'COMMUNITY_GUIDELINES.md'] as const;
/** Not shipped in the extension, but pasted into the store dashboards: a placeholder left in it is reported (never blocks — it is the owner's own checklist). */
export const LISTING_DOC = 'docs/STORE_LISTING.md';
export const OWNER_MARKER = 'TODO(owner)';

/** The line numbers (1-based) that still carry the placeholder marker. The detection itself — tested in checks.test.ts. */
export function placeholderLines(text: string): number[] {
  return text.split('\n').flatMap((line, i) => (line.includes(OWNER_MARKER) ? [i + 1] : []));
}

/**
 * The placeholders left in the store listing text (`docs/STORE_LISTING.md`), as ONE warning. Absent file → nothing (the file is the owner's and
 * may be moved out of the repo). Placeholders in the code (WXT_HOMEPAGE_URL, …) are already warned about by checkManifestBasics.
 */
export function checkListingTodos(text: string | null): Finding[] {
  if (text === null) return [];
  const hits = placeholderLines(text);
  return hits.length
    ? [
        warn(
          'listing-todo',
          `${LISTING_DOC} still has ${hits.length} ${OWNER_MARKER} placeholder(s) (line ${hits.slice(0, 8).join(', ')}${hits.length > 8 ? ', …' : ''}) — fill them in the store dashboards' fields before submitting.`,
        ),
      ]
    : [];
}

/** `files`: name → text, or null when the file does not exist. */
export function checkOwnerTodos(files: Record<string, string | null>): Finding[] {
  const out: Finding[] = [];
  for (const [name, text] of Object.entries(files)) {
    if (text === null) {
      out.push(err('doc-missing', `${name} does not exist — the store listing and the in-app page need it.`));
      continue;
    }
    const hits = placeholderLines(text);
    if (hits.length)
      out.push(
        err(
          'owner-todo',
          `${name} still has ${hits.length} ${OWNER_MARKER} placeholder(s) (line ${hits.slice(0, 8).join(', ')}${hits.length > 8 ? ', …' : ''}).`,
        ),
      );
  }
  return out;
}

// ── the `key`: store vs manual builds ───────────────────────────────────────────────────────────────────────────────────

/**
 * Two kinds of Chromium build (BUILD.md):
 *   store   uploaded to the Chrome Web Store / Edge Add-ons: NO `key` (the store owns the extension ID; a `key` is refused or ignored and
 *           would pin an ID that is not the listing's).
 *   manual  zipped for hand-installing a beta (`bun run zip:manual`): WITH the pinned `key`, so the extension ID — and the sign-in redirect
 *           URL registered at Supabase — stays the same on every machine.
 * Firefox never has one either way (its ID is gecko.id).
 */
export function checkKey(manifest: Manifest, kind: Kind, target: string): Finding[] {
  const hasKey = typeof manifest.key === 'string' && manifest.key.length > 0;
  if (target.startsWith('firefox')) return hasKey ? [err('key-firefox', 'The Firefox manifest has a `key` (a Chromium field). It must not.')] : [];
  if (kind === 'store' && hasKey)
    return [err('key-in-store-build', `${target}: manifest has a \`key\` but this is a STORE build. Rebuild with WXT_OMIT_KEY=1 (bun run zip / zip:edge).`)];
  if (kind === 'manual' && !hasKey)
    return [err('key-missing-manual', `${target}: manual-install build has no \`key\`, so the extension ID will differ per machine. Use bun run zip:manual.`)];
  return [];
}

// ── Firefox ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const versionGte = (a: string, b: string): boolean => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return true;
};

export function checkFirefoxManifest(manifest: Manifest): Finding[] {
  const out: Finding[] = [];
  const gecko = ((manifest.browser_specific_settings as { gecko?: Record<string, unknown> } | undefined)?.gecko ?? {}) as {
    id?: unknown;
    strict_min_version?: unknown;
    data_collection_permissions?: { required?: unknown; optional?: unknown };
  };
  if (isPlaceholderGeckoId(gecko.id))
    out.push(
      err('gecko-id-placeholder', `Firefox add-on id is the placeholder (${String(gecko.id)}). Set WXT_GECKO_ID to the id registered on addons.mozilla.org.`),
    );
  const dcp = gecko.data_collection_permissions;
  if (!dcp || strings(dcp.required).length === 0)
    out.push(
      err(
        'gecko-data-collection',
        'gecko.data_collection_permissions is missing (mandatory for new AMO submissions since 2025-11-03). Use ["none"] if nothing is required.',
      ),
    );
  else if (strings(dcp.required).includes('none') && strings(dcp.required).length > 1)
    out.push(err('gecko-data-collection', '"none" cannot be combined with other required data categories.'));
  if (strings(dcp?.required).includes('technicalAndInteraction')) out.push(err('gecko-data-collection', 'technicalAndInteraction can only be optional.'));
  if (typeof gecko.strict_min_version !== 'string' || !versionGte(gecko.strict_min_version, GECKO_STRICT_MIN_VERSION))
    out.push(
      err(
        'gecko-min-version',
        `gecko.strict_min_version must be at least ${GECKO_STRICT_MIN_VERSION} (the first Firefox with built-in data-collection consent).`,
      ),
    );
  const perms = [...strings(manifest.permissions), ...strings(manifest.optional_permissions)];
  for (const bad of ['favicon', 'offscreen', 'scripting'])
    if (perms.includes(bad)) out.push(err('firefox-unsupported-permission', `The Firefox manifest lists \`${bad}\`, which Firefox MV2 does not have.`));
  if (manifest.minimum_chrome_version !== undefined)
    out.push(err('firefox-chrome-field', 'The Firefox manifest has minimum_chrome_version (a Chromium field).'));
  return out;
}

// ── permissions: the audited list ───────────────────────────────────────────────────────────────────────────────────────

export type TargetAudit = {
  permissions: string[];
  host_permissions: string[];
  optional_permissions: string[];
  optional_host_permissions: string[];
  content_script_matches: string[];
};
export type PermissionAudit = Record<string, TargetAudit>;

/** The audited surface of a built manifest, in the same shape as scripts/permissions.audit.json. */
export function auditSurface(manifest: Manifest): TargetAudit {
  const scripts = Array.isArray(manifest.content_scripts) ? (manifest.content_scripts as Array<{ matches?: unknown }>) : [];
  return {
    permissions: sorted(strings(manifest.permissions)),
    host_permissions: sorted(strings(manifest.host_permissions)),
    optional_permissions: sorted(strings(manifest.optional_permissions)),
    optional_host_permissions: sorted(strings(manifest.optional_host_permissions)),
    content_script_matches: sorted(scripts.flatMap((s) => strings(s.matches))),
  };
}

export function checkPermissions(manifest: Manifest, audited: TargetAudit | undefined, target: string): Finding[] {
  if (!audited) return [err('audit-missing', `scripts/permissions.audit.json has no entry for ${target}.`)];
  const actual = auditSurface(manifest);
  const out: Finding[] = [];
  for (const field of Object.keys(actual) as Array<keyof TargetAudit>) {
    const want = sorted(audited[field] ?? []);
    const have = actual[field];
    const added = have.filter((p) => !want.includes(p));
    const removed = want.filter((p) => !have.includes(p));
    if (added.length)
      out.push(
        err(
          'permission-added',
          `${target}: ${field} has NEW ${added.join(', ')} that is not in scripts/permissions.audit.json. Audit it (BUILD.md → Permissions), then add it there.`,
        ),
      );
    if (removed.length)
      out.push(
        err(
          'permission-removed',
          `${target}: ${field} no longer has ${removed.join(', ')} (listed in scripts/permissions.audit.json). Update the audit file if that is intended.`,
        ),
      );
  }
  return out;
}

// ── manifest basics: store limits, icons, hardening ─────────────────────────────────────────────────────────────────────

export const NAME_MAX = 45;
export const DESCRIPTION_MAX = 132;
export const ICON_SIZES = ['16', '32', '48', '96', '128'] as const;
const BROAD_HOSTS = new Set(['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*', 'file:///*']);

export function checkManifestBasics(manifest: Manifest, opts: { target: string; packageVersion?: string; fileExists: (path: string) => boolean }): Finding[] {
  const out: Finding[] = [];
  const { target } = opts;
  const name = manifest.name;
  const description = manifest.description;
  if (typeof name !== 'string' || name.length === 0 || name.length > NAME_MAX) out.push(err('name', `${target}: name must be 1-${NAME_MAX} characters.`));
  if (typeof manifest.short_name === 'string' && manifest.short_name.length > 12)
    out.push(warn('short-name', `${target}: short_name is over 12 characters (Chrome truncates it).`));
  if (typeof description !== 'string' || description.length === 0 || description.length > DESCRIPTION_MAX)
    out.push(
      err('description', `${target}: description must be 1-${DESCRIPTION_MAX} characters (is ${typeof description === 'string' ? description.length : 0}).`),
    );
  if (opts.packageVersion && manifest.version !== opts.packageVersion)
    out.push(err('version', `${target}: manifest version ${String(manifest.version)} differs from package.json ${opts.packageVersion}.`));

  const icons = (manifest.icons ?? {}) as Record<string, string>;
  for (const size of ICON_SIZES) {
    const file = icons[size];
    if (!file) out.push(err('icon-missing', `${target}: icons.${size} is not declared.`));
    else if (!opts.fileExists(file)) out.push(err('icon-file', `${target}: icons.${size} points at ${file}, which is not in the build.`));
  }

  const csp = manifest.content_security_policy;
  const cspText =
    typeof csp === 'string'
      ? csp
      : csp && typeof csp === 'object'
        ? Object.values(csp)
            .filter((v) => typeof v === 'string')
            .join(' ; ')
        : '';
  // 'wasm-unsafe-eval' (WebAssembly only — Chromium's own default for extension pages) is not eval of strings.
  if (/unsafe-eval|unsafe-inline|https?:\/\//i.test(cspText.replace(/'wasm-unsafe-eval'/g, '')))
    out.push(err('csp', `${target}: content_security_policy allows unsafe-eval / unsafe-inline / a remote origin: ${cspText}`));
  if (manifest.web_accessible_resources !== undefined)
    out.push(err('war', `${target}: web_accessible_resources is declared; pact needs none (nothing on a web page loads anything from the extension).`));
  if (manifest.externally_connectable !== undefined) out.push(err('externally-connectable', `${target}: externally_connectable is declared; it must not be.`));
  if (manifest.chrome_settings_overrides !== undefined)
    out.push(err('settings-overrides', `${target}: chrome_settings_overrides is declared; pact must never change the search engine / home page.`));
  if (manifest.update_url !== undefined) out.push(err('update-url', `${target}: update_url is declared; stores refuse extensions that self-update.`));
  if (manifest.incognito !== undefined)
    out.push(warn('incognito', `${target}: incognito is set to ${String(manifest.incognito)}; pact relies on the default.`));

  const hosts = [
    ...strings(manifest.host_permissions),
    ...strings(manifest.optional_host_permissions),
    ...strings(manifest.permissions),
    ...strings(manifest.optional_permissions),
  ];
  for (const h of hosts) if (BROAD_HOSTS.has(h)) out.push(err('broad-host', `${target}: host access "${h}" is far too broad.`));
  const scripts = Array.isArray(manifest.content_scripts) ? (manifest.content_scripts as Array<{ matches?: unknown }>) : [];
  for (const s of scripts) for (const m of strings(s.matches)) if (BROAD_HOSTS.has(m)) out.push(err('broad-host', `${target}: content script matches "${m}".`));

  if (!manifest.homepage_url)
    out.push(warn('homepage', `${target}: no homepage_url. TODO(owner): set WXT_HOMEPAGE_URL to the extension's public page (optional for both stores).`));
  return out;
}

// ── what must not be in a build ─────────────────────────────────────────────────────────────────────────────────────────

/** Strings that only exist in dev-only code (harness pages, in-memory backends, fixtures). Seen in a build = a dev hook leaked into the store zip. */
export const DEV_LEAK_MARKERS = ['swDev', 'fxDev', 'fxStep', 'memoryApi', '__fixtures__', 'app-harness', 'chip-harness', 'wall-harness'] as const;

export function checkDevLeaks(files: Array<{ path: string; text: string | null }>, markers: readonly string[] = DEV_LEAK_MARKERS): Finding[] {
  const out: Finding[] = [];
  for (const marker of markers) {
    const hits = files.filter((f) => f.path.includes(marker) || (f.text?.includes(marker) ?? false)).map((f) => f.path);
    if (hits.length)
      out.push(err('dev-leak', `"${marker}" found in the build (${hits.slice(0, 4).join(', ')}${hits.length > 4 ? ', …' : ''}) — a dev-only hook leaked in.`));
  }
  for (const f of files)
    if (/\.map$/.test(f.path))
      out.push(err('source-map', `${f.path}: a source map ships in the build (it would expose unminified source and double the zip).`));
  return out;
}

const decodeJwtRole = (token: string): string | null => {
  try {
    const payload = token.split('.')[1] ?? '';
    return (JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as { role?: string }).role ?? null;
  } catch {
    return null;
  }
};

/** A secret / service key must never be in a build: only the PUBLISHABLE (or legacy anon) key is public. */
export function checkSecrets(files: Array<{ path: string; text: string | null }>): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (!f.text) continue;
    if (/sb_secret_[A-Za-z0-9_-]{16,}/.test(f.text)) out.push(err('secret-key', `${f.path}: contains what looks like a Supabase SECRET key.`));
    for (const m of f.text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)) {
      if (decodeJwtRole(m[0]) === 'service_role') out.push(err('secret-key', `${f.path}: contains a service_role JWT.`));
    }
    if (/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(f.text)) out.push(err('secret-key', `${f.path}: contains a private key.`));
  }
  return out;
}

// ── remote code ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Remote code in OUR output: a script tag with a remote src, or importScripts / import() of an http(s) URL. (pdf.js's `import(workerSrc)` is a variable, not a URL.) */
export function checkRemoteCode(files: Array<{ path: string; text: string | null }>): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (!f.text) continue;
    if (/\.html$/.test(f.path) && /<script[^>]+src=["']https?:/i.test(f.text)) out.push(err('remote-script', `${f.path}: <script> with a remote src.`));
    if (/\.(m?js)$/.test(f.path) && /(importScripts|[^.\w]import)\(\s*["'`]https?:/.test(f.text))
      out.push(err('remote-import', `${f.path}: imports code from a URL.`));
  }
  return out;
}

// ── the sources zip (AMO) ───────────────────────────────────────────────────────────────────────────────────────────────

export const SOURCES_REQUIRED = ['package.json', 'bun.lock', 'wxt.config.ts', '.env.example', 'BUILD.md'] as const;
const SOURCES_REQUIRED_DIRS = ['src/', 'public/', 'scripts/'] as const;
const SOURCES_FORBIDDEN: Array<[RegExp, string]> = [
  [/(^|\/)\.env(?!\.example$)(\.[^/]*)?$/, 'an env file'], // `.env.example` (placeholders only) is the one allowed
  [/(^|\/)node_modules\//, 'node_modules'],
  [/(^|\/)\.output\//, '.output'],
  [/(^|\/)\.wxt\//, '.wxt'],
  [/(^|\/)\.git(\/|$)/, '.git'],
  [/(^|\/)\.claude\//, '.claude'],
  [/(^|\/)\.mcp\.json$/, '.mcp.json'],
  [/^src\/dev\//, 'src/dev'],
  [/(^|\/)\.internal\//, "the owner's private notes (.internal)"],
  [/(^|\/)coverage\//, 'coverage output'],
  [/\.(pem|key|p12|pfx|jks|keystore|crt)$/, 'a private key or certificate'],
  [/(^|\/)\.DS_Store$/, '.DS_Store'],
  [/\.map$/, 'a source map'],
  [/(^|\/)__fixtures__\//, 'fixtures'],
  [/(^|\/)web-ext\.config\.ts$/, 'web-ext.config.ts'],
];

export function checkSourcesZip(entries: string[], opts: { requireDocs?: string[] } = {}): Finding[] {
  const out: Finding[] = [];
  for (const need of [...SOURCES_REQUIRED, ...(opts.requireDocs ?? [])])
    if (!entries.includes(need)) out.push(err('sources-missing', `sources zip lacks ${need}.`));
  for (const dir of SOURCES_REQUIRED_DIRS)
    if (!entries.some((e) => e.startsWith(dir))) out.push(err('sources-missing', `sources zip has nothing under ${dir}.`));
  for (const e of entries) {
    for (const [re, what] of SOURCES_FORBIDDEN) {
      if (re.test(e)) out.push(err('sources-forbidden', `sources zip contains ${e} (${what}).`));
    }
  }
  return out;
}

// ── stale builds and zips ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A build or zip made BEFORE the config changed passes every other check (permissions, key, limits) and still ships old text: that is how a
 * zip with the old `chat` description, `minimum_chrome_version` 116 and a throwaway Firefox id sat in `.output/` looking fine. These hold the
 * manifest against what the config says NOW. `where`: a label for the message ("chrome-mv3" or "pact-0.1.0-firefox.zip (firefox-mv2)").
 */
export function checkManifestContract(manifest: Manifest, opts: { where: string; target: string; packageVersion?: string }): Finding[] {
  const out: Finding[] = [];
  const { where, target } = opts;
  const stale = (code: string, what: string) =>
    out.push(
      err(code, `${where}: ${what} — this build is stale (made before the config changed). Rebuild it (bun run zip / zip:edge / zip:firefox / zip:manual).`),
    );
  if (manifest.name !== 'pact') stale('stale-name', `name is "${String(manifest.name)}", the config says "pact"`);
  if (manifest.description !== DESCRIPTION)
    stale('stale-description', `description is "${String(manifest.description)}", scripts/release/manifest.ts (DESCRIPTION) says "${DESCRIPTION}"`);
  if (opts.packageVersion && manifest.version !== opts.packageVersion)
    stale('stale-version', `version is ${String(manifest.version)}, package.json says ${opts.packageVersion}`);
  if (target.startsWith('firefox')) {
    const gecko = (manifest.browser_specific_settings as { gecko?: { data_collection_permissions?: { required?: unknown; optional?: unknown } } } | undefined)
      ?.gecko;
    const dcp = gecko?.data_collection_permissions;
    if (dcp && sorted(strings(dcp.optional)).join() !== sorted([...DATA_COLLECTION.optional]).join())
      stale(
        'stale-data-collection',
        `gecko.data_collection_permissions.optional (${strings(dcp.optional).join(', ')}) differs from DATA_COLLECTION in scripts/release/manifest.ts`,
      );
  } else if (manifest.minimum_chrome_version !== MIN_CHROME_VERSION) {
    stale('stale-min-chrome', `minimum_chrome_version is ${String(manifest.minimum_chrome_version)}, the config says ${MIN_CHROME_VERSION}`);
  }
  return out;
}

/** The newest file a build depends on (path relative to the repo, mtime in ms), or null when none were found. */
export type NewestSource = { path: string; at: number } | null;

/**
 * `builtAt`/`newest.at` are file times in ms. A build older than the newest source file it is made from is stale; one second of slack covers
 * file systems with coarse timestamps. (A fresh `git checkout` touches every file, so a zip built BEFORE the checkout fails here too — that is
 * on purpose: rebuild after changing the working tree.)
 */
export function checkFreshness(opts: { what: string; builtAt: number; newest: NewestSource; slackMs?: number }): Finding[] {
  const { what, builtAt, newest } = opts;
  if (!newest) return [];
  if (newest.at <= builtAt + (opts.slackMs ?? 1000)) return [];
  const day = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 19);
  return [
    err(
      'stale-build',
      `${what} was built ${day(builtAt)} UTC, but ${newest.path} changed ${day(newest.at)} UTC — the build does not contain the current source. Rebuild it.`,
    ),
  ];
}

export type ZipKind = { kind: 'sources' | 'store' | 'manual'; version: string; target: 'chrome-mv3' | 'edge-mv3' | 'firefox-mv2' | null } | { kind: 'unknown' };

/** What a zip in `.output/` is, from its name (`wxt zip` and `bun run zip:manual` name them): `pact-<version>-chrome.zip` and so on. */
export function classifyZip(name: string): ZipKind {
  let m = /^pact-manual-(.+)\.zip$/.exec(name);
  if (m) return { kind: 'manual', version: m[1] as string, target: 'chrome-mv3' };
  m = /^pact-(.+)-sources\.zip$/.exec(name);
  if (m) return { kind: 'sources', version: m[1] as string, target: null };
  m = /^pact-(.+)-(chrome|edge|firefox)\.zip$/.exec(name);
  if (m) return { kind: 'store', version: m[1] as string, target: m[2] === 'firefox' ? 'firefox-mv2' : m[2] === 'edge' ? 'edge-mv3' : 'chrome-mv3' };
  return { kind: 'unknown' };
}

/**
 * Problems with a zip as a file, before looking inside its manifest: a name that is not one of ours, the wrong version, and a missing root
 * `manifest.json` (a zip made with Finder's "Compress" nests the folder and adds __MACOSX — both stores reject it).
 */
export function checkZipFile(name: string, entries: string[], packageVersion?: string): Finding[] {
  const out: Finding[] = [];
  const kind = classifyZip(name);
  if (kind.kind === 'unknown')
    out.push(
      warn(
        'zip-unrecognized',
        `.output/${name} is not a name pact's scripts produce (pact-<version>-chrome|edge|firefox|sources.zip, pact-manual-<version>.zip). Delete it so it cannot be uploaded by mistake.`,
      ),
    );
  else if (packageVersion && kind.version !== packageVersion)
    out.push(
      err(
        'zip-version',
        `.output/${name} is for version ${kind.version}, package.json is ${packageVersion}: a leftover from an older build. Delete it or rebuild.`,
      ),
    );
  if (kind.kind !== 'sources' && !entries.includes('manifest.json'))
    out.push(
      err(
        'zip-no-root-manifest',
        `.output/${name} has no manifest.json at its root${entries.some((e) => e.startsWith('__MACOSX/')) ? ' (it has __MACOSX/ — made with Finder → Compress, which nests the folder)' : ''}: a store will reject it. Delete it, and make zips with bun run zip.`,
      ),
    );
  return out;
}

export const hasErrors = (findings: Finding[]): boolean => findings.some((f) => f.level === 'error');
