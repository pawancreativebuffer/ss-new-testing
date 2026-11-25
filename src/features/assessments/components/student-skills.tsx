"use client";

/**
 * A student's assigned skills/types (legacy `kids/show.blade.php` Skills tab): one card per
 * skill showing the Skill name and its Task Associated (goal) count.
 */
import { useQuery } from "@tanstack/react-query";

import { EmptyState } from "@/shared/ui";

import { getStudentSkillsAction } from "../actions";

export function StudentSkills({ studentId }: { studentId: number }) {
  const { data: skills = [], isLoading } = useQuery({
    queryKey: ["assessments", "student-skills", studentId],
    queryFn: () => getStudentSkillsAction(studentId),
  });

  if (isLoading) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }
  if (skills.length === 0) {
    return (
      <EmptyState
        title="No skills"
        description="This student has no skills assigned yet."
      />
    );
  }

  return (
    <div className="space-y-3">
      {skills.map((skill) => (
        <div
          key={skill.id}
          className="grid grid-cols-2 divide-x divide-border rounded-lg border bg-card text-center shadow-card"
        >
          <div className="px-4 py-3">
            <p className="font-semibold">{skill.skill_name ?? "—"}</p>
            <p className="text-xs text-muted-foreground">Skill name</p>
          </div>
          <div className="px-4 py-3">
            <p className="font-semibold">{skill.associated_task}</p>
            <p className="text-xs text-muted-foreground">Task Associated</p>
          </div>
        </div>
      ))}
    </div>
  );
}
