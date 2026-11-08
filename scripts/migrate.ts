// Applies db/migrations/*.sql in name order, each in its own transaction,
// as the owner role (OWNER_DATABASE_URL). Applied files are recorded in
// schema_migrations and skipped next time.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";

const MIGRATIONS_DIR = path.join(__dirname, "..", "db", "migrations");

/** upTo: stop after this file (used by the upgrade test to build an older schema). */
export async function migrate(ownerUrl: string, log = console.log, upTo?: string) {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Set(
      (await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (upTo !== undefined && file > upTo) break;
      if (done.has(file)) continue;
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        log(`applied ${file}`);
      } catch (e) {
        await client.query("ROLLBACK");
        throw new Error(`migration ${file} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && process.argv[1].endsWith("migrate.ts")) {
  const url = process.env.OWNER_DATABASE_URL ?? "postgres://lafta_owner:lafta_owner@localhost:5432/lafta";
  migrate(url).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
