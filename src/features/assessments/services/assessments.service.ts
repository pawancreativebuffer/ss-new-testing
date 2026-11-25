import "server-only";

/**
 * KidsAssessment + trials business logic — backs the legacy AssessmentController
 * (CLAUDE.md §4). Period = half-year (Jan–Jun / Jul–Dec); score = round(sum(marks)/3);
 * at most 3 trials per code per assessment (older trials are overwritten). Teachers are
 * scoped to their room kids.
 */
import { ROLE } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import { logActivity } from "@/server/audit";
import { namedChange } from "@/server/audit/diff";
import { kidScopeFor } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/assessments.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import * as taskRepo from "@/server/repositories/tasks.repository";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import type { AuthUser } from "@/types";

import {
  listPeriods as buildPeriods,
  parsePeriod,
  type AssessmentPeriod,
} from "../lib/period";
import { assessmentScorePct, marksForCode } from "../lib/scoring";
import type {
  AssessmentStudentsQuery,
  SaveAssessmentsInput,
  StudentAssessmentQuery,
  UpdateSummaryInput,
} from "../schemas";
import type {
  AssessmentRow,
  AssessmentStudentRow,
  AssessmentWithTrials,
  MultiTrialKid,
  MultiTrialTask,
  StudentAssessmentHeader,
  TrialDTO,
} from "../types";

export function listPeriods(): AssessmentPeriod[] {
  return buildPeriods();
}

/** Teachers for the "Filter by Teacher" dropdown (legacy index). */
export function teacherOptions(): Promise<
  { id: number; name: string | null }[]
> {
  return repo.teacherOptions();
}

function isTeacher(user: AuthUser): boolean {
  return user.role === ROLE.TEACHER;
}

/** Intersect a candidate kid-id list with an allow-set. */
function intersect(ids: number[], allow: Set<number>): number[] {
  return ids.filter((id) => allow.has(id));
}

