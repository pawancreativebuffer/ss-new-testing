import "server-only";

import { randomUUID } from "node:crypto";

import { ROLE } from "@/config/constants";
import { normalizePhone, uploadUrl } from "@/lib/format";
import { dateOnly, iso } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange, type FieldChange } from "@/server/audit/diff";
import { hashPassword } from "@/server/auth/password";
import { sendPushToUsers } from "@/server/firebase/fcm";
import { ApiError } from "@/server/http";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as notifyRepo from "@/server/repositories/notifications.repository";
import * as repo from "@/server/repositories/students.repository";
import * as usersRepo from "@/server/repositories/users.repository";
import { deleteUpload, saveUpload, type Uploadable } from "@/server/storage";
/**
 * Students (Kids) business logic — orchestrates the repository, storage, and audit log,
 * and maps Prisma rows to JSON-safe DTOs. Reproduces the legacy `KidsController` /
 * `StudentControlller` behavior (CLAUDE.md §4, §8).
 *
 * Creates/updates the `kids` row, the student's own `users` account, its guardians
 * (`kid_second_parents`) and their parent logins, the full-time room assignment
 * (`room_kids`), `kid_medications` / `kid_physicians`, and computes `form_status`
 * exactly as the legacy app. Joining a room also notifies that room's teachers.
 *
 * One deliberate departure from the legacy controller: the student's own account is
 * created with **no email and no phone**. The legacy code copies the primary parent's
 * contact details onto it, which puts a Kid account and a Parent account on the same
 * phone number — and since signing in is by phone, that is how Kid accounts came to be
 * treated as parents in the live data.
 *
 * Still deferred: the parent onboarding email (legacy `ParentRegistration`).
 */
import { cleanField, dateField, onlyGiven } from "@/server/write-data";
import { nowInAttendanceTz } from "@/features/attendance/clock";
import {
  accountOnSideFor,
  accountsOnSideFor,
} from "@/features/auth/services/linked-accounts.service";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import {
  decodeCursor,
  encodeCursor,
} from "@/features/students/lib/list-cursor";
import type { Prisma } from "@/generated/prisma/client";

import type {
  GuardianInput,
  MedicationInput,
  PhysicianInput,
  StudentFormInput,
  StudentListQuery,
} from "../schemas";
import type { StudentDetail, StudentGuardian, StudentListItem } from "../types";

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

const clean = cleanField;
const toDate = dateField;

/** The nine fields the legacy rule looks at. */
interface FormStatusFields {
  grade?: string | null;
  education_mode?: string | null;
  allergies?: string | null;
  food_cond?: string | null;
  medication?: string | null;
  ditary_rest?: string | null;
  disability?: string | null;
  behaviour?: string | null;
  accomodation?: string | null;
}

/**
 * form_status === "1" when every onboarding field is filled (legacy rule).
 *
 * The verdict is on the record, not on the payload — so an update reads the
 * fields the save did not carry off the row it is updating. Judging a partial
 * save on its own marked a fully-completed child as incomplete.
 */
function computeFormStatus(input: FormStatusFields): string {
  const filled = (v: string | null | undefined) => !!clean(v);
  const complete =
    filled(input.grade) &&
    filled(input.education_mode) &&
    filled(input.allergies) &&
    filled(input.food_cond) &&
    filled(input.medication) &&
    filled(input.ditary_rest) &&
    filled(input.disability) &&
    filled(input.behaviour) &&
    filled(input.accomodation);
  return complete ? "1" : "0";
}

/**
 * Scalar `kids` columns derived from the form (shared by create + update).
 *
 * The child's own `guardian_*` block is a copy of the primary parent, so it is
 * written only when the save carried parents. A save that says nothing about
 * the family used to blank the name and phone number on the record — the one
 * contact the list column shows.
 */
function kidWriteData(input: StudentFormInput) {
  const guardians = input.guardians;
  const primary =
    guardians?.find((g) => g.is_primary) ?? guardians?.[0] ?? null;

  return {
    name: input.name.trim(),
    admission_number: clean(input.admission_number),
    dob: toDate(input.dob),
    gender: clean(input.gender),
    place_of_birth: clean(input.place_of_birth),
    address: clean(input.address),
    street: clean(input.street),
    city: clean(input.city),
    country: clean(input.country),
    state: clean(input.state),
    postcode: clean(input.postcode),
    disease: clean(input.disease),
    joining_date: toDate(input.joining_date),
    attend_days: input.attend_days,
    grade: clean(input.grade),
    education_mode: clean(input.education_mode),
    assigned_teacher: input.assigned_teacher,
    ...(guardians
      ? {
          guardian_name: primary ? clean(primary.name) : null,
          guardian_relationship: primary ? clean(primary.relationship) : null,
          guardian_phone_number: primary
            ? normalizePhone(primary.phone_number)
            : null,
          guardian_address: primary ? clean(primary.address) : null,
          guardian_email: primary ? clean(primary.email) : null,
        }
      : {}),
    em_parent_name: clean(input.em_parent_name),
    em_relationship: clean(input.em_relationship),
    em_phone_number:
      input.em_phone_number === undefined
        ? undefined
        : input.em_phone_number
          ? normalizePhone(input.em_phone_number)
          : null,
    em_email: clean(input.em_email),
    authorized_pickup: clean(input.authorized_pickup),
    allergies: clean(input.allergies),
    food_cond: clean(input.food_cond),
    food_cond_desc: clean(input.food_cond_desc),
    medication: clean(input.medication),
    ditary_rest: clean(input.ditary_rest),
    kid_dis: clean(input.kid_dis),
    kid_dis_desc: clean(input.kid_dis_desc),
    disability: clean(input.disability),
    disability_desc: clean(input.disability_desc),
    behaviour: clean(input.behaviour),
    behaviour_desc: clean(input.behaviour_desc),
    accomodation: clean(input.accomodation),
    accomodation_desc: clean(input.accomodation_desc),
    summary: clean(input.summary),
  };
}

