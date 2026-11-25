import { ROUTES } from "@/config/routes";

/**
 * Where a notification opens in the portal.
 *
 * The same answer the app reads, turned into an address on this site. Both are
 * written from the one `route` the server stored with the notification, so the
 * two ends never drift: a notification about a note opens the note in the app
 * and the notes list here, rather than sitting there doing nothing at all,
 * which is what a row in this list used to do when it was clicked.
 */
export function notificationHref(
  data: Record<string, unknown> | null | undefined,
): string | null {
  if (!data) return null;

  const route = typeof data.route === "string" ? data.route : null;
  const params =
    data.params && typeof data.params === "object"
      ? (data.params as Record<string, unknown>)
      : {};

  const kidId = Number(params.kid_id ?? data.student_id ?? 0);
  /* The record the notification is actually about, when it names one. */
  const noteId = Number(params.note_id ?? 0);
  const incidentId = Number(params.incident_id ?? 0);
  const postId = Number(params.post_id ?? 0);

  switch (route) {
    case "student-detail":
      return kidId > 0
        ? ROUTES.schoolAdmin.studentDetail(kidId)
        : ROUTES.schoolAdmin.students;
    case "medication-log":
      return kidId > 0
        ? ROUTES.schoolAdmin.studentMedicationLog(kidId)
        : ROUTES.schoolAdmin.students;
    /* A drop-off or a pick-up: the day's attendance is where it is read. */
    case "student-sessions":
      return ROUTES.schoolAdmin.attendance;
    case "notes":
      return noteId > 0
        ? ROUTES.schoolAdmin.noteDetail(noteId)
        : ROUTES.schoolAdmin.notes;
    case "documents":
      return ROUTES.schoolAdmin.documents;
    /*
     * The post itself, not the wall it is on.
     *
     * "A new photo of your child" put the reader at the top of a wall of
     * photographs and left them to find it. The wall opens on that post when
     * it is named — and on the waiting pile when the post is one the office
     * still has to decide on.
     */
    case "media":
      if (postId > 0) return `${ROUTES.schoolAdmin.media}?post=${postId}`;
      return kidId > 0
        ? ROUTES.schoolAdmin.mediaGallery(kidId)
        : ROUTES.schoolAdmin.media;
    case "media-approvals":
      return postId > 0
        ? `${ROUTES.schoolAdmin.mediaWaiting}?post=${postId}`
        : ROUTES.schoolAdmin.mediaWaiting;
    case "media-rejected":
      return ROUTES.schoolAdmin.mediaRejected;
    case "seizures":
      return ROUTES.schoolAdmin.seizures;
    case "incidents":
      return incidentId > 0
        ? ROUTES.schoolAdmin.incidentDetail(incidentId)
        : ROUTES.schoolAdmin.incidents;
    case "assessment":
      return ROUTES.schoolAdmin.goalWeek;
    case "conversation":
    case "messages":
      return ROUTES.schoolAdmin.messages;
    default:
      break;
  }

  /*
   * Written before `route` existed, and still worth opening.
   *
   * The old app's deep link is a path of key/value pairs —
   * `/route/students/redirectRoute/KidSessionScreen/id/42` — and the first
   * segment is enough to know what it was about.
   */
  const url = typeof data.url === "string" ? data.url : null;
  if (!url) return null;

  const segments = url.split("/").filter(Boolean);
  const first = segments[1];
  const at = segments.indexOf("redirectRoute");
  const pairs: Record<string, string> = {};
  for (let index = at + 2; at >= 0 && index < segments.length; index += 2) {
    const key = segments[index];
    const value = segments[index + 1];
    if (key && value) pairs[key] = decodeURIComponent(value);
  }
  const legacyKid = Number(pairs.id ?? 0);

  switch (first) {
    case "notes":
      return ROUTES.schoolAdmin.notes;
    case "media":
      return ROUTES.schoolAdmin.media;
    case "documents":
      return ROUTES.schoolAdmin.documents;
    case "messages":
      return ROUTES.schoolAdmin.messages;
    case "seizures":
      return ROUTES.schoolAdmin.seizures;
    case "activities":
      return ROUTES.schoolAdmin.incidents;
    case "PendingApprovals":
      return ROUTES.schoolAdmin.mediaWaiting;
    case "students":
      return legacyKid > 0
        ? ROUTES.schoolAdmin.studentDetail(legacyKid)
        : ROUTES.schoolAdmin.students;
    default:
      return null;
  }
}
