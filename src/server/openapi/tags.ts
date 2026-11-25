/**
 * OpenAPI tags — the top-level grouping shown in Swagger UI / Postman folders.
 * Order here is the display order. Keep tag names in sync with the `tags: [...]`
 * arrays used in each path operation.
 */
import type { TagObject } from "./types";

export const tags: TagObject[] = [
  {
    name: "Authentication",
    description: "Login, OTP, password reset, current user, logout.",
  },
  {
    name: "Profile & Settings",
    description: "Profile view/update and settings.",
  },
  {
    name: "Students",
    description: "Student (kid) profiles, medication logs, guardians.",
  },
  {
    name: "Parents",
    description:
      "Parent directory (read-only; managed via the student wizard).",
  },
  {
    name: "Staff",
    description: "Teachers / staff CRUD and linked login accounts.",
  },
  {
    name: "Rooms",
    description: "Classrooms: membership, capacity, activate/deactivate.",
  },
  {
    name: "Attendance",
    description: "Student & teacher attendance, QR/GPS check-in, reports.",
  },
  {
    name: "Payroll",
    description: "Attendance-derived salary per teacher-day.",
  },
  { name: "Shifts", description: "Staff shifts and assignments." },
  {
    name: "Roles",
    description: "Roles the office writes, and what each one reaches.",
  },
  { name: "Assessments", description: "Kids assessments, trials, scoring." },
  { name: "Skills", description: "Skill definitions (assessment types)." },
  { name: "Tasks", description: "Tasks / Goals under skills." },
  {
    name: "Incidents",
    description: "Injury reports with multi-party e-signature workflow.",
  },
  { name: "Seizures", description: "Per-kid seizure tracking logs." },
  {
    name: "School Calendar",
    description: "School calendar, special days, custom-event legend.",
  },
  {
    name: "Documents",
    description: "Forms & document requests with e-signatures.",
  },
  { name: "Notes", description: "Teacher↔parent notes, approval, likes." },
  {
    name: "Media",
    description: "Student photo posts, approvals, comments, likes.",
  },
  {
    name: "Questionnaire",
    description: "Dynamic questionnaires and user responses.",
  },
  { name: "Notifications", description: "In-app notification center." },
  {
    name: "Messages",
    description: "Direct messaging (contacts, threads, send).",
  },
  { name: "Group Messages", description: "Staff group chats and membership." },
  {
    name: "Conversations",
    description: "Conversation metadata (groups, type).",
  },
  {
    name: "Jobs",
    description: "Public job postings and applications (vacancies).",
  },
  {
    name: "Fundraising",
    description: "Donations / fundraising artifacts (invoices).",
  },
  {
    name: "System",
    description: "Health checks, file uploads, webhooks, cron jobs.",
  },
];
