// The platform offers two systems now: Booking and the ERP (founder direction of 2026-11-13).
// Everything else is deferred: closed for every company on the server (screens, forms, API, public
// pages) the same way a product a company switched off is closed, with its data kept and the switch
// reversible (LAFTA_ACTIVE_PRODUCTS). The rest of the suite runs with "all" (vitest.config.ts); these
// tests switch to the default and back.
import { afterEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/kernel/errors";
import { withVisitor } from "@/server/kernel/db";
import { DEFAULT_OFFERED, isOffered, offeredKeys, requireOffered, setProductEnabled } from "@/modules/products/activation";
import { buildCatalog, saveSystemsSelection } from "@/modules/products/catalog";
import { SYSTEMS, workspaceState } from "@/modules/products/registry";
import { navSystems } from "@/app/app/shell/context";
import { addMember, createBranch } from "@/modules/orgs/service";
import { addException } from "@/modules/orgs/exceptions";
import { can } from "@/server/kernel/access";
import { createLead } from "@/modules/crm/service";
import { createTask } from "@/modules/operations/service";
import { openPublicStore, saveProduct, saveStore } from "@/modules/store/service";
import { searchListings, sendInquiry } from "@/modules/marketplace/service";
import { writeNote } from "@/modules/analytics/service";
import { search } from "@/modules/search/service";
import { createBooking } from "@/modules/booking/service";
import { createCustomer, listCustomers } from "@/modules/catalog/service";
import { countStock, createItem, listWarehouses } from "@/modules/inventory/service";
import { openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { addTeamMember, as, futureSlot, newOrg, newUser, seedCatalog } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `error:${(e as Error).message}`));
const twoSystems = () => { delete process.env.LAFTA_ACTIVE_PRODUCTS; };
afterEach(() => { process.env.LAFTA_ACTIVE_PRODUCTS = "all"; });

