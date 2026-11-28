import { LegalPage } from '@/components/legal/LegalPage';
import { termsMarkdown } from './document';

/** Terms of service as an offline extension page. The text is TERMS.md — see document.ts. */
export function TermsPage() {
  return <LegalPage markdown={termsMarkdown} />;
}