function guardianRows(
  kidId: number,
  guardians: GuardianInput[],
  /** `users.id` of each guardian's login account, by array position. */
  userIds: (number | null)[],
): Prisma.kid_second_parentsCreateManyInput[] {
  return guardians.map((g, index) => ({
    kid_id: BigInt(kidId),
    // The link a parent is found by: `kidsForParent` and the chat's
    // `parentsForKid` both match on `user_id`, so a row without one is a
    // guardian the parent themselves can never see.
    user_id: userIds[index] === null ? null : BigInt(userIds[index] as number),
    name: clean(g.name),
    relationship: clean(g.relationship),
    phone_number: normalizePhone(g.phone_number),
    address: clean(g.address),
    email: clean(g.email),
    is_primary: g.is_primary,
    parent_priority: g.parent_priority ?? null,
    status: 1,
  }));
}

/**
 * A short login name, the way the legacy controller builds one: the first three
 * letters of the person's name plus a few random characters.
 *
 * It only has to be unique enough to fill a NOT NULL column — nobody signs in
 * with it. Parents and staff sign in by phone, and a kid account is never used
 * to sign in at all.
 */
function usernameFor(name: string): string {
  const stem = name.trim().slice(0, 3).toLowerCase() || "usr";
  return `${stem}${randomUUID().replace(/-/g, "").slice(0, 6)}`;
}

/**
 * The student's own `users` row.
 *
 * `kids.user_id` is what notes, media posts, chat and the daily-activity feed
 * all key on. The column is nullable, so a student created without one raises
 * no error and simply never appears in any of them.
 *
 * **The account gets no email and no phone.** The legacy controller copies the
 * primary parent's email and phone onto it, which puts two accounts on one
 * number — and since signing in is by phone, that is exactly how Kid accounts
 * ended up being treated as parents in the live data. Nobody signs in as a kid,
 * so the contact fields have no reason to be filled.
 */
async function createKidAccount(
  name: string,
  image: string | null,
  actorId: number | null,
): Promise<number> {
  const now = new Date();
  return usersRepo.createUser({
    name: name.trim(),
    email: null,
    phone: null,
    username: usernameFor(name),
    // A real hash of a value nobody holds — the column is NOT NULL and this
    // account has no password login.
    password: await hashPassword(randomUUID()),
    role: ROLE.KID,
    type: "user",
    linked_teacher: actorId ?? null,
    image,
    created_at: now,
    updated_at: now,
  });
}

/**
 * The `users` row a parent signs in with, reused when they already have one.
 *
 * Matched by **phone number** first and only then by email — the same rule, from
 * the same place, as the account switch (`features/auth/lib/account-match.ts`).
 * It used to be email and role 7 alone, and the two keys disagreeing is what
 * split one person in half: a guardian typed in with a different address for a
 * second child got a second account, login opens the older of the two, and the
 * family signed in to find one of their children missing. The number is the key
 * that decides because the number is what the school signs in with.
 *
 * Only the **parent** side is ever reused. A guardian who already works here
 * keeps a second row of their own, deliberately: what a family can read — their
 * chat list, their child's record, their child's wall — is scoped by *role*
 * (`kidScopeFor`, `canReadKid`, `readableKidIds`), so a child hung off a staff
 * account would be invisible to the very parent it was linked to. Two rows on
 * one number is what the switcher is for, and because the number now always
 * matches, the switch is always offered.
 *
 * It follows that two guardians of one child who share a number — a couple on
 * one landline — now share the one parent account instead of getting a row
 * each. That is not a loss: signing in is by phone, so of two accounts on one
 * number only the older could ever be opened and the other was dead weight
 * holding a child nobody could reach. Each parent's own name, number and
 * address still sit on their own `kid_second_parents` row, which is what the
 * office reads and calls.
 */
async function ensureParentAccount(
  guardian: GuardianInput,
  actorId: number | null,
): Promise<number | null> {
  const email = clean(guardian.email);
  const name = clean(guardian.name);
  const phone = normalizePhone(guardian.phone_number);
  /* Neither a number nor an address: nothing to sign in with and nothing to
     recognise them by on the next child's form. No account. */
  if (!name || (!phone && !email)) return null;

  const existing = await accountOnSideFor("parent", { phone, email });
  if (existing) {
    /* An account found without a number of its own gets the one just given,
       because signing in is by phone and an account with none can never be
       opened. One that already has a number keeps it: a second child's
       enrolment is not where somebody's sign-in gets changed. */
    await usersRepo.fillInMissingPhone(existing.id, phone);
    return existing.id;
  }

  const now = new Date();
  return usersRepo.createUser({
    name,
    email: email || null,
    phone: phone || null,
    username: usernameFor(name),
    // The parent signs in by phone and OTP, never with a password — but the
    // column is NOT NULL, so it holds a hash of something nobody knows.
    password: await hashPassword(randomUUID()),
    role: ROLE.PARENT,
    type: "user",
    linked_teacher: actorId ?? null,
    created_at: now,
    updated_at: now,
  });
}

