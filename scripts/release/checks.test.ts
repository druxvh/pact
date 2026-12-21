// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  auditSurface,
  checkDevLeaks,
  checkFirefoxManifest,
  checkFreshness,
  checkKey,
  checkListingTodos,
  checkManifestBasics,
  checkManifestContract,
  checkOwnerTodos,
  checkPermissions,
  checkRemoteCode,
  checkSecrets,
  checkSourcesZip,
  checkZipFile,
  classifyZip,
  DESCRIPTION_MAX,
  DEV_LEAK_MARKERS,
  hasErrors,
  type Manifest,
  placeholderLines,
  type TargetAudit,
} from './checks';
import { DESCRIPTION, GECKO_ID_PLACEHOLDER, geckoSettings, MIN_CHROME_VERSION } from './manifest';

const codes = (f: Array<{ code: string }>) => f.map((x) => x.code);

const chrome: Manifest = {
  manifest_version: 3,
  name: 'pact',
  description: 'A tab.',
  version: '1.2.3',
  icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 96: 'icon/96.png', 128: 'icon/128.png' },
  permissions: ['storage', 'alarms'],
  host_permissions: ['https://www.youtube.com/*'],
  optional_host_permissions: ['https://open.spotify.com/*'],
  content_scripts: [{ matches: ['https://www.youtube.com/*'], js: ['content-scripts/vibeparty.js'] }],
};
const audit: TargetAudit = {
  permissions: ['alarms', 'storage'],
  host_permissions: ['https://www.youtube.com/*'],
  optional_permissions: [],
  optional_host_permissions: ['https://open.spotify.com/*'],
  content_script_matches: ['https://www.youtube.com/*'],
};
const basics = (m: Manifest) => checkManifestBasics(m, { target: 'chrome-mv3', packageVersion: '1.2.3', fileExists: () => true });

describe('checkOwnerTodos', () => {
  it('fails for every document that still has a TODO(owner), with line numbers', () => {
    const f = checkOwnerTodos({ 'PRIVACY.md': 'ok\nContact: TODO(owner)\nmore TODO(owner)', 'TERMS.md': 'clean', 'COMMUNITY_GUIDELINES.md': 'TODO(owner)' });
    expect(codes(f)).toEqual(['owner-todo', 'owner-todo']);
    expect(f[0]?.message).toContain('PRIVACY.md');
    expect(f[0]?.message).toContain('2 TODO(owner)');
    expect(f[0]?.message).toContain('line 2, 3');
    expect(f[1]?.message).toContain('COMMUNITY_GUIDELINES.md');
  });

  it('passes clean documents and fails missing ones', () => {
    expect(checkOwnerTodos({ 'PRIVACY.md': 'clean' })).toEqual([]);
    expect(codes(checkOwnerTodos({ 'TERMS.md': null }))).toEqual(['doc-missing']);
  });
});

describe('placeholder detection (the marker itself — documents may or may not still have it)', () => {
  it('finds every line that carries the marker, and none once the owner has filled them in', () => {
    expect(placeholderLines('a\nb TODO(owner)\nc\nTODO(owner): x')).toEqual([2, 4]);
    expect(placeholderLines('all filled in')).toEqual([]);
    expect(placeholderLines('')).toEqual([]);
  });

  it('a filled-in document is clean, so completing the legal text never needs a test to change', () => {
    expect(checkOwnerTodos({ 'PRIVACY.md': 'real text', 'TERMS.md': 'real text', 'COMMUNITY_GUIDELINES.md': 'real text' })).toEqual([]);
  });

  it('the store listing text only ever WARNS (it is the owner’s checklist, not a shipped file) and may be absent', () => {
    expect(checkListingTodos(null)).toEqual([]);
    expect(checkListingTodos('clean')).toEqual([]);
    const f = checkListingTodos('x\nTODO(owner): url\nTODO(owner): email');
    expect(f.map((x) => [x.level, x.code])).toEqual([['warn', 'listing-todo']]);
    expect(f[0]?.message).toContain('line 2, 3');
  });
});

