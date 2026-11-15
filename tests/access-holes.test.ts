// Access holes found by the platform audit of 2026-11-10 and closed at the
// source: lists and totals that only asked for a permission "in any branch"
// and then answered for the whole company, and member management that let a
// lower manager raise himself or lock out the owner.
// Rules: D-ORG-017/018/021/022 and D-REPORT-SCOPE-001.
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { withUser, withVisitor } from "@/server/kernel/db";
import { createSession, type User } from "@/modules/identity/service";
import { addMember, createBranch, listMembers, setMemberStatus } from "@/modules/orgs/service";
import { addException } from "@/modules/orgs/exceptions";
import { createItem, createWarehouse, inventoryValue, listItems, listWarehouses, reorderAlerts, stockIn } from "@/modules/inventory/service";
import { createEmployee, createPayrollRun, getPayrollRun, listEmployees, listPayrollRuns, payPayrollRun, updatePayrollLine } from "@/modules/payroll/service";
import { createAsset, listAssets } from "@/modules/assets/service";
import { createBom, createManufacturingOrder, listManufacturingOrders } from "@/modules/manufacturing/service";
import { approvePurchaseOrder, createPurchaseOrder, createSupplier, createVendorBill, listSuppliers, receivePurchaseOrder } from "@/modules/purchasing/service";
import { listCustomers } from "@/modules/catalog/service";
import { createBooking } from "@/modules/booking/service";
import { issueInvoiceForBooking } from "@/modules/billing/service";
import { customerTimeline } from "@/modules/crm/service";
import { listOrders, openPublicStore, placeOrder, saveProduct, saveStore, storeSummary } from "@/modules/store/service";
import { search } from "@/modules/search/service";
import { attentionItems } from "@/modules/dashboard/overview";
import { activateBranch, assignBranch } from "@/modules/products/branches";
import { orgToday } from "@/server/kernel/numbers";
import * as customersRoute from "@/app/api/orgs/[orgId]/customers/route";
import * as payrollRoute from "@/app/api/orgs/[orgId]/payroll/route";
import * as stockRoute from "@/app/api/orgs/[orgId]/stock/route";
import * as purchaseOrderRoute from "@/app/api/orgs/[orgId]/purchase-orders/[poId]/route";
import { addTeamMember, as, newOrg, openingBalance, seedCatalog, uniqueEmail, type TestOrg } from "./helpers";
import { setupTransaction } from "@/server/kernel/lock-order";

const EGP = (n: number) => n * 100;

async function membershipOf(org: TestOrg, user: User): Promise<string> {
  const ms = await as(org.owner, org.orgId, (tx, ctx) => listMembers(tx, ctx));
  return ms.find((m) => m.email === user.email)!.id;
}
const cookieFor = async (user: User) => `lafta_session=${await withUser(null, (tx) => createSession(tx, user.id))}`;
const get = (url: string, cookie: string) => new NextRequest(`http://app.lafta.test${url}`, { method: "GET", headers: { host: "app.lafta.test", cookie } });
const post = (url: string, cookie: string, body: unknown) =>
  new NextRequest(`http://app.lafta.test${url}`, { method: "POST", headers: { host: "app.lafta.test", cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");

/** Two branches with their own warehouse, stock, employee, asset and supplier bill. A: the bigger numbers. */
async function twoBranches() {
  const org = await newOrg("شركة الفرعين");
  await openingBalance(org, { bank: EGP(1_000_000) });
  const A = org.branchId;
  const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    setupTransaction(tx); // a fixture: branches, stock, staff and assets at once
    const B = await createBranch(tx, ctx, { name: "فرع ب" });
    const whA = (await listWarehouses(tx, ctx))[0]!.id;
    const whB = await createWarehouse(tx, ctx, { name: "مخزن ب", branchId: B });
    const cable = await createItem(tx, ctx, { name: "كابل نحاس", salePrice: EGP(50), reorderLevel: 8 });
    await stockIn(tx, ctx, cable, whA, 10, EGP(1000), { kind: "adjustment", refType: "test" });
    await stockIn(tx, ctx, cable, whB, 5, EGP(400), { kind: "adjustment", refType: "test" });
    await createEmployee(tx, ctx, { name: "موظف أ", branchId: A, baseSalary: EGP(9000) });
    await createEmployee(tx, ctx, { name: "موظف ب", branchId: B, baseSalary: EGP(4000) });
    await createAsset(tx, ctx, { name: "عربية أ", branchId: A, cost: EGP(50000), lifeMonths: 60, startDate: today, paidFrom: "bank" });
    await createAsset(tx, ctx, { name: "ميزان ب", branchId: B, cost: EGP(2000), lifeMonths: 24, startDate: today, paidFrom: "bank" });
    return { B, whA, whB, cable };
  });
  // A supplier billed in both branches: 300 EGP (+14%) in A, 100 EGP (+14%) in B.
  const supplierId = await as(org.owner, org.orgId, (tx, ctx) => createSupplier(tx, ctx, { name: "مورد مشترك" }));
  const bill = (warehouseId: string, unitCost: number, ref: string) => as(org.owner, org.orgId, async (tx, ctx) => {
    setupTransaction(tx); // a fixture: order, approve, receive and bill at once
    const po = await createPurchaseOrder(tx, ctx, { supplierId, warehouseId, lines: [{ itemId: base.cable, qty: 1, unitCost }] });
    await approvePurchaseOrder(tx, ctx, po.id);
    const line = await tx.query<{ id: string }>("SELECT id FROM purchase_order_lines WHERE po_id = $1", [po.id]);
    await receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: line.rows[0]!.id, qty: 1 }] });
    await createVendorBill(tx, ctx, po.id, { supplierRef: ref });
    return { poId: po.id, lineId: line.rows[0]!.id };
  });
  await bill(base.whA, EGP(300), "A-1");
  await bill(base.whB, EGP(100), "B-1");
  return { org, A, ...base, supplierId };
}