/**
 * A parent's corrected number, carried to the account they sign in with.
 *
 * An edit matches each parent to their login by email and used to leave that
 * login's number alone, so correcting a typo on the record changed only the
 * record: the parent then signed in with the right number and was told there
 * was no account, because the account still held the wrong one.
 *
 * Only a real correction moves it — the office changed this parent's number in
 * this save, and the login still holds the old one. A login whose number
 * differs from the record was set some other way and is left alone, and so is
 * one whose new number another parent account already signs in with, since
 * login would then open whichever of the two is older.
 */
async function carryPhoneChangesToLogins(
  kidId: number,
  guardians: GuardianInput[],
  userIds: (number | null)[],
  actorId: number | null,
): Promise<void> {
  const before = await repo.guardiansByKid(kidId);
  for (const [index, guardian] of guardians.entries()) {
    const userId = userIds[index];
    const phone = normalizePhone(guardian.phone_number);
    if (userId == null || !phone) continue;

    const previous = before.find((row) => Number(row.user_id) === userId);
    const oldPhone = normalizePhone(previous?.phone_number);
    if (!oldPhone || oldPhone === phone) continue;

    const account = (await usersRepo.userContactMap([userId])).get(userId);
    if (!account || normalizePhone(account.phone) !== oldPhone) continue;

    const taken = await accountsOnSideFor("parent", { phone });
    if (taken.some((other) => other.id !== userId)) continue;

    await usersRepo.updateUser(userId, { phone, updated_at: new Date() });
    await logActivity({
      actorId,
      model: "User",
      modelId: userId,
      action: "updated",
      changes: { fields: auditDiff({ phone: oldPhone }, { phone }) },
    });
  }
}

/**
 * Which teacher the student belongs to when nobody picked one.
 *
 * The legacy controller falls back to the teacher doing the adding. Without it a
 * teacher who enrols a child ends up with a student assigned to nobody — one
 * they cannot then see in their own lists.
 */
async function resolveAssignedTeacher(
  chosen: number | null | undefined,
  actor: { id: number; role: number | null } | null,
): Promise<number | null> {
  if (chosen) return chosen;
  if (!actor || actor.role !== ROLE.TEACHER) return null;
  return repo.teacherIdForUser(actor.id);
}

/**
 * Medication rows for `kid_medications` (skips blank rows — name required).
 *
 * The id travels with the row when the form is sending one back. That is what
 * lets the write match rows up instead of replacing them — see
 * `reconcileMedications`, and why the day's log stays with its medicine.
 */
function medicationRows(
  kidId: number,
  meds: MedicationInput[],
  actorId: number | null,
): (Prisma.kid_medicationsCreateManyInput & { id?: number })[] {
  return meds
    .filter((m) => clean(m.name))
    .map((m) => ({
      ...(m.id ? { id: m.id } : {}),
      kid_id: kidId,
      name: clean(m.name),
      dosage: clean(m.dosage),
      type: clean(m.type),
      route: clean(m.route),
      time: clean(m.time),
      administer: clean(m.administer),
      // Carried through the replace, or every save would unassign it.
      medication_given_by: m.medication_given_by ?? null,
      status: 1,
      added_by: actorId ?? null,
    }));
}

/** Physician rows for `kid_physicians` (skips blank rows — name required). */
function physicianRows(
  kidId: number,
  physicians: PhysicianInput[],
  actorId: number | null,
): (Prisma.kid_physiciansCreateManyInput & { id?: number })[] {
  return physicians
    .filter((p) => clean(p.name))
    .map((p) => ({
      ...(p.id ? { id: p.id } : {}),
      kid_id: kidId,
      name: clean(p.name),
      email: clean(p.email),
      phone: clean(p.phone),
      type: clean(p.type),
      status: 1,
      added_by: actorId ?? null,
    }));
}

type KidRow = NonNullable<Awaited<ReturnType<typeof repo.findKid>>>;
type GuardianRow = Awaited<ReturnType<typeof repo.guardiansByKid>>[number];

function mapGuardian(row: GuardianRow): StudentGuardian {
  return {
    id: row.id,
    name: row.name,
    relationship: row.relationship,
    phone_number: row.phone_number,
    email: row.email,
    address: row.address,
    is_primary: row.is_primary,
    parent_priority: row.parent_priority,
  };
}

function mapListItem(
  kid: KidRow,
  rooms: { full: { name: string } | null; part: { name: string } | null },
  addedByLabel: string | null,
  attendance: { intime: string | null; outtime: string | null } | null,
): StudentListItem {
  return {
    id: Number(kid.id),
    name: kid.name,
    admission_number: kid.admission_number,
    gender: kid.gender,
    status: kid.status ?? 0,
    disease: kid.disease,
    joining_date: dateOnly(kid.joining_date),
    guardian_name: kid.guardian_name,
    guardian_phone_number: kid.guardian_phone_number,
    image: kid.image,
    form_status: kid.form_status,
    room_name: rooms.full?.name ?? null,
    part_time_room_name: rooms.part?.name ?? null,
    added_by_label: addedByLabel,
    attendance_intime: attendance?.intime ?? null,
    attendance_outtime: attendance?.outtime ?? null,
    created_at: iso(kid.created_at),
  };
}

/* -------------------------------------------------------------------------- */
/* Reads                                                                       */
/* -------------------------------------------------------------------------- */