export async function listAssessmentStudents(
  query: AssessmentStudentsQuery,
  user: AuthUser,
): Promise<PageResult<AssessmentStudentRow>> {
  const page = { page: query.page, pageSize: query.pageSize };
  // "all" → every kid with any goal (no period restriction); otherwise scope to the half-year.
  const isAll = query.period === "all";
  const period = isAll ? null : parsePeriod(query.period);
  const periodLabel = period ? period.label : "All";

  let kidIds = period
    ? await repo.kidIdsWithTasksInPeriod(
        repo.periodRange(period.year, period.half),
      )
    : await repo.kidIdsWithAnyTasks();

  if (isTeacher(user)) {
    kidIds = intersect(
      kidIds,
      new Set(await taskRepo.teacherRoomKidIds(user.id)),
    );
  }
  /* A written role, to the children its Assessments screen reaches. */
  if (user.role === ROLE.CUSTOM) {
    const scope = await kidScopeFor(user, "goal_assessments");
    if (scope !== undefined) kidIds = intersect(kidIds, new Set(scope));
  }
  if (query.teacher) {
    const byTeacher = await repo.kidIdsByAssignedTeacher(query.teacher);
    kidIds = intersect(kidIds, new Set(byTeacher));
  }

  const { rows, total } = await repo.listAssessmentStudents(
    { search: query.search, kidIds },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  const items: AssessmentStudentRow[] = rows.map((r) => ({
    kid_id: Number(r.id),
    name: r.name,
    image_url: uploadUrl(r.image),
    period: periodLabel,
  }));
  return pageResult(items, total, page);
}

export async function getStudentAssessment(
  kidId: number,
  query: Pick<StudentAssessmentQuery, "period">,
): Promise<{ header: StudentAssessmentHeader; rows: AssessmentRow[] } | null> {
  const kid = await repo.findKidHeader(kidId);
  if (!kid) return null;
  const period = parsePeriod(query.period);
  const range = repo.periodRange(period.year, period.half);

  const tasks = await repo.kidTasksInPeriod(kidId, range);
  const skillNames = await taskRepo.skillNames(
    tasks.map((t) => Number(t.skill_id ?? 0)),
  );

  const rows: AssessmentRow[] = [];
  for (const task of tasks) {
    const taskId = Number(task.id);
    const ka = await repo.findKidsAssessment(kidId, taskId);
    const kaId = ka ? Number(ka.id) : null;
    const [count, sum] = kaId
      ? await Promise.all([repo.trialCount(kaId), repo.trialMarksSum(kaId)])
      : [0, 0];
    rows.push({
      kid_id: kidId,
      kid_name: kid.name,
      kidAssessment_id: kaId,
      task_id: taskId,
      task_name: task.task_name,
      skill_name: task.skill_id
        ? (skillNames.get(Number(task.skill_id)) ?? null)
        : null,
      assessments: ka?.assessments ?? null,
      remarks: ka?.remarks ?? null,
      assessments_trial: count,
      score: assessmentScorePct(sum),
    });
  }

  const teacherNm = kid.assigned_teacher
    ? await repo.teacherName(kid.assigned_teacher)
    : null;

  const header: StudentAssessmentHeader = {
    kid_id: Number(kid.id),
    name: kid.name,
    guardian_name: kid.guardian_name,
    assigned_teacher: kid.assigned_teacher,
    teacher_name: teacherNm,
    image_url: uploadUrl(kid.image),
    summary: kid.summary,
    period: period.label,
  };
  return { header, rows };
}

/**
 * Create/update assessments + trials (legacy `store`). For each task×kid block, ensure a
 * KidsAssessment, then write each trial code with the ≤3-per-code cap.
 */
export async function saveAssessments(
  input: SaveAssessmentsInput,
  actorId: number | null,
): Promise<void> {
  for (const item of input.assessments) {
    // 1) Ensure the KidsAssessment row.
    let kaId = item.kidAssessment_id ?? null;
    if (!kaId) {
      const existing = await repo.findKidsAssessment(item.kid_id, item.task_id);
      kaId = existing ? Number(existing.id) : null;
    }
    if (!kaId) {
      kaId = await repo.createKidsAssessment({
        kid_id: BigInt(item.kid_id),
        task_id: BigInt(item.task_id),
        user_id: actorId ?? undefined,
        created_by: actorId == null ? null : BigInt(actorId),
      });
    }

    // 2) Write each trial code (≤3 per code; older trials overwritten).
    for (let i = 0; i < item.codes.length; i++) {
      const code = item.codes[i];
      if (!code) continue;
      const remark = item.remarks[i] ?? null;
      const trailId = item.kidAssessment_trail_id[i] ?? null;
      const marks = marksForCode(code);

      const count = await repo.countTrialsByCode(item.kid_id, kaId, code);
      if (count >= 3) {
        const latest = await repo.latestTrialByCode(item.kid_id, kaId, code);
        if (latest) {
          await repo.updateTrial(Number(latest.id), {
            assessments: code,
            remarks: remark,
            assessment_marks: BigInt(marks),
          });
        }
      } else if (trailId) {
        await repo.updateTrial(trailId, {
          assessments: code,
          remarks: remark,
          assessment_marks: BigInt(marks),
        });
      } else {
        await repo.createTrial({
          kid_id: BigInt(item.kid_id),
          kids_assessments_id: BigInt(kaId),
          assessments: code,
          remarks: remark,
          assessment_marks: BigInt(marks),
        });
      }
    }

    // 3) Reflect the latest code/remark on the KidsAssessment header.
    if (item.codes.length > 0) {
      const last = item.codes.length - 1;
      await repo.updateKidsAssessment(kaId, {
        assessments: item.codes[last],
        remarks: item.remarks[last] ?? null,
        updated_by: actorId == null ? null : BigInt(actorId),
      });
    }

    await logActivity({
      actorId,
      model: "KidsAssessment",
      modelId: kaId,
      action: "updated",
      // A child's results and remarks: named, never copied.
      changes: {
        fields: [
          namedChange("assessments", "Result"),
          namedChange("remarks", "Remarks"),
        ],
      },
    });
    // FCM (legacy AssessmentController): notify the student's parent of the new remark.
    try {
      /* Both parents, not whichever happens to be listed first. */
      const parentIds = await recipients.allParentUserIdsForKid(item.kid_id);
      if (parentIds.length > 0) {
        const names = await recipients.userNamesByIds(actorId ? [actorId] : []);
        const who =
          (actorId ? names.get(actorId) : null) ?? "Your child's staff";
        await notify({
          receiverUserIds: parentIds,
          title: `${who} has shared a new remark`,
          body: null,
          studentId: item.kid_id,
          data: screenData(SCREEN.assessment(item.kid_id)),
          senderUserId: actorId,
        });
      }
    } catch (err) {
      console.error("[assessments] notify failed", err);
    }
  }
}

export async function updateSummary(
  input: UpdateSummaryInput,
  actorId: number | null,
): Promise<boolean> {
  const kid = await repo.findKidHeader(input.id);
  if (!kid) return false;
  await repo.updateKidSummary(input.id, input.summary);
  await logActivity({
    actorId,
    model: "Kid",
    modelId: input.id,
    action: "updated",
    changes: { fields: [namedChange("summary", "Summary")] },
  });
  return true;
}

/**
 * Render a student's assessment report PDF for a period (legacy
 * `generateAssessmentPDF`). Returns the PDF bytes, or null if the kid is unknown.
 * The goals list is the same period-scoped set shown on the detail screen.
 */
export async function downloadAssessmentPdf(
  kidId: number,
  period: string | undefined,
): Promise<Uint8Array | null> {
  const result = await getStudentAssessment(kidId, { period });
  if (!result) return null;
  const dob = await repo.kidDob(kidId);
  const { renderAssessmentPdf } =
    await import("@/server/pdf/assessment-report");
  return renderAssessmentPdf({
    studentName: result.header.name,
    teacherName: result.header.teacher_name,
    dob,
    period: result.header.period,
    summary: result.header.summary,
    goals: result.rows.map((r) => ({
      skill_name: r.skill_name,
      task_name: r.task_name,
    })),
  });
}

export async function getTrials(
  kidId: number,
  assessmentId: number,
): Promise<TrialDTO[]> {
  const trials = await repo.trialsByAssessment(kidId, assessmentId);
  return trials.map(toTrialDTO);
}

function toTrialDTO(t: {
  id: bigint;
  kid_id: bigint | null;
  kids_assessments_id: bigint | null;
  assessments: string | null;
  remarks: string | null;
  assessment_marks: bigint | null;
}): TrialDTO {
  return {
    id: Number(t.id),
    kid_id: t.kid_id == null ? null : Number(t.kid_id),
    kids_assessments_id:
      t.kids_assessments_id == null ? null : Number(t.kids_assessments_id),
    assessments: t.assessments,
    remarks: t.remarks,
    assessment_marks:
      t.assessment_marks == null ? null : Number(t.assessment_marks),
  };
}

/**
 * Bulk-fetch the requested kids (assigned to a task) with their assessments + trials
 * (legacy `AssessmentController@getMultipleKidsAssesmentsTrials`). Only kids actually
 * linked to the task are returned. Returns null if the task is unknown.
 */
export async function getMultipleKidsTrials(
  taskId: number,
  kidIds: number[],
): Promise<MultiTrialTask | null> {
  const task = await taskRepo.findTask(taskId);
  if (!task) return null;

  const linked = new Set(await taskRepo.taskKidIds(taskId));
  const scoped = kidIds.filter((id) => linked.has(id));
  const names = await taskRepo.kidNames(scoped);

  const kids: MultiTrialKid[] = [];
  for (const kidId of scoped) {
    const assessments = await repo.kidsAssessmentsForKid(kidId);
    const withTrials: AssessmentWithTrials[] = [];
    for (const ka of assessments) {
      const trials = await repo.trialsByAssessment(kidId, Number(ka.id));
      withTrials.push({
        id: Number(ka.id),
        kid_id: ka.kid_id == null ? null : Number(ka.kid_id),
        task_id: ka.task_id == null ? null : Number(ka.task_id),
        assessments: ka.assessments,
        remarks: ka.remarks,
        kids_assessments_trials: trials.map(toTrialDTO),
      });
    }
    kids.push({
      id: kidId,
      name: names.get(kidId) ?? null,
      kidsAssessments: withTrials,
    });
  }

  return {
    id: Number(task.id),
    task_name: task.task_name,
    skill_id: task.skill_id == null ? null : Number(task.skill_id),
    kids,
  };
}
