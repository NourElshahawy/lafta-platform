// One-time setup for a local or test database. Needs a superuser connection
// (ADMIN_DATABASE_URL). Creates the two roles and the database:
//   lafta_owner  owns the tables and runs migrations
//   lafta_app    what the app connects as; cannot bypass row level security
//
// In production the same roles are created once by hand or by the hosting
// provider's console; this script is for development and CI.
import { Client } from "pg";

export async function bootstrap(opts: {
  adminUrl: string;
  dbName: string;
  ownerPassword: string;
  appPassword: string;
  reset?: boolean;
}) {
  const admin = new Client({ connectionString: opts.adminUrl });
  await admin.connect();
  try {
    const q = (sql: string) => admin.query(sql);
    const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

    if (opts.reset) await q(`DROP DATABASE IF EXISTS ${ident(opts.dbName)} WITH (FORCE)`);

    for (const [role, pw] of [
      ["lafta_owner", opts.ownerPassword],
      ["lafta_app", opts.appPassword],
    ] as const) {
      const exists = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      if (exists.rowCount === 0) {
        await q(`CREATE ROLE ${role} LOGIN PASSWORD ${lit(pw)} NOSUPERUSER NOBYPASSRLS`);
      }
    }

    const db = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [opts.dbName]);
    if (db.rowCount === 0) {
      await q(`CREATE DATABASE ${ident(opts.dbName)} OWNER lafta_owner`);
    }
  } finally {
    await admin.end();
  }
}

if (process.argv[1] && process.argv[1].endsWith("bootstrap-db.ts")) {
  const adminUrl = process.env.ADMIN_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
  bootstrap({
    adminUrl,
    dbName: process.env.DB_NAME ?? "lafta",
    ownerPassword: process.env.OWNER_PASSWORD ?? "lafta_owner",
    appPassword: process.env.APP_PASSWORD ?? "lafta_app",
    reset: process.argv.includes("--reset"),
  })
    .then(() => console.log("database ready"))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
