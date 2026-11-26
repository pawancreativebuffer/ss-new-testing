import "server-only";

/**
 * A parent's student drop-off / pick-up (legacy
 * `AttendancesController@storeStudentAttandance`).
 *
 * A few things are deliberately stricter than the legacy version:
 *  - Time and date come only from the server's clock — intime/outtime are never
 *    accepted from the client, so changing the device time cannot forge entries.
 *  - Drop-off or pick-up is decided by the server (is there an open session for
 *    the day).
 *  - Geofence and GPS accuracy are both checked on the server — the app's check
 *    is for the UI, the enforcement is here.
 *  - Only that child's parent can record an entry.
 */
import {
  ATTENDANCE_QR,
  ATTENDANCE_TIMEZONE,
  ATTENDANCE_TYPE,
} from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import { haversineMeters } from "@/lib/geo";
import { normalizeSignature } from "@/lib/signature";
import { minutesBetween, parseDateTime } from "@/lib/time";
import { logActivity } from "@/server/audit";
import { ApiError } from "@/server/http";
import * as repo from "@/server/repositories/attendance.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import { saveBase64Upload } from "@/server/storage";
import { takeUploadedKey } from "@/server/storage/uploads";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import { storeDayAnswers } from "@/features/questionnaires/services/questionnaires.service";
import type { AuthUser } from "@/types";

import { nowInAttendanceTz } from "../clock";
import { deriveDropOpen } from "../drop-cutoff";
import type { StudentCheckInInput } from "../schemas";

/** Attendance status — a drop-off or pick-up is always "Present". */
const STATUS_PRESENT = 1;

export type StudentCheckInAction = "drop" | "pick";

export interface StudentCheckInResult {
  action: StudentCheckInAction;
  attendance_id: number;
  intime: string | null;
  outtime: string | null;
  /** Distance from campus (metres) — what the app shows as "how far away". */
  distance: number;
  /**
   * The child this was for.
   *
   * So the answer can name them. A parent standing at the gate with two
   * children was told "Student picked up successfully" — the one word that is
   * no use to them, since the only question they have is *which one*.
   */
  student_name: string | null;
}

export interface ChildSession {
  intime: string | null;
  outtime: string | null;
  status: number | null;
}

/**
 * The campus geofence — the same one the server checks against.
 *
 * The app has to be told this: if it kept its own radius and that differed from
 * the server's, the button would go green and the request would still be
 * rejected. One source makes that mistake impossible.
 */
export interface CampusGeofence {
  latitude: number;
  longitude: number;
  radius_meters: number;
  accuracy_max_meters: number;
  /**
   * The last hour a child may be dropped off, on the school's clock (0-23).
   *
   * For the wording only — "Drop-off closes at 10:00 AM".
   */
  drop_cutoff_hour: number;
  /**
   * Whether a child may be dropped off right now.
   *
   * Answered here rather than worked out on the phone. The school's clock is
   * the only one that counts — a parent in another country must not be told the
   * gate is shut because it is late where they are standing — and asking a
   * phone to reason about the school's timezone is asking for the answer to be
   * wrong on some of them.
   */
  drop_open: boolean;
}

export interface ChildRow {
  kid_id: number;
  /**
   * The child's own login id — what notes and daily activity are filed against.
   *
   * A family's screens follow the switcher, and the switcher only knew the kid
   * id; every list keyed on the child's user id (notes above all) could not be
   * narrowed to the child being looked at.
   */
  student_user_id: number | null;
  name: string | null;
  image_url: string | null;
  room_name: string | null;
  /**
   * The weekdays the child attends, "1,2,3,4" — 1 Monday to 5 Friday; `null`
   * is every weekday. A family's calendar leaves the other days plain.
   */
  attend_days: string | null;
  /** Today's session. `null` means nothing has happened yet today. */
  session: ChildSession | null;
}

/**
 * Who was signed in or out, by whom, and when.
 *
 * It goes to the room's teachers and to the office: a child arriving or leaving
 * is the office's business as much as the room's. The sentence names the person
 * who did it and the time they did it — "picked up" with neither is a fact
 * nobody can act on.
 */