describe('stale builds and zips', () => {
  const current: Manifest = { name: 'pact', description: DESCRIPTION, version: '1.2.3', minimum_chrome_version: MIN_CHROME_VERSION };
  const contract = (m: Manifest, target = 'chrome-mv3') => checkManifestContract(m, { where: 'x.zip', target, packageVersion: '1.2.3' });

  it('a manifest that matches the config passes', () => {
    expect(contract(current)).toEqual([]);
  });

  it('flags the old description, the old minimum Chrome, the old version and a renamed extension — the things a leftover zip carries', () => {
    expect(codes(contract({ ...current, description: 'A fun new tab with chat.' }))).toEqual(['stale-description']);
    expect(codes(contract({ ...current, minimum_chrome_version: '116' }))).toEqual(['stale-min-chrome']);
    expect(codes(contract({ ...current, minimum_chrome_version: undefined }))).toEqual(['stale-min-chrome']);
    expect(codes(contract({ ...current, version: '0.0.9' }))).toEqual(['stale-version']);
    expect(codes(contract({ ...current, name: 'pact beta' }))).toEqual(['stale-name']);
    expect(contract({ ...current, description: 'old' })[0]?.message).toMatch(/stale.*Rebuild/);
  });

  it('Firefox has no minimum_chrome_version, but its data-collection list must be the current one', () => {
    const { minimum_chrome_version: _drop, ...noChrome } = current;
    const ff = { ...noChrome, browser_specific_settings: geckoSettings('pact@pact-newtab.dev') };
    expect(contract(ff, 'firefox-mv2')).toEqual([]);
    const old = { gecko: { ...geckoSettings('a@b.c').gecko, data_collection_permissions: { required: ['none'], optional: ['browsingActivity'] } } };
    expect(codes(contract({ ...ff, browser_specific_settings: old }, 'firefox-mv2'))).toEqual(['stale-data-collection']);
  });

  it('a build older than the newest source file is stale; newer, or within a second, is not', () => {
    const newest = { path: 'src/lib/x.ts', at: Date.parse('2026-12-20T10:00:00Z') };
    const at = (iso: string) => checkFreshness({ what: '.output/chrome-mv3', builtAt: Date.parse(iso), newest });
    expect(codes(at('2026-12-19T10:00:00Z'))).toEqual(['stale-build']);
    expect(at('2026-12-19T10:00:00Z')[0]?.message).toContain('src/lib/x.ts');
    expect(at('2026-12-20T10:00:00.500Z')).toEqual([]);
    expect(at('2026-12-21T10:00:00Z')).toEqual([]);
    expect(checkFreshness({ what: 'z', builtAt: 0, newest: null })).toEqual([]);
  });

  it('names the zips pact’s scripts make, and nothing else', () => {
    expect(classifyZip('pact-0.1.0-chrome.zip')).toEqual({ kind: 'store', version: '0.1.0', target: 'chrome-mv3' });
    expect(classifyZip('pact-0.1.0-edge.zip')).toEqual({ kind: 'store', version: '0.1.0', target: 'edge-mv3' });
    expect(classifyZip('pact-0.1.0-firefox.zip')).toEqual({ kind: 'store', version: '0.1.0', target: 'firefox-mv2' });
    expect(classifyZip('pact-0.1.0-sources.zip')).toEqual({ kind: 'sources', version: '0.1.0', target: null });
    expect(classifyZip('pact-manual-0.1.0.zip')).toEqual({ kind: 'manual', version: '0.1.0', target: 'chrome-mv3' });
    expect(classifyZip('chrome-mv3.zip')).toEqual({ kind: 'unknown' });
  });

  it('a zip for another version, an unknown name, and a Finder zip (nested folder, __MACOSX) are all reported', () => {
    const ok = ['manifest.json', 'background.js'];
    expect(checkZipFile('pact-1.2.3-chrome.zip', ok, '1.2.3')).toEqual([]);
    expect(codes(checkZipFile('pact-0.9.0-chrome.zip', ok, '1.2.3'))).toEqual(['zip-version']);
    expect(codes(checkZipFile('mine.zip', ok, '1.2.3'))).toEqual(['zip-unrecognized']);
    const finder = checkZipFile('chrome-mv3.zip', ['chrome-mv3/', '__MACOSX/._chrome-mv3', 'chrome-mv3/manifest.json'], '1.2.3');
    expect(codes(finder)).toEqual(['zip-unrecognized', 'zip-no-root-manifest']);
    expect(finder[1]?.message).toContain('__MACOSX');
    // the sources zip has no manifest of its own
    expect(checkZipFile('pact-1.2.3-sources.zip', ['package.json'], '1.2.3')).toEqual([]);
  });

  it('a leftover Firefox zip with a throwaway add-on id still fails (the id check applies to zips too)', () => {
    const throwaway = { manifest_version: 2, browser_specific_settings: geckoSettings('pact-test@example.com'), permissions: ['storage'] };
    expect(codes(checkFirefoxManifest(throwaway))).toEqual(['gecko-id-placeholder']);
  });
});

