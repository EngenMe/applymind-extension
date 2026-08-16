/**
 * What to say when the backend refuses a credential.
 *
 * A revoked token is not a network problem and not a bug, and "Request failed"
 * sends someone looking for one. It has exactly one cause and exactly one fix,
 * and the extension cannot perform the fix itself — there is nowhere in a
 * browser extension to prompt for a password, and by design nothing here ever
 * holds one. So the message has to carry the instruction.
 */

/** 401: the token is revoked, expired, or was never valid. */
export const RECONNECT_MESSAGE =
    "This connection was revoked. Open ApplyMind in the dashboard, create a new extension token under Settings, and paste it into the extension popup.";

/**
 * 403: the credential is perfectly valid and not allowed to write.
 *
 * Kept apart from the 401 because the remedy is different — reconnecting with
 * the same token changes nothing, and telling someone to do so wastes their
 * afternoon. Tokens issued by the dashboard's connect flow are never read-only,
 * so reaching this means a token created some other way.
 */
export const READ_ONLY_MESSAGE =
    "This token is read-only, so applications cannot be saved with it. Create a full-access token in the dashboard and paste it into the popup.";

export function isAuthFailure(status: number): boolean {
  return status === 401 || status === 403;
}

/**
 * The message for a failed request, given its status.
 *
 * `fallback` is whatever the caller would otherwise have shown — usually the
 * backend's own message, which is worth keeping for everything that is not an
 * authentication problem.
 */
export function describeAuthFailure(status: number, fallback: string): string {
  if (status === 401) return RECONNECT_MESSAGE;
  if (status === 403) return READ_ONLY_MESSAGE;
  return fallback;
}
