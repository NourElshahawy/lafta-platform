// Upgrading a database that already has organizations must give them what a
// new organization gets (accounts, warehouse, permissions). Tables force row
// level security even for their owner, so a migration that forgets to lift it
// silently skips existing organizations; this test catches that.
import { afterAll, describe, expect, it } from "vitest";
import { upgradeDbName } from "./test-db";
import { Client } from "pg";
import { bootstrap } from "../scripts/bootstrap-db";
import { migrate } from "../scripts/migrate";

const host = process.env.PGHOST ?? "localhost";
const port = process.env.PGPORT ?? "5432";
const adminUrl = process.env.ADMIN_DATABASE_URL ?? `postgres://postgres:postgres@${host}:${port}/postgres`;
const dbName = upgradeDbName("test"); // dropped and rebuilt: derived from the isolated test database (tests/test-db.ts)
const ownerUrl = `postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`;
const superUrl = adminUrl.replace(/\/[^/]*$/, `/${dbName}`);

describe("upgrading a database with import batches (phase 3)", () => {
  it("0050: import batches made before it had their kind chosen by the person, so they count as confirmed (checked or not)", async () => {
    const su2 = new Client({ connectionString: superUrl });
    await bootstrap({ adminUrl, dbName, ownerPassword: "lafta_owner", appPassword: "lafta_app", reset: true });
    await migrate(ownerUrl, () => {}, "0049_import_wave1.sql");
    await su2.connect();
    try {
      const orgId = (await su2.query<{ id: string }>("INSERT INTO organizations (name, business_type) VALUES ('استيراد قديم', 'retail') RETURNING id")).rows[0]!.id;
      const userId = (await su2.query<{ id: string }>("INSERT INTO users (email, name) VALUES ('old-import@example.com', 'قديم') RETURNING id")).rows[0]!.id;
      const batch = (status: string) => su2.query<{ id: string }>(
        `INSERT INTO import_batches (org_id, kind, created_by, file_name, file_sha256, file_bytes, file_format, header, row_count, status, checked_at)
         VALUES ($1, 'customers', $2, 'old.csv', repeat('a', 64), 10, 'csv', '["الاسم"]', 1, $3, CASE WHEN $3 = 'checked' THEN now() END) RETURNING id`,
        [orgId, userId, status],
      ).then((r) => r.rows[0]!.id);
      const checked = await batch("checked");
      const uploaded = await batch("uploaded");

      await migrate(ownerUrl, () => {});

      const rows = await su2.query<{ id: string; kind_confirmed: boolean; status: string }>("SELECT id, kind_confirmed, status FROM import_batches WHERE org_id = $1", [orgId]);
      expect(Object.fromEntries(rows.rows.map((r) => [r.id, [r.status, r.kind_confirmed]]))).toEqual({ [checked]: ["checked", true], [uploaded]: ["uploaded", true] });
      // FORCE is back after the backfill.
      expect((await su2.query("SELECT relforcerowsecurity FROM pg_class WHERE relname = 'import_batches'")).rows).toEqual([{ relforcerowsecurity: true }]);
    } finally {
      await su2.end();
    }
  });
});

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
    // Return accounts and the owner's return, price and discount permissions.
    expect((await su.query("SELECT code FROM accounts WHERE org_id = $1 AND code IN ('2103', '4103', '5110', '5111')", [orgId])).rowCount).toBe(4);
    expect((await su.query(
      "SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.org_id = $1 AND rp.permission IN ('return.approve', 'return.refund', 'price.manage', 'price.override', 'discount.give')",
      [orgId],
    )).rowCount).toBe(5);
    // Opening balances: an equity account, for a company that existed before it (migration 0029).
    expect((await su.query("SELECT name_ar, type FROM accounts WHERE org_id = $1 AND code = '3102'", [orgId])).rows).toEqual([{ name_ar: "أرصدة افتتاحية", type: "equity" }]);
    // Customers' purchase credit: a liability account, for a company that existed before it (migration 0032).
    expect((await su.query("SELECT name_ar, type FROM accounts WHERE org_id = $1 AND code = '2104'", [orgId])).rows).toEqual([{ name_ar: "رصيد مشتريات للعملاء", type: "liability" }]);
    // Selling on credit (phase 2): the owner; an admin role made later gets it from the role catalog.
    expect((await su.query("SELECT r.key FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.org_id = $1 AND rp.permission = 'sale.credit'", [orgId])).rows.map((x) => x.key)).toEqual(["owner"]);
    // Paying beyond the book balance: the owner only.
    expect((await su.query(
      "SELECT r.key FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.org_id = $1 AND rp.permission = 'payment.overdraw'", [orgId],
    )).rows.map((x) => x.key)).toEqual(["owner"]);
    expect((await su.query("SELECT 1 FROM funds_settings WHERE org_id = $1", [orgId])).rowCount).toBe(0);
    // Returns do not post for an existing company until its policy is approved.
    expect((await su.query("SELECT 1 FROM return_settings WHERE org_id = $1", [orgId])).rowCount).toBe(0);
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
    // Existing branches keep serving customers in every product, as before the product-branch links existed.
    const links = await su.query<{ product: string; status: string }>("SELECT product, status FROM product_branches WHERE org_id = $1 ORDER BY product", [orgId]);
    expect(links.rows).toEqual(["booking", "marketplace", "store", "website"].map((product) => ({ product, status: "active" })));
    // Old business types are still valid.
    expect((await su.query("SELECT business_type FROM organizations WHERE id = $1", [orgId])).rows[0]).toEqual({ business_type: "salon" });
  });

});
