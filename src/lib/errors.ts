/**
 * Plain-language error mapping.
 *
 * API and storage errors surface as raw, developer-oriented messages. These
 * helpers translate the known ones into copy a user can act on, and pass
 * anything unknown through with a sane fallback.
 */

const OWNER_NOT_FOUND = "Owner not found";
const UPLOAD_FAILED = ["object missing or size mismatch", "verification failed"];
const MISSING_FROM_STORAGE = "missing from storage";
const PERMISSION_DENIED = "permission denied";
const NETWORK_PATTERN = /fetch failed|failed to fetch/i;

/**
 * Extract the message from an unknown error value, if it has one.
 * Accepts Error instances and plain strings; returns null otherwise.
 */
function messageOf(err: unknown): string | null {
  if (typeof err === "string") return err;
  if (err instanceof Error && typeof err.message === "string") return err.message;
  return null;
}

/**
 * Map a known API/storage/network error to plain-language copy.
 *
 * Order matters: API message matches (a–d) are checked first, then the
 * network TypeError case (e), then the fallback (f).
 */
export function friendlyError(err: unknown, fallback?: string): string {
  const message = messageOf(err);

  if (message) {
    if (message.includes(OWNER_NOT_FOUND)) {
      return "This item no longer exists. Refresh and try again.";
    }
    if (UPLOAD_FAILED.some((needle) => message.includes(needle))) {
      return "The upload did not go through. Please try again.";
    }
    if (message.includes(MISSING_FROM_STORAGE)) {
      return "Some media is missing from storage. Re-generate the missing images and try again.";
    }
    if (message.includes(PERMISSION_DENIED)) {
      return "The server rejected this action. Check your setup and try again.";
    }
  }

  if (err instanceof TypeError && message && NETWORK_PATTERN.test(message)) {
    return "Could not reach the server. Check your connection and try again.";
  }

  if (fallback !== undefined) return fallback;
  if (message !== null) return message;
  return "Something went wrong.";
}

/**
 * Return `err.details` when it is a string, otherwise null.
 */
export function getErrorDetails(err: unknown): string | null {
  if (typeof err === "object" && err !== null && "details" in err) {
    const details = (err as { details?: unknown }).details;
    return typeof details === "string" ? details : null;
  }
  return null;
}

/**
 * Convenience wrapper: friendly message plus any string `details`.
 */
export function friendlyErrorWithDetails(
  err: unknown,
  fallback?: string,
): { message: string; details: string | null } {
  return {
    message: friendlyError(err, fallback),
    details: getErrorDetails(err),
  };
}
