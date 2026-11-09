// Upgrading a database that already has organizations must give them what a
// new organization gets (accounts, warehouse, permissions). Tables force row
// level security even for their owner, so a migration that forgets to lift it
// silently skips existing organizations; this test catches that.
import { afterAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { bootstrap } from "../scripts/bootstrap-db";
import { migrate } from "../scripts/migrate";

const host = process.env.PGHOST ?? "localhost";
const port = process.env.PGPORT ?? "5432";
const adminUrl = process.env.ADMIN_DATABASE_URL ?? `postgres://postgres:postgres@${host}:${port}/postgres`;
const dbName = "lafta_upgrade_test";
const ownerUrl = `postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`;
const superUrl = adminUrl.replace(/\/[^/]*$/, `/${dbName}`);

describe("upgrading an existing database", () => {
  const su = new Client({ connectionString: superUrl });
  afterAll(() => su.end());

  it("migrations backfill accounts, a warehouse, permissions, a trial and the scheduler for organizations that already exist", async () => {
    await bootstrap({ adminUrl, dbName, ownerPassword: "lafta_owner", appPassword: "lafta_app", reset: true });
    await migrate(ownerUrl, () => {}, "0003_crm.sql");

    await su.connect();
    const org = await su.query<{ id: string }>("INSERT INTO organizations (name, business_type) VALUES ('قديمة', 'salon') RETURNING id");
    const orgId = org.rows[0]!.id;
    await su.query("INSERT INTO branches (org_id, name) VALUES ($1, 'الفرع الرئيسي')", [orgId]);
    await su.query("INSERT INTO roles (org_id, key, name_ar, name_en, is_system) VALUES ($1, 'owner', 'المالك', 'Owner', true)", [orgId]);

    await migrate(ownerUrl, () => {});

    const accounts = await su.query("SELECT code FROM accounts WHERE org_id = $1 AND code IN ('1301', '2101', '4102', '5102', '1501', '5201', '5107', '5108', '5109')", [orgId]);
    expect(accounts.rowCount).toBe(9);
    const wh = await su.query("SELECT 1 FROM warehouses WHERE org_id = $1", [orgId]);
    expect(wh.rowCount).toBe(1);
    const perms = await su.query(
      "SELECT rp.permission FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.org_id = $1 AND rp.permission IN ('inventory.view', 'reports.view', 'pos.sell', 'payroll.approve', 'ops.view', 'ops.manage', 'store.manage', 'site.manage', 'market.manage', 'expense.record', 'integrations.manage')",
      [orgId],
    );
    expect(perms.rowCount).toBe(11);
    const sub = await su.query<{ plan: string; status: string }>("SELECT plan, status FROM subscriptions WHERE org_id = $1", [orgId]);
    expect(sub.rows).toEqual([{ plan: "trial", status: "trialing" }]);
    const due = await su.query("SELECT 1 FROM scheduler_directory WHERE org_id = $1", [orgId]);
    expect(due.rowCount).toBe(1);
  });
});
