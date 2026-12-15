/**
 * Helpers shared by the three bundled legal pages (privacy policy, terms of service, community guidelines).
 * Each page's text is ONE Markdown file at the repo root; Vite inlines it (`?raw`) so the page works offline.
 */

export type Heading = { id: string; text: string };

/** The Markdown with the owner's HTML comment (a checklist for the person publishing) removed — it isn't part of the document. */
export const stripOwnerComment = (source: string): string => source.replace(/<!--[\s\S]*?-->\s*/g, '').trim();

export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** The `##` section headings, for the table of contents. */
export function headingsOf(markdown: string): Heading[] {
  return [...markdown.matchAll(/^## (.+)$/gm)].map((m) => {
    const text = (m[1] ?? '').trim();
    return { id: slug(text), text };
  });
}

/** The title (`# …`), or `fallback`. */
export function titleOf(markdown: string, fallback: string): string {
  return /^# (.+)$/m.exec(markdown)?.[1]?.trim() ?? fallback;
}
