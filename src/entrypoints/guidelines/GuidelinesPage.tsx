import { LegalPage } from '@/components/legal/LegalPage';
import { guidelinesMarkdown } from './document';

/** Community guidelines as an offline extension page. The text is COMMUNITY_GUIDELINES.md — see document.ts. */
export function GuidelinesPage() {
  return <LegalPage markdown={guidelinesMarkdown} />;
}
