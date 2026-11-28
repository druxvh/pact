import type { ReactNode } from 'react';
import { PRIVACY_PAGE, PrivacyLink } from '@/entrypoints/privacy/PrivacyLink';
import { cn } from '@/lib/cn';

/** Where the bundled pages live (extension pages, so they work offline), next to `privacy.html`. */
export const TERMS_PAGE = '/terms.html';
export const GUIDELINES_PAGE = '/guidelines.html';

/** The addresses, as functions so a caller never builds one by hand. */
export const termsUrl = (): string => TERMS_PAGE;
export const guidelinesUrl = (): string => GUIDELINES_PAGE;
export const privacyUrl = (): string => PRIVACY_PAGE;

const LINK = 'rounded-sm underline underline-offset-4 hover:text-foreground';

/** A link to the terms of use. Opens in a new tab. */
export function TermsLink({ className, children = 'Terms' }: { className?: string; children?: ReactNode }) {
  return (
    <a href={termsUrl()} target="_blank" rel="noopener noreferrer" className={cn(LINK, className)}>
      {children}
    </a>
  );
}

/** A link to the community guidelines. Opens in a new tab. */
export function GuidelinesLink({ className, children = 'Community guidelines' }: { className?: string; children?: ReactNode }) {
  return (
    <a href={guidelinesUrl()} target="_blank" rel="noopener noreferrer" className={cn(LINK, className)}>
      {children}
    </a>
  );
}

/**
 * The one calm line shown where an account is made (the sign-in card, the welcome form): continuing is agreeing, and it says so. It is a
 * notice, not a checkbox — nothing waits on a tick.
 */
export function AgreeNotice({ className }: { className?: string }) {
  return (
    <p data-agree-notice className={cn('text-xs leading-relaxed text-subtle-foreground', className)}>
      By continuing you agree to the <TermsLink>Terms</TermsLink> and the <PrivacyLink>Privacy policy</PrivacyLink> and confirm you are 13 or older.
    </p>
  );
}
