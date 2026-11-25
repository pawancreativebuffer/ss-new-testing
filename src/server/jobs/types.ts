/** Result of running one background job (Phase 11). Returned by the cron endpoint as JSON. */
export interface JobResult {
  job: string;
  /** How many records the job acted on (notifications sent, rows synced, emails sent…). */
  processed: number;
  /** Optional human-readable detail / counters for observability. */
  details?: Record<string, unknown>;
}
