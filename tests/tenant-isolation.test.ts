import { describe, expect, it } from "vitest";
import { as, newOrg, newUser, ownerPool, seedCatalog, futureSlot } from "./helpers";
import { createBooking } from "@/modules/booking/service";
import { issueInvoiceForBooking } from "@/modules/billing/service";
import { withOrg } from "@/server/kernel/db";

describe("tenant isolation (row level security)", () => {
  it("every table with an org_id column has RLS enabled and forced", async () => {
    const r = await ownerPool.query<{ table_name: string; rls: boolean; forced: boolean }>(`
      SELECT c.relname AS table_name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
       WHERE n.nspname = 'public' AND c.relkind = 'r'`);
    expect(r.rows.length).toBeGreaterThan(15);
    const unprotected = r.rows.filter((t) => !t.rls || !t.forced).map((t) => t.table_name);
    expect(unprotected).toEqual([]);
  });

  it("even the table owner sees nothing without an organization set", async () => {
    await newOrg("Org Hidden");
    const r = await ownerPool.query("SELECT count(*)::int AS n FROM organizations");
    expect(r.rows[0].n).toBe(0);
  });

  it("the app role cannot bypass RLS and owns no tables", async () => {
    const role = await ownerPool.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'lafta_app'");
    expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const owned = await ownerPool.query(
      "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'lafta_app'",
    );
    expect(owned.rows[0].n).toBe(0);
  });

  it("organization A cannot read, change or delete organization B's rows in any table", async () => {
    const a = await newOrg("Org A");
    const b = await newOrg("Org B");
    const catB = await seedCatalog(b);
    await seedCatalog(a);
    await as(b.owner, b.orgId, (tx, ctx) =>
      createBooking(tx, ctx, { branchId: b.branchId, ...catB, startsAt: futureSlot(0, 9) }),
    );

    const tables = await ownerPool.query<{ t: string }>(`
      SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id'
       WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`);
    // Directory tables (store, site, portal, scheduler, invitation) are readable by anyone on
    // purpose: they map an address or a due time to an organization id and hold
    // nothing else. Writing to them is still limited to the own organization.
    const directories = tables.rows.filter(({ t }) => t.endsWith("_directory")).map(({ t }) => t);
    expect(directories.sort()).toEqual(["invitation_directory", "portal_directory", "product_directory", "scheduler_directory", "site_directory", "store_directory"]);
    tables.rows = tables.rows.filter(({ t }) => !t.endsWith("_directory"));

    await as(a.owner, a.orgId, async (tx) => {
      for (const { t } of tables.rows) {
        const seen = await tx.query(`SELECT count(*)::int AS n FROM ${t} WHERE org_id = $1`, [b.orgId]);
        expect(seen.rows[0].n, `rows of B visible in ${t}`).toBe(0);
      }
      // memberships and organizations have their own read rule; check them directly
      const orgs = await tx.query("SELECT id FROM organizations WHERE id = $1", [b.orgId]);
      expect(orgs.rowCount).toBe(0);

      const upd = await tx.query("UPDATE services SET price = 1 WHERE org_id = $1", [b.orgId]);
      expect(upd.rowCount).toBe(0);
      const del = await tx.query("DELETE FROM customers WHERE org_id = $1", [b.orgId]);
      expect(del.rowCount).toBe(0);
    });

    // B's data is untouched
    const check = await as(b.owner, b.orgId, (tx) => tx.query("SELECT price FROM services WHERE org_id = $1", [b.orgId]));
    expect(Number(check.rows[0].price)).toBe(100000);
  });

  it("organization A cannot insert a row that claims to belong to B", async () => {
    const a = await newOrg("Org A2");
    const b = await newOrg("Org B2");
    await expect(
      as(a.owner, a.orgId, (tx) =>
        tx.query("INSERT INTO customers (org_id, name) VALUES ($1, 'intruder')", [b.orgId]),
      ),
    ).rejects.toThrow(/row-level security|rejected/);
  });

  it("organization A cannot point its records at B's records", async () => {
    const a = await newOrg("Org A3");
    const b = await newOrg("Org B3");
    const catA = await seedCatalog(a);
    const catB = await seedCatalog(b);
    // A's booking with B's customer: the composite foreign key (org_id, id) has no match.
    await expect(
      as(a.owner, a.orgId, (tx, ctx) =>
        createBooking(tx, ctx, { branchId: a.branchId, ...catA, customerId: catB.customerId, startsAt: futureSlot(1, 9) }),
      ),
    ).rejects.toThrow();
    // A cannot invoice B's booking: it is invisible, so it is "not found".
    const bookingB = await as(b.owner, b.orgId, (tx, ctx) =>
      createBooking(tx, ctx, { branchId: b.branchId, ...catB, startsAt: futureSlot(1, 10) }),
    );
    await expect(as(a.owner, a.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, bookingB))).rejects.toThrow(
      /not found/,
    );
  });

  it("a user who is not a member cannot enter the organization", async () => {
    const a = await newOrg("Org A4");
    const stranger = await newUser("Stranger");
    await expect(withOrg(stranger.id, a.orgId, async () => "in")).rejects.toMatchObject({ code: "not_member" });
  });

  it("outside an organization, no organization data is visible", async () => {
    const a = await newOrg("Org A5");
    await seedCatalog(a);
    const { withUser } = await import("@/server/kernel/db");
    const n = await withUser(null, (tx) => tx.query("SELECT count(*)::int AS n FROM services"));
    expect(n.rows[0].n).toBe(0);
  });
});
