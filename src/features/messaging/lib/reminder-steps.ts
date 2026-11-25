/**
 * Which "you have pending messages" push a person is due for a chat.
 *
 * An hour after a message lands unread, they are told once; an hour after that,
 * once more; and then nothing. Two asks are a reminder, a third is nagging, and
 * the badge on the app can do the waiting after that. A new message in the
 * chat starts the two over — it is something new they have not been told about.
 *
 * Kept apart from the job so the rule can be read and tested on its own.
 */

/** How long a message waits before the first push, and between the two. */
export const REMINDER_GAP_MINUTES = 60;

/** How many pushes one unread message gets. */
export const REMINDER_STEPS = 2;

/** What was last sent to one person about one chat. */
export interface ReminderMark {
  /** When the chat's last message was written, in ms — what the step was about. */
  at: number;
  /** How many of the pushes for that message have gone. */
  step: number;
}

/**
 * The step due now, or 0 when nothing is due.
 *
 * `lastMessageAt` is the chat's last message, `mark` what was last sent to this
 * person about it. A mark for an older message does not count: that cycle is
 * over, and this message gets its own two.
 */
export function dueReminderStep(
  lastMessageAt: number,
  now: number,
  mark: ReminderMark | null | undefined,
): number {
  const waited = now - lastMessageAt;
  if (waited < 0) return 0;
  const reached = Math.min(
    REMINDER_STEPS,
    Math.floor(waited / (REMINDER_GAP_MINUTES * 60_000)),
  );
  if (reached <= 0) return 0;
  const sent = mark && mark.at === lastMessageAt ? mark.step : 0;
  return reached > sent ? reached : 0;
}