export async function listStudents(
  query: StudentListQuery,
  restrictKidIds?: number[],
): Promise<PageResult<StudentListItem> & { next_cursor: string | null }> {
  const page = { page: query.page, pageSize: query.pageSize };
  /* Today's date drives the attendance filter + the Check In/Out column
     (legacy `today()`) — on the school's clock, because that is the day the
     attendance rows themselves are filed under. */
  const today = nowInAttendanceTz().date;
  const { rows, total } = await repo.listKids(
    {
      search: query.search,
      disease: query.disease,
      gender: query.gender,
      status: query.status,
      attendanceStatus: query.attendance_status,
      attendanceDate: query.attendance_status ? today : undefined,
      restrictKidIds,
    },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
    decodeCursor(query.cursor),
  );

  const kidIds = rows.map((r) => Number(r.id));
  const [roomMap, adderMap, attendanceMap] = await Promise.all([
    repo.roomMapForKids(kidIds),
    repo.adderLabels(rows.map((r) => r.added_by ?? 0).filter(Boolean)),
    query.attendance_status
      ? repo.attendanceTimesForKids(kidIds, today)
      : Promise.resolve(new Map<number, repo.KidAttendanceTimes>()),
  ]);
  const items = rows.map((r) =>
    mapListItem(
      r,
      roomMap.get(Number(r.id)) ?? { full: null, part: null },
      r.added_by ? (adderMap.get(r.added_by) ?? null) : null,
      attendanceMap.get(Number(r.id)) ?? null,
    ),
  );

  /* Where the page after this one starts: its last row, compared the way the
     list is sorted (`COALESCE(name, '')`, then the id). A page that is not full
     is the last one, and says so with `null`. Only the name order resumes from
     a cursor, so the others carry none. */
  const last = rows.at(-1);
  const next_cursor =
    query.sortBy === "name" && last && rows.length === page.pageSize
      ? encodeCursor({ name: last.name ?? "", id: Number(last.id) })
      : null;
  return { ...pageResult(items, total, page), next_cursor };
}

export async function getStudent(id: number): Promise<StudentDetail | null> {
  const kid = await repo.findKid(id);
  if (!kid) return null;

  const [guardians, medicationsAllRaw, physicians, roomMap] = await Promise.all(
    [
      repo.guardiansByKid(id),
      repo.medicationsByKidAll(id),
      repo.physiciansByKid(id),
      repo.roomMapForKids([id]),
    ],
  );
  // Both kinds at once: a child can be in a full-time room and a part-time one.
  const rooms = roomMap.get(id) ?? null;

  let teacherName: string | null = null;
  if (kid.assigned_teacher) {
    const names = await repo.teacherNames([kid.assigned_teacher]);
    teacherName = names.get(kid.assigned_teacher) ?? null;
  }

  const addedByName = kid.added_by ? await repo.adderName(kid.added_by) : null;

  // Resolve "Medicine Given By" teacher names for medications that have one assigned
  // (legacy `Teacher::where('id', $medication->medication_given_by)->value('name')`).
  const givenByNames = await repo.teacherNames(
    medicationsAllRaw
      .map((m) => (m.medication_given_by ? Number(m.medication_given_by) : 0))
      .filter(Boolean),
  );

  const mapMedication = (m: (typeof medicationsAllRaw)[number]) => {
    const givenBy = m.medication_given_by
      ? Number(m.medication_given_by)
      : null;
    return {
      id: Number(m.id),
      name: m.name,
      dosage: m.dosage,
      type: m.type,
      route: m.route,
      time: m.time,
      administer: m.administer,
      medication_given_by: givenBy,
      medication_given_by_name: givenBy
        ? (givenByNames.get(givenBy) ?? null)
        : null,
    };
  };

  return {
    id: Number(kid.id),
    name: kid.name,
    admission_number: kid.admission_number,
    dob: dateOnly(kid.dob),
    gender: kid.gender,
    place_of_birth: kid.place_of_birth,
    address: kid.address,
    street: kid.street,
    city: kid.city,
    country: kid.country,
    state: kid.state,
    postcode: kid.postcode,
    status: kid.status ?? 0,
    disease: kid.disease,
    joining_date: dateOnly(kid.joining_date),
    attend_days: kid.attend_days,
    grade: kid.grade,
    education_mode: kid.education_mode,
    guardian_name: kid.guardian_name,
    guardian_relationship: kid.guardian_relationship,
    guardian_phone_number: kid.guardian_phone_number,
    guardian_address: kid.guardian_address,
    guardian_email: kid.guardian_email,
    em_parent_name: kid.em_parent_name,
    em_relationship: kid.em_relationship,
    em_phone_number: kid.em_phone_number,
    em_email: kid.em_email,
    authorized_pickup: kid.authorized_pickup,
    allergies: kid.allergies,
    food_cond: kid.food_cond,
    food_cond_desc: kid.food_cond_desc,
    medication: kid.medication,
    ditary_rest: kid.ditary_rest,
    kid_dis: kid.kid_dis,
    kid_dis_desc: kid.kid_dis_desc,
    disability: kid.disability,
    disability_desc: kid.disability_desc,
    behaviour: kid.behaviour,
    behaviour_desc: kid.behaviour_desc,
    accomodation: kid.accomodation,
    accomodation_desc: kid.accomodation_desc,
    summary: kid.summary,
    form_status: kid.form_status,
    image: kid.image,
    image_url: uploadUrl(kid.image),
    assigned_teacher: kid.assigned_teacher,
    teacher_name: teacherName,
    added_by_name: addedByName,
    room_id: rooms?.full?.id ?? null,
    room_name: rooms?.full?.name ?? null,
    part_time_room_id: rooms?.part?.id ?? null,
    part_time_room_name: rooms?.part?.name ?? null,
    guardians: guardians.map(mapGuardian),
    /*
     * What the child is given now, and what they have ever been given.
     *
     * A form sends `medications` back, so it holds only the live rows —
     * handing back one that was taken off the record would put it back on.
     */
    medications: medicationsAllRaw
      .filter((m) => m.deleted_at == null)
      .map(mapMedication),
    medicationsAll: medicationsAllRaw.map(mapMedication),
    physicians: physicians.map((p) => ({
      id: Number(p.id),
      name: p.name,
      email: p.email,
      phone: p.phone,
      type: p.type,
    })),
    created_at: iso(kid.created_at),
    updated_at: iso(kid.updated_at),
  };
}

