import "server-only";

/**
 * Tasks/Goals business logic — backs the legacy TaskController (CLAUDE.md §4). Teachers see
 * their own + admins' goals and are scoped to their room kids; School Admins see everything.
 * Keeps the denormalized `skills.associated_task` counter in sync on create/update/delete.
 */
import { ROLE } from "@/config/constants";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange } from "@/server/audit/diff";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as assessmentRepo from "@/server/repositories/assessments.repository";
import { userNamesByIds } from "@/server/repositories/recipients.repository";
import * as skillRepo from "@/server/repositories/skills.repository";
import * as repo from "@/server/repositories/tasks.repository";
import type { AuthUser } from "@/types";

import { assessmentScore, assessmentScorePct } from "../lib/scoring";
import type { TaskFormInput, TaskListQuery } from "../schemas";
import type {
  AssessmentRow,
  Option,
  TaskChartData,
  TaskDetail,
  TaskListItem,
} from "../types";

function isTeacher(user: AuthUser): boolean {
  return user.role === ROLE.TEACHER;
}

/** Resolve the kid ids implied by a form selection (`["all"]` or explicit ids). */
async function resolveKids(
  selection: (number | "all")[],
  user: AuthUser,
): Promise<number[]> {
  if (selection.includes("all")) {
    return isTeacher(user) ? repo.teacherRoomKidIds(user.id) : repo.allKidIds();
  }
  return selection.filter((v): v is number => typeof v === "number");
}

export async function listTasks(
  query: TaskListQuery,
  user: AuthUser,
): Promise<PageResult<TaskListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };

  const teacher = isTeacher(user);
  const userIds = teacher
    ? [user.id, ...(await repo.adminUserIds())]
    : undefined;
  const scopeKidIds = teacher
    ? new Set(await repo.teacherRoomKidIds(user.id))
    : undefined;

  const { rows, total } = await repo.listTasks(
    {
      search: query.search,
      skillId: query.skill_id,
      userIds,
      pendingOnly: query.status === "pending",
    },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  const taskIds = rows.map((r) => Number(r.id));
  const [counts, skillNames] = await Promise.all([
    repo.taskKidCounts(taskIds, scopeKidIds),
    repo.skillNames(rows.map((r) => Number(r.skill_id ?? 0))),
  ]);

  const items: TaskListItem[] = rows.map((r) => ({
    id: Number(r.id),
    task_name: r.task_name,
    skill_id: r.skill_id == null ? null : Number(r.skill_id),
    skill_name: r.skill_id
      ? (skillNames.get(Number(r.skill_id)) ?? null)
      : null,
    total_students: counts.get(Number(r.id)) ?? 0,
  }));
  return pageResult(items, total, page);
}

export async function getTask(id: number): Promise<TaskDetail | null> {
  const row = await repo.findTask(id);
  if (!row) return null;
  const creatorId = row.created_by ?? row.user_id;
  const [kidIds, skillNames, creatorNames] = await Promise.all([
    repo.taskKidIds(id),
    repo.skillNames([Number(row.skill_id ?? 0)]),
    userNamesByIds([creatorId == null ? null : Number(creatorId)]),
  ]);
  return {
    id: Number(row.id),
    task_name: row.task_name,
    skill_id: row.skill_id == null ? null : Number(row.skill_id),
    skill_name: row.skill_id
      ? (skillNames.get(Number(row.skill_id)) ?? null)
      : null,
    kid_ids: kidIds,
    total_students: kidIds.length,
    created_at: row.created_at ? row.created_at.toISOString() : null,
    created_by_name:
      creatorId == null ? null : (creatorNames.get(Number(creatorId)) ?? null),
  };
}

