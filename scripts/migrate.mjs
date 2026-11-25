/**
 * Applies the schema changes in `prisma/sql/` to whatever `DATABASE_URL` points at.
 *
 *     npm run db:migrate
 *
 * The portal reads a database it does not own: the schema is introspected
 * (`prisma db pull`), never generated, so each change is a hand-written `.sql`
 * file. That worked while there was one database, and stopped working the day
 * there were two — a laptop with every change and an RDS instance ten files
 * behind, where the app fell over on the first table that was not there.
 *
 * What it does, in order:
 *
 *   1. Makes `schema_migrations` if it is missing — one row per file applied.
 *   2. Runs the files not yet recorded, in filename order, statement by statement.
 *   3. Records each file the moment it finishes.
 *
 * Hence the number in each filename. Order is the whole contract — a file that
 * fills a table has to run after the one that creates it — and the names alone
 * did not carry it: `goal-day-status-words` sorts before `goal-engine`, so on a
 * database that did not already have the table the run stopped there. It never
 * showed up on a laptop where everything existed, only on the empty one.
 *
 * Safe to run twice, and safe on a database that already has the changes but
 * no record of them: "table exists", "duplicate column" and "duplicate key"
 * mean the change is already in place, so they are counted as done rather than
 * treated as failures. Nothing here drops a table or rewrites a row.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mariadb from "mariadb";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SQL_DIR = path.join(HERE, "..", "prisma", "sql");

/** MySQL's way of saying "this change is already here". */
const ALREADY_THERE = new Set([
  1050, // table exists
  1060, // duplicate column
  1061, // duplicate key name
  1091, // can't drop; doesn't exist
]);

/**
 * The statements in a file, without its comments.
 *
 * Each file is plain DDL — no stored procedures, no semicolons inside strings —
 * so splitting on `;` is enough, and simpler than carrying a parser.
 */
function statements(sql) {
  return sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function connectionFrom(url) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.slice(1),
    connectTimeout: 20_000,
    // DDL is slow on a large table; give it room rather than a half-applied file.
    socketTimeout: 300_000,
  };
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }

  const config = connectionFrom(url);
  const db = await mariadb.createConnection(config);
  console.log(`Connected to ${config.database} on ${config.host}`);

  /*
   * One at a time, however many containers start at once.
   *
   * A deploy brings up two tasks together and each would run this; two clients
   * issuing the same `ALTER TABLE` at the same moment is how a half-applied
   * schema happens. The first to arrive holds the lock and does the work, the
   * rest wait and then find nothing left to do.
   */
  const [lock] = await db.query(
    "SELECT GET_LOCK('superschool_migrate', 120) AS ok",
  );
  if (Number(lock.ok) !== 1) {
    console.error("Another migration is running and did not finish in time.");
    await db.end();
    process.exit(1);
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       VARCHAR(255) NOT NULL PRIMARY KEY,
      applied_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const done = new Set(
    (await db.query("SELECT name FROM schema_migrations")).map((r) => r.name),
  );
  const files = readdirSync(SQL_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  let applied = 0;
  for (const file of files) {
    if (done.has(file)) {
      console.log(`  skip     ${file}`);
      continue;
    }

    process.stdout.write(`  apply    ${file} … `);
    const parts = statements(readFileSync(path.join(SQL_DIR, file), "utf8"));
    let existing = 0;

    for (const statement of parts) {
      try {
        await db.query(statement);
      } catch (error) {
        if (ALREADY_THERE.has(error.errno)) {
          existing += 1;
          continue;
        }
        console.log("failed");
        console.error(`\n${statement}\n\n${error.message}`);
        await db.end();
        process.exit(1);
      }
    }

    await db.query("INSERT INTO schema_migrations (name) VALUES (?)", [file]);
    applied += 1;
    console.log(
      existing > 0
        ? `done (${parts.length - existing} new, ${existing} already there)`
        : `done (${parts.length} statements)`,
    );
  }

  console.log(
    applied === 0
      ? "\nNothing to do — the database is up to date."
      : `\n${applied} file${applied === 1 ? "" : "s"} applied.`,
  );
  await db.query("SELECT RELEASE_LOCK('superschool_migrate')");
  await db.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
