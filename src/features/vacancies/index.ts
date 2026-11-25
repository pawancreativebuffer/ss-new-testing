/** Vacancies (jobs) + Candidates feature barrel (CLAUDE.md §4 / Phase 10). */
export { VacanciesTable } from "./components/vacancies-table";
export { VacancyForm } from "./components/vacancy-form";
export { CandidatesTable } from "./components/candidates-table";
export { JobApplyForm } from "./components/job-apply-form";
export {
  getVacancy,
  getCandidate,
  listAllJobs,
} from "./services/vacancies.service";
export type {
  VacancyDetail,
  VacancyListItem,
  CandidateDetail,
  CandidateListItem,
} from "./types";