describe('checkKey (store vs manual builds)', () => {
  it('a store build must not carry the key; a manual one must', () => {
    expect(codes(checkKey({ ...chrome, key: 'MIIB' }, 'store', 'chrome-mv3'))).toEqual(['key-in-store-build']);
    expect(checkKey(chrome, 'store', 'chrome-mv3')).toEqual([]);
    expect(codes(checkKey(chrome, 'manual', 'chrome-mv3'))).toEqual(['key-missing-manual']);
    expect(checkKey({ ...chrome, key: 'MIIB' }, 'manual', 'chrome-mv3')).toEqual([]);
  });

  it('Firefox never has a key, in either kind', () => {
    expect(codes(checkKey({ key: 'MIIB' }, 'store', 'firefox-mv2'))).toEqual(['key-firefox']);
    expect(codes(checkKey({ key: 'MIIB' }, 'manual', 'firefox-mv2'))).toEqual(['key-firefox']);
    expect(checkKey({}, 'manual', 'firefox-mv2')).toEqual([]);
  });
});

describe('checkFirefoxManifest', () => {
  const ok: Manifest = { manifest_version: 2, browser_specific_settings: geckoSettings('pact@pact-newtab.dev'), permissions: ['storage'] };

  it('accepts a complete Firefox manifest', () => {
    expect(checkFirefoxManifest(ok)).toEqual([]);
  });

  it('fails while the gecko id is the placeholder, or missing', () => {
    expect(codes(checkFirefoxManifest({ ...ok, browser_specific_settings: geckoSettings(undefined) }))).toEqual(['gecko-id-placeholder']);
    expect(checkFirefoxManifest({ ...ok, browser_specific_settings: geckoSettings(undefined) })[0]?.message).toContain(GECKO_ID_PLACEHOLDER);
    expect(codes(checkFirefoxManifest({ ...ok, browser_specific_settings: undefined }))).toContain('gecko-id-placeholder');
  });

  it('fails without data_collection_permissions, or with "none" mixed with categories', () => {
    const noDcp = { gecko: { id: 'pact@pact-newtab.dev', strict_min_version: '140.0' } };
    expect(codes(checkFirefoxManifest({ ...ok, browser_specific_settings: noDcp }))).toEqual(['gecko-data-collection']);
    const mixed = { gecko: { ...geckoSettings('a@b.c').gecko, data_collection_permissions: { required: ['none', 'browsingActivity'], optional: [] } } };
    expect(codes(checkFirefoxManifest({ ...ok, browser_specific_settings: mixed }))).toEqual(['gecko-data-collection']);
  });

  it('fails when technicalAndInteraction is required (Mozilla allows it only as optional)', () => {
    const bad = { gecko: { ...geckoSettings('a@b.c').gecko, data_collection_permissions: { required: ['technicalAndInteraction'], optional: [] } } };
    expect(
      checkFirefoxManifest({ ...ok, browser_specific_settings: bad })
        .map((f) => f.message)
        .join(' '),
    ).toContain('can only be optional');
  });

  it('fails below Firefox 140 and when Chromium-only permissions or fields slipped in', () => {
    const old = { gecko: { ...geckoSettings('a@b.c').gecko, strict_min_version: '115.0' } };
    expect(codes(checkFirefoxManifest({ ...ok, browser_specific_settings: old }))).toEqual(['gecko-min-version']);
    expect(codes(checkFirefoxManifest({ ...ok, permissions: ['storage', 'favicon', 'offscreen'] }))).toEqual([
      'firefox-unsupported-permission',
      'firefox-unsupported-permission',
    ]);
    expect(codes(checkFirefoxManifest({ ...ok, minimum_chrome_version: '116' }))).toEqual(['firefox-chrome-field']);
  });
});