describe("lists and totals follow the member's branches", () => {
  it("stock value, item quantities, reorder alerts and the dashboard alert count only the member's branches", async () => {
    const s = await twoBranches();
    const managerB = await addTeamMember(s.org, "branch_manager", s.B);
    // 10 + 1 received in A (1000 + 300), 5 + 1 in B (400 + 100).
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => inventoryValue(tx, ctx))).toBe(EGP(1800));
    expect(await as(managerB, s.org.orgId, (tx, ctx) => inventoryValue(tx, ctx))).toBe(EGP(500));
    const items = await as(managerB, s.org.orgId, (tx, ctx) => listItems(tx, ctx));
    expect(items.find((i) => i.id === s.cable)).toMatchObject({ onHand: 6, value: EGP(500) });
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.cable)).toMatchObject({ onHand: 17 });
    // Reorder level 8: fine for the company (17), low in branch B alone (6).
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => reorderAlerts(tx, ctx))).toEqual([]);
    expect(await as(managerB, s.org.orgId, (tx, ctx) => reorderAlerts(tx, ctx))).toEqual([expect.objectContaining({ itemId: s.cable, onHand: 6 })]);
    expect((await as(managerB, s.org.orgId, (tx, ctx) => attentionItems(tx, ctx))).find((a) => a.key === "reorder")?.count).toBe(1);

    // A company-wide role with a deny in branch B sees branch A only (the deny wins).
    const admin = await addTeamMember(s.org, "admin");
    const m = await membershipOf(s.org, admin);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "inventory.view", effect: "deny", branchId: s.B }));
    expect(await as(admin, s.org.orgId, (tx, ctx) => inventoryValue(tx, ctx))).toBe(EGP(1300));

    // The same through the API, and nobody without the permission gets a number.
    const res = await stockRoute.GET(get(`/api/orgs/${s.org.orgId}/stock`, await cookieFor(managerB)), { params: Promise.resolve({ orgId: s.org.orgId }) });
    const body = await res.json();
    expect(body.levels.map((l: { warehouseId: string }) => l.warehouseId)).toEqual([s.whB]);
    expect(body.reorder).toHaveLength(1);
    const receptionist = await addTeamMember(s.org, "receptionist", s.A);
    expect(await code(as(receptionist, s.org.orgId, (tx, ctx) => inventoryValue(tx, ctx)))).toBe("forbidden");
  });

  it("assets, production orders and what is owed to suppliers are listed per branch", async () => {
    const s = await twoBranches();
    const managerB = await addTeamMember(s.org, "branch_manager", s.B);
    const accountantB = await addTeamMember(s.org, "accountant", s.B);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => listAssets(tx, ctx))).map((a) => a.name).sort()).toEqual(["عربية أ", "ميزان ب"]);
    expect((await as(accountantB, s.org.orgId, (tx, ctx) => listAssets(tx, ctx))).map((a) => a.name)).toEqual(["ميزان ب"]);

    const due = async (u: User) => (await as(u, s.org.orgId, (tx, ctx) => listSuppliers(tx, ctx))).find((x) => x.id === s.supplierId)!.due;
    expect(await due(s.org.owner)).toBe(EGP(456));
    expect(await due(managerB)).toBe(EGP(114));

    const made = await as(s.org.owner, s.org.orgId, async (tx, ctx) => {
      const lamp = await createItem(tx, ctx, { name: "كشاف مجمّع", salePrice: EGP(200) });
      const bom = await createBom(tx, ctx, { itemId: lamp, outputQty: 1, lines: [{ itemId: s.cable, qty: 1 }] });
      const a = await createManufacturingOrder(tx, ctx, { bomId: bom.id, warehouseId: s.whA, qty: 2 });
      const b = await createManufacturingOrder(tx, ctx, { bomId: bom.id, warehouseId: s.whB, qty: 1 });
      return { a: a.id, b: b.id };
    });
    expect((await as(managerB, s.org.orgId, (tx, ctx) => listManufacturingOrders(tx, ctx))).map((m) => m.id)).toEqual([made.b]);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => listManufacturingOrders(tx, ctx))).map((m) => m.id).sort()).toEqual([made.a, made.b].sort());
  });

  it("a payroll run is company-wide: a branch-limited person sees their branch's employees and nothing of a run", async () => {
    const s = await twoBranches();
    const accountantB = await addTeamMember(s.org, "accountant", s.B);
    const accountant = await addTeamMember(s.org, "accountant");
    expect((await as(accountantB, s.org.orgId, (tx, ctx) => listEmployees(tx, ctx))).map((e) => e.name)).toEqual(["موظف ب"]);
    expect((await as(accountant, s.org.orgId, (tx, ctx) => listEmployees(tx, ctx))).map((e) => e.name).sort()).toEqual(["موظف أ", "موظف ب"]);

    expect(await code(as(accountantB, s.org.orgId, (tx, ctx) => createPayrollRun(tx, ctx, "2026-10")))).toBe("forbidden");
    const runId = await as(accountant, s.org.orgId, (tx, ctx) => createPayrollRun(tx, ctx, "2026-10"));
    const run = await as(accountant, s.org.orgId, (tx, ctx) => getPayrollRun(tx, ctx, runId));
    expect(run.net).toBe(EGP(13000));
    const lineA = run.lines.find((l) => l.employeeName === "موظف أ")!.id;
    expect(await code(as(accountantB, s.org.orgId, (tx, ctx) => getPayrollRun(tx, ctx, runId)))).toBe("forbidden");
    expect(await code(as(accountantB, s.org.orgId, (tx, ctx) => listPayrollRuns(tx, ctx)))).toBe("forbidden");
    expect(await code(as(accountantB, s.org.orgId, (tx, ctx) => updatePayrollLine(tx, ctx, lineA, { daysWorked: 1, allowances: 0, deductions: 0 })))).toBe("forbidden");
    expect(await code(as(accountantB, s.org.orgId, (tx, ctx) => payPayrollRun(tx, ctx, runId, "transfer")))).toBe("forbidden");
    const res = await payrollRoute.GET(get(`/api/orgs/${s.org.orgId}/payroll`, await cookieFor(accountantB)), { params: Promise.resolve({ orgId: s.org.orgId }) });
    expect(res.status).toBe(403);
    // Nothing changed.
    expect((await as(accountant, s.org.orgId, (tx, ctx) => getPayrollRun(tx, ctx, runId))).net).toBe(EGP(13000));
  });

  it("a customer's history shows bookings and invoices of the viewer's branches only; the customer list needs customer work", async () => {
    const s = await twoBranches();
    const cat = await seedCatalog(s.org);
    const at = (h: number) => new Date(Date.UTC(2031, 5, 1, h)).toISOString();
    const inA = await as(s.org.owner, s.org.orgId, async (tx, ctx) => {
      const id = await createBooking(tx, ctx, { branchId: s.A, ...cat, startsAt: at(9) });
      return (await issueInvoiceForBooking(tx, ctx, id)).number;
    });
    const receptionB = await addTeamMember(s.org, "receptionist", s.B);
    const kinds = async (u: User) => (await as(u, s.org.orgId, (tx, ctx) => customerTimeline(tx, ctx, cat.customerId))).map((e) => `${e.kind}:${e.title}`);
    expect(await kinds(s.org.owner)).toEqual(expect.arrayContaining([`invoice:${inA}`, "booking:كشف"]));
    expect(await kinds(receptionB)).toEqual([]);

    // The list of customers: people who work with customers, in the service and in the API.
    const provider = await addTeamMember(s.org, "provider", s.A); // booking.view: may see who is booked
    expect((await as(provider, s.org.orgId, (tx, ctx) => listCustomers(tx, ctx))).length).toBeGreaterThan(0);
    const accountant = await addTeamMember(s.org, "accountant");
    const m = await membershipOf(s.org, accountant);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "invoice.issue", effect: "deny" }));
    expect(await code(as(accountant, s.org.orgId, (tx, ctx) => listCustomers(tx, ctx)))).toBe("forbidden");
    const res = await customersRoute.GET(get(`/api/orgs/${s.org.orgId}/customers`, await cookieFor(accountant)), { params: Promise.resolve({ orgId: s.org.orgId }) });
    expect(res.status).toBe(403);
    const other = await newOrg("شركة غريبة");
    const res2 = await customersRoute.GET(get(`/api/orgs/${s.org.orgId}/customers`, await cookieFor(other.owner)), { params: Promise.resolve({ orgId: s.org.orgId }) });
    expect(res2.status).toBe(403);
  });

  it("online orders belong to the branch the store ships from, and the store cannot be moved by another branch", async () => {
    const s = await twoBranches();
    const slug = `scope-${Date.now().toString(36)}`;
    await as(s.org.owner, s.org.orgId, async (tx, ctx) => {
      await saveStore(tx, ctx, { name: "متجر الفرع أ", slug, warehouseId: s.whA, deliveryFee: 0, isPublished: true });
      await saveProduct(tx, ctx, { itemId: s.cable });
      await assignBranch(tx, ctx, "store", s.B);
      await activateBranch(tx, ctx, "store", s.B);
    });
    await withVisitor(async (tx, enter) => {
      await openPublicStore(tx, enter, slug);
      await placeOrder(tx, { name: "سلمى فؤاد", phone: "01011112222", address: "شارع 9", city: "القاهرة", paymentMethod: "cod", lines: [{ itemId: s.cable, qty: 1 }] });
    });
    const managerA = await addTeamMember(s.org, "branch_manager", s.A);
    const managerB = await addTeamMember(s.org, "branch_manager", s.B);
    expect(await as(managerA, s.org.orgId, (tx, ctx) => listOrders(tx, ctx))).toHaveLength(1);
    expect(await as(managerB, s.org.orgId, (tx, ctx) => listOrders(tx, ctx))).toEqual([]);
    expect(await as(managerA, s.org.orgId, (tx, ctx) => storeSummary(tx, ctx))).toMatchObject({ waiting: 1, monthOrders: 1 });
    expect(await as(managerB, s.org.orgId, (tx, ctx) => storeSummary(tx, ctx))).toMatchObject({ hasStore: true, waiting: 0, monthOrders: 0 });
    const hits = async (u: User) => (await as(u, s.org.orgId, (tx, ctx) => search(tx, ctx, { q: "سلمى" }))).filter((h) => h.kind === "store_order").length;
    expect(await hits(managerA)).toBe(1);
    expect(await hits(managerB)).toBe(0);
    expect((await as(managerB, s.org.orgId, (tx, ctx) => attentionItems(tx, ctx))).find((a) => a.key === "store_new")).toBeUndefined();

    // Branch B's manager cannot point the store at his own warehouse; the owner cannot move it while an order holds stock.
    const move = { name: "متجر الفرع أ", slug, warehouseId: s.whB, deliveryFee: 0, isPublished: true };
    expect(await code(as(managerB, s.org.orgId, (tx, ctx) => saveStore(tx, ctx, move)))).toBe("forbidden");
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => saveStore(tx, ctx, move)))).toBe("open_orders");
  });
});

