/**
 * Public surface of the Assessments feature (Skill/Type → Task/Goal → KidsAssessment →
 * Trial). Server-only services are imported directly by server components; this barrel
 * exposes the client components, server actions, schemas, and types.
 */
export { SkillsTable } from "./components/skills-table";
export { StudentSkills } from "./components/student-skills";
export { TasksTable } from "./components/tasks-table";
export { TaskForm } from "./components/task-form";
export { GoalDetailView } from "./components/goal-detail-view";
export { AssessmentStudentsTable } from "./components/assessment-students-table";
export { AssessmentDetailView } from "./components/assessment-detail-view";
export { TrialEditorDialog } from "./components/trial-editor-dialog";

export {
  // Skills / Types
  listSkillsAction,
  getStudentSkillsAction,
  createSkillAction,
  updateSkillAction,
  deleteSkillAction,
  skillOptionsAction,
  // Tasks / Goals
  listTasksAction,
  getTaskAction,
  goalDetailRowsAction,
  taskChartDataAction,
  kidOptionsAction,
  createTaskAction,
  updateTaskAction,
  deleteTaskAction,
  // Assessments
  listAssessmentStudentsAction,
  getStudentAssessmentAction,
  saveAssessmentsAction,
  updateSummaryAction,
  getTrialsAction,
  listPeriodsAction,
} from "./actions";

export {
  skillFormSchema,
  taskFormSchema,
  saveAssessmentsSchema,
  updateSummarySchema,
} from "./schemas";
export type {
  SkillListItem,
  TaskListItem,
  TaskDetail,
  AssessmentRow,
  AssessmentStudentRow,
  StudentAssessmentHeader,
  TrialDTO,
  Option,
} from "./types";
