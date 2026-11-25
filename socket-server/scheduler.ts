/**
 * Background-job scheduler.
 *
 * The jobs themselves live in the web app behind `POST /api/cron/<job>` (see
 * `src/server/jobs/index.ts`). Something has to call them on time, and this
 * process is the one that is always running, so it does — no EventBridge rules,
 * no cron container, nothing to set up in AWS.
 *
 * It calls the endpoint over HTTP instead of importing the jobs because the jobs
 * are Next server code (`server-only`, `@/` imports) that this image does not
 * carry; the web app already runs them, with its own env and logging.
 *
 * Only one process may schedule. A deploy starts the new task before the old one
 * stops, so for a few minutes there are two of these — and two schedulers would
 * send every notification twice. The one holding the MySQL lock
 * `superschool_scheduler` schedules; any other waits and takes over when the
 * holder's connection closes, which MySQL notices the moment the process exits.
 *
 * Nothing extra to configure. Each call carries a two-minute JWT signed with the
 * `AUTH_SECRET` both services already share (`tokenUse: "cron"`, checked in
 * `src/server/jobs/auth.ts`). The web app's address is the `NEXT_PUBLIC_APP_URL`
 * the image was built with (copied into `CRON_BASE_URL` by the Dockerfile); a
 * task env `CRON_BASE_URL` overrides it.
 */
import { SignJWT } from "jose";
import mariadb from "mariadb";

const LOCK_NAME = "superschool_scheduler";
/** How often a waiting process asks for the lock. Bounds the gap at a handover. */
const STANDBY_RETRY_MS = 10_000;
/** A run that takes longer than this is abandoned; the next tick tries again. */
const RUN_TIMEOUT_MS = 5 * 60_000;
const TIME_ZONE = "America/New_York";

type Schedule =
  | { job: string; everyMinutes: number }
  | { job: string; at: `${number}:${number}` };

/** Every job and when it runs, in school time (ET). Mirrors `src/server/jobs/index.ts`. */
const SCHEDULES: Schedule[] = [
  { job: "queued-notifications", everyMinutes: 1 },
  { job: "medications", everyMinutes: 1 },
  { job: "message-reminders", everyMinutes: 5 },
  { job: "pending-messages", everyMinutes: 10 },
  { job: "events-reminders", at: "06:00" },
  { job: "shift-overdue", at: "08:00" },
  { job: "shift-upcoming", at: "08:00" },
  { job: "sync-phones", at: "03:00" },
  { job: "goal-reminders", at: "15:30" },
];

/** Minutes since midnight in ET, so daylight saving moves with the school's clock. */
function minuteOfDayEt(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  return hour * 60 + minute;
}

function isDue(schedule: Schedule, minute: number): boolean {
  if ("everyMinutes" in schedule) return minute % schedule.everyMinutes === 0;
  const [h, m] = schedule.at.split(":").map(Number);
  return minute === (h ?? 0) * 60 + (m ?? 0);
}

function connectionFrom(url: string): mariadb.ConnectionConfig {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.slice(1),
    connectTimeout: 20_000,
  };
}

export function startScheduler(env: Record<string, string>): void {
  /*
   * On wherever the image runs, off on a laptop.
   *
   * The deployed task runs with `NODE_ENV=production` (set in the Dockerfile),
   * so the jobs start with the socket and nothing has to be set on the task. A
   * local run is left off, so working on the socket does not text families from
   * a developer's machine. `SCHEDULER_ENABLED=false` on the task turns it off
   * again without a rebuild; `SCHEDULER_ENABLED=true` turns it on locally.
   */
  const enabled =
    env.SCHEDULER_ENABLED === "true" ||
    (env.NODE_ENV === "production" && env.SCHEDULER_ENABLED !== "false");
  if (!enabled) {
    console.warn("[scheduler] off — set SCHEDULER_ENABLED=true to run jobs");
    return;
  }
  const authSecret = env.AUTH_SECRET;
  const baseUrl = (env.CRON_BASE_URL ?? env.NEXT_PUBLIC_APP_URL ?? "").replace(
    /\/+$/,
    "",
  );
  const databaseUrl = env.DATABASE_URL;
  if (!authSecret || !baseUrl || !databaseUrl) {
    console.warn(
      "[scheduler] off — no web app address (CRON_BASE_URL) to call background jobs on",
    );
    return;
  }
  const signingKey = new TextEncoder().encode(authSecret);

  let conn: mariadb.Connection | null = null;
  let tickTimer: ReturnType<typeof setTimeout> | null = null;
  const running = new Set<string>();

  async function run(job: string) {
    // A slow run is not started again on top of itself.
    if (running.has(job)) return;
    running.add(job);
    try {
      const token = await new SignJWT({ tokenUse: "cron" })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setIssuedAt()
        .setExpirationTime("2m")
        .sign(signingKey);
      const res = await fetch(`${baseUrl}/api/cron/${job}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(RUN_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.error(`[scheduler] ${job} → ${res.status}`, await res.text());
      }
    } catch (err) {
      console.error(`[scheduler] ${job} failed`, (err as Error).message);
    } finally {
      running.delete(job);
    }
  }

  /** True while this connection still holds the lock — checked before every tick. */
  async function stillLeader(): Promise<boolean> {
    if (!conn) return false;
    try {
      const [row] = await conn.query(
        "SELECT IS_USED_LOCK(?) = CONNECTION_ID() AS mine",
        [LOCK_NAME],
      );
      return Number(row?.mine) === 1;
    } catch {
      return false;
    }
  }

  function scheduleTick() {
    // A second past each minute, so `now` is safely inside the minute it names.
    const now = Date.now();
    const wait = 60_000 - (now % 60_000) + 1_000;
    tickTimer = setTimeout(tick, wait);
  }

  async function tick() {
    if (!(await stillLeader())) {
      console.warn("[scheduler] lost the lock — standing by");
      stepDown();
      return;
    }
    const minute = minuteOfDayEt(new Date());
    for (const schedule of SCHEDULES) {
      if (isDue(schedule, minute)) void run(schedule.job);
    }
    scheduleTick();
  }

  function stepDown() {
    if (tickTimer) clearTimeout(tickTimer);
    tickTimer = null;
    const old = conn;
    conn = null;
    old?.destroy();
    setTimeout(tryLead, STANDBY_RETRY_MS);
  }

  async function tryLead() {
    try {
      const c = await mariadb.createConnection(connectionFrom(databaseUrl!));
      const [row] = await c.query("SELECT GET_LOCK(?, 0) AS ok", [LOCK_NAME]);
      if (Number(row?.ok) !== 1) {
        await c.end();
        setTimeout(tryLead, STANDBY_RETRY_MS);
        return;
      }
      conn = c;
      // A dropped connection has already released the lock on the server side.
      c.on("error", () => {
        if (conn === c) {
          console.warn("[scheduler] database connection lost — standing by");
          stepDown();
        }
      });
      // eslint-disable-next-line no-console -- handover log, server terminal only
      console.log("[scheduler] holding the lock — running background jobs");
      scheduleTick();
    } catch (err) {
      console.error(
        "[scheduler] could not reach the database",
        (err as Error).message,
      );
      setTimeout(tryLead, STANDBY_RETRY_MS);
    }
  }

  void tryLead();
}
