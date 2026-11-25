import "server-only";

/**
 * Skills/Types business logic — backs the legacy SkillController (CLAUDE.md §4).
 * `associated_task` is shown as the live, non-deleted task count.
 */
import { logActivity } from "@/server/audit";
import { auditDiff } from "@/server/audit/diff";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/skills.repository";

import type { SkillFormInput, SkillListQuery } from "../schemas";
import type { Option, SkillListItem, StudentTypeItem } from "../types";

export async function listSkills(
  query: SkillListQuery,
): Promise<PageResult<SkillListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listSkills(
    { search: query.search },
    page,
    {
      sortBy: query.sortBy,
      sortDir: query.sortDir,
    },
  );
  const counts = await repo.taskCounts(rows.map((r) => Number(r.id)));
  const items: SkillListItem[] = rows.map((r) => ({
    id: Number(r.id),
    skill_name: r.skill_name,
    associated_task: counts.get(Number(r.id)) ?? 0,
  }));
  return pageResult(items, total, page);
}

/**
 * Types assigned to one student, each with its goals + creating teacher (legacy
 * `SkillController@getTypeAsPerStudent`, `GET /api/skill/get-student-skill/{id}`).
 * `associated_task` is the type's full (non-deleted) task count, matching legacy.
 */
export async function listTypesForStudent(
  studentId: number,
  query: SkillListQuery,
): Promise<PageResult<StudentTypeItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const skillIds = await repo.skillIdsForStudent(studentId);
  if (skillIds.length === 0) return pageResult([], 0, page);

  const { rows, total } = await repo.listSkills(
    { search: query.search, ids: skillIds },
    page,
  );
  const rowIds = rows.map((r) => Number(r.id));
  const [counts, tasksBySkill] = await Promise.all([
    repo.taskCounts(rowIds),
    repo.tasksForSkills(rowIds),
  ]);
  const items: StudentTypeItem[] = rows.map((r) => ({
    id: Number(r.id),
    skill_name: r.skill_name,
    associated_task: counts.get(Number(r.id)) ?? 0,
    tasks: tasksBySkill.get(Number(r.id)) ?? [],
  }));
  return pageResult(items, total, page);
}

export async function getSkill(id: number): Promise<SkillListItem | null> {
  const row = await repo.findSkill(id);
  if (!row) return null;
  return {
    id: Number(row.id),
    skill_name: row.skill_name,
    associated_task: await repo.countSkillTasks(id),
  };
}

export async function createSkill(
  input: SkillFormInput,
  actorId: number | null,
): Promise<number> {
  const id = await repo.createSkill({
    skill_name: input.skill_name.trim(),
    associated_task: "0",
  });
  await logActivity({
    actorId,
    model: "Skill",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updateSkill(
  id: number,
  input: SkillFormInput,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findSkill(id);
  if (!existing) return false;
  await repo.updateSkill(id, { skill_name: input.skill_name.trim() });
  await logActivity({
    actorId,
    model: "Skill",
    modelId: id,
    action: "updated",
    changes: {
      fields: auditDiff(
        { skill_name: existing.skill_name },
        { skill_name: input.skill_name.trim() },
      ),
    },
  });
  return true;
}

export async function deleteSkill(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findSkill(id);
  if (!existing) return false;
  await repo.softDeleteSkill(id);
  await logActivity({
    actorId,
    model: "Skill",
    modelId: id,
    action: "deleted",
  });
  return true;
}

export function skillOptions(): Promise<Option[]> {
  return repo.skillOptions();
}
