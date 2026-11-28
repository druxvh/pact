/**
 * Safety: reporting what shouldn't be here, and deleting your own account.
 *
 * What is reported and why, in the words the database knows (`report_content`), and what comes back for moderators
 * (`admin_reports`). Everything that comes back from the server is another person's text: it is cleaned and only ever rendered as text.
 */

/** What can be reported — the database's `p_kind`. */
export const REPORT_KINDS = ['message', 'note', 'comment', 'activity_message', 'profile', 'community'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** Why — the database's `p_reason`, in the order the dialog lists them. */
export const REPORT_REASONS = [
  { id: 'spam', label: 'Spam' },
  { id: 'harassment', label: 'Harassment or bullying' },
  { id: 'hate', label: 'Hate' },
  { id: 'sexual', label: 'Sexual content' },
  { id: 'violence', label: 'Violence or threats' },
  { id: 'illegal', label: 'Something illegal' },
  { id: 'self_harm', label: 'Self-harm' },
  { id: 'other', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['id'];

export const isReportReason = (v: unknown): v is ReportReason => REPORT_REASONS.some((r) => r.id === v);
export const isReportKind = (v: unknown): v is ReportKind => (REPORT_KINDS as readonly unknown[]).includes(v);

/** What a reason is called to a person. Unknown reasons (a newer server) read as "Something else". */
export const reasonLabel = (reason: string): string => REPORT_REASONS.find((r) => r.id === reason)?.label ?? 'Something else';

/** What each kind is called in a sentence ("Report this message"). */
export const KIND_WORD: Record<ReportKind, string> = {
  message: 'message',
  note: 'note',
  comment: 'comment',
  activity_message: 'message',
  profile: 'profile',
  community: 'community',
};

/** The longest the optional details may be (the database agrees). */
export const DETAILS_MAX = 500;
/** Most reports one person can send in a day (the database enforces it; the dialog explains it). */
export const REPORTS_PER_DAY = 20;

/** What to report: what it is, which one, and — only to make the dialog friendlier — who or what it says. */
export type ReportTarget = {
  kind: ReportKind;
  /** The id of the message / note / comment / activity message / person / community. */
  target: string;
  /** Whose it is. Reporting yourself is not possible, so the entry points and `openReport` both check it. */
  ownerId?: string | null;
  /** Shown in the dialog: "Report Maya's note". */
  name?: string;
  /** A short quote of the thing, so the person can see what they are reporting. */
  snippet?: string;
};

export type ReportInput = { kind: ReportKind; target: string; reason: ReportReason; details: string };

/** `open` waits for a moderator; the other two are decided. `resolved` is "anything decided" when asking. */
export type ReportStatus = 'open' | 'dismissed' | 'actioned';
export type ReportFilter = 'open' | 'resolved';
export type ReportAction = 'dismiss' | 'actioned';

/** A report as a moderator sees it. */
export type AdminReport = {
  id: string;
  kind: ReportKind | 'other';
  /** The id of what was reported. */
  target: string;
  reason: ReportReason;
  details: string;
  /** What the thing said when it was reported (kept so removing it doesn't erase the evidence). Cleaned text, possibly empty. */
  snapshot: string;
  reporterId: string;
  targetOwnerId: string | null;
  status: ReportStatus;
  createdAt: string;
};

export type StorageFile = { bucket: string; path: string };

export type SafetyErrorCode =
  | 'unavailable'
  | 'not_signed_in'
  | 'not_allowed'
  | 'not_admin'
  | 'rate_limited'
  | 'duplicate'
  | 'invalid'
  | 'not_found'
  | 'already_resolved'
  | 'network'
  | 'offline'
  | 'confirm_mismatch'
  | 'must_transfer';

/** A community the person administers that still has other members: it needs a new admin before the account can go. */
export type TransferCommunity = { id: string; name: string };

export class SafetyError extends Error {
  constructor(
    public code: SafetyErrorCode,
    message?: string,
    /** For `must_transfer`: the communities to hand over first. */
    public communities: TransferCommunity[] = [],
  ) {
    super(message ?? code);
  }
}

/** What went wrong with a report, in a sentence a person can act on. Anything unexpected reads as the generic one. */
export function explainReportError(err: unknown): string {
  switch ((err as { code?: string } | null)?.code) {
    case 'offline':
      return 'Reporting needs a connection. Connect to the internet and try again.';
    case 'network':
      return 'Couldn’t reach the server. Check your connection and try again.';
    case 'rate_limited':
      return `You’ve sent a lot of reports today (${REPORTS_PER_DAY} is the limit). Try again tomorrow.`;
    case 'duplicate':
      return 'You’ve already reported this. A moderator will look at it.';
    case 'not_allowed':
      return 'This can’t be reported any more. It may have been removed, or you may not be able to see it.';
    case 'not_signed_in':
      return 'Sign in to send a report.';
    case 'unavailable':
      return 'Reporting isn’t available on this server yet.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** What went wrong deleting the account. */
export function explainDeleteError(err: unknown): string {
  switch ((err as { code?: string } | null)?.code) {
    case 'offline':
      return 'Deleting your account needs a connection. Connect to the internet and try again.';
    case 'network':
      return 'Couldn’t reach the server. Nothing was deleted from your account. Check your connection and try again.';
    case 'confirm_mismatch':
      return 'That doesn’t match your username. Check it and try again.';
    case 'not_signed_in':
      return 'Your session has ended. Sign in again, then delete your account.';
    case 'unavailable':
      return 'Deleting accounts isn’t available on this server yet.';
    case 'rate_limited':
      return 'Too many tries. Wait a little while and try again.';
    default:
      return 'Something went wrong, and your account was not deleted. Try again.';
  }
}
