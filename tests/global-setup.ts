// Creates a fresh test database, runs every migration, and points the tests
// at it as the app role (which cannot bypass row level security).
import { bootstrap } from "../scripts/bootstrap-db";
import { Client } from "pg";
import { migrate } from "../scripts/migrate";
import { testDbName } from "./test-db";

export default async function setup() {
  const host = process.env.PGHOST ?? "localhost";
  const port = process.env.PGPORT ?? "5432";
  const adminUrl = process.env.ADMIN_DATABASE_URL ?? `postgres://postgres:postgres@${host}:${port}/postgres`;
  const dbName = testDbName(); // refuses any name but lafta_test…
  await bootstrap({ adminUrl, dbName, ownerPassword: "lafta_owner", appPassword: "lafta_app", reset: true });
  await migrate(`postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`, () => {});
  // The tests connect where they think they do, as a role that cannot bypass row-level security.
  const app = new Client({ connectionString: `postgres://lafta_app:lafta_app@${host}:${port}/${dbName}` });
  await app.connect();
  try {
    const r = await app.query<{ db: string; su: boolean; bypass: boolean }>(
      "SELECT current_database() AS db, rolsuper AS su, rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user",
    );
    const me = r.rows[0]!;
    if (me.db !== dbName || me.su || me.bypass) throw new Error(`the test connection is not the isolated app role on ${dbName}`);
  } finally {
    await app.end();
  }
  process.env.DATABASE_URL = `postgres://lafta_app:lafta_app@${host}:${port}/${dbName}`;
  process.env.OWNER_DATABASE_URL = `postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`;
}
