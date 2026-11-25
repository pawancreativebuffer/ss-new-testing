/**
 * Who a document is being sent to, and whether this person may send it.
 *
 * Two rules, and both of them are the school's rather than a form's:
 *
 *   - It goes to staff or to named children, and to nobody else. "All parents"
 *     used to be a choice, which made every form a broadcast to the whole
 *     school; a form about a child reaches that child's family because the
 *     child is named on it, which is the same delivery with somebody
 *     accountable for who receives it.
 *   - A teacher may send to their own students and no further. Not to staff,
 *     and not to a child in another room — they can already see neither.
 *
 * An empty picker means "everyone", and what "everyone" is depends on who is
 * asking. For the office it is the school, which the document says by naming an
 * audience and no children at all. For a teacher it can only ever be the
 * children in their own rooms — their picker is filled from that roster — so
 * this answers with those children by name instead of refusing a teacher the
 * screen's own offer. Naming them is also what gets their families notified;
 * a document addressed to nobody notifies nobody.
 *
 * The decision is kept away from the repositories so a test can ask it who an
 * empty picker resolves to for each role.
 */
import { OFFICE_ROLES, ROLE } from "@/config/constants";

/** Roles a document may be addressed to. Parents are reached through a child. */
export const AUDIENCE_ROLES: readonly number[] = [ROLE.TEACHER, ROLE.KID];

export interface DocumentAudienceRequest {
  /** The sender. An account with no role at all is nobody who may send. */
  role: number | null | undefined;
  /** The audience the document carries — `send_to` for a form, `assign_to` otherwise. */
  audience: number | null | undefined;
  /** The children named on the screen. */
  kidIds: number[];
  /**
   * The children the sender's own rooms hold.
   *
   * Only a teacher is scoped, so it is `undefined` for everybody else — the
   * office is never asked for a roster it does not need.
   */
  ownKidIds?: number[];
}

export type DocumentAudience =
  /** Refuse, and say this. */
  | { kind: "refuse"; message: string }
  /**
   * Send it, and write these children down as the recipients. Empty is the
   * school itself: an audience with no child named on it, which every family
   * reads.
   */
  | { kind: "send"; kidIds: number[] };

/** Whether this sender's own roster has to be read before deciding. */
export function needsOwnKidIds(role: number | null | undefined): boolean {
  return role === ROLE.TEACHER;
}

export function documentAudience(
  request: DocumentAudienceRequest,
): DocumentAudience {
  const { role, audience, kidIds, ownKidIds } = request;

  if (audience == null || !AUDIENCE_ROLES.includes(Number(audience))) {
    return {
      kind: "refuse",
      message: "Choose whether this is for staff or for students.",
    };
  }

  if (role != null && (OFFICE_ROLES as readonly number[]).includes(role)) {
    return { kind: "send", kidIds };
  }
  if (role !== ROLE.TEACHER) {
    return {
      kind: "refuse",
      message: "Documents can be sent by teachers and by the office.",
    };
  }

  const notYours = "This can only be sent to your own students.";
  if (Number(audience) !== ROLE.KID) {
    return { kind: "refuse", message: notYours };
  }

  const mine = ownKidIds ?? [];
  if (kidIds.length === 0) {
    /*
     * A teacher with no rooms, or rooms with nobody in them, is sending to
     * nobody at all — which is not a send. Writing the document would leave it
     * in a list no family can reach and notify no one, so it is refused with
     * the reason rather than stored where nobody will ever see it.
     */
    if (mine.length === 0) {
      return {
        kind: "refuse",
        message: "There are no students in your rooms to send this to.",
      };
    }
    return { kind: "send", kidIds: mine };
  }

  const owned = new Set(mine);
  return kidIds.every((id) => owned.has(id))
    ? { kind: "send", kidIds }
    : { kind: "refuse", message: notYours };
}
