/**
 * Assessment scoring — ports the legacy AssessmentController/TaskController scoring
 * (PHASE_5_PLAN §5a.2). Codes map to marks; a KidsAssessment score is the sum of its
 * trials' marks divided by a FIXED 3 (max 3 trials per code), rounded.
 */
import { ASSESSMENT_CODES } from "@/config/constants";

export type AssessmentCode = (typeof ASSESSMENT_CODES)[number];

/** Legacy code → marks mapping (IND=100, GP=80, VP=60, PP=40, FP=20). */
export const ASSESSMENT_MARKS: Record<AssessmentCode, number> = {
  IND: 100,
  GP: 80,
  PP: 40,
  VP: 60,
  FP: 20,
};

/** Max trials per code per KidsAssessment (legacy cap). Also the score denominator. */
export const TRIAL_DENOMINATOR = 3;

export function isAssessmentCode(v: unknown): v is AssessmentCode {
  return (
    typeof v === "string" && (ASSESSMENT_CODES as readonly string[]).includes(v)
  );
}

/** Marks for a code (0 for unknown codes). */
export function marksForCode(code: string | null | undefined): number {
  return code && isAssessmentCode(code) ? ASSESSMENT_MARKS[code] : 0;
}

/** Numeric score for a KidsAssessment: round(sum(trialMarks) / 3). */
export function assessmentScore(trialMarksSum: number): number {
  return Math.round(trialMarksSum / TRIAL_DENOMINATOR);
}

/** Score as a percentage string, e.g. "60%" (or "0%"). */
export function assessmentScorePct(trialMarksSum: number): string {
  return `${assessmentScore(trialMarksSum)}%`;
}