export async function studentFormOptions() {
  const [rooms, teachers] = await Promise.all([
    repo.roomOptions(),
    repo.teacherOptions(),
  ]);
  return { rooms, teachers };
}

/* -------------------------------------------------------------------------- */
/* Writes                                                                      */
/* -------------------------------------------------------------------------- */

/** Whether another kid already uses this Matrix Score (legacy `admission_number` unique rule). */
export function admissionNumberInUse(
  admissionNumber: string,
  exceptKidId?: number,
): Promise<boolean> {
  return repo.admissionNumberExists(admissionNumber, exceptKidId);
}

export async function createStudent(
  input: StudentFormInput,
  actor: number | { id: number; role: number | null } | null,
  image?: Uploadable | null,
): Promise<number> {
  const actorId = typeof actor === "number" ? actor : (actor?.id ?? null);
  const actorRole = typeof actor === "number" ? null : (actor?.role ?? null);

  const data: Prisma.kidsUncheckedCreateInput = {
    ...kidWriteData(input),
    form_status: computeFormStatus(input),
    // The form's own value, not a hardcoded 1 — the legacy controller honours
    // it, and a student enrolled as inactive was being saved as active.
    status: input.status ?? 1,
    assigned_teacher: await resolveAssignedTeacher(
      input.assigned_teacher,
      actorId === null ? null : { id: actorId, role: actorRole },
    ),
    added_by: actorId ?? null,
  };
  if (image) {
    const stored = await saveUpload(image, "students");
    data.image = stored.path;
  }

  const kidId = await repo.createKid(data);

  /*
   * Everything after the child's own row, with a way back.
   *
   * Enrolment is eight writes in a row and not one transaction, because the
   * repositories behind them share one client and threading a transaction
   * through all of them is a larger change than this is. What that cost was a
   * half-enrolled child: a guardian the database refused — a name longer than
   * its column, say — threw after `kids` and the child's login had been
   * committed, leaving a student with no guardians, no rooms and no line in
   * the audit, and an operator who tried again and made a second one.
   *
   * So the steps that follow are undone if one of them fails: the child's row
   * is soft-deleted, the way everything is deleted here, and the error is
   * handed on so the form can say what went wrong. It is not atomic — an
   * account created on the way may outlive it, and that is written down rather
   * than pretended away — but it leaves nothing on the roster that should not
   * be there.
   */
  try {
    return await finishEnrolment(kidId, data, input, actorId);
  } catch (error) {
    await repo.softDeleteKid(kidId, actorId).catch(() => {
      /* The undo failing is worse news than the original, but it is the
         original the caller is waiting to hear about. */
    });
    throw error;
  }
}

/**
 * The rest of an enrolment, once the child's row exists.
 *
 * Split out so `createStudent` has one place to undo from; the order is
 * unchanged.
 */
async function finishEnrolment(
  kidId: number,
  data: Prisma.kidsUncheckedCreateInput,
  input: StudentFormInput,
  actorId: number | null,
): Promise<number> {
  /**
   * The accounts, before anything is linked to them.
   *
   * A student and their parents are not just rows in `kids` — the rest of the
   * app finds them through `users`. Without these the record looks complete and
   * is quietly invisible: no chat, no notes, no media, and a parent who cannot
   * sign in or see their own child.
   */
  const kidUserId = await createKidAccount(
    input.name,
    (data.image as string | undefined) ?? null,
    actorId,
  );
  const newGuardians = input.guardians ?? [];
  const guardianUserIds = await Promise.all(
    newGuardians.map((g) => ensureParentAccount(g, actorId)),
  );
  const primaryIndex = primaryGuardianIndex(newGuardians);
  await repo.setKidAccounts(
    kidId,
    kidUserId,
    primaryIndex === -1 ? null : (guardianUserIds[primaryIndex] ?? null),
  );

  await repo.replaceGuardians(
    kidId,
    guardianRows(kidId, newGuardians, guardianUserIds),
  );
  await repo.reconcileMedications(
    kidId,
    medicationRows(kidId, input.medications ?? [], actorId),
  );
  await repo.reconcilePhysicians(
    kidId,
    physicianRows(kidId, input.physicians ?? [], actorId),
  );
  await setRooms(kidId, input, actorId);
  await logActivity({
    actorId,
    model: "Kid",
    modelId: kidId,
    action: "created",
    changes: { name: data.name },
  });
  await notifyRoomTeachers(kidId, input.name, actorId);
  return kidId;
}

