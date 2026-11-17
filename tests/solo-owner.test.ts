// A company with one person, the owner: no branch, no staff, CRM and bookings off.
// The owner sets a point of sale up, sells with their own account and gets a receipt
// (D-POS-OWNER-001, D-POS-NOCRM-001). The catalog of systems is the owner's to choose from
// (D-SYSTEMS-CATALOG-001), and the ERP's sections are grouped without changing a route or
// a permission (D-UX-BACKOFFICE-001).
import { setVatStatus } from "@/modules/tax/status";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AppError } from "@/server/kernel/errors";
import { withNewOrg, withOrg } from "@/server/kernel/db";
import { PERMISSIONS } from "@/server/kernel/permissions";
import { createOrganization, newOrgId, setActivities } from "@/modules/orgs/service";
import { setProductEnabled, PRODUCT_KEYS } from "@/modules/products/activation";
import { buildCatalog, saveSystemsSelection, systemsChosen } from "@/modules/products/catalog";
import { SYSTEMS, systemByKey, visibleLinks } from "@/modules/products/registry";
import { countStock, createItem, stockLevels } from "@/modules/inventory/service";
import { createCustomer, listCustomers } from "@/modules/catalog/service";
import { closeSession, getReceipt, listRegisters, openSession, posReadiness, registerStock, sell, setupPointOfSale } from "@/modules/pos/service";
import { planOnboarding } from "@/modules/dashboard/onboarding";
import { navSystems } from "@/app/app/shell/context";
import { addTeamMember, as, newOrg, newUser, type TestOrg } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `error:${(e as Error).message}`));
const one = async <T,>(org: { owner: TestOrg["owner"]; orgId: string }, sql: string, params: unknown[] = []) =>
  (await as(org.owner, org.orgId, (tx) => tx.query<T & Record<string, unknown>>(sql, params))).rows;

/** A company the way sign-up makes it when the branch name is left empty: one owner, no branch, no warehouse. */
async function soloShop(name = "نافالوكس") {
  const owner = await newUser("مالك لوحده");
  const orgId = newOrgId();
  await withNewOrg(owner.id, orgId, (tx) => createOrganization(tx, owner.id, orgId, { name, businessType: "retail" }));
  // These tests sell with the items' own rates: a VAT-registered shop (tests/simple-shop.test.ts covers the other states).
  await withOrg(owner.id, orgId, (tx, ctx) => setVatStatus(tx, ctx, "registered"));
  return { owner, orgId };
}