describe("managing members cannot be used to climb", () => {
  it("a role is given only by someone who holds its permissions; nobody adds a role to themselves", async () => {
    const org = await newOrg("شركة الأدوار");
    const admin = await addTeamMember(org, "admin");
    const self = { email: admin.email, name: admin.name };
    // The admin has no journal.create / journal.approve: he cannot make himself (or a friend) an accountant, nor another admin.
    expect(await code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { ...self, roleKey: "accountant" })))).toBe("forbidden");
    expect(await code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { ...self, roleKey: "receptionist" })))).toBe("self_change");
    expect(await code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: uniqueEmail("friend"), name: "صاحب", roleKey: "accountant" })))).toBe("forbidden");
    expect(await code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: uniqueEmail("friend"), name: "صاحب", roleKey: "admin" })))).toBe("forbidden");
    expect(await code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: uniqueEmail("friend"), name: "صاحب", roleKey: "owner" })))).toBe("forbidden");
    const after = await as(admin, org.orgId, async (_tx, ctx) => [...ctx.access.grants.keys()]);
    expect(after).not.toContain("journal.approve");
    // What he does hold he can give: a receptionist or a branch manager, in a branch.
    expect(await code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: uniqueEmail("rec"), name: "استقبال", roleKey: "receptionist", branchId: org.branchId })))).toBe("ok");
    expect(await code(as(admin, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: uniqueEmail("bm"), name: "مدير فرع", roleKey: "branch_manager", branchId: org.branchId })))).toBe("ok");
    // The owner gives any role.
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: uniqueEmail("acc"), name: "محاسب", roleKey: "accountant" })))).toBe("ok");
  });

  it("an admin cannot suspend the owner, and the company always keeps an active owner", async () => {
    const org = await newOrg("شركة المالك");
    const admin = await addTeamMember(org, "admin");
    const ownerMembership = await membershipOf(org, org.owner);
    expect(await code(as(admin, org.orgId, (tx, ctx) => setMemberStatus(tx, ctx, ownerMembership, "suspended")))).toBe("forbidden");
    // The owner still works.
    expect(await as(org.owner, org.orgId, async (_tx, ctx) => ctx.access.grants.has("org.manage"))).toBe(true);
    // The admin still suspends ordinary members.
    const rec = await addTeamMember(org, "receptionist", org.branchId);
    expect(await code(as(admin, org.orgId, async (tx, ctx) => setMemberStatus(tx, ctx, await membershipOf(org, rec), "suspended")))).toBe("ok");
    // A second owner may suspend the first, but then nobody may suspend the last one.
    const owner2 = await addTeamMember(org, "owner");
    expect(await code(as(owner2, org.orgId, (tx, ctx) => setMemberStatus(tx, ctx, ownerMembership, "suspended")))).toBe("ok");
    expect(await code(as(admin, org.orgId, async (tx, ctx) => setMemberStatus(tx, ctx, await membershipOfBy(org.orgId, owner2, owner2), "suspended")))).toBe("forbidden");
  });
});