/**
 * Which guardian the server treats as the primary one.
 *
 * The same rule `kidWriteData` uses to copy the guardian details onto the
 * student — whoever is marked, else the first — kept in one place so the
 * `parent_id` and those columns can never disagree about who that is.
 */
function primaryGuardianIndex(guardians: GuardianInput[]): number {
  const marked = guardians.findIndex((g) => g.is_primary);
  if (marked !== -1) return marked;
  return guardians.length > 0 ? 0 : -1;
}

/**
 * Files a child into their rooms — one of each kind, each replaced on its own.
 *
 * A part-time room is a therapy or an after-school group a child joins *from*
 * their own room, so it is kept separately and is only ever replaced by another
 * part-time one. A form that says nothing about a kind leaves that kind alone;
 * `null` takes them out of it.
 *
 * A room of the wrong kind is refused rather than filed in the wrong slot — the
 * two lists come from `roomOptions`, so a mismatch means the client sent
 * something it made up.
 */
async function setRooms(
  kidId: number,
  input: { room_id?: number | null; part_time_room_id?: number | null },
  actorId: number | null,
): Promise<void> {
  /*
   * A part-time room is joined *from* somewhere, so there has to be a
   * somewhere.
   *
   * A child in an after-school group and no room of their own belongs to no
   * teacher: their attendance has nowhere to be taken, the room's staff never
   * see them, and the notifications that follow a child around are addressed to
   * an empty list. The rule is checked against what the save leaves behind, not
   * only against what it carries — taking a child out of their full-time room
   * while the therapy group stays is the same mistake made the other way round.
   */
  const rooms = (await repo.roomMapForKids([kidId])).get(kidId) ?? {
    full: null,
    part: null,
  };
  const fullAfter =
    input.room_id !== undefined ? input.room_id : (rooms.full?.id ?? null);
  const partAfter =
    input.part_time_room_id !== undefined
      ? input.part_time_room_id
      : (rooms.part?.id ?? null);

  if (partAfter && !fullAfter) {
    throw new ApiError(
      "Give the student a full-time room first — a part-time room is joined from their own room.",
      422,
    );
  }

  if (input.room_id !== undefined) {
    if (input.room_id !== null) {
      const kind = await repo.roomTypeOf(input.room_id);
      if (kind !== repo.FULL_TIME) {
        throw new ApiError(
          "That room is not a full-time room. Please choose a full-time room.",
          422,
        );
      }
    }
    await repo.setKidRoomOfType(
      kidId,
      input.room_id ?? null,
      repo.FULL_TIME,
      actorId,
    );
  }

  if (input.part_time_room_id !== undefined) {
    if (input.part_time_room_id !== null) {
      const kind = await repo.roomTypeOf(input.part_time_room_id);
      if (kind !== repo.PART_TIME) {
        throw new ApiError(
          "That room is not a part-time room. Please choose a part-time room.",
          422,
        );
      }
    }
    await repo.setKidRoomOfType(
      kidId,
      input.part_time_room_id ?? null,
      repo.PART_TIME,
      actorId,
    );
  }
}

/**
 * Tell the room's teachers a student has joined them.
 *
 * The legacy controller sends this on every create ("A new student has been
 * assigned to you!"). A failure here does not make the student wrong, so it is
 * logged rather than thrown — the same way the attendance notification behaves.
 */
async function notifyRoomTeachers(
  kidId: number,
  name: string,
  actorId: number | null,
): Promise<void> {
  try {
    const teacherUserIds = await attendanceRepo.roomTeacherUserIdsForKid(kidId);
    if (teacherUserIds.length === 0) return;

    await notify({
      receiverUserIds: teacherUserIds,
      title: "A new student has been assigned to you!",
      body: `${name.trim()} has joined your room.`,
      studentId: kidId,
      // Tapping it opens the child, which is what a teacher wants to read.
      data: {
        type: "student",
        ...screenData(SCREEN.studentDetail(kidId, name.trim())),
      },
      senderUserId: actorId,
    });
  } catch (err) {
    console.error("[students] notify room teachers failed", err);
  }
}

/**
 * How much of the payload is allowed to land.
 *
 * `full` is the office editing the record. `care-lists` is a teacher keeping
 * the day's care right — the medications a child is on and the doctors behind
 * them — and nothing else: the same request carries the whole record, and
 * everything but those two lists is dropped rather than trusted. The record
 * itself, the family and the room stay the office's. `parents` is a written role
 * with Write on Parents: the family and the emergency contact, plus the care
 * lists when the role may write those too, and nothing else of the record.
 */
export type StudentUpdateScope = "full" | "care-lists" | "parents";

/**
 * Whether a replaced list (parents, medications, physicians) came out different.
 *
 * Those lists are rewritten whole on every save, so "it was saved" says
 * nothing; comparing what they hold, without ids and timestamps, does.
 */
function listChanged(
  before: readonly object[],
  after: readonly object[],
): boolean {
  const skip = new Set([
    "id",
    "created_at",
    "updated_at",
    "deleted_at",
    "created_by",
    "updated_by",
    "added_by",
    "modified_by",
    "deleted_by",
  ]);
  const flat = (rows: readonly object[]) =>
    rows
      .map((row) =>
        JSON.stringify(
          Object.entries(row)
            .filter(([key]) => !skip.has(key))
            .sort(([a], [b]) => a.localeCompare(b)),
          (_key, value) =>
            typeof value === "bigint" ? value.toString() : (value as unknown),
        ),
      )
      .sort()
      .join("|");
  return flat(before) !== flat(after);
}

