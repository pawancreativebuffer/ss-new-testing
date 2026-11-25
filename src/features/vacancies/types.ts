/** Vacancies (jobs) + Candidates DTOs — JSON-safe (no Prisma `BigInt`/`Date`). */
export interface VacancyListItem {
  id: number;
  title: string | null;
  location: string | null;
  contract: string | null;
  schedule_info: string | null;
  pay_info: string | null;
  expected_hours_info: string | null;
  description: string | null;
  status: number;
  candidate_count: number;
  created_at: string | null;
}

export interface VacancyDetail {
  id: number;
  title: string | null;
  location: string | null;
  contract: string | null;
  schedule_info: string | null;
  pay_info: string | null;
  expected_hours_info: string | null;
  description: string | null;
  status: number;
  created_at: string | null;
  updated_at: string | null;
}

export interface CandidateListItem {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  position: string | null;
  job_id: number | null;
  resume: string | null;
  resume_url: string | null;
  created_at: string | null;
}

export interface CandidateDetail extends CandidateListItem {
  tell_us_about_experience: string | null;
  job_title: string | null;
}
