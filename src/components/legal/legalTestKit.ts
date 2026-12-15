/** Helpers for the tests of the three legal pages (privacy, terms, guidelines). Not imported by the app. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LegalPage } from './LegalPage';

export const repoRoot = resolve(__dirname, '../../..');
export const readRepoFile = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

const squash = (text: string): string => text.replace(/\s+/g, '');

/** What a reader sees: tags removed, entities decoded, whitespace gone (so line breaks inside the markup never matter). */
export function renderedText(html: string): string {
  return squash(
    html
      .replace(/<[^>]*>/g, '')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&'),
  );
}

export const renderLegal = (markdown: string): string => renderToStaticMarkup(createElement(LegalPage, { markdown }));

/** One markdown line as the reader sees it (bold, italics, code and link syntax removed; list and table markers dropped). */
const plainLine = (line: string): string =>
  line
    .replace(/^\s*(?:[-*]|\d+\.)\s+/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|\*|`/g, '');

/** Every piece of readable text in a markdown document: paragraphs, list items, headings and table cells. */
export function readableChunks(markdown: string): string[] {
  const chunks: string[] = [];
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (!line || /^\|?\s*:?-{3,}/.test(line)) continue;
    if (line.startsWith('|')) {
      for (const cell of line.split('|')) if (cell.trim()) chunks.push(squash(plainLine(cell.trim())));
    } else {
      chunks.push(squash(plainLine(line)));
    }
  }
  return chunks.filter(Boolean);
}

/** The chunks of `markdown` that are missing from the page the renderer builds from it (should be none). */
export function chunksMissingFromPage(markdown: string): string[] {
  const text = renderedText(renderLegal(markdown));
  return readableChunks(markdown).filter((chunk) => !text.includes(chunk));
}

/** Release readiness is switched on by the owner right before a store submission:  PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints */
export const RELEASE_CHECK = Boolean(process.env.PACT_RELEASE_CHECK);

export const todoLines = (markdown: string): string[] =>
  markdown
    .split('\n')
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => /TODO\(owner\)|\.example\b/.test(line))
    .map(({ line, n }) => `line ${n}: ${line.trim().slice(0, 100)}`);

/**
 * The permissions the Chromium manifest asks for at install, read from the file that defines them (scripts/release/manifest.ts when it
 * exists, else the older inline list in wxt.config.ts) — so the policy, the store listing and the manifest cannot drift apart unseen.
 */
export function manifestPermissions(): string[] {
  const release = readRepoFile('scripts/release/manifest.ts');
  const fromRelease = /CHROMIUM_PERMISSIONS\s*=\s*\[([^\]]*)\]/.exec(release)?.[1];
  const list = fromRelease ?? /permissions:\s*\[([^\]]*)\]/.exec(readRepoFile('wxt.config.ts'))?.[1] ?? '';
  return [...list.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1] as string);
}

/** Hosts with a REQUIRED host permission (the host part only). */
export function manifestRequiredHosts(): string[] {
  const text = `${readRepoFile('scripts/release/manifest.ts')}\n${readRepoFile('wxt.config.ts')}`;
  const hosts = new Set<string>();
  for (const m of text.matchAll(/(?:YOUTUBE_MATCH\s*=\s*|host_permissions:\s*\[)\s*'https:\/\/([a-z.]+)\/\*'/g)) hosts.add(m[1] as string);
  return [...hosts];
}