describe("what the platform offers", () => {
  it("defaults to Booking and the ERP; LAFTA_ACTIVE_PRODUCTS can open more or all", () => {
    expect([...offeredKeys({} as NodeJS.ProcessEnv)].sort()).toEqual([...DEFAULT_OFFERED].sort());
    expect([...offeredKeys({ LAFTA_ACTIVE_PRODUCTS: "" } as never)].sort()).toEqual(["booking", "erp"]);
    expect(offeredKeys({ LAFTA_ACTIVE_PRODUCTS: "all" } as never).size).toBe(8);
    expect([...offeredKeys({ LAFTA_ACTIVE_PRODUCTS: "booking, ERP ,crm,nonsense" } as never)].sort()).toEqual(["booking", "crm", "erp"]);
    expect(isOffered("store", {} as NodeJS.ProcessEnv)).toBe(false);
    expect(isOffered("analytics", {} as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("two systems by default", () => {
  it("the owner keeps Booking and ERP permissions and loses the deferred products' ones; the menu has the two systems only", async () => {
    twoSystems();
    const org = await newOrg("شركة النظامين");
    const access = await as(org.owner, org.orgId, async (_tx, ctx) => ctx.access);
    for (const p of ["booking.manage", "pos.sell", "inventory.manage", "sales.manage", "reports.view", "expense.record", "org.manage"] as const) expect(access.grants.has(p)).toBe(true);
    for (const p of ["crm.view", "crm.manage", "store.manage", "store.view", "ops.view", "site.manage", "market.manage"] as const) expect(access.grants.has(p)).toBe(false);
    const open = navSystems(access).filter((s) => s.state === "open").map((s) => s.system.key).sort();
    expect(open).toEqual(["booking", "erp"]);
    for (const key of ["crm", "operations", "store", "website", "marketplace", "ai"]) {
      expect(workspaceState(SYSTEMS.find((s) => s.key === key)!, access)).toBe("deferred");
    }
  });

  it("services of deferred products refuse on the server, whatever the URL", async () => {
    twoSystems();
    const org = await newOrg("شركة الرفض");
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "منى", phone: "01001234567" })))).toBe("forbidden");
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => createTask(tx, ctx, { branchId: org.branchId, title: "مهمة" })))).toBe("forbidden");
    const wh = (await as(org.owner, org.orgId, (tx, ctx) => listWarehouses(tx, ctx)))[0]!.id;
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => saveStore(tx, ctx, { name: "متجر", slug: `s-${Date.now()}`, warehouseId: wh, isPublished: false })))).toBe("forbidden");
    expect(await code(Promise.resolve().then(() => requireOffered("analytics")))).toBe("not_found");
    expect(await code(writeNote(org.owner.id, org.orgId))).toBe("not_found");
  });

  it("a deferred store keeps its data and its public pages close; opening the platform again brings it back", async () => {
    const org = await newOrg("متجر محفوظ");
    const slug = `kept-${Date.now().toString(36)}`;
    await as(org.owner, org.orgId, async (tx, ctx) => {
      const wh = (await listWarehouses(tx, ctx))[0]!.id;
      await saveStore(tx, ctx, { name: "متجر محفوظ", slug, warehouseId: wh, isPublished: true });
      const item = await createItem(tx, ctx, { name: "صنف", salePrice: 1000 });
      await saveProduct(tx, ctx, { itemId: item, description: "" });
    });
    const open = () => withVisitor((tx, enter) => openPublicStore(tx, enter, slug));
    expect(await open()).not.toBeNull();
    twoSystems();
    expect(await open()).toBeNull();
    const kept = await as(org.owner, org.orgId, (tx) => tx.query("SELECT 1 FROM store_products"));
    expect(kept.rowCount).toBe(1);
    process.env.LAFTA_ACTIVE_PRODUCTS = "all";
    expect(await open()).not.toBeNull();
  });

  it("the directory shows nothing and takes no questions", async () => {
    twoSystems();
    expect(await withVisitor((tx) => searchListings(tx, {}))).toEqual([]);
    expect(await code(withVisitor((tx, enter) => sendInquiry(tx, enter, "any", { name: "زائر", phone: "01001234567", message: "سؤال" })))).toBe("not_found");
  });

  it("Booking and the ERP work as before: a booking, a customer added by a cashier, a cash sale", async () => {
    twoSystems();
    const org = await newOrg("صالون ومحل");
    const c = await seedCatalog(org);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, {
      branchId: org.branchId, customerId: c.customerId, serviceId: c.serviceId, providerId: c.providerId, startsAt: futureSlot(3, 10),
    })))).toBe("ok");

    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    await as(cashier, org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل الكاشير", phone: null }));
    expect((await as(cashier, org.orgId, (tx, ctx) => listCustomers(tx, ctx))).map((x) => x.name)).toContain("عميل الكاشير");

    const sale = await as(org.owner, org.orgId, async (tx, ctx) => {
      const { registerId } = await setupPointOfSale(tx, ctx, { registerName: "نقطة البيع 1" });
      const wh = (await listWarehouses(tx, ctx))[0]!.id;
      const item = await createItem(tx, ctx, { name: "لمبة", salePrice: 5000 });
      await countStock(tx, ctx, { warehouseId: wh, reason: "رصيد أول المدة", lines: [{ itemId: item, counted: 5, unitCost: 3000 }] });
      const session = await openSession(tx, ctx, registerId, 0);
      return sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId: item, qty: 2 }] });
    });
    expect(sale.total).toBe(11400);

    // Search finds the customer for whoever works with customers, and points at the shared page (CRM is deferred).
    const hits = await as(cashier, org.orgId, (tx, ctx) => search(tx, ctx, { q: "عميل الكاشير" }));
    expect(hits.map((h) => [h.kind, h.href])).toEqual([["customer", `/app/customers?q=${encodeURIComponent("عميل الكاشير")}`]]);
  });

  it("the catalog shows deferred systems as deferred and never saves them", async () => {
    twoSystems();
    const cat = buildCatalog({ activities: { primary: "retail", secondary: [] }, off: new Set(), env: {} as NodeJS.ProcessEnv });
    expect(cat.filter((x) => x.product).map((x) => x.product).sort()).toEqual(["booking", "erp"]);
    for (const key of ["crm", "operations", "store", "website", "marketplace", "ai"]) {
      expect(cat.find((x) => x.key === key)).toMatchObject({ state: "deferred", product: null, enabled: false });
    }
    expect(cat.find((x) => x.key === "ai")!.notesAr.join(" ")).toContain("بقوا جوه المخازن والحسابات (ERP)");
    const org = await newOrg("كتالوج النظامين");
    expect(await as(org.owner, org.orgId, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: ["erp", "booking", "crm"] }))).toEqual({ on: 2, off: 0 });
    const rows = await as(org.owner, org.orgId, (tx) => tx.query<{ product: string }>("SELECT product FROM product_directory WHERE org_id = app_current_org() ORDER BY product"));
    expect(rows.rows.map((r) => r.product)).toEqual(["booking", "erp"]);
  });
});