export async function updateStudent(
  id: number,
  input: StudentFormInput,
  actorId: number | null,
  image?: Uploadable | null,
  scope: StudentUpdateScope = "full",
): Promise<boolean> {
  const existing = await repo.findKid(id);
  if (!existing) return false;

  if (scope === "parents") {
    /* The rest of the payload is dropped, not trusted. The name is the one on
       file, so the record's own columns come out unchanged. */
    input = {
      name: existing.name ?? "",
      guardians: input.guardians,
      em_parent_name: input.em_parent_name,
      em_relationship: input.em_relationship,
      em_phone_number: input.em_phone_number,
      em_email: input.em_email,
      medications: input.medications,
      physicians: input.physicians,
    } as StudentFormInput;
    image = null;
  }

  if (scope === "care-lists") {
    const medsBefore = input.medications ? await repo.medicationsByKid(id) : [];
    const docsBefore = input.physicians ? await repo.physiciansByKid(id) : [];
    if (input.medications) {
      await repo.reconcileMedications(
        id,
        medicationRows(id, input.medications, actorId),
      );
    }
    if (input.physicians) {
      await repo.reconcilePhysicians(
        id,
        physicianRows(id, input.physicians, actorId),
      );
    }
    /* Health details: named, never copied into the log. */
    const careFields: FieldChange[] = [];
    if (
      input.medications &&
      listChanged(medsBefore, await repo.medicationsByKid(id))
    )
      careFields.push(namedChange("medications", "Medications"));
    if (
      input.physicians &&
      listChanged(docsBefore, await repo.physiciansByKid(id))
    )
      careFields.push(namedChange("physicians", "Physicians"));
    await logActivity({
      actorId,
      model: "Kid",
      modelId: id,
      action: "updated",
      changes: { fields: careFields },
    });
    return true;
  }

  /*
   * Only the columns this save actually carried.
   *
   * A form that does not mention a field is not asking for it to be emptied,
   * and this record is mostly fields — allergies, medication, the emergency
   * contact, the whole medical block. An edit from a screen that shows six of
   * them used to blank the other thirty.
   */
  const written = onlyGiven(kidWriteData(input));
  /* What the lists and rooms held before this save, to say what it changed. */
  const listsBefore = {
    guardians: input.guardians ? await repo.guardiansByKid(id) : [],
    medications: input.medications ? await repo.medicationsByKid(id) : [],
    physicians: input.physicians ? await repo.physiciansByKid(id) : [],
  };
  const roomsBefore = (await repo.roomMapForKids([id])).get(id) ?? {
    full: null,
    part: null,
  };
  const data: Prisma.kidsUncheckedUpdateInput = {
    ...written,
    /* Judged on the record as it will stand — what this save wrote, over what
       was already there — not on the payload alone. */
    form_status: computeFormStatus({
      grade: (written.grade ?? existing.grade) as string | null,
      education_mode: (written.education_mode ?? existing.education_mode) as
        | string
        | null,
      allergies: (written.allergies ?? existing.allergies) as string | null,
      food_cond: (written.food_cond ?? existing.food_cond) as string | null,
      medication: (written.medication ?? existing.medication) as string | null,
      ditary_rest: (written.ditary_rest ?? existing.ditary_rest) as
        | string
        | null,
      disability: (written.disability ?? existing.disability) as string | null,
      behaviour: (written.behaviour ?? existing.behaviour) as string | null,
      accomodation: (written.accomodation ?? existing.accomodation) as
        | string
        | null,
    }),
    updated_by: actorId ?? null,
  };
  if (image) {
    const stored = await saveUpload(image, "students");
    data.image = stored.path;
    if (existing.image) await deleteUpload(existing.image);
  }

  await repo.updateKid(id, data);

  /**
   * The family, only when the save brought one.
   *
   * These rows are replaced wholesale, so their `user_id` has to be carried
   * across or an edit would unlink every parent from their child — they keep
   * their login and silently lose the child from it. Rows already on file are
   * matched back by email; anything new gets an account of its own.
   *
   * And a save that does not mention the family leaves it alone. It used to
   * mean "this child has no parents": every row soft-deleted, the contact
   * blanked on the record, and the child gone from the parent's app — from a
   * request that never said a word about parents.
   */
  if (input.guardians) {
    /*
     * A record is never left without a family.
     *
     * The student's own contact — the name and number the roster shows — is a
     * copy of the primary parent, so a child with none has nobody to call. The
     * portal already refuses to remove the last parent one at a time; sending
     * an empty list is the same act in one step, and is refused the same way.
     */
    if (input.guardians.length === 0) {
      throw new ApiError("At least one parent is required.", 422);
    }

    const known = await repo.guardianUserIdsByEmail(id);
    const guardianUserIds = await Promise.all(
      input.guardians.map(async (g) => {
        const email = clean(g.email)?.toLowerCase();
        const linked = email ? known.get(email) : undefined;
        return linked ?? (await ensureParentAccount(g, actorId));
      }),
    );
    /* Read before the rows are replaced: it compares against them. */
    await carryPhoneChangesToLogins(
      id,
      input.guardians,
      guardianUserIds,
      actorId,
    );
    const primaryIndex = primaryGuardianIndex(input.guardians);
    await repo.setKidAccounts(
      id,
      existing.user_id ? Number(existing.user_id) : null,
      primaryIndex === -1 ? null : (guardianUserIds[primaryIndex] ?? null),
    );
    await repo.replaceGuardians(
      id,
      guardianRows(id, input.guardians, guardianUserIds),
    );
    /* A parent taken off the form is taken off the child: the login link the
       parent app reads goes with the guardian row. A guardian with no account
       of their own has no link to keep. */
    await repo.syncParentLinks(
      id,
      guardianUserIds.filter((userId): userId is number => userId != null),
    );
  }
  if (input.medications) {
    await repo.reconcileMedications(
      id,
      medicationRows(id, input.medications, actorId),
    );
  }
  if (input.physicians) {
    await repo.reconcilePhysicians(
      id,
      physicianRows(id, input.physicians, actorId),
    );
  }
  await setRooms(id, input, actorId);

  const fields: FieldChange[] = auditDiff(
    existing as unknown as Record<string, unknown>,
    written as Record<string, unknown>,
  );
  if (image) fields.push(namedChange("image", "Photo"));
  const roomsAfter = (await repo.roomMapForKids([id])).get(id) ?? {
    full: null,
    part: null,
  };
  if (roomsBefore.full?.id !== roomsAfter.full?.id)
    fields.push({
      field: "room",
      label: "Room",
      from: roomsBefore.full?.name ?? null,
      to: roomsAfter.full?.name ?? null,
    });
  if (roomsBefore.part?.id !== roomsAfter.part?.id)
    fields.push({
      field: "room",
      label: "Part-time room",
      from: roomsBefore.part?.name ?? null,
      to: roomsAfter.part?.name ?? null,
    });
  if (
    input.guardians &&
    listChanged(listsBefore.guardians, await repo.guardiansByKid(id))
  )
    fields.push(namedChange("guardians", "Parents"));
  if (
    input.medications &&
    listChanged(listsBefore.medications, await repo.medicationsByKid(id))
  )
    fields.push(namedChange("medications", "Medications"));
  if (
    input.physicians &&
    listChanged(listsBefore.physicians, await repo.physiciansByKid(id))
  )
    fields.push(namedChange("physicians", "Physicians"));
  await logActivity({
    actorId,
    model: "Kid",
    modelId: id,
    action: "updated",
    changes: { fields },
  });
  return true;
}