describe('permission audit', () => {
  it('passes when the manifest equals the audited list (order does not matter)', () => {
    expect(checkPermissions({ ...chrome, permissions: ['storage', 'alarms'] }, audit, 'chrome-mv3')).toEqual([]);
  });

  it('a new permission can not slip in', () => {
    const f = checkPermissions({ ...chrome, permissions: ['storage', 'alarms', 'tabs'] }, audit, 'chrome-mv3');
    expect(codes(f)).toEqual(['permission-added']);
    expect(f[0]?.message).toContain('tabs');
  });

  it('a new host, optional host or content-script match can not slip in either', () => {
    expect(codes(checkPermissions({ ...chrome, host_permissions: ['https://www.youtube.com/*', 'https://example.com/*'] }, audit, 't'))).toEqual([
      'permission-added',
    ]);
    expect(
      codes(checkPermissions({ ...chrome, optional_host_permissions: [...(chrome.optional_host_permissions as string[]), 'https://x.com/*'] }, audit, 't')),
    ).toEqual(['permission-added']);
    expect(codes(checkPermissions({ ...chrome, content_scripts: [{ matches: ['https://www.youtube.com/*', 'https://a.com/*'] }] }, audit, 't'))).toEqual([
      'permission-added',
    ]);
    expect(codes(checkPermissions({ ...chrome, optional_permissions: ['history'] }, audit, 't'))).toEqual(['permission-added']);
  });

  it('a permission that disappeared is reported too (the audit file must follow)', () => {
    expect(codes(checkPermissions({ ...chrome, permissions: ['storage'] }, audit, 'chrome-mv3'))).toEqual(['permission-removed']);
  });

  it('a target without an audit entry fails', () => {
    expect(codes(checkPermissions(chrome, undefined, 'safari'))).toEqual(['audit-missing']);
  });

  it('auditSurface sorts and defaults', () => {
    expect(auditSurface({ permissions: ['b', 'a'] })).toEqual({
      permissions: ['a', 'b'],
      host_permissions: [],
      optional_permissions: [],
      optional_host_permissions: [],
      content_script_matches: [],
    });
  });
});

