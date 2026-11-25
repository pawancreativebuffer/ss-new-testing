/**
 * The decisions a push makes about its own recipients, kept out of the sending.
 *
 * Two of them cost a school every one of its devices. They are plain rules over
 * plain values — no Firebase, no database — so they live here, where a test can
 * hold them to it. `fcm.ts` does the talking to Google.
 */

/**
 * The most devices FCM will take in one `sendEachForMulticast`.
 *
 * Over this the admin SDK throws *before* anything leaves, so a school that
 * grew past it did not get a partial send — it got silence, and the only trace
 * was a console line in a job that still reported success.
 */
export const MULTICAST_LIMIT = 500;

/**
 * Failures that mean this one device is gone for good.
 *
 * The list is short on purpose. `messaging/invalid-argument` used to be on it
 * and does not belong: firebase-admin reports every *message*-level 400 that
 * way — a payload over FCM's 4KB cap, a webpush link that is not an absolute
 * URL — and it reports it against every token in the batch. One malformed
 * notification therefore deleted every recipient's token, and the school stayed
 * silent until each device happened to register itself again.
 */
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

/** Whether this failure says the device is gone, rather than the message wrong. */
export function isDeadTokenCode(code: string | undefined | null): boolean {
  return code != null && DEAD_TOKEN_CODES.has(code);
}

/**
 * Whether this failure is about the message rather than the device.
 *
 * Nothing is pruned on these; they are the ones worth shouting about, because
 * they fail for everybody at once and the cause is ours to fix.
 */
export function isPayloadErrorCode(code: string | undefined | null): boolean {
  return (
    code === "messaging/invalid-argument" ||
    code === "messaging/invalid-payload" ||
    code === "messaging/payload-size-limit-exceeded"
  );
}

/** Splits `items` into runs of at most `size`, in order. */
export function chunk<T>(items: T[], size: number = MULTICAST_LIMIT): T[][] {
  const limit = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += limit) {
    out.push(items.slice(i, i + limit));
  }
  return out;
}

/**
 * The link a browser notification may be opened with — or nothing.
 *
 * FCM requires an absolute http(s) URL here and rejects the whole message
 * otherwise. Our notifications carry a legacy in-app path (`/route/messages`)
 * for the app to take apart, which is exactly what FCM will not accept, so the
 * path travels in `data` and the webpush link is only set when it is a real URL.
 */
export function webpushLink(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}
