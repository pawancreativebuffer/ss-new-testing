/**
 * Whether a child may still be dropped off.
 *
 * The cut-off hour is included: at ten o'clock exactly a parent is still in
 * time, and from one minute past they are not. Kept on its own line so the rule
 * can be tested without waiting for a clock to come round.
 */
export function deriveDropOpen(
  hourNow: number,
  minuteNow: number,
  cutoffHour: number,
): boolean {
  return hourNow * 60 + minuteNow <= cutoffHour * 60;
}
