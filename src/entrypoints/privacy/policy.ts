/**
 * The privacy policy text. `PRIVACY.md` at the repo root is the ONE source: the store listing links to it, and this page
 * renders the very same file (Vite inlines it at build time, so the page works offline). Edit the Markdown, nothing else.
 * The terms (`../terms/document.ts`) and the community guidelines (`../guidelines/document.ts`) work the same way.
 */
import { type Heading, headingsOf, slug, stripOwnerComment, titleOf as titleOfDoc } from '@/components/legal/legalDoc';
import source from '../../../PRIVACY.md?raw';

export { type Heading, headingsOf, slug };

/** The Markdown with the owner's HTML comment (a checklist for the person publishing) removed — it isn't part of the policy. */
export const policyMarkdown: string = stripOwnerComment(source);

/** The title (`# …`). */
export const titleOf = (markdown: string): string => titleOfDoc(markdown, 'Privacy policy');
