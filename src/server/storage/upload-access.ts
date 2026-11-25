import "server-only";

import { getBearerUser, getCurrentUser } from "@/server/auth/session";
/**
 * The gate on reading a stored file.
 *
 * `/api/uploads/<key>` turns a key into bytes and did not ask who was calling
 * — so a signed consent form or a parent's signature was a public link, and the
 * older keys are short enough to guess. (A second door, `/api/storage/
 * presigned-url`, did the same for any key in the bucket and had no caller
 * anywhere; it was deleted rather than guarded.) The rule applied here is the narrowest one no working screen
 * depends on being absent: a file in a private folder needs a reader, and an
 * incident's signature needs a reader who may read that incident.
 *
 * `private-uploads.ts` says which folders those are, and why the rest have to
 * stay open.
 */
import {
  canReadIncident,
  getIncident,
} from "@/features/incidents/services/incidents.service";
import type { AuthUser } from "@/types";

import {
  incidentIdFromUploadPath,
  isPrivateUploadPath,
} from "./private-uploads";

/**
 * How long a signed link to a private file is good for.
 *
 * One number for both the signature and how long the redirect to it may be
 * kept, because a cache that outlives the link hands out dead links and a
 * cache far shorter than the link throws away good ones.
 *
 * It lives here rather than in the route because a link that has left this
 * server cannot be taken back. The route that is gone took its lifetime from
 * whoever called it — up to a day, for any key in the bucket — which is the
 * other reason it is gone.
 */
export const LINK_LIFETIME_SECONDS = 3600;

/** Why a reader was turned away, for the caller to shape into its own answer. */
export interface UploadRefusal {
  status: 401 | 403 | 404;
  message: string;
}

/**
 * The reader behind a request — the app's Bearer token or the browser's cookie.
 *
 * Both have to be accepted. The portal fetches a file as an ordinary
 * same-origin request, which carries the session cookie; the app has no cookie
 * jar and sends the same claims as a token. This is the pattern the sibling
 * `/api/storage/upload` and `/api/storage/upload-url` routes already use.
 */
export async function uploadReader(request: Request): Promise<AuthUser | null> {
  return (await getBearerUser(request)) ?? (await getCurrentUser());
}

/**
 * `null` when this reader may have the file, a refusal when they may not.
 *
 * The reader is only looked up for a path that needs one. Every avatar in the
 * portal and the app comes through the same route, and verifying a token on the
 * way to each of fifty faces on a wall buys nothing — the open folders are open
 * to everybody, signed in or not.
 *
 * Both the path as asked for and the key it resolved to are tested, because
 * either spelling can be the one that names a private folder: the resolver
 * rewrites `attendance/x.png` into `storage/attendance/x.png`, and the disk
 * fallback reads the path as it arrived.
 */
export async function refusePrivateUpload(
  request: Request,
  requestPath: string,
  resolvedKey: string | null,
): Promise<UploadRefusal | null> {
  if (!isPrivateUploadPath(requestPath) && !isPrivateUploadPath(resolvedKey)) {
    return null;
  }
  return refusePrivateUploadTo(
    await uploadReader(request),
    requestPath,
    resolvedKey,
  );
}

/**
 * The same question, asked where the reader is already known.
 *
 * A server action has no `Request` to read a token from — it has the session it
 * was called with. `fileDownloadUrlAction` signs a key the page hands it, which
 * made it another way to the same files, so it asks this.
 */
export async function refusePrivateUploadTo(
  user: AuthUser | null,
  requestPath: string,
  resolvedKey: string | null,
): Promise<UploadRefusal | null> {
  if (!isPrivateUploadPath(requestPath) && !isPrivateUploadPath(resolvedKey)) {
    return null;
  }

  if (!user) {
    return { status: 401, message: "Please sign in to open this file." };
  }

  /*
   * And, where the key says which report it belongs to, whether this reader may
   * read that report — the same question the incident endpoints ask, so a
   * family cannot reach another family's signature by its link alone.
   *
   * A day's attendance signature has no such check: it is filed under
   * `<date>/<name and id run together>`, which names no child we can look up.
   * Signed in is as far as this goes for those, and the rest needs the stored
   * folder to carry the child.
   */
  const incidentId = incidentIdFromUploadPath(resolvedKey ?? requestPath);
  if (incidentId === null) return null;

  const incident = await getIncident(incidentId);
  /* The report is gone, so there is nothing for the signature to be part of and
     nobody to check the reader against. */
  if (!incident) {
    return { status: 404, message: "That file is no longer available." };
  }

  if (!(await canReadIncident(incident, user))) {
    return {
      status: 403,
      message:
        "This report is open to the family it concerns and their school only.",
    };
  }

  return null;
}
