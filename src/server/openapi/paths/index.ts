/**
 * Aggregates every per-module `PathsObject` into the single `paths` map for the
 * OpenAPI document. Module path keys are disjoint, so a shallow spread is sufficient.
 */
import type { PathsObject } from "../types";
import { assessmentsPaths } from "./assessments";
import { assignmentsPaths } from "./assignments";
import { attendancePaths } from "./attendance";
import { authPaths } from "./auth";
import { calendarPaths } from "./calendar";
import { documentsPaths } from "./documents";
import { incidentsPaths } from "./incidents";
import { jobsPaths } from "./jobs";
import { mediaPaths } from "./media";
import { messagesPaths } from "./messages";
import { notesPaths } from "./notes";
import { notificationsPaths } from "./notifications";
import { parentsPaths } from "./parents";
import { payrollPaths } from "./payroll";
import { profilePaths } from "./profile";
import { questionnairePaths } from "./questionnaire";
import { rolesPaths } from "./roles";
import { roomsPaths } from "./rooms";
import { seizuresPaths } from "./seizures";
import { shiftsPaths } from "./shifts";
import { skillsPaths } from "./skills";
import { staffPaths } from "./staff";
import { studentsPaths } from "./students";
import { systemPaths } from "./system";
import { tasksPaths } from "./tasks";

export const allPaths: PathsObject = {
  ...authPaths,
  ...profilePaths,
  ...studentsPaths,
  ...parentsPaths,
  ...staffPaths,
  ...rolesPaths,
  ...assignmentsPaths,
  ...roomsPaths,
  ...attendancePaths,
  ...payrollPaths,
  ...shiftsPaths,
  ...assessmentsPaths,
  ...skillsPaths,
  ...tasksPaths,
  ...incidentsPaths,
  ...seizuresPaths,
  ...calendarPaths,
  ...documentsPaths,
  ...notesPaths,
  ...mediaPaths,
  ...questionnairePaths,
  ...notificationsPaths,
  ...messagesPaths,
  ...jobsPaths,
  ...systemPaths,
};
