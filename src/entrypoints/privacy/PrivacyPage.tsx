import { LegalPage } from '@/components/legal/LegalPage';
import { policyMarkdown } from './policy';

/** The privacy policy as an offline extension page. The text is PRIVACY.md — see policy.ts. */
export function PrivacyPage() {
  return <LegalPage markdown={policyMarkdown} />;
}
