// Makes sure the browser checks' own database exists and has every migration.
//
//   LAFTA_CHECKS_DB=lafta_acceptance_checks_p2 npx tsx scripts/browser/checks-db.ts
//
// It needs ADMIN_DATABASE_URL (to create the database when it is missing) and OWNER_DATABASE_URL
// (to migrate it); only the database name in them is replaced. It never drops, empties or resets
// anything: an existing database is only migrated forward. It refuses every name except
// lafta_acceptance_checks…, so it cannot touch lafta, lafta_test, a demo or a review database.
import { bootstrap } from "../bootstrap-db";
import { migrate } from "../migrate";

const CHECKS_DB = /^lafta_acceptance_checks(_[a-z0-9]+)?$/;

async function main() {
  const db = process.env.LAFTA_CHECKS_DB ?? "lafta_acceptance_checks";
  if (!CHECKS_DB.test(db)) throw new Error(`refusing "${db}": only a database named lafta_acceptance_checks…`);
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) throw new Error("refusing to run in a production environment");
  const admin = process.env.ADMIN_DATABASE_URL;
  const owner = process.env.OWNER_DATABASE_URL;
  if (!admin || !owner) throw new Error("ADMIN_DATABASE_URL and OWNER_DATABASE_URL are needed");
  const o = new URL(owner);
  await bootstrap({ adminUrl: admin, dbName: db, ownerPassword: decodeURIComponent(o.password), appPassword: "lafta_app" });
  o.pathname = `/${db}`;
  let applied = 0;
  await migrate(o.toString(), () => { applied++; });
  console.log(`${db}: ready (${applied} migration${applied === 1 ? "" : "s"} applied now)`);
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
