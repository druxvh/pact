/**
 * What a failed profile read or write means for the person: nothing to be alarmed about unless the server really did refuse.
 *
 * The profile (name, @username, bio, picture path) is kept on this device by the user store, so a new tab opened without a connection
 * already shows it. A failed read must therefore be quiet — wait for the connection and try again — and only a first sign-in on a
 * device with no copy of the profile and a server that answered badly is worth a message.
 */

/** What a fetch that never got an answer says, in every browser ("Failed to fetch", "Load failed", "NetworkError when attempting…"). */
export const NETWORKISH = /failed to fetch|networkerror|network request failed|network|load failed|fetch failed/i;

export type PullFailure =
  /** No connection (or the request never got an answer): nothing to say; try again when it is back. */
  | 'wait-online'
  /** The server answered, badly (a captive portal's page, a 5xx), and this device has the profile: keep it, try again a little later. */
  | 'retry-later'
  /** The server answered badly and there is no copy of the profile on this device: tell the person. */
  | 'toast';

export function classifyPullFailure(input: { offline: boolean; message: string; hasCachedProfile: boolean }): PullFailure {
  if (input.offline || NETWORKISH.test(input.message)) return 'wait-online';
  return input.hasCachedProfile ? 'retry-later' : 'toast';
}

/** Is there a usable copy of the profile on this device? (The welcome form was completed — the username was chosen — and stored.) */
export function hasCachedProfile(user: { username?: string }, onboarded: boolean): boolean {
  return onboarded && !!user.username && user.username !== 'you';
}

/** A failed write: the same words decide whether it is "no connection" (queue it, say nothing) or something to report. */
export const isNetworkFailureMessage = (message: string | undefined): boolean => NETWORKISH.test(message ?? '');
