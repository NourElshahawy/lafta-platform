// D-UX-ADAPT-001: the company dashboard adapts to the company's activities,
// the products that are on, the member's permissions and their branches.
// Activities only change the order and the setup hint; permissions, branches
// and products that are off stay hard limits, checked on the server.
import { describe, expect, it } from "vitest";
import { AppError } from "@/server/kernel/errors";
import { withNewOrg } from "@/server/kernel/db";
import type { Permission } from "@/server/kernel/permissions";
import { createBranch, createOrganization, getActivities, newOrgId, setActivities } from "@/modules/orgs/service";
import { setProductEnabled } from "@/modules/products/activation";
import { todaySummary } from "@/modules/dashboard/service";
import { attentionItems, branchComparison } from "@/modules/dashboard/overview";
import { fitOf, planDashboard, type PlanAction, type PlanInput } from "@/modules/dashboard/adaptive";
import { createProvider } from "@/modules/catalog/service";
import { createBooking, setBookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking } from "@/modules/billing/service";
import { navSystems, quickActions, visibleBranches } from "@/app/app/shell/context";
import type { Ctx, Tx } from "@/server/kernel/db";
import { addTeamMember, as, futureSlot, newOrg, newUser, seedCatalog } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `error:${(e as Error).message}`));

/** The plan exactly as the dashboard page builds it (setup facts left to each test). */
async function planFor(tx: Tx, ctx: Ctx, setup: PlanInput["setup"] = {}) {
  const has = (p: Permission) => ctx.access.grants.has(p);
  return planDashboard({
    activities: await getActivities(tx),
    systems: navSystems(ctx.access).map((s) => ({ key: s.system.key, state: s.state })),
    grants: { has }, setup, actions: quickActions(ctx.access),
    figures: has("dashboard.view"), owner: has("org.manage"), bookingsToday: null,
  });
}

// ------------------------------------------------------------ pure rules
const all = (ps: Permission[]) => ({ has: (p: Permission) => ps.includes(p) });
const act = (permission: Permission, system: string | null, labelAr = permission): PlanAction => ({ labelAr, href: `/x/${permission}`, permission, system });
const SYSTEMS_ALL = ["booking", "crm", "erp", "operations", "store", "website", "marketplace", "ai"].map((key) => ({ key, state: "open" as const }));
const base = (over: Partial<PlanInput>): PlanInput => ({
  activities: { primary: "retail", secondary: [] }, systems: SYSTEMS_ALL, grants: all([]), setup: {}, actions: [],
  figures: true, owner: true, bookingsToday: 0, ...over,
});