/** Per-kid assessment rows for the Goal-detail table. */
export async function getGoalDetailRows(
  taskId: number,
): Promise<AssessmentRow[]> {
  const task = await repo.findTask(taskId);
  if (!task) return [];
  const kidIds = await repo.taskKidIds(taskId);
  const [names, skillNames] = await Promise.all([
    repo.kidNames(kidIds),
    repo.skillNames([Number(task.skill_id ?? 0)]),
  ]);
  const skillName = task.skill_id
    ? (skillNames.get(Number(task.skill_id)) ?? null)
    : null;

  const rows: AssessmentRow[] = [];
  for (const kidId of kidIds) {
    const ka = await assessmentRepo.findKidsAssessment(kidId, taskId);
    const kaId = ka ? Number(ka.id) : null;
    const [count, sum] = kaId
      ? await Promise.all([
          assessmentRepo.trialCount(kaId),
          assessmentRepo.trialMarksSum(kaId),
        ])
      : [0, 0];
    rows.push({
      kid_id: kidId,
      kid_name: names.get(kidId) ?? null,
      kidAssessment_id: kaId,
      task_id: taskId,
      task_name: task.task_name,
      skill_name: skillName,
      assessments: ka?.assessments ?? null,
      remarks: ka?.remarks ?? null,
      assessments_trial: count,
      score: assessmentScorePct(sum),
    });
  }
  return rows;
}

export async function getTaskChartData(taskId: number): Promise<TaskChartData> {
  const rows = await getGoalDetailRows(taskId);
  const chartDataName: string[] = [];
  const chartDataScore: number[] = [];
  for (const r of rows) {
    if (!r.kidAssessment_id) continue;
    chartDataName.push(r.kid_name ?? "—");
    // r.score is "NN%"; recompute numeric for the chart.
    chartDataScore.push(Number.parseInt(r.score, 10) || 0);
  }
  return { chartDataName, chartDataScore };
}

export async function createTask(
  input: TaskFormInput,
  user: AuthUser,
): Promise<number> {
  const id = await repo.createTask({
    task_name: input.task_name.trim(),
    skill_id: BigInt(input.skill_id),
    user_id: user.id,
    created_by: BigInt(user.id),
  });
  await skillRepo.syncAssociatedTask(input.skill_id);

  const kidIds = await resolveKids(input.kids, user);
  await repo.attachKids(id, kidIds);

  await logActivity({
    actorId: user.id,
    model: "Task",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updateTask(
  id: number,
  input: TaskFormInput,
  user: AuthUser,
): Promise<boolean> {
  const existing = await repo.findTask(id);
  if (!existing) return false;

  const oldSkillId =
    existing.skill_id == null ? null : Number(existing.skill_id);
  await repo.updateTask(id, {
    task_name: input.task_name.trim(),
    skill_id: BigInt(input.skill_id),
    updated_by: BigInt(user.id),
  });

  // Keep both skills' counters correct when the type changes.
  if (oldSkillId && oldSkillId !== input.skill_id) {
    await skillRepo.syncAssociatedTask(oldSkillId);
  }
  await skillRepo.syncAssociatedTask(input.skill_id);

  const kidIds = await resolveKids(input.kids, user);
  await repo.syncKids(id, kidIds);

  const fields = auditDiff(
    { task_name: existing.task_name },
    { task_name: input.task_name.trim() },
  );
  if (oldSkillId !== input.skill_id)
    fields.push(namedChange("skill_id", "Goal type"));
  fields.push(namedChange("kids", "Students on it"));
  await logActivity({
    actorId: user.id,
    model: "Task",
    modelId: id,
    action: "updated",
    changes: { fields },
  });
  return true;
}

export async function deleteTask(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findTask(id);
  if (!existing) return false;
  await repo.detachKids(id);
  await repo.softDeleteTask(id, actorId);
  if (existing.skill_id != null) {
    await skillRepo.syncAssociatedTask(Number(existing.skill_id));
  }
  await logActivity({ actorId, model: "Task", modelId: id, action: "deleted" });
  return true;
}

/* --------------------------------- form options -------------------------------- */

export async function kidOptionsFor(user: AuthUser): Promise<Option[]> {
  const scope = isTeacher(user)
    ? await repo.teacherRoomKidIds(user.id)
    : undefined;
  return repo.kidOptions(scope);
}

export { assessmentScore };