describe("a solo owner's first sale", () => {
  it("sets a point of sale up in one step and sells with their own account: no staff, no CRM, no bookings", async () => {
    const shop = await soloShop();
    await as(shop.owner, shop.orgId, async (tx, ctx) => {
      await setProductEnabled(tx, ctx, { product: "crm", enabled: false });
      await setProductEnabled(tx, ctx, { product: "booking", enabled: false });
    });

    // Before: nothing to sell from, and the page can say exactly that.
    const before = await as(shop.owner, shop.orgId, async (tx, ctx) => ({ registers: await listRegisters(tx, ctx), ready: await posReadiness(tx, ctx) }));
    expect(before).toEqual({ registers: [], ready: { warehouses: 0, items: 0, stockedItems: 0 } });
    // A place name is needed when there is no stock place: nothing is invented.
    expect(await code(as(shop.owner, shop.orgId, (tx, ctx) => setupPointOfSale(tx, ctx, { registerName: "نقطة البيع 1" })))).toBe("invalid");

    const setup = await as(shop.owner, shop.orgId, (tx, ctx) => setupPointOfSale(tx, ctx, { registerName: "نقطة البيع 1", placeName: "المحل" }));
    expect(setup.createdPlace).toBe(true);
    // Exactly one place, one warehouse, one register; still one member; no stock, no cash, no entry.
    expect(await one(shop, "SELECT name FROM branches")).toEqual([{ name: "المحل" }]);
    expect((await one(shop, "SELECT name FROM warehouses")).length).toBe(1);
    expect((await one(shop, "SELECT 1 FROM memberships")).length).toBe(1);
    expect((await one(shop, "SELECT 1 FROM stock_levels")).length).toBe(0);
    expect((await one(shop, "SELECT 1 FROM journal_entries")).length).toBe(0);
    // The real actor is on record.
    const log = await one<{ action: string; actor_user_id: string }>(shop, "SELECT action, actor_user_id FROM audit_log WHERE action IN ('branch.create', 'pos.register.create') ORDER BY id");
    expect(log.map((l) => l.action)).toEqual(["branch.create", "pos.register.create"]);
    expect(log.every((l) => l.actor_user_id === shop.owner.id)).toBe(true);

    // The owner's own item, stock and price.
    const itemId = await as(shop.owner, shop.orgId, (tx, ctx) => createItem(tx, ctx, { name: "لمبة LED 9 وات", salePrice: 4500 }));
    const wh = (await one<{ id: string }>(shop, "SELECT id FROM warehouses"))[0]!.id;
    expect(await code(as(shop.owner, shop.orgId, async (tx, ctx) => {
      const s = await openSession(tx, ctx, setup.registerId, 0);
      await sell(tx, ctx, { sessionId: s, method: "cash", lines: [{ itemId, qty: 1 }] });
    }))).toBe("insufficient_stock"); // an empty shelf sells nothing, and the whole attempt rolls back
    expect((await one(shop, "SELECT 1 FROM pos_sessions")).length).toBe(0);
    await as(shop.owner, shop.orgId, (tx, ctx) => countStock(tx, ctx, { warehouseId: wh, reason: "رصيد أول المدة", lines: [{ itemId, counted: 20, unitCost: 3000 }] }));

    const session = await as(shop.owner, shop.orgId, (tx, ctx) => openSession(tx, ctx, setup.registerId, 0));
    expect(await as(shop.owner, shop.orgId, (tx, ctx) => registerStock(tx, ctx, [wh]))).toEqual({ [`${wh}:${itemId}`]: 20 });
    const key = randomUUID();
    const sale = await as(shop.owner, shop.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 2 }], idempotencyKey: key }));
    expect(sale.total).toBe(10260); // 2 × 45 + 14%
    // The same click again is the same sale.
    const again = await as(shop.owner, shop.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 2 }], idempotencyKey: key }));
    expect(again.id).toBe(sale.id);
    expect((await one(shop, "SELECT 1 FROM pos_sales")).length).toBe(1);

    // A walk-in sale: no customer, the owner as the cashier, cash recorded in the books, stock down by two.
    const receipt = await as(shop.owner, shop.orgId, (tx, ctx) => getReceipt(tx, ctx, sale.id));
    expect(receipt.snapshot).toMatchObject({ kind: "pos_receipt", cashier: "مالك لوحده", method: "cash", total: 10260 });
    const row = (await one<{ customer_id: string | null; created_by: string; journal_entry_id: string | null }>(shop, "SELECT customer_id, created_by, journal_entry_id FROM pos_sales"))[0]!;
    expect(row.customer_id).toBeNull();
    expect(row.created_by).toBe(shop.owner.id);
    expect(row.journal_entry_id).not.toBeNull();
    expect((await as(shop.owner, shop.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]!.qty).toBe(18);

    // More than there is: refused, nothing recorded.
    expect(await code(as(shop.owner, shop.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 999 }] })))).toBe("insufficient_stock");
    // Two sales at the same moment for the last 18: one wins, stock never goes below zero.
    const race = await Promise.all([0, 1].map(() => code(as(shop.owner, shop.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 10 }] })))));
    expect(race.sort()).toEqual(["insufficient_stock", "ok"]);
    expect((await as(shop.owner, shop.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]!.qty).toBe(8);

    // The shift closes on the owner's count.
    const closed = await as(shop.owner, shop.orgId, (tx, ctx) => closeSession(tx, ctx, session, 10260 + 51300));
    expect(closed.difference).toBe(0);
  });

  it("a customer at the counter needs neither CRM nor bookings, makes no lead, and is not duplicated when CRM is switched on later", async () => {
    const shop = await soloShop("محل العميل النقدي");
    await as(shop.owner, shop.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp"] }));
    const customerId = await as(shop.owner, shop.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل نقدي", phone: null }));
    expect((await as(shop.owner, shop.orgId, (tx, ctx) => listCustomers(tx, ctx))).map((c) => c.id)).toEqual([customerId]);
    expect((await one(shop, "SELECT 1 FROM crm_leads")).length).toBe(0);

    await as(shop.owner, shop.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp", "crm"] }));
    expect((await one(shop, "SELECT 1 FROM customers")).length).toBe(1);
    expect((await one(shop, "SELECT 1 FROM crm_leads")).length).toBe(0);
  });

  it("a company that already has a stock place gets a register only: no extra branch or warehouse", async () => {
    const org = await newOrg("محل بفرع");
    const r = await as(org.owner, org.orgId, (tx, ctx) => setupPointOfSale(tx, ctx, { registerName: "نقطة البيع 1", placeName: "مكان مش مطلوب" }));
    expect(r.createdPlace).toBe(false);
    expect((await one(org, "SELECT 1 FROM branches")).length).toBe(1);
    expect((await one(org, "SELECT 1 FROM warehouses")).length).toBe(1);
  });

  it("setting up and selling stay with whoever holds the permission, in their branch and their company", async () => {
    const org = await newOrg("محل الصلاحيات");
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const accountant = await addTeamMember(org, "accountant");
    // A cashier sells but does not create points of sale; an accountant does neither.
    expect(await code(as(cashier, org.orgId, (tx, ctx) => setupPointOfSale(tx, ctx, { registerName: "درج" })))).toBe("forbidden");
    expect(await code(as(accountant, org.orgId, (tx, ctx) => setupPointOfSale(tx, ctx, { registerName: "درج" })))).toBe("forbidden");
    const { registerId } = await as(org.owner, org.orgId, (tx, ctx) => setupPointOfSale(tx, ctx, { registerName: "نقطة البيع 1" }));
    expect(await code(as(accountant, org.orgId, (tx, ctx) => openSession(tx, ctx, registerId, 0)))).toBe("forbidden");
    expect(await code(as(cashier, org.orgId, (tx, ctx) => openSession(tx, ctx, registerId, 0)))).toBe("ok");
    // A cashier may record a customer at the counter; an accountant may not.
    expect(await code(as(cashier, org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل", phone: null })))).toBe("ok");
    expect(await code(as(accountant, org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل", phone: null })))).toBe("forbidden");

    // Another company's owner cannot see or use this register.
    const other = await soloShop("شركة تانية");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => openSession(tx, ctx, registerId, 0)))).toBe("not_found");
    expect(await as(other.owner, other.orgId, (tx, ctx) => listRegisters(tx, ctx))).toEqual([]);
    // A person who is not a member of the company gets nowhere.
    expect(await code(as(other.owner, org.orgId, (tx, ctx) => listRegisters(tx, ctx)))).not.toBe("ok");
  });

  it("with the ERP switched off nobody sells, the owner included", async () => {
    const shop = await soloShop("محل مقفول");
    await as(shop.owner, shop.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "erp", enabled: false }));
    expect(await code(as(shop.owner, shop.orgId, (tx, ctx) => setupPointOfSale(tx, ctx, { registerName: "درج", placeName: "المحل" })))).toBe("forbidden");
  });
});

describe("the systems catalog", () => {
  it("lists every system with a state that comes from the code, and never offers a paid or planned one for choosing", () => {
    const cat = buildCatalog({ activities: { primary: "retail", secondary: [] }, off: new Set(["crm"]), env: { LAFTA_ACTIVE_PRODUCTS: "all" } as unknown as NodeJS.ProcessEnv }); // every product offered: tests/two-systems.test.ts covers the default
    const selectable = cat.filter((c) => c.product);
    expect(selectable.map((c) => c.product).sort()).toEqual([...PRODUCT_KEYS].sort());
    for (const s of SYSTEMS) {
      const c = cat.find((x) => x.key === s.key)!;
      expect(c.state).toBe(s.product ? s.maturity : "always");
      expect(c.notesAr).toEqual(s.gapsAr);
    }
    expect(cat.find((c) => c.key === "crm")!.enabled).toBe(false);
    expect(cat.filter((c) => c.fits).map((c) => c.key).sort()).toEqual(["crm", "erp", "store"]);
    const closed = cat.filter((c) => c.state === "locked" || c.state === "planned");
    expect(closed.length).toBeGreaterThanOrEqual(5);
    expect(closed.every((c) => c.product === null && !c.enabled)).toBe(true);
    expect(cat.filter((c) => c.state === "locked").every((c) => c.notesAr[0]!.includes("مقفولة"))).toBe(true);
    // An approved paid service is said to be approved; it is still not a product to tick here.
    const approved = buildCatalog({ activities: { primary: "retail", secondary: [] }, off: new Set(), env: { LAFTA_PAID_SERVICES: "whatsapp" } as unknown as NodeJS.ProcessEnv });
    expect(approved.find((c) => c.key === "paid-whatsapp")).toMatchObject({ product: null, enabled: false });
    expect(approved.find((c) => c.key === "paid-whatsapp")!.notesAr[0]).toContain("معتمدة");
  });

  it("the owner's choice is recorded and decides the daily menu; an employee cannot choose and sees only their own systems", async () => {
    const org = await newOrg("شركة الكتالوج");
    await as(org.owner, org.orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "retail", secondary: [] }));
    expect(await as(org.owner, org.orgId, (tx) => systemsChosen(tx))).toBe(false);
    const open = (keys: { system: { key: string }; state: string }[]) => keys.filter((s) => s.state === "open").map((s) => s.system.key).sort();
    expect(open(await as(org.owner, org.orgId, async (_tx, ctx) => navSystems(ctx.access))).length).toBe(8); // every system on, as before

    const manager = await addTeamMember(org, "admin");
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    expect(await code(as(manager, org.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp"] })))).toBe("forbidden");
    expect(await code(as(cashier, org.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp"] })))).toBe("forbidden");
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp", "payments" as never] })))).toMatch(/^error|invalid/);

    expect(await as(org.owner, org.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp", "store"] }))).toEqual({ on: 2, off: 5 });
    expect(await as(org.owner, org.orgId, (tx) => systemsChosen(tx))).toBe(true);
    // (the directory is readable across companies, like the other public directories: count this company only)
    expect((await one(org, "SELECT 1 FROM product_directory WHERE org_id = app_current_org()")).length).toBe(PRODUCT_KEYS.length);
    expect(open(await as(org.owner, org.orgId, async (_tx, ctx) => navSystems(ctx.access)))).toEqual(["ai", "erp", "store"]);
    // The cashier's menu follows both the company's choice and the role: selling in the ERP, nothing else.
    expect(open(await as(cashier, org.orgId, async (_tx, ctx) => navSystems(ctx.access)))).toEqual(["erp"]);
    expect(visibleLinks(systemByKey("erp")!, await as(cashier, org.orgId, async (_tx, ctx) => ctx.access)).map((l) => l.href)).toEqual(["/app/erp/pos", "/app/erp/collections", "/app/erp/returns"]);

    // Saving the same choice again writes nothing new; changing it is audited per product.
    const audits = async () => (await one(org, "SELECT 1 FROM audit_log WHERE action LIKE 'product.%'")).length;
    const n = await audits();
    await as(org.owner, org.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp", "store"] }));
    expect(await audits()).toBe(n);
    await as(org.owner, org.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp", "store", "crm"] }));
    expect(await audits()).toBe(n + 1);
  });

  it("the guide asks to choose systems only while no choice is on record, and old companies without one do not start seeing the guide", () => {
    const all = { has: () => true };
    const systems = [{ key: "erp", state: "open" as const }];
    const base = { activities: { primary: "retail", secondary: [] }, systems, grants: all, owner: true, dismissed: false };
    const fresh = planOnboarding({ ...base, facts: { hasItems: false, members: 1, branches: 0, systemsChosen: false } })!;
    expect(fresh.steps.find((s) => s.key === "systems")!.done).toBe(false);
    const chosen = planOnboarding({ ...base, facts: { hasItems: false, members: 1, branches: 0, systemsChosen: true } })!;
    // The choice is made on the sign-up form now (2026-11-14): once on record, the step is not shown at all.
    expect(chosen.steps.some((s) => s.key === "systems")).toBe(false);
    expect(planOnboarding({ ...base, facts: { hasItems: true, members: 3, branches: 2, systemsChosen: false } })).toBeNull();
  });
});

describe("the ERP's sections are grouped, not changed", () => {
  it("keeps every route and permission, puts each under a heading, and sells first", () => {
    const erp = systemByKey("erp")!;
    expect(erp.links.map((l) => l.href).sort()).toEqual([
      "/app/erp", "/app/erp/approvals", "/app/erp/assets", "/app/erp/collections", "/app/erp/expenses", "/app/erp/import", "/app/erp/items", "/app/erp/manufacturing", "/app/erp/payroll", "/app/erp/pos",
      "/app/erp/purchases", "/app/erp/reports", "/app/erp/returns", "/app/erp/sales", "/app/erp/stock", "/app/erp/treasury",
    ]);
    expect(erp.links[0]).toMatchObject({ href: "/app/erp", permission: "inventory.view" });
    expect(erp.links.slice(1).every((l) => !!l.groupAr)).toBe(true);
    expect([...new Set(erp.links.map((l) => l.groupAr).filter(Boolean))]).toEqual(["البيع والكاشير", "الأصناف والمخزون", "المشتريات والموردون", "الحسابات والخزنة", "التقارير"]);
    const perm = Object.fromEntries(erp.links.map((l) => [l.href, l.permission]));
    expect(perm["/app/erp/pos"]).toBe("pos.sell");
    expect(perm["/app/erp/import"]).not.toContain("pos.sell"); // phase 3: a cashier does not import files (Q-P3-PERM-01)
    expect(perm["/app/erp/collections"]).toBe("payment.collect"); // collecting is its own right, not part of selling
    expect(perm["/app/erp/approvals"]).toBe("pos.manage"); // the manager's inbox: not shown to a cashier
    expect(perm["/app/erp/treasury"]).toBe("journal.view");
    expect(perm["/app/erp/payroll"]).toBe("payroll.manage");
    expect(perm["/app/erp/reports"]).toBe("reports.view");
    for (const l of erp.links) for (const p of [l.permission].flat()) if (p) expect(PERMISSIONS).toContain(p);
  });
});