describe("planDashboard (order only, never access)", () => {
  it("a retail shop puts the shop's systems first, keeps booking, and does not nag about booking setup", () => {
    const p = planDashboard(base({
      grants: all(["catalog.manage", "inventory.manage", "inventory.view"]),
      setup: { booking: false, erp: true },
      actions: [act("booking.manage", "booking"), act("crm.manage", "crm"), act("pos.sell", "erp")],
    }));
    expect(p.systems.map((s) => s.key).slice(0, 3)).toEqual(["erp", "store", "crm"]);
    expect(p.systems.map((s) => s.key)).toContain("booking"); // never hidden
    expect(p.systems.find((s) => s.key === "booking")!.status).toBe("needs_setup");
    expect(p.nextStep).toBeNull();
    expect(p.primaryActions[0]!.permission).toBe("pos.sell");
    expect(p.showBookings).toBe(false);
    expect(p.showLowStock).toBe(true);
  });

  it("a salon puts booking first and shows its setup step to whoever can do it", () => {
    const input = base({ activities: { primary: "salon", secondary: ["retail"] }, setup: { booking: false }, actions: [act("pos.sell", "erp"), act("booking.manage", "booking")] });
    const p = planDashboard({ ...input, grants: all(["catalog.manage"]) });
    expect(p.systems[0]!.key).toBe("booking");
    expect(p.systems.findIndex((s) => s.key === "erp")).toBeLessThan(p.systems.findIndex((s) => s.key === "operations")); // secondary activity counts
    expect(p.nextStep?.system).toBe("booking");
    expect(p.primaryActions[0]!.permission).toBe("booking.manage");
    expect(p.showBookings).toBe(true);
    // Someone who cannot set up the catalog gets no setup step.
    expect(planDashboard({ ...input, grants: all([]) }).nextStep).toBeNull();
  });

  it("a retail shop is asked to add its first item, not pushed to open an online store", () => {
    const g = all(["inventory.manage", "store.manage"]);
    expect(planDashboard(base({ grants: g, setup: { erp: false, store: false } })).nextStep?.system).toBe("erp");
    const ready = planDashboard(base({ grants: g, setup: { erp: true, store: false } }));
    expect(ready.nextStep).toBeNull();
    expect(ready.systems.find((s) => s.key === "store")!.status).toBe("needs_setup"); // still said on its tile
  });

  it("a retail shop that already has bookings today still sees the bookings figure", () => {
    expect(planDashboard(base({ bookingsToday: 3 })).showBookings).toBe(true);
  });

  it("a company whose activity fits no product still gets the first setup step the member can do", () => {
    const input = base({ activities: { primary: "other", secondary: [] }, setup: { booking: false, erp: false } });
    expect(planDashboard({ ...input, grants: all(["catalog.manage", "inventory.manage"]) }).nextStep?.system).toBe("booking");
    expect(planDashboard({ ...input, grants: all(["inventory.manage"]) }).nextStep?.system).toBe("erp");
  });

  it("never lists a product the member cannot open, and shows products that are off only to the owner, last", () => {
    const systems = SYSTEMS_ALL.map((s) => (s.key === "store" ? { ...s, state: "off" as const } : s.key === "ai" ? { ...s, state: "no_access" as const } : s));
    const owner = planDashboard(base({ systems }));
    expect(owner.systems.at(-1)).toEqual({ key: "store", status: "off", fits: true });
    expect(owner.systems.map((s) => s.key)).not.toContain("ai");
    const member = planDashboard(base({ systems, owner: false }));
    expect(member.systems.map((s) => s.key)).not.toContain("store");
    expect(member.systems.map((s) => s.key)).not.toContain("ai");
  });

  it("a cashier gets the till first; an accountant gets their entries first", () => {
    const cashier = planDashboard(base({ figures: false, owner: false, grants: all(["pos.sell", "booking.manage"]), actions: [act("booking.manage", "booking"), act("pos.sell", "erp")], activities: { primary: "salon", secondary: [] } }));
    expect(cashier.focus).toBe("till");
    expect(cashier.primaryActions[0]!.permission).toBe("pos.sell");
    const accountant = planDashboard(base({ owner: false, grants: all(["journal.approve", "journal.create", "expense.record"]), actions: [act("purchase.manage", "erp"), act("expense.record", "ai"), act("journal.create", "erp")] }));
    expect(accountant.primaryActions.map((a) => a.permission)).toEqual(["journal.create", "expense.record", "purchase.manage"]);
    expect(planDashboard(base({ figures: false, owner: false })).focus).toBe("work");
  });

  it("only reorders: the actions out are exactly the actions in, at most three in front", () => {
    const actions = ["booking.manage", "crm.manage", "pos.sell", "purchase.manage", "ops.manage"].map((p, i) => act(p as Permission, ["booking", "crm", "erp", "erp", "operations"][i]!));
    const p = planDashboard(base({ actions }));
    expect(p.primaryActions).toHaveLength(3);
    expect([...p.primaryActions, ...p.moreActions].map((a) => a.permission).sort()).toEqual(actions.map((a) => a.permission).sort());
  });

  it("weighs the primary activity above a secondary one", () => {
    expect(fitOf({ primary: "retail", secondary: ["salon"] }, "erp")).toBe(2);
    expect(fitOf({ primary: "retail", secondary: ["salon"] }, "booking")).toBe(1);
    expect(fitOf({ primary: "retail", secondary: ["salon"] }, "marketplace")).toBe(0);
  });
});

