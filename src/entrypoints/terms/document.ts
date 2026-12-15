/**
 * Terms of service text. `TERMS.md` at the repo root is the ONE source: the store listing links to it, and this page renders the very
 * same file (Vite inlines it at build time, so the page works offline). Edit the Markdown, nothing else.
 */
import { stripOwnerComment, titleOf as titleOfDoc } from '@/components/legal/legalDoc';
import source from '../../../TERMS.md?raw';

/** The Markdown with the owner's HTML comment (a checklist for the person publishing) removed — it isn't part of the document. */
export const termsMarkdown: string = stripOwnerComment(source);

/** The title (`# …`). */
export const titleOf = (markdown: string): string => titleOfDoc(markdown, 'Terms of service');