async function membershipOfBy(orgId: string, by: User, user: User): Promise<string> {
  const ms = await as(by, orgId, (tx, ctx) => listMembers(tx, ctx));
  return ms.find((m) => m.email === user.email)!.id;
}

describe("bad ids answer 404 or 400, not 500", () => {
  it("an id that is not a UUID, a duplicate bill line and a missing reference are refused cleanly", async () => {
    const s = await twoBranches();
    const cookie = await cookieFor(s.org.owner);
    const res = await purchaseOrderRoute.POST(
      post(`/api/orgs/${s.org.orgId}/purchase-orders/abc`, cookie, { action: "approve" }),
      { params: Promise.resolve({ orgId: s.org.orgId, poId: "abc" }) },
    );
    expect(res.status).toBe(404);
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) =>
      createEmployee(tx, ctx, { name: "شبح", branchId: "00000000-0000-4000-8000-000000000000", baseSalary: 1 })))).toBe("invalid");

    const po = await as(s.org.owner, s.org.orgId, async (tx, ctx) => {
      setupTransaction(tx); // a fixture: order, approve and receive at once
      const p = await createPurchaseOrder(tx, ctx, { supplierId: s.supplierId, warehouseId: s.whA, lines: [{ itemId: s.cable, qty: 10, unitCost: EGP(10) }] });
      await approvePurchaseOrder(tx, ctx, p.id);
      const line = await tx.query<{ id: string }>("SELECT id FROM purchase_order_lines WHERE po_id = $1", [p.id]);
      await receivePurchaseOrder(tx, ctx, p.id, { lines: [{ lineId: line.rows[0]!.id, qty: 10 }] });
      return { id: p.id, lineId: line.rows[0]!.id };
    });
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) =>
      createVendorBill(tx, ctx, po.id, { supplierRef: "DUP-LINES", lines: [{ lineId: po.lineId, qty: 6 }, { lineId: po.lineId, qty: 4 }] })))).toBe("invalid");
  });
});
