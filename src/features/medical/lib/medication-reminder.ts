/**
 * Whether a medication's reminder is due this minute.
 *
 * The reminder goes five minutes ahead. It used to fire only on that exact
 * minute, so one late or missed run of the scheduler cost the child's teacher
 * that day's reminder altogether. Any minute in the five before the dose now
 * counts, and the job sends it once a day (`medicationReminderKey`).
 *
 * Minutes are since midnight; the arithmetic wraps, so a 00:03 dose is
 * reminded at 23:58.
 */
export const REMINDER_LEAD_MINUTES = 5;

export function isMedicationReminderDue(
  doseMinutes: number,
  nowMinutes: number,
): boolean {
  const ahead = (doseMinutes - nowMinutes + 1440) % 1440;
  return ahead <= REMINDER_LEAD_MINUTES;
}

/** One reminder per medication per school day. */
export function medicationReminderKey(medId: number, day: string): string {
  return `medication:${medId}:${day}`;
}