// ------------------------------------------------------- against the database
describe("Adaptive dashboard on real data", () => {
  it("a branch manager's dashboard data never includes another branch", async () => {
    const org = await newOrg("شركة لوحة متكيفة", "salon");
    const cat = await seedCatalog(org);
    const branchB = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب لوحة" }));
    const providerB = await as(org.owner, org.orgId, (tx, ctx) => createProvider(tx, ctx, { name: "د. لوحة", branchId: branchB }));
    const managerA = await addTeamMember(org, "branch_manager", org.branchId);
    const bk = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: branchB, customerId: cat.customerId, serviceId: cat.serviceId, providerId: providerB, startsAt: futureSlot(2, 9) }));
    await as(org.owner, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, bk, "completed"));
    await as(org.owner, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, bk));

    const view = await as(managerA, org.orgId, async (tx, ctx) => ({
      branches: (await visibleBranches(tx, ctx.access)).branches.map((b) => b.id),
      compare: (await branchComparison(tx, ctx))!.map((b) => b.branchId),
      today: await todaySummary(tx, ctx),
      alerts: await attentionItems(tx, ctx),
    }));
    expect(view.branches).toEqual([org.branchId]);
    expect(view.compare).toEqual([org.branchId]); // one row: the page does not show the comparison table
    expect(view.today.revenue).toBe(0);
    expect(view.alerts.find((a) => a.key === "unpaid")).toBeUndefined(); // B's unpaid invoice stays out
    // Asking for branch B directly is refused.
    expect(await code(as(managerA, org.orgId, (tx, ctx) => todaySummary(tx, ctx, new Date(), { branchId: branchB })))).toBe("forbidden");
    // The owner sees B's unpaid invoice, and the alert links to a page they can open.
    const unpaid = (await as(org.owner, org.orgId, (tx, ctx) => attentionItems(tx, ctx))).find((a) => a.key === "unpaid")!;
    expect(unpaid.href).toBe("/app/bookings");
  });

  it("the unpaid-invoices alert never links to a page the member cannot open", async () => {
    const org = await newOrg("شركة محاسب لوحة", "salon");
    const cat = await seedCatalog(org);
    const bk = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, customerId: cat.customerId, serviceId: cat.serviceId, providerId: cat.providerId, startsAt: futureSlot(2, 11) }));
    await as(org.owner, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, bk, "completed"));
    await as(org.owner, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, bk));
    const accountant = await addTeamMember(org, "accountant");
    const r = await as(accountant, org.orgId, async (tx, ctx) => ({ a: (await attentionItems(tx, ctx)).find((x) => x.key === "unpaid"), canBookings: ctx.access.grants.has("booking.view"), reports: ctx.access.grants.has("reports.view") }));
    if (r.a) {
      expect(r.canBookings).toBe(false);
      expect(r.a.href).toBe(r.reports ? "/app/erp/reports#receivables" : "");
    }
  });

  it("a product switched off leaves the dashboard of members and stays visible, off, to the owner", async () => {
    const org = await newOrg("شركة منتج مقفول لوحة", "salon");
    const admin = await addTeamMember(org, "admin");
    await as(org.owner, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "booking", enabled: false }));
    const adminPlan = await as(admin, org.orgId, (tx, ctx) => planFor(tx, ctx, { booking: false }));
    expect(adminPlan.systems.map((s) => s.key)).not.toContain("booking");
    expect(adminPlan.primaryActions.concat(adminPlan.moreActions).map((a) => a.system)).not.toContain("booking");
    expect(adminPlan.nextStep).toBeNull(); // no setup nag for a product that is off
    const ownerPlan = await as(org.owner, org.orgId, (tx, ctx) => planFor(tx, ctx, { booking: false }));
    expect(ownerPlan.systems.find((s) => s.key === "booking")?.status).toBe("off");
    expect(ownerPlan.nextStep).toBeNull();
    // Switching it back on brings it back first for a salon.
    await as(org.owner, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "booking", enabled: true }));
    expect((await as(admin, org.orgId, (tx, ctx) => planFor(tx, ctx))).systems[0]!.key).toBe("booking");
  });

  it("changing the company's activities changes the order, never the access", async () => {
    const org = await newOrg("شركة نشاط متغير", "salon");
    const before = await as(org.owner, org.orgId, async (tx, ctx) => ({ plan: await planFor(tx, ctx), grants: [...ctx.access.grants.keys()].sort() }));
    expect(before.plan.systems[0]!.key).toBe("booking");
    await as(org.owner, org.orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "retail", secondary: ["salon"] }));
    const after = await as(org.owner, org.orgId, async (tx, ctx) => ({ plan: await planFor(tx, ctx), grants: [...ctx.access.grants.keys()].sort() }));
    expect(after.plan.systems[0]!.key).toBe("erp");
    expect(after.grants).toEqual(before.grants);
    expect(after.plan.systems.map((s) => s.key).sort()).toEqual(before.plan.systems.map((s) => s.key).sort());
  });

  it("a company with no branch gets a working dashboard, and two companies of one owner never mix", async () => {
    const owner = await newUser("صاحب شركتين");
    const solo = newOrgId();
    await withNewOrg(owner.id, solo, (tx) => createOrganization(tx, owner.id, solo, { name: "مكتب بلا فروع", businessType: "services" }));
    const shop = newOrgId();
    await withNewOrg(owner.id, shop, (tx) => createOrganization(tx, owner.id, shop, { name: "محل الشركة التانية", businessType: "retail", branchName: "فرع المحل" }));
    const soloView = await as(owner, solo, async (tx, ctx) => ({
      branches: await visibleBranches(tx, ctx.access), today: await todaySummary(tx, ctx), compare: await branchComparison(tx, ctx), plan: await planFor(tx, ctx),
    }));
    expect(soloView.branches.branches).toEqual([]);
    expect(soloView.today.revenue).toBe(0);
    expect(soloView.compare).toEqual([]);
    expect(soloView.plan.systems[0]!.key).toBe("booking"); // services → booking first
    const shopPlan = await as(owner, shop, (tx, ctx) => planFor(tx, ctx));
    expect(shopPlan.systems[0]!.key).toBe("erp");
    // Each company reads only its own activities and branches.
    expect((await as(owner, shop, (tx) => getActivities(tx))).primary).toBe("retail");
    expect((await as(owner, shop, (tx, ctx) => visibleBranches(tx, ctx.access))).branches.map((b) => b.name)).toEqual(["فرع المحل"]);
  });

  it("a cashier's dashboard is the till: no company figures, the sale action first, only allowed actions", async () => {
    const org = await newOrg("شركة كاشير لوحة", "salon");
    await as(org.owner, org.orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "retail", secondary: [] }));
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const r = await as(cashier, org.orgId, async (tx, ctx) => ({ plan: await planFor(tx, ctx), has: (p: Permission) => ctx.access.grants.has(p), dash: ctx.access.grants.has("dashboard.view") }));
    expect(r.dash).toBe(false);
    if (r.has("pos.sell")) {
      expect(r.plan.focus).toBe("till");
      expect(r.plan.primaryActions[0]!.permission).toBe("pos.sell");
    }
    for (const a of [...r.plan.primaryActions, ...r.plan.moreActions]) expect(r.has(a.permission)).toBe(true);
    expect(r.plan.showBookings || r.plan.showLowStock).toBe(false);
    expect(await code(as(cashier, org.orgId, (tx, ctx) => todaySummary(tx, ctx)))).toBe("forbidden");
  });
});