describe('checkManifestBasics', () => {
  it('passes a sound manifest (the homepage is only a warning)', () => {
    const f = basics(chrome);
    expect(hasErrors(f)).toBe(false);
    expect(codes(f)).toEqual(['homepage']);
    expect(basics({ ...chrome, homepage_url: 'https://example.com/' })).toEqual([]);
  });

  it('enforces the store limits on name and description', () => {
    expect(codes(basics({ ...chrome, name: 'x'.repeat(46), homepage_url: 'https://e.com' }))).toEqual(['name']);
    expect(codes(basics({ ...chrome, description: 'x'.repeat(DESCRIPTION_MAX + 1), homepage_url: 'https://e.com' }))).toEqual(['description']);
    expect(hasErrors(basics({ ...chrome, description: 'x'.repeat(DESCRIPTION_MAX) }))).toBe(false);
  });

  it('needs every icon size, and the files', () => {
    const { 48: _removed, ...icons } = chrome.icons as Record<string, string>;
    expect(codes(basics({ ...chrome, icons, homepage_url: 'https://e.com' }))).toEqual(['icon-missing']);
    expect(codes(checkManifestBasics({ ...chrome, homepage_url: 'https://e.com' }, { target: 't', fileExists: (p) => p !== 'icon/96.png' }))).toEqual([
      'icon-file',
    ]);
  });

  it('must match package.json’s version', () => {
    expect(codes(checkManifestBasics({ ...chrome, homepage_url: 'https://e.com' }, { target: 't', packageVersion: '9.9.9', fileExists: () => true }))).toEqual([
      'version',
    ]);
  });

  it('rejects unsafe CSP, web_accessible_resources, externally_connectable, settings overrides, update_url', () => {
    const h = { homepage_url: 'https://e.com' };
    expect(codes(basics({ ...chrome, ...h, content_security_policy: { extension_pages: "script-src 'self' 'unsafe-eval'" } }))).toEqual(['csp']);
    expect(codes(basics({ ...chrome, ...h, content_security_policy: "script-src 'self' 'unsafe-inline'" }))).toEqual(['csp']);
    expect(codes(basics({ ...chrome, ...h, content_security_policy: { extension_pages: "script-src 'self' https://cdn.example.com" } }))).toEqual(['csp']);
    expect(basics({ ...chrome, ...h, content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" } })).toEqual([]);
    expect(codes(basics({ ...chrome, ...h, web_accessible_resources: [] }))).toEqual(['war']);
    expect(codes(basics({ ...chrome, ...h, externally_connectable: { matches: ['https://a/*'] } }))).toEqual(['externally-connectable']);
    expect(codes(basics({ ...chrome, ...h, chrome_settings_overrides: { search_provider: {} } }))).toEqual(['settings-overrides']);
    expect(codes(basics({ ...chrome, ...h, update_url: 'https://x/u.xml' }))).toEqual(['update-url']);
  });

  it('rejects all-sites access, in permissions, optional hosts and content scripts', () => {
    const h = { homepage_url: 'https://e.com' };
    expect(codes(basics({ ...chrome, ...h, host_permissions: ['<all_urls>'] }))).toEqual(['broad-host']);
    expect(codes(basics({ ...chrome, ...h, optional_host_permissions: ['*://*/*'] }))).toEqual(['broad-host']);
    expect(codes(basics({ ...chrome, ...h, permissions: ['storage', 'https://*/*'] }))).toEqual(['broad-host']);
    expect(codes(basics({ ...chrome, ...h, content_scripts: [{ matches: ['<all_urls>'] }] }))).toEqual(['broad-host']);
  });
});

describe('checkDevLeaks', () => {
  it('flags every dev marker found in a file’s text or name', () => {
    const files = [
      { path: 'chunks/a.js', text: 'ok' },
      { path: 'chunks/b.js', text: 'import("./memoryApi")' },
      { path: 'assets/app-harness-1.js', text: null },
    ];
    const f = checkDevLeaks(files);
    expect(codes(f)).toEqual(['dev-leak', 'dev-leak']);
    expect(f.map((x) => x.message).join(' ')).toMatch(/memoryApi/);
    expect(f.map((x) => x.message).join(' ')).toMatch(/app-harness/);
  });

  it('covers the whole marker list', () => {
    for (const marker of DEV_LEAK_MARKERS) expect(codes(checkDevLeaks([{ path: 'x.js', text: `...${marker}...` }]))).toEqual(['dev-leak']);
    expect(DEV_LEAK_MARKERS).toEqual(['swDev', 'fxDev', 'fxStep', 'memoryApi', '__fixtures__', 'app-harness', 'chip-harness', 'wall-harness']);
  });

  it('a clean build passes; a source map does not', () => {
    expect(checkDevLeaks([{ path: 'background.js', text: 'x' }])).toEqual([]);
    expect(codes(checkDevLeaks([{ path: 'background.js.map', text: '{}' }]))).toEqual(['source-map']);
  });
});

describe('checkSecrets', () => {
  const jwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.c2lnbmF0dXJlc2lnbmF0dXJl`;

  it('allows the publishable key, the legacy anon key, and the library’s own prefix check', () => {
    expect(checkSecrets([{ path: 'a.js', text: 'sb_publishable_MjvQabcdefghijklmnop' }])).toEqual([]);
    expect(checkSecrets([{ path: 'a.js', text: jwt('anon') }])).toEqual([]);
    expect(checkSecrets([{ path: 'a.js', text: 'e.startsWith(`sb_secret_`)' }])).toEqual([]);
  });

  it('rejects a secret key, a service_role JWT and a private key', () => {
    expect(codes(checkSecrets([{ path: 'a.js', text: 'sb_secret_abcdefghijklmnopqrstuv' }]))).toEqual(['secret-key']);
    expect(codes(checkSecrets([{ path: 'a.js', text: `k="${jwt('service_role')}"` }]))).toEqual(['secret-key']);
    expect(codes(checkSecrets([{ path: 'a.pem', text: '-----BEGIN PRIVATE KEY-----' }]))).toEqual(['secret-key']);
  });
});

describe('checkRemoteCode', () => {
  it('flags remote script tags and imports of URLs, not variable imports or local ones', () => {
    expect(codes(checkRemoteCode([{ path: 'a.html', text: '<script src="https://cdn.example.com/x.js"></script>' }]))).toEqual(['remote-script']);
    expect(codes(checkRemoteCode([{ path: 'a.js', text: 'await import("https://cdn.example.com/x.js")' }]))).toEqual(['remote-import']);
    expect(codes(checkRemoteCode([{ path: 'a.js', text: 'importScripts("http://x/y.js")' }]))).toEqual(['remote-import']);
    expect(checkRemoteCode([{ path: 'a.js', text: 'import(this.workerSrc); import("./local.js")' }])).toEqual([]);
    expect(checkRemoteCode([{ path: 'a.html', text: '<script type="module" src="/chunks/a.js"></script>' }])).toEqual([]);
  });
});

describe('checkSourcesZip (AMO)', () => {
  const good = [
    'package.json',
    'bun.lock',
    'wxt.config.ts',
    '.env.example',
    'BUILD.md',
    'PRIVACY.md',
    'src/app/a.ts',
    'public/icon.svg',
    'scripts/check-release.ts',
  ];

  it('accepts what a reviewer needs', () => {
    expect(checkSourcesZip(good, { requireDocs: ['PRIVACY.md'] })).toEqual([]);
  });

  it('lists what is missing', () => {
    const f = checkSourcesZip(['package.json', 'src/a.ts']);
    expect(f.map((x) => x.message).join('\n')).toMatch(/bun\.lock/);
    expect(f.map((x) => x.message).join('\n')).toMatch(/BUILD\.md/);
    expect(f.map((x) => x.message).join('\n')).toMatch(/public\//);
    expect(codes(checkSourcesZip(good, { requireDocs: ['TERMS.md'] }))).toEqual(['sources-missing']);
  });

  it('rejects secrets, outputs, dev pages and local scratch', () => {
    for (const bad of [
      '.env',
      '.env.local',
      'node_modules/x/index.js',
      '.output/firefox-mv2/manifest.json',
      '.wxt/tsconfig.json',
      '.git/config',
      '.claude/settings.json',
      '.mcp.json',
      'src/dev/app-harness.tsx',
      'keys/pact.pem',
      'keys/signing.key',
      'certs/a.p12',
      '.internal/notes.md',
      'coverage/lcov.info',
      '.DS_Store',
      'src/x/y.map',
      'src/features/__fixtures__/a.txt',
      'web-ext.config.ts',
    ])
      expect(codes(checkSourcesZip([...good, bad])), bad).toEqual(['sources-forbidden']);
  });

  it('.env.example is the one env file that may ship', () => {
    expect(checkSourcesZip(good)).toEqual([]);
  });
});
