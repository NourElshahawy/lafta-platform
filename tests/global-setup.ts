// Creates a fresh test database, runs every migration, and points the tests
// at it as the app role (which cannot bypass row level security).
import { bootstrap } from "../scripts/bootstrap-db";
import { migrate } from "../scripts/migrate";

export default async function setup() {
  const host = process.env.PGHOST ?? "localhost";
  const port = process.env.PGPORT ?? "5432";
  const adminUrl = process.env.ADMIN_DATABASE_URL ?? `postgres://postgres:postgres@${host}:${port}/postgres`;
  const dbName = "lafta_test";
  await bootstrap({ adminUrl, dbName, ownerPassword: "lafta_owner", appPassword: "lafta_app", reset: true });
  await migrate(`postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`, () => {});
  process.env.DATABASE_URL = `postgres://lafta_app:lafta_app@${host}:${port}/${dbName}`;
  process.env.OWNER_DATABASE_URL = `postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`;
}