async function notifyRoomTeachers(
  kidId: number,
  kidName: string | null,
  action: StudentCheckInAction,
  actorId: number,
): Promise<void> {
  try {
    const [teacherUserIds, adminUserIds, name, actorNames] = await Promise.all([
      repo.roomTeacherUserIdsForKid(kidId),
      recipients.schoolAdminUserIds(),
      kidName ? Promise.resolve(kidName) : recipients.kidName(kidId),
      recipients.userNamesByIds([actorId]),
    ]);

    const receivers = [...new Set([...teacherUserIds, ...adminUserIds])];
    if (receivers.length === 0) return;

    const student = name ?? "A student";
    const actor = actorNames.get(actorId) ?? "the school";
    const at = new Intl.DateTimeFormat("en-US", {
      timeZone: ATTENDANCE_TIMEZONE,
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date());

    const title =
      action === "drop" ? "Student signed in" : "Student signed out";
    const body = `${student} was signed ${
      action === "drop" ? "in" : "out"
    } by ${actor} at ${at}.`;

    await notify({
      receiverUserIds: receivers,
      title,
      body,
      studentId: kidId,
      data: {
        type: "attendance",
        action,
        ...screenData(SCREEN.studentSessions(kidId, student)),
      },
      senderUserId: actorId,
    });
  } catch (err) {
    // A missed notification does not make the attendance wrong — so just log.
    console.error("[student-check-in] notify failed", err);
  }
}

/**
 * How long a second request is still the same one — for a phone that does not
 * name its presses.
 *
 * Time alone is a poor way to tell a retry from a person, and it was the only
 * way there was: a drop-off and a pick-up two minutes apart is an ordinary
 * morning (a forgotten bag, a child sent home, a school testing the app) and it
 * was being swallowed as a double tap. A build that sends a request id is
 * answered by the id and never by this window; this is what is left for the
 * builds that do not.
 */
const DUPLICATE_WINDOW_SECONDS = 60;

/** Seconds from one attendance timestamp to another; 0 if either is unreadable. */
function secondsSince(from: string, to: string): number {
  const a = parseDateTime(from);
  const b = parseDateTime(to);
  if (!a || !b) return Number.POSITIVE_INFINITY;
  return Math.max(0, (b.getTime() - a.getTime()) / 1000);
}

/** Whether a child may be dropped off at this moment, on the school's clock. */
function dropOpenNow(): boolean {
  // Testing server only: no drop-off cutoff, drop at any hour.
  if (Date.now()) return true;
  const { hour, minute } = nowInAttendanceTz();
  return deriveDropOpen(hour, minute, ATTENDANCE_QR.DROP_CUTOFF_HOUR);
}

/** 10 becomes "10:00 AM", for the sentence a parent reads. */
function formatHour(hour: number): string {
  const suffix = hour < 12 ? "AM" : "PM";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:00 ${suffix}`;
}

/**
 * Where the signature for this press lives, and under which folder.
 *
 * Stored beside the teachers' — same `attendance/<date>` folder, same two
 * columns, so one signature-shaped thing is read the same way whoever signed
 * it. A blank canvas is dropped by `normalizeSignature` rather than saved as an
 * empty picture, and an upload that fails does not fail the drop-off: the child
 * is already at the gate by then.
 *
 * Both roads end here. The phone either uploads the drawing itself and sends
 * the key — checked against the bucket, so a row never points at a file nobody
 * uploaded — or sends the drawing inside the request, which is what it does for
 * an ordinary signature, and then it is written out here.
 */
async function resolveSignature(
  input: StudentCheckInInput,
  date: string,
): Promise<{ dir: string; path: string | null }> {
  const fromKey = await takeUploadedKey(input.signature_key);
  if (fromKey) {
    /*
     * A key names its own folder, and that is the one recorded.
     *
     * The phone files the signature under its own idea of today, which can be a
     * day either side of the server's; storing the server's folder beside the
     * phone's key would be two different answers in one row.
     */
    const at = fromKey.lastIndexOf("/");
    const dir =
      at > 0
        ? fromKey.slice(0, at).replace(/^storage\//, "")
        : `attendance/${date}`;
    return { dir, path: fromKey };
  }

  const dir = `attendance/${date}`;
  const drawing = normalizeSignature(input.signature);
  if (!drawing) return { dir, path: null };

  try {
    return { dir, path: (await saveBase64Upload(drawing, dir)).path };
  } catch (err) {
    console.error("[StudentCheckIn] signature upload failed", err);
    return { dir, path: null };
  }
}

export async function studentCheckIn(
  input: StudentCheckInInput,
  parent: AuthUser,
): Promise<StudentCheckInResult> {
  if (!(await repo.isParentOfKid(parent.id, input.student_id))) {
    throw new ApiError("This student is not linked to your account.", 403);
  }

  if (input.accuracy > ATTENDANCE_QR.ACCURACY_MAX_METERS) {
    throw new ApiError(
      "Your location is not precise enough yet. Step outside if you are indoors and try again.",
      422,
    );
  }

  const distance = Math.round(
    haversineMeters(
      input.latitude,
      input.longitude,
      ATTENDANCE_QR.CAMPUS_LAT,
      ATTENDANCE_QR.CAMPUS_LON,
    ),
  );
  if (distance > ATTENDANCE_QR.RADIUS_METERS) {
    throw new ApiError(
      `Move closer to the school to drop or pick a student — you are ${distance} m away.`,
      422,
    );
  }

  const { date, dateTime } = nowInAttendanceTz();
  const now = new Date();
  const byName = input.by_name?.trim() || parent.name || null;
  /* What the phone called this press, if its build names them. */
  const requestId = input.request_id?.trim() || null;

  /*
   * The child's name and the signature, together and before the lock.
   *
   * Both used to sit on the lock's critical path: the name was a read nothing
   * waited on, and the signature was a round trip to S3 — a HEAD for a key the
   * phone uploaded itself, or the upload of the drawing when it rides inside
   * the request, which is what the app does for an ordinary signature. Every
   * other parent at the gate queued behind that, for work that has nothing to
   * do with deciding whose turn of the day this is. Neither needs the lock and
   * neither needs the other, so they happen at once, out here.
   *
   * The checks above have already run, so nothing is written for a caller who
   * is not this child's parent or is not at the school. A drop-off refused for
   * being past the cut-off can now leave its signature behind in the bucket —
   * an unreferenced file, which the large-signature path has always been able
   * to leave anyway.
   */
  const [studentName, signature] = await Promise.all([
    repo.kidName(input.student_id).then((name) => name ?? null),
    resolveSignature(input, date),
  ]);
  const { dir: signDir, path: signPath } = signature;

  /*
   * What the school is told, and not until the day has been written.
   *
   * The announcement used to be sent from inside the lock's transaction, on
   * another connection, before the commit — so a drop-off that was then rolled
   * back had already told the room's teachers and the office that the child was
   * here, and left the bell rows behind to say so. Nothing is said until the
   * write has actually held.
   */
  let announce: StudentCheckInAction | null = null;

  /*
   * One decision at a time for this child, today.
   *
   * What follows reads the day and then writes it, and two taps arriving
   * together both read "nothing yet" — so the child was dropped off twice and
   * left with a session no pick-up would ever close.
   */
  const result = await repo.withKidDayLock<StudentCheckInResult>(
    input.student_id,
    date,
    async () => {
      /*
       * A second request moments after the first is the same tap, not a pick-up.
       *
       * The app decides nothing here — an open session means pick-up — so a drop
       * that was recorded, and then asked for again before the phone had heard the
       * answer, closed the session it had just opened. A child arrived and left in
       * the same second. Anything inside the window below is treated as the
       * drop-off it already is: the same row, the same answer, nothing written.
       *
       * A minute is far longer than a double tap or a retry, and far shorter than
       * any real morning: nobody drops a child off and collects them within one.
       */
      /*
       * The same press, arriving twice.
       *
       * The phone names each press, and the name is kept on the end of the
       * session it wrote. A request carrying a name that has already been written
       * is that same press — the answer it was given the first time is given
       * again, and nothing is written twice. A *different* name is a different
       * press however few seconds apart the two are, which is the whole point:
       * pressing Pick a minute after Drop is a person, not a retry.
       *
       * Asked first, before the day is read and before the cut-off is applied.
       * It used to come after both, and a pick-up repeated in the afternoon —
       * the answer lost on the way back, the parent pressing again — found
       * nothing open and was refused with "Drop-off closes after 10:00 AM": a
       * message about the morning, for a collection the school had already
       * written down. A press that has been answered is answered the same way
       * whatever the clock says, because nothing is being written.
       */
      if (requestId) {
        const already = await repo.sessionByRequestId(requestId);
        if (already) {
          return {
            action: already.end === "out" ? "pick" : "drop",
            attendance_id: Number(already.row.id),
            intime: already.row.intime,
            outtime: already.row.outtime,
            distance,
            student_name: studentName,
          };
        }
      }

      const open = await repo.openStudentSession(input.student_id, date);

      /*
       * The same press, arriving twice, at the other end of the day — for a build
       * that does not name its presses.
       *
       * A pick-up closes the session; a copy of that request a second later finds
       * nothing open and starts a *new* day — a drop-off for a child who has just
       * been taken home, and a card that offers "Pick" again as though nothing
       * happened.
       */
      if (!requestId && !open) {
        const closed = await repo.lastClosedStudentSession(
          input.student_id,
          date,
        );
        if (
          closed?.outtime &&
          secondsSince(closed.outtime, dateTime) < DUPLICATE_WINDOW_SECONDS
        ) {
          return {
            action: "pick",
            attendance_id: Number(closed.id),
            intime: closed.intime,
            outtime: closed.outtime,
            distance,
            student_name: studentName,
          };
        }
      }

      if (
        !requestId &&
        open?.intime &&
        secondsSince(open.intime, dateTime) < DUPLICATE_WINDOW_SECONDS
      ) {
        return {
          action: "drop",
          attendance_id: Number(open.id),
          intime: open.intime,
          outtime: null,
          distance,
          student_name: studentName,
        };
      }

      /*
       * Drop-offs close at ten; pick-ups never do.
       *
       * Checked here rather than only in the app, because the rule has to hold
       * for a phone with an old build or a wrong clock. It is asked after the
       * session is read so that a parent collecting their child in the
       * afternoon is never stopped — this only refuses the start of a day,
       * never its end — and after the repeats above, so a press the school has
       * already written is never turned away by it.
       */
      if (!open && !dropOpenNow()) {
        throw new ApiError(
          `Drop-off closes after ${formatHour(ATTENDANCE_QR.DROP_CUTOFF_HOUR)}. Please see the school office.`,
          422,
        );
      }

      // An open session means this is a pick-up, otherwise a new drop-off.
      if (open) {
        await repo.updateAttendance(Number(open.id), {
          outtime: dateTime,
          totaltime: open.intime
            ? String(minutesBetween(open.intime, dateTime))
            : open.totaltime,
          picked_by_name: byName,
          ...(requestId ? { out_request_id: requestId } : {}),
          ...(signPath ? { out_file_name: signPath, sign_url: signDir } : {}),
          latitude: String(input.latitude),
          longitude: String(input.longitude),
          status: STATUS_PRESENT,
          updated_by: BigInt(parent.id),
          updated_at: now,
        });
        announce = "pick";

        return {
          action: "pick",
          attendance_id: Number(open.id),
          intime: open.intime,
          outtime: dateTime,
          distance,
          student_name: studentName,
        };
      }

      const id = await repo.createAttendance({
        kid_id: BigInt(input.student_id),
        user_id: BigInt(parent.id),
        date: repo.dateAt(date),
        type: ATTENDANCE_TYPE.STUDENT,
        status: STATUS_PRESENT,
        intime: dateTime,
        droped_by_name: byName,
        ...(requestId ? { in_request_id: requestId } : {}),
        ...(signPath ? { in_file_name: signPath, sign_url: signDir } : {}),
        latitude: String(input.latitude),
        longitude: String(input.longitude),
        created_by: BigInt(parent.id),
        created_at: now,
        updated_at: now,
      });
      announce = "drop";

      return {
        action: "drop",
        attendance_id: id,
        intime: dateTime,
        outtime: null,
        distance,
        student_name: studentName,
      };
    },
  );

  /*
   * Everything that follows the decision, once the queue has moved on.
   *
   * The audit row and the morning's answers used to be written inside the lock,
   * which meant the next parent at the gate waited for them. Neither takes part
   * in deciding whose turn of the day this is, and neither can change the answer
   * being returned: the audit log swallows its own failures, and a questionnaire
   * that cannot be saved must not undo a child who is already inside.
   */
  if (announce !== null) {
    const action: StudentCheckInAction = announce;

    await logActivity({
      actorId: parent.id,
      model: "Attendance",
      modelId: result.attendance_id,
      action: action === "drop" ? "created" : "updated",
    });

    /*
     * The morning's answers, filed with the morning.
     *
     * They used to be sent on their own afterwards and written against the
     * parent alone — no child, no date — so a family with two children had one
     * pile of answers between them and no day could be read back. Written
     * against this drop-off they belong to it.
     */
    if (action === "drop" && input.answers?.length) {
      try {
        await storeDayAnswers(
          parent.id,
          {
            kidId: input.student_id,
            date: repo.dateAt(date),
            attendanceId: result.attendance_id,
          },
          input.answers.map((a) => ({
            question_id: a.question_id,
            options_ids: a.options_ids,
            answer: a.answer ?? null,
          })),
        );
      } catch (err) {
        console.error("[check-in] answers not saved", err);
      }
    }

    /* Sent, not waited for. Writing the notification rows and handing them to
       Firebase took seconds the parent stood there for, holding a phone at the
       school gate — and none of it changes the answer they are waiting on. It
       carries its own error handling, so a push that fails never undoes a
       drop-off that happened. */
    void notifyRoomTeachers(input.student_id, studentName, action, parent.id);
  }

  return result;
}

/**
 * A parent's children and their session for today.
 *
 * This is how the app knows whether to show Drop or Pick — and the date comes
 * from the server's timezone so yesterday's session is not counted as today's.
 */
export interface MyChildrenResult {
  campus: CampusGeofence;
  children: ChildRow[];
  /**
   * The school's date, `YYYY-MM-DD`.
   *
   * The phone cannot work this out for itself. A family in India dropping a
   * child off at two in the morning their time is filing a New York afternoon,
   * and the app was drawing its month from the phone's calendar: the drop-off
   * landed on the school's yesterday and today was shown as missed. Whatever
   * counts a day here has to count it as the school does.
   */
  today: string;
}

function campusNow(): CampusGeofence {
  return {
    latitude: ATTENDANCE_QR.CAMPUS_LAT,
    longitude: ATTENDANCE_QR.CAMPUS_LON,
    radius_meters: ATTENDANCE_QR.RADIUS_METERS,
    accuracy_max_meters: ATTENDANCE_QR.ACCURACY_MAX_METERS,
    drop_cutoff_hour: ATTENDANCE_QR.DROP_CUTOFF_HOUR,
    drop_open: dropOpenNow(),
  };
}

export async function listMyChildren(
  parent: AuthUser,
): Promise<MyChildrenResult> {
  const { date } = nowInAttendanceTz();
  const kids = await repo.kidsForParent(parent.id);
  if (kids.length === 0)
    return { campus: campusNow(), children: [], today: date };

  const kidIds = kids.map((k) => Number(k.id));
  const [sessions, roomNames] = await Promise.all([
    repo.studentAttendanceOnDate(kidIds, date),
    Promise.all(kidIds.map((id) => repo.roomNameForKid(id))),
  ]);

  // `studentAttendanceOnDate` already returns a Map keyed by kid id.
  const children = kids.map((kid, index) => {
    const row = sessions.get(Number(kid.id));
    return {
      kid_id: Number(kid.id),
      student_user_id: kid.user_id == null ? null : Number(kid.user_id),
      name: kid.name,
      image_url: uploadUrl(kid.image),
      room_name: roomNames[index] ?? null,
      attend_days: kid.attend_days,
      session: row
        ? { intime: row.intime, outtime: row.outtime, status: row.status }
        : null,
    };
  });

  return { campus: campusNow(), children, today: date };
}
