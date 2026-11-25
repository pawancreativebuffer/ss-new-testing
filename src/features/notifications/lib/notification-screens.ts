/**
 * Where a notification opens.
 *
 * Every push carries two forms of the same answer. `url` is the string the app
 * already in the stores understands — a path it takes apart itself, such as
 * `/route/students/redirectRoute/KidSessionScreen/id/42` — and `route` plus
 * `params` is the plain version the new app reads. One place decides both, so a
 * screen that moves is renamed here and nowhere else.
 *
 * Keeping the legacy string is not politeness: both apps are live against this
 * server while the new one is being written, and a notification that opens
 * nothing is worse than no notification at all.
 */

export interface NotificationScreen {
  /** Legacy deep link — what the app in the stores reads. */
  url: string;
  /** What the new app reads. */
  route: string;
  params?: Record<string, string | number>;
}

const legacy = (parts: (string | number)[]): string =>
  `/route/${parts.map((part) => encodeURIComponent(String(part))).join("/")}`;

export const SCREEN = {
  /** A child's record. */
  studentDetail: (kidId: number, name?: string | null): NotificationScreen => ({
    url: legacy([
      "students",
      "redirectRoute",
      "StudentDetailScreen",
      "id",
      kidId,
      ...(name ? ["student_name", name] : []),
    ]),
    route: "student-detail",
    params: { kid_id: kidId },
  }),

  /** The child's drop-off / pick-up sessions. */
  studentSessions: (
    kidId: number,
    name?: string | null,
  ): NotificationScreen => ({
    url: legacy([
      "students",
      "redirectRoute",
      "KidSessionScreen",
      "id",
      kidId,
      ...(name ? ["student_name", name] : []),
    ]),
    route: "student-sessions",
    params: { kid_id: kidId },
  }),

  /** Where a family reads what the school assessed. */
  assessment: (kidId?: number | null): NotificationScreen => ({
    url: legacy(["tabs"]),
    route: "assessment",
    ...(kidId ? { params: { kid_id: kidId } } : {}),
  }),

  /**
   * A note — the one it is about, when it is about one.
   *
   * The id was never carried, so every note notification opened the list and
   * left the reader to find the note that had just been written. Both ends can
   * open it directly when they know which one it is.
   */
  /**
   * A note, and whose note it is.
   *
   * `kid_id` travels with it because the stored notification row keeps only
   * `data` — the push carries `student_id` at its root, a row read later does
   * not. Without it a parent of two children tapping a stored "new note
   * regarding Aditi" opened Notes still filtered to their other child, and the
   * note was not in that list to open.
   */
  notes: (
    noteId?: number | null,
    kidId?: number | null,
  ): NotificationScreen => ({
    url: noteId
      ? legacy(["notes", "redirectRoute", "NoteDetailScreen", "id", noteId])
      : legacy(["notes"]),
    route: "notes",
    ...(noteId || kidId
      ? {
          params: {
            ...(noteId ? { note_id: noteId } : {}),
            ...(kidId ? { kid_id: kidId } : {}),
          },
        }
      : {}),
  }),

  messages: (): NotificationScreen => ({
    url: legacy(["messages"]),
    route: "messages",
  }),

  /**
   * One conversation, not the list.
   *
   * A message is answered where it was written — opening the list and making
   * somebody find the thread again is how a reply gets forgotten. The id is the
   * chat's own address (`private:<uuid>`, `staff:<userId>`, `school:<kidId>`…),
   * worked out for the person being notified: in a one-to-one chat each side
   * addresses it by the other's id.
   */
  conversation: (
    chatId: string,
    title: string,
    isGroup: boolean,
  ): NotificationScreen => ({
    url: legacy(["messages"]),
    route: "conversation",
    params: { chat_id: chatId, title, is_group: isGroup ? 1 : 0 },
  }),

  /** Where a teacher marks a medication as given. */
  medicationLog: (kidId: number): NotificationScreen => ({
    url: legacy([
      "students",
      "redirectRoute",
      "MedicationLogScreen",
      "id",
      kidId,
    ]),
    route: "medication-log",
    params: { kid_id: kidId },
  }),

  /** The office's queue of posts waiting on a decision. */
  mediaApprovals: (postId?: number): NotificationScreen => ({
    url: legacy([
      "PendingApprovals",
      "redirectRoute",
      "PendingApprovalsScreen",
      ...(postId ? ["id", postId] : []),
    ]),
    route: "media-approvals",
    ...(postId ? { params: { post_id: postId } } : {}),
  }),

  /** One post, or the wall. */
  media: (postId?: number): NotificationScreen => ({
    url: postId
      ? legacy(["media", "redirectRoute", "PostScreenDetail", "id", postId])
      : legacy(["media"]),
    route: "media",
    ...(postId ? { params: { post_id: postId } } : {}),
  }),

  /** What a teacher sent that was turned down. */
  mediaRejected: (): NotificationScreen => ({
    url: legacy(["tabs"]),
    route: "media-rejected",
  }),

  documents: (id?: number, isForm?: boolean): NotificationScreen => ({
    url: id
      ? legacy([
          "documents",
          "redirectRoute",
          "FormDetailScreen",
          "id",
          id,
          "form",
          isForm ? "true" : "false",
        ])
      : legacy(["documents"]),
    route: "documents",
    ...(id ? { params: { document_id: id } } : {}),
  }),

  seizures: (kidId?: number | null): NotificationScreen => ({
    url: legacy(["seizures"]),
    route: "seizures",
    ...(kidId ? { params: { kid_id: kidId } } : {}),
  }),

  incidents: (id?: number): NotificationScreen => ({
    url: legacy(["incidents"]),
    route: "incidents",
    ...(id ? { params: { incident_id: id } } : {}),
  }),
} as const;

/** The screen as `notify()` wants it: flat, and safe to JSON. */
export function screenData(
  screen: NotificationScreen,
): Record<string, unknown> {
  return {
    url: screen.url,
    route: screen.route,
    ...(screen.params ? { params: screen.params } : {}),
  };
}