/**
 * Delete a single guardian/parent (legacy `KidsController@deleteParent`). Guards the
 * "at least one parent must remain" rule, then soft-deletes the `kid_second_parents` row.
 * (The legacy user-account + document/note/message cascade is N/A here — ss_new parents
 * have no linked login accounts yet.)
 */
export async function deleteGuardian(
  guardianId: number,
  actorId: number | null,
): Promise<{ ok: boolean; error?: string; kidId?: number }> {
  const guardian = await repo.findGuardian(guardianId);
  if (!guardian)
    return {
      ok: false,
      error: "We could not find that parent. It may have been removed.",
    };

  const kidId = guardian.kid_id ? Number(guardian.kid_id) : null;
  if (kidId) {
    const remaining = await repo.countActiveGuardians(kidId);
    if (remaining <= 1) {
      return {
        ok: false,
        error:
          "At least one parent must be associated with the student. You cannot delete the last parent.",
      };
    }
  }

  await repo.softDeleteGuardian(guardianId);
  /*
   * And the login link with it.
   *
   * The parent app reads `kid_parents`, not the guardian row — so a parent
   * taken off a child here used to vanish from the office's screen and keep
   * the child in their own app, notes, documents and incident reports
   * included. Read after the guardian is gone: whoever is left is who the
   * child still has, and anybody else lets go.
   */
  if (kidId) {
    await repo.syncParentLinks(kidId, await repo.guardianUserIds(kidId));
  }
  await logActivity({
    actorId,
    model: "KidSecondParent",
    modelId: guardianId,
    action: "deleted",
  });
  /* Whose parent it was, so the caller knows which record to read again. */
  return { ok: true, kidId: kidId ?? undefined };
}

export async function setStudentStatus(
  id: number,
  status: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findKid(id);
  if (!existing) return false;
  await repo.updateKid(id, { status, updated_by: actorId ?? null });
  await logActivity({
    actorId,
    model: "Kid",
    modelId: id,
    action: "updated",
    changes: { fields: auditDiff({ status: existing.status }, { status }) },
  });
  return true;
}

/**
 * Removes a child and everything recorded against them.
 *
 * Marked rather than erased, throughout: attendance, media, medications,
 * assessments and the rest keep their history, they simply stop being anybody's
 * — which is what a school needs when it is asked about a child who left.
 *
 * Two accounts are closed with the record: the child's own, and any parent left
 * with no children on file. Both would otherwise still be able to sign in.
 */
export async function deleteStudent(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findKid(id);
  if (!existing) return false;

  // Read the parents off the links before the links are taken away.
  const parentUserIds = await repo.parentUserIdsOfKid(id);

  await repo.softDeleteKid(id, actorId);
  await repo.replaceGuardians(id, []); // soft-deletes guardians, inserts none
  // Out of both kinds of room — the child has left the school.
  await repo.setKidRoomOfType(id, null, repo.FULL_TIME, actorId);
  await repo.setKidRoomOfType(id, null, repo.PART_TIME, actorId);
  await repo.cascadeDeleteKid(
    id,
    existing.user_id == null ? null : Number(existing.user_id),
    actorId,
  );
  await repo.deactivateOrphanParents(parentUserIds, actorId);

  await logActivity({ actorId, model: "Kid", modelId: id, action: "deleted" });
  return true;
}
