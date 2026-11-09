// Products and branches: explicit linking, separate activation, readiness,
// and what happens when readiness is lost (D-ORG-006 to D-ORG-010).
import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg } from "./helpers";
import { withVisitor } from "@/server/kernel/db";
import { createBranch } from "@/modules/orgs/service";
import { createProvider } from "@/modules/catalog/service";
import { createItem, listWarehouses, stockIn } from "@/modules/inventory/service";
import { listOrders, openPublicStore, placeOrder, saveProduct, saveStore } from "@/modules/store/service";
import { attentionItems } from "@/modules/dashboard/overview";
import {
  activateBranch, assignBranch, brokenActiveBranches, customerAvailable, deactivateBranch, productBranchMatrix, unassignBranch,
} from "@/modules/products/branches";

const order = (itemId: string) => ({
  name: "منى عبد الله", phone: "0100 123 4567", address: "12 شارع النصر، المعادي", city: "القاهرة", paymentMethod: "cod" as const, lines: [{ itemId, qty: 1 }],
});
const visit = <T>(slug: string, fn: (tx: Parameters<Parameters<typeof withVisitor>[0]>[0]) => Promise<T>) =>
  withVisitor(async (tx, enter) => {
    if (!(await openPublicStore(tx, enter, slug))) throw new Error("no store");
    return fn(tx);
  });

describe("linking branches to products", () => {
  it("a new branch is not linked to any product, and linking does not show it to customers", async () => {
    const org = await newOrg();
    const b2 = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع جديد" }));
    const m = await as(org.owner, org.orgId, (tx, ctx) => productBranchMatrix(tx, ctx));
    expect(m.filter((r) => r.branchId === b2).map((r) => r.status)).toEqual(["none", "none", "none", "none"]);

    await as(org.owner, org.orgId, (tx, ctx) => assignBranch(tx, ctx, "booking", b2));
    expect(await as(org.owner, org.orgId, (tx) => customerAvailable(tx, "booking", b2))).toBe(false);
    // Activation needs the essential checks: a provider in the branch.
    await expect(as(org.owner, org.orgId, (tx, ctx) => activateBranch(tx, ctx, "booking", b2))).rejects.toMatchObject({ code: "not_ready" });
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await createProvider(tx, ctx, { name: "د. منى", branchId: b2 });
      await tx.query("INSERT INTO services (org_id, name, duration_min, price, tax_bp) VALUES ($1, 'كشف', 30, 300, 1400)", [org.orgId]);
    });
    // The missing address is only a warning.
    const warnings = await as(org.owner, org.orgId, (tx, ctx) => activateBranch(tx, ctx, "booking", b2));
    expect(warnings.map((w) => w.key)).toEqual(["address"]);
    expect(await as(org.owner, org.orgId, (tx) => customerAvailable(tx, "booking", b2))).toBe(true);
    // An active link must be hidden before it is removed; activating an unlinked product is refused.
    await expect(as(org.owner, org.orgId, (tx, ctx) => unassignBranch(tx, ctx, "booking", b2))).rejects.toMatchObject({ code: "still_active" });
    await as(org.owner, org.orgId, (tx, ctx) => deactivateBranch(tx, ctx, "booking", b2));
    await as(org.owner, org.orgId, (tx, ctx) => unassignBranch(tx, ctx, "booking", b2));
    await expect(as(org.owner, org.orgId, (tx, ctx) => activateBranch(tx, ctx, "website", b2))).rejects.toMatchObject({ code: "not_assigned" });
  });

  it("only a company-wide branch manager links and activates, and other companies' branches are out of reach", async () => {
    const org = await newOrg();
    const manager = await addTeamMember(org, "branch_manager", org.branchId);
    await expect(as(manager, org.orgId, (tx, ctx) => assignBranch(tx, ctx, "website", org.branchId))).rejects.toMatchObject({ status: 403 });
    await expect(as(manager, org.orgId, (tx, ctx) => productBranchMatrix(tx, ctx))).rejects.toMatchObject({ status: 403 });
    const other = await newOrg("شركة تانية");
    await expect(as(other.owner, other.orgId, (tx, ctx) => assignBranch(tx, ctx, "website", org.branchId))).rejects.toMatchObject({ status: 404 });
  });
});

describe("the online store follows its shipping branch", () => {
  it("cannot be published from a branch that is not active for the store", async () => {
    const org = await newOrg();
    await as(org.owner, org.orgId, (tx, ctx) => deactivateBranch(tx, ctx, "store", org.branchId));
    const wh = (await as(org.owner, org.orgId, (tx, ctx) => listWarehouses(tx, ctx)))[0]!.id;
    await expect(as(org.owner, org.orgId, (tx, ctx) => saveStore(tx, ctx, { name: "متجر", slug: `pb-${Date.now()}`, warehouseId: wh, isPublished: true })))
      .rejects.toMatchObject({ code: "branch_not_active" });
    // A draft store can still be prepared.
    await as(org.owner, org.orgId, (tx, ctx) => saveStore(tx, ctx, { name: "متجر", slug: `pb-${Date.now()}`, warehouseId: wh, isPublished: false }));
  });

  it("losing an essential check stops new orders only, keeps existing ones, and warns on the dashboard", async () => {
    const org = await newOrg();
    const slug = `pb-${Date.now().toString(36)}`;
    const { item, wh } = await as(org.owner, org.orgId, async (tx, ctx) => {
      const wh = (await listWarehouses(tx, ctx))[0]!.id;
      await saveStore(tx, ctx, { name: "متجر", slug, warehouseId: wh, isPublished: true });
      const item = await createItem(tx, ctx, { name: "شامبو", salePrice: 10000 });
      await stockIn(tx, ctx, item, wh, 5, 5 * 6000, { kind: "adjustment", refType: "test" });
      await saveProduct(tx, ctx, { itemId: item });
      return { item, wh };
    });
    await visit(slug, (tx) => placeOrder(tx, order(item)));

    // The only warehouse of the branch stops working: the store branch loses an essential check.
    await as(org.owner, org.orgId, (tx) => tx.query("UPDATE warehouses SET is_active = false WHERE id = $1", [wh]));
    expect(await as(org.owner, org.orgId, (tx) => brokenActiveBranches(tx))).toEqual([{ product: "store", branchId: org.branchId }]);
    const alerts = await as(org.owner, org.orgId, (tx, ctx) => attentionItems(tx, ctx));
    expect(alerts.find((a) => a.key === "branch_not_ready")).toMatchObject({ count: 1, tone: "critical" });
    await expect(visit(slug, (tx) => placeOrder(tx, order(item)))).rejects.toThrow();
    // The order placed before is still there, untouched.
    const orders = await as(org.owner, org.orgId, (tx, ctx) => listOrders(tx, ctx));
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ status: "placed" });

    // Fixed again: new orders come back without anyone re-activating.
    await as(org.owner, org.orgId, (tx) => tx.query("UPDATE warehouses SET is_active = true WHERE id = $1", [wh]));
    await visit(slug, (tx) => placeOrder(tx, order(item)));
    // Hiding the branch on purpose also stops new orders.
    await as(org.owner, org.orgId, (tx, ctx) => deactivateBranch(tx, ctx, "store", org.branchId));
    await expect(visit(slug, (tx) => placeOrder(tx, order(item)))).rejects.toMatchObject({ code: "store_unavailable" });
  });
});