describe("store products belong to the shipping branch (security fix, 2026-11-13)", () => {
  it("a manager of another branch cannot publish or withdraw the store's products", async () => {
    const org = await newOrg("متجر بفرعين");
    const other = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع تاني" }));
    const { item } = await as(org.owner, org.orgId, async (tx, ctx) => {
      const wh = (await listWarehouses(tx, ctx)).find((w) => w.branchId === org.branchId)!.id;
      await saveStore(tx, ctx, { name: "متجر الفرع", slug: `b-${Date.now().toString(36)}`, warehouseId: wh, isPublished: false });
      return { item: await createItem(tx, ctx, { name: "صنف المتجر", salePrice: 1000 }) };
    });
    const otherManager = await addTeamMember(org, "branch_manager", other);
    const shipManager = await addTeamMember(org, "branch_manager", org.branchId);
    expect(await code(as(otherManager, org.orgId, (tx, ctx) => saveProduct(tx, ctx, { itemId: item, description: "" })))).toBe("forbidden");
    expect(await code(as(shipManager, org.orgId, (tx, ctx) => saveProduct(tx, ctx, { itemId: item, description: "" })))).toBe("ok");
  });
});

// Giving a role checks that the grantor holds each of its permissions (D-ORG-021). A closed product
// (switched off by the company, or deferred on the platform) takes its permissions from everyone, and
// that stopped the owner from adding a receptionist (a role that includes crm.* and ops.*). Found with
// two-system mode; it was already true on main for a company that switched CRM off.
describe("giving roles while products are closed (fix, 2026-11-13)", () => {
  it("in two-system mode the owner gives every role; the person gets only the open systems", async () => {
    twoSystems();
    const org = await newOrg("فريق النظامين");
    for (const role of ["admin", "branch_manager", "accountant", "receptionist", "provider"]) {
      const user = await addTeamMember(org, role, role === "admin" || role === "accountant" ? null : org.branchId);
      const access = await as(user, org.orgId, async (_tx, ctx) => ctx.access);
      for (const p of ["crm.view", "ops.view", "store.view", "site.view"]) expect(access.grants.has(p)).toBe(false);
      if (role === "receptionist") {
        expect(can(access, "booking.manage", org.branchId)).toBe(true);
        expect(can(access, "pos.sell", org.branchId)).toBe(true);
      }
    }
  });

  it("a company that switched CRM off can still add a receptionist; CRM opens for them when it is switched back on", async () => {
    const org = await newOrg("CRM مقفول");
    await as(org.owner, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "crm", enabled: false }));
    const desk = await addTeamMember(org, "receptionist", org.branchId);
    expect(await as(desk, org.orgId, async (_tx, ctx) => ctx.access.grants.has("crm.view"))).toBe(false);
    await as(org.owner, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "crm", enabled: true }));
    expect(await as(desk, org.orgId, async (_tx, ctx) => can(ctx.access, "crm.view", org.branchId))).toBe(true);
  });

  it("the grantor still has to hold each permission: a denied one blocks giving a role that includes it", async () => {
    twoSystems();
    const org = await newOrg("مدير ممنوع");
    const admin = await addTeamMember(org, "admin");
    const membershipId = (await as(admin, org.orgId, async (_tx, ctx) => ctx.access.membershipId));
    await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId, permission: "crm.view", effect: "deny", reason: "اختبار" }));
    const give = async (roleKey: string) => {
      const u = await newUser(roleKey);
      return code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: u.email, name: u.name, roleKey, branchId: org.branchId })));
    };
    expect(await give("receptionist")).toBe("forbidden"); // includes crm.view, which this admin may not give
    expect(await give("provider")).toBe("ok"); // booking + operations: the admin holds them, operations is only closed
  });
});
