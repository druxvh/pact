// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUSIC_MATCH_PATTERNS } from '../../src/features/nowplaying/sources';
import { auditSurface, type Manifest, type PermissionAudit } from './checks';
import { CHROMIUM_PERMISSIONS, FIREFOX_PERMISSIONS, YOUTUBE_MATCH } from './manifest';

const ROOT = resolve(import.meta.dirname, '../..');
const audit = JSON.parse(readFileSync(resolve(ROOT, 'scripts/permissions.audit.json'), 'utf8')) as PermissionAudit;
const sorted = (v: readonly string[]) => [...v].sort();

describe('scripts/permissions.audit.json agrees with the source of truth', () => {
  it('Chromium targets: the audited permissions, YouTube host, optional music hosts', () => {
    for (const target of ['chrome-mv3', 'edge-mv3']) {
      const a = audit[target];
      expect(sorted(a?.permissions ?? []), target).toEqual(sorted(CHROMIUM_PERMISSIONS));
      expect(a?.host_permissions, target).toEqual([YOUTUBE_MATCH]);
      expect(sorted(a?.optional_host_permissions ?? []), target).toEqual(sorted(MUSIC_MATCH_PATTERNS));
      expect(a?.content_script_matches, target).toEqual([YOUTUBE_MATCH]);
      expect(a?.optional_permissions, target).toEqual([]);
    }
  });

  it('Firefox MV2: hosts live in `permissions`; music hosts in `optional_permissions`', () => {
    const a = audit['firefox-mv2'];
    expect(sorted(a?.permissions ?? [])).toEqual(sorted([...FIREFOX_PERMISSIONS, YOUTUBE_MATCH]));
    expect(sorted(a?.optional_permissions ?? [])).toEqual(sorted(MUSIC_MATCH_PATTERNS));
    expect(a?.host_permissions).toEqual([]);
    expect(a?.optional_host_permissions).toEqual([]);
  });

  it('only YouTube is ever required; nothing is broader than a single host', () => {
    for (const [name, a] of Object.entries(audit)) {
      if (name.startsWith('_')) continue;
      for (const h of [...a.host_permissions, ...a.optional_host_permissions, ...a.content_script_matches]) expect(h).toMatch(/^https:\/\/[a-z0-9.-]+\/\*$/);
    }
  });
});

// The BUILT manifests (when a build exists) must equal the audit: a new permission can never ship unnoticed.
describe.each(['chrome-mv3', 'edge-mv3', 'firefox-mv2'])('built manifest %s', (target) => {
  const path = resolve(ROOT, '.output', target, 'manifest.json');
  it.skipIf(!existsSync(path))('equals scripts/permissions.audit.json', () => {
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as Manifest;
    expect(auditSurface(manifest)).toEqual({ ...audit[target], content_script_matches: sorted(audit[target]?.content_script_matches ?? []) } as never);
  });
});
