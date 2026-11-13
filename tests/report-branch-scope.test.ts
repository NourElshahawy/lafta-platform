// D-REPORT-SCOPE-001: a person sees analytics only for the branches where they
// hold reports.view. One branch = that branch, several = those branches,
// company-wide = the company total. Proven on the service, the API route
// handlers (real session cookies) and the rendered analytics screen, for an
// owner, a branch manager, a person with several branches, a person with a
// deny exception, a person with no permission, and another company.
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { withUser, withVisitor } from "@/server/kernel/db";
import { orgToday } from "@/server/kernel/numbers";
import { createSession, type User } from "@/modules/identity/service";
import { createBranch, listMembers } from "@/modules/orgs/service";
import { addException } from "@/modules/orgs/exceptions";
import { createCustomer, createProvider } from "@/modules/catalog/service";
import { createBooking, setBookingStatus } from "@/modules/booking/service";
import { recordExpense } from "@/modules/expenses/service";
import { approveManualEntry, createManualEntry } from "@/modules/ledger/service";
import { createItem, createWarehouse, listWarehouses, stockIn } from "@/modules/inventory/service";
import { createRegister, openSession, sell } from "@/modules/pos/service";
import { createLead } from "@/modules/crm/service";
import { confirmOrder, listOrders, markDelivered, openPublicStore, placeOrder, saveProduct, saveStore, shipOrder } from "@/modules/store/service";
import type { AiProvider } from "@/modules/ai/claude";
import { analyticsReport, factsFor, latestNote, writeNote, type Analytics } from "@/modules/analytics/service";
import * as analyticsRoute from "@/app/api/orgs/[orgId]/analytics/route";
import * as notesRoute from "@/app/api/orgs/[orgId]/analytics/notes/route";
import AnalyticsPage from "@/app/app/analytics/page";
import { money } from "@/app/app/lib";
import { addTeamMember, as, newOrg, openingBalance, seedCatalog, type TestOrg } from "./helpers";

// The screen asks "who is signed in, in which company" through requireSession (cookies).
// Here the test answers that question; everything after it (permissions, queries, markup) is the real code.
const session = vi.hoisted(() => ({ current: null as null | { user: unknown; org: unknown; orgs: unknown[] } }));
vi.mock("@/app/app/lib", async (original) => ({
  ...(await original<typeof import("@/app/app/lib")>()),
  requireSession: async () => session.current,
}));

async function membershipOf(org: TestOrg, user: User): Promise<string> {
  const ms = await as(org.owner, org.orgId, (tx, ctx) => listMembers(tx, ctx));
  return ms.find((m) => m.email === user.email)!.id;
}
const except = (org: TestOrg, user: User, effect: "allow" | "deny", branchId: string | null) =>
  membershipOf(org, user).then((m) => as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "reports.view", effect, branchId })));
const report = (org: TestOrg, user: User, months = 6) => as(user, org.orgId, (tx, ctx) => analyticsReport(tx, ctx, months));
const note = (org: TestOrg, user: User) => as(user, org.orgId, (tx, ctx) => latestNote(tx, ctx));

async function cookieFor(user: User): Promise<string> {
  return `lafta_session=${await withUser(null, (tx) => createSession(tx, user.id))}`;
}
function req(method: string, url: string, cookie?: string, body?: unknown) {
  const headers: Record<string, string> = { host: "app.lafta.test" };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://app.lafta.test${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const params = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });
async function page(org: TestOrg, user: User): Promise<string> {
  session.current = { user, org: { id: org.orgId }, orgs: [] };
  return renderToStaticMarkup(await AnalyticsPage({ searchParams: Promise.resolve({}) }));
}

/**
 * A company with three branches and records in each, plus records that carry
 * no branch at all. Amounts are chosen so that every total is different.
 *   A (main): rent 1,000 EGP; two bookings by customer 1 (one of them a no-show).
 *   B: utilities 200 EGP; a cashier sale of 100 EGP (cost 40) to customer 2; one booking by customer 2.
 *   C: rent 30 EGP.
 *   No branch: a manual entry with 77 EGP rent and 555 EGP revenue; one lead; the customers themselves.
 */
async function company() {
  const org = await newOrg("شركة النطاق");
  const cat = await seedCatalog(org);
  const A = org.branchId;
  const { B, C, customer2, providerB } = await as(org.owner, org.orgId, async (tx, ctx) => {
    const B = await createBranch(tx, ctx, { name: "فرع المعادي" });
    const C = await createBranch(tx, ctx, { name: "فرع طنطا" });
    return {
      B, C,
      customer2: await createCustomer(tx, ctx, { name: "منى", phone: "01000000002" }),
      providerB: await createProvider(tx, ctx, { name: "د. هدى", branchId: B }),
    };
  });
  await openingBalance(org, { bank: 10_000_000 });
  const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
  const expense = (branchId: string, accountCode: string, subtotal: number) => as(org.owner, org.orgId, (tx, ctx) =>
    recordExpense(tx, ctx, { branchId, date: today, supplierName: "مورد", accountCode, subtotal, paidFrom: "bank" }));
  await expense(A, "5108", 100000);
  await expense(B, "5109", 20000);
  await expense(C, "5108", 3000);

  // An entry that carries no branch: it belongs to the company total only.
  const accountant = await addTeamMember(org, "accountant");
  const manual = await as(accountant, org.orgId, (tx, ctx) => createManualEntry(tx, ctx, {
    date: today, memo: "قيد من غير فرع",
    lines: [{ accountCode: "5108", debit: 7700 }, { accountCode: "1101", debit: 47800 }, { accountCode: "4101", credit: 55500 }],
  }));
  await as(org.owner, org.orgId, (tx, ctx) => approveManualEntry(tx, ctx, manual));

  // Bookings: now, so they fall in this month up to today.
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
  await as(org.owner, org.orgId, async (tx, ctx) => {
    await createBooking(tx, ctx, { branchId: A, ...cat, startsAt: at(300) });
    const missed = await createBooking(tx, ctx, { branchId: A, ...cat, startsAt: at(200) });
    await setBookingStatus(tx, ctx, missed, "no_show");
    await createBooking(tx, ctx, { branchId: B, customerId: customer2, serviceId: cat.serviceId, providerId: providerB, startsAt: at(100) });
  });

  // A cashier sale in branch B.
  const sale = await as(org.owner, org.orgId, async (tx, ctx) => {
    const wh = await createWarehouse(tx, ctx, { name: "مخزن المعادي", branchId: B });
    const item = await createItem(tx, ctx, { name: "لمبة", salePrice: 5000 });
    await stockIn(tx, ctx, item, wh, 10, 10 * 2000, { kind: "adjustment", refType: "test" });
    const reg = await createRegister(tx, ctx, { name: "كاشير المعادي", warehouseId: wh });
    const s = await openSession(tx, ctx, reg, 0);
    return sell(tx, ctx, { sessionId: s, method: "cash", customerId: customer2, lines: [{ itemId: item, qty: 2 }] });
  });
  await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "عميل محتمل", phone: "01000000003", source: "phone" }));
  return { org, A, B, C, today, sale };
}

const thisMonth = (a: Analytics) => ({ revenue: a.thisMonth.revenue, expenses: a.thisMonth.expenses, bookings: a.thisMonth.bookings, noShows: a.thisMonth.noShows });

describe("analytics follow the branches of reports.view (D-REPORT-SCOPE-001)", () => {
  it("owner, one branch, several branches, a deny exception, no permission, another company", async () => {
    const { org, A, B, C, sale } = await company();
    const other = await newOrg("شركة تانية للنطاق");
    await as(other.owner, other.orgId, async (tx, ctx) => recordExpense(tx, ctx, {
      branchId: other.branchId, date: await orgToday(tx), supplierName: "x", accountCode: "5108", subtotal: 999900, paidFrom: "cash", overdrawReason: "اختبار",
    })).catch(() => undefined);

    // ---- The owner: the company total, including what carries no branch.
    const all = await report(org, org.owner);
    expect(all.scope).toEqual({ kind: "company" });
    expect(all.withheld).toEqual([]);
    expect(thisMonth(all)).toEqual({ revenue: 10000 + 55500, expenses: 100000 + 20000 + 3000 + 7700 + sale.cost, bookings: 3, noShows: 1 });
    expect(all.thisMonth.newCustomers).toBeGreaterThanOrEqual(2);
    expect(all.leadSources).toEqual([{ source: "phone", leads: 1, converted: 0 }]);
    expect(all.customers).toEqual({ active90d: 2, returning90d: 1 });
    expect(all.channels.pos).toBe(sale.total);
    expect(all.topItems).toEqual([{ name: "لمبة", qty: 2, amount: 10000 }]);
    expect(all.revenueByKind).toEqual({ services: 55500, sales: 10000 });

    // ---- One branch (an accountant of branch A only).
    const inA = await addTeamMember(org, "accountant", A);
    const a = await report(org, inA);
    expect(a.scope).toEqual({ kind: "branches", branchIds: [A] });
    expect(thisMonth(a)).toEqual({ revenue: 0, expenses: 100000, bookings: 2, noShows: 1 });
    expect(a.expenseBreakdown).toEqual([{ name: "الإيجار", amount: 100000 }]);
    expect(a.topItems).toEqual([]);
    expect(a.channels).toEqual({ pos: 0, online: 0, invoices: 0 });
    expect(a.customers).toEqual({ active90d: 1, returning90d: 0 });
    expect(a.topServices).toEqual([{ name: "كشف", bookings: 1 }]);
    // What has no branch in the records is withheld, not guessed.
    expect(a.withheld).toEqual(["new_customers", "lead_sources", "entries_without_branch"]);
    expect(a.leadSources).toBeNull();
    expect(a.months.every((m) => m.newCustomers === null)).toBe(true);
    expect(JSON.stringify(factsFor(a, "x"))).not.toMatch(/new_customers|leads_by_source/);

    // ---- A branch manager: the role has no reports.view, so nothing; then an allow for their branch only.
    const manager = await addTeamMember(org, "branch_manager", B);
    await expect(report(org, manager)).rejects.toMatchObject({ status: 403 });
    await except(org, manager, "allow", B);
    const b = await report(org, manager);
    expect(b.scope).toEqual({ kind: "branches", branchIds: [B] });
    expect(thisMonth(b)).toEqual({ revenue: 10000, expenses: 20000 + sale.cost, bookings: 1, noShows: 0 });
    expect(b.revenueByKind).toEqual({ services: 0, sales: 10000 });
    expect(b.topItems).toEqual([{ name: "لمبة", qty: 2, amount: 10000 }]);
    expect(b.channels.pos).toBe(sale.total);
    expect(b.customers).toEqual({ active90d: 1, returning90d: 1 });

    // ---- Several branches: A from the role, B from an allow exception.
    const inAB = await addTeamMember(org, "accountant", A);
    await except(org, inAB, "allow", B);
    const ab = await report(org, inAB);
    expect(ab.scope).toEqual({ kind: "branches", branchIds: [A, B].sort() });
    expect(thisMonth(ab)).toEqual({ revenue: 10000, expenses: 100000 + 20000 + sale.cost, bookings: 3, noShows: 1 });
    expect(ab.customers).toEqual({ active90d: 2, returning90d: 1 });
    expect(ab.leadSources).toBeNull();

    // ---- Deny wins: a company-wide admin denied in branch B keeps A and C only, and loses the company total.
    const admin = await addTeamMember(org, "admin");
    expect((await report(org, admin)).scope).toEqual({ kind: "company" });
    await except(org, admin, "deny", B);
    const ac = await report(org, admin);
    expect(ac.scope).toEqual({ kind: "branches", branchIds: [A, C].sort() });
    expect(thisMonth(ac)).toEqual({ revenue: 0, expenses: 100000 + 3000, bookings: 2, noShows: 1 });
    expect(ac.topItems).toEqual([]);
    // A deny in the only branch, or for the whole company, leaves nothing.
    await except(org, inA, "deny", A);
    await expect(report(org, inA)).rejects.toMatchObject({ status: 403 });
    await expect(note(org, inA)).rejects.toMatchObject({ status: 403 });
    const blocked = await addTeamMember(org, "accountant");
    await except(org, blocked, "deny", null);
    await except(org, blocked, "allow", A); // an allow in one branch does not beat the company-wide deny
    await expect(report(org, blocked)).rejects.toMatchObject({ status: 403 });
    await expect(writeNote(blocked.id, org.orgId)).rejects.toMatchObject({ status: 403 });

    // ---- No permission at all.
    const receptionist = await addTeamMember(org, "receptionist", A);
    await expect(report(org, receptionist)).rejects.toMatchObject({ status: 403 });

    // ---- Another company: not a member here, and its own report holds none of these numbers.
    await expect(report(org, other.owner)).rejects.toMatchObject({ code: "not_member" });
    const theirs = await report(other, other.owner);
    expect(theirs.thisMonth.bookings).toBe(0);
    expect(theirs.topItems).toEqual([]);
    expect(theirs.thisMonth.revenue).toBe(0);
  });

  it("a delivered online order counts for the branch that shipped it", async () => {
    const org = await newOrg("متجر النطاق");
    const B = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب" }));
    const slug = `scope-${Date.now().toString(36)}`;
    const honey = await as(org.owner, org.orgId, async (tx, ctx) => {
      const wh = (await listWarehouses(tx, ctx))[0]!.id; // the main branch's warehouse
      await saveStore(tx, ctx, { name: "متجر", slug, warehouseId: wh, deliveryFee: 5000, freeDeliveryOver: null, isPublished: true });
      const item = await createItem(tx, ctx, { name: "عسل", salePrice: 40000 });
      await stockIn(tx, ctx, item, wh, 3, 3 * 25000, { kind: "adjustment", refType: "test" });
      await saveProduct(tx, ctx, { itemId: item, description: "عسل" });
      return item;
    });
    const placed = await withVisitor(async (tx, enter) => {
      await openPublicStore(tx, enter, slug);
      return placeOrder(tx, { name: "منى", phone: "0100 123 4567", address: "12 شارع النصر", city: "القاهرة", paymentMethod: "cod", lines: [{ itemId: honey, qty: 1 }] });
    });
    await as(org.owner, org.orgId, async (tx, ctx) => {
      const id = (await listOrders(tx, ctx))[0]!.id;
      await confirmOrder(tx, ctx, id);
      await shipOrder(tx, ctx, id);
      await markDelivered(tx, ctx, id);
    });
    const inMain = await addTeamMember(org, "accountant", org.branchId);
    const inB = await addTeamMember(org, "accountant", B);
    expect((await report(org, org.owner)).channels.online).toBe(placed.total);
    const main = await report(org, inMain);
    expect(main.channels).toMatchObject({ online: placed.total, invoices: placed.total });
    expect(main.thisMonth.revenue).toBe(45000);
    expect(main.topItems).toEqual([{ name: "عسل", qty: 1, amount: 40000 }]);
    const b = await report(org, inB);
    expect(b.channels).toEqual({ pos: 0, online: 0, invoices: 0 });
    expect(b.thisMonth.revenue).toBe(0);
    expect(b.topItems).toEqual([]);
  });
});

describe("saved summaries keep the scope they were written for", () => {
  it("a summary is shown only to people with the same scope; older ones count as whole-company", async () => {
    const { org, A, B } = await company();
    const inA = await addTeamMember(org, "accountant", A);
    const alsoInA = await addTeamMember(org, "accountant", A);
    const inB = await addTeamMember(org, "accountant", B);
    const inAB = await addTeamMember(org, "accountant", A);
    await except(org, inAB, "allow", B);

    // A note saved the old way (no scope recorded) is a whole-company note.
    await as(org.owner, org.orgId, (tx, ctx) => tx.query(
      "INSERT INTO analytics_notes (org_id, period_from, period_to, body, model, created_by) VALUES ($1, '2026-01-01', '2026-06-30', 'ملخص قديم: مصروفات الشركة كلها 1307 جنيه', 'local-summary-v1', $2)",
      [ctx.orgId, ctx.userId]));
    expect(await note(org, org.owner)).toMatchObject({ body: expect.stringContaining("ملخص قديم"), scope: { kind: "company" } });
    // The leak this decision closes: reports.view in one branch used to return that company note.
    for (const u of [inA, inB, inAB]) expect(await note(org, u)).toBeNull();

    // The owner writes the company summary; branch people still see nothing.
    const whole = await writeNote(org.owner.id, org.orgId);
    expect(whole.scope).toEqual({ kind: "company" });
    expect(await note(org, inA)).toBeNull();

    // A branch person writes their own: made from their numbers only, saved with their scope.
    const mine = await writeNote(inA.id, org.orgId);
    expect(mine.scope).toEqual({ kind: "branches", branchIds: [A] });
    expect(mine.body).toContain("فرع واحد");
    expect(mine.body).toContain("مش إجمالي الشركة");
    expect(mine.body).not.toBe(whole.body);
    const stored = await as(org.owner, org.orgId, (tx) => tx.query<{ branch_scope: string[] | null }>("SELECT branch_scope FROM analytics_notes WHERE id = ANY ($1::uuid[]) ORDER BY created_at", [[whole.id, mine.id]]));
    expect(stored.rows.map((r) => r.branch_scope)).toEqual([null, [A]]);

    expect(await note(org, inA)).toMatchObject({ id: mine.id });
    expect(await note(org, alsoInA)).toMatchObject({ id: mine.id });   // same scope, another person
    expect(await note(org, inB)).toBeNull();                           // another branch
    expect(await note(org, inAB)).toBeNull();                          // a wider scope does not get the narrower note as its own
    expect(await note(org, org.owner)).toMatchObject({ id: whole.id }); // the newer branch note does not replace the company one

    const two = await writeNote(inAB.id, org.orgId);
    expect(two.scope).toEqual({ kind: "branches", branchIds: [A, B].sort() });
    expect(await note(org, inAB)).toMatchObject({ id: two.id });
    expect(await note(org, inA)).toMatchObject({ id: mine.id });

    // A paid writer (only ever a test double here) is told the numbers are not the company total.
    const facts: unknown[] = [];
    const ai = { model: "test-model", summarize: async (f: unknown) => { facts.push(f); return "ملخص"; } } as unknown as AiProvider;
    await writeNote(inB.id, org.orgId, ai);
    expect(JSON.stringify(facts[0])).toContain("not the company total");
    expect(JSON.stringify(facts[0])).not.toContain("1000"); // branch A's rent, in pounds, never reaches it

    // If the writer's branches change while the summary is being written, nothing is saved.
    const before = (await as(org.owner, org.orgId, (tx) => tx.query("SELECT count(*)::int AS n FROM analytics_notes"))).rows[0].n;
    const racing = { model: "test-model", summarize: async () => { await except(org, inAB, "deny", B); return "ملخص"; } } as unknown as AiProvider;
    await expect(writeNote(inAB.id, org.orgId, racing)).rejects.toMatchObject({ status: 409, code: "scope_changed" });
    expect((await as(org.owner, org.orgId, (tx) => tx.query("SELECT count(*)::int AS n FROM analytics_notes"))).rows[0].n).toBe(before);
    // inAB is now limited to A, so they see A's note and no longer the A+B one.
    expect(await note(org, inAB)).toMatchObject({ id: mine.id });
  });

  it("the database refuses a scope that is not this company's own branches, and another company never sees a note", async () => {
    const { org, A, B } = await company();
    const other = await newOrg("شركة تانية للملخصات");
    await writeNote(org.owner.id, org.orgId);
    expect(await note(other, other.owner)).toBeNull();

    const insert = (o: TestOrg, scope: string[] | null) => as(o.owner, o.orgId, (tx, ctx) => tx.query(
      "INSERT INTO analytics_notes (org_id, period_from, period_to, body, model, created_by, branch_scope) VALUES ($1, '2026-01-01', '2026-01-31', 'x', 'm', $2, $3::uuid[])",
      [ctx.orgId, ctx.userId, scope]));
    await expect(insert(org, [other.branchId])).rejects.toThrow();               // a branch of another company
    await expect(insert(org, [A, A])).rejects.toThrow();                         // duplicates
    await expect(insert(org, [A, B].sort().reverse())).rejects.toThrow();        // not sorted
    await expect(insert(org, [])).rejects.toThrow();                             // empty is not "company"
    await expect(insert(other, [A])).rejects.toThrow();
    await insert(org, [A, B].sort());
    // Notes are history: the app role cannot change a saved scope.
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE analytics_notes SET branch_scope = NULL"))).rejects.toThrow();
  });
});

describe("the analytics API and screen", () => {
  it("answer with the caller's branches only, whatever is asked for", async () => {
    const { org, A, B, sale } = await company();
    const other = await newOrg("شركة تانية API نطاق");
    const inA = await addTeamMember(org, "accountant", A);
    const manager = await addTeamMember(org, "branch_manager", B);
    await except(org, manager, "allow", B);
    const inAB = await addTeamMember(org, "accountant", A);
    await except(org, inAB, "allow", B);
    const denied = await addTeamMember(org, "admin");
    await except(org, denied, "deny", null);
    const receptionist = await addTeamMember(org, "receptionist", A);
    const companyNote = await writeNote(org.owner.id, org.orgId);

    const p = params({ orgId: org.orgId });
    const base = `/api/orgs/${org.orgId}/analytics`;
    const get = async (user: User | null, query = "") => {
      const res = await analyticsRoute.GET(req("GET", `${base}${query}`, user ? await cookieFor(user) : undefined), p);
      return { status: res.status, body: await res.json() };
    };
    const total = 100000 + 20000 + 3000 + 7700 + sale.cost;

    const owner = await get(org.owner);
    expect(owner.status).toBe(200);
    expect(owner.body.report.scope).toEqual({ kind: "company" });
    expect(owner.body.report.thisMonth.expenses).toBe(total);
    expect(owner.body.note.id).toBe(companyNote.id);

    // One branch. Asking for another branch or "all" in the address changes nothing: the scope is not a request field.
    for (const q of ["", `?branchId=${B}`, "?scope=company&branches=*", "?months=24"]) {
      const r = await get(inA, q);
      expect(r.status).toBe(200);
      expect(r.body.report.scope).toEqual({ kind: "branches", branchIds: [A] });
      expect(r.body.report.thisMonth).toMatchObject({ revenue: 0, expenses: 100000, bookings: 2, newCustomers: null });
      expect(r.body.report.leadSources).toBeNull();
      expect(r.body.note).toBeNull(); // the company summary is not theirs to read
      expect(JSON.stringify(r.body)).not.toContain(String(total));
    }
    const m = await get(manager);
    expect(m.body.report.thisMonth).toMatchObject({ revenue: 10000, expenses: 20000 + sale.cost, bookings: 1 });
    const two = await get(inAB);
    expect(two.body.report.thisMonth).toMatchObject({ revenue: 10000, expenses: 100000 + 20000 + sale.cost, bookings: 3 });
    expect(two.body.note).toBeNull();

    expect((await get(denied)).status).toBe(403);
    expect((await get(receptionist)).status).toBe(403);
    expect(await get(other.owner)).toMatchObject({ status: 403, body: { error: { code: "not_member" } } });
    expect((await get(null)).status).toBe(401);

    // Writing a summary through the API saves the caller's scope.
    const post = async (user: User) => {
      const res = await notesRoute.POST(req("POST", `${base}/notes`, await cookieFor(user), {}), p);
      return { status: res.status, body: await res.json() };
    };
    const written = await post(manager);
    expect(written.status).toBe(200);
    expect(written.body.note.scope).toEqual({ kind: "branches", branchIds: [B] });
    expect((await get(manager)).body.note.id).toBe(written.body.note.id);
    expect((await get(inA)).body.note).toBeNull();
    expect((await get(org.owner)).body.note.id).toBe(companyNote.id);
    expect((await post(denied)).status).toBe(403);
    expect((await post(receptionist)).status).toBe(403);
    expect((await post(other.owner)).status).toBe(403);
  });

  it("the analytics screen shows a branch person their branches only and says so", async () => {
    const { org, A, B, sale } = await company();
    const inA = await addTeamMember(org, "accountant", A);
    const inAB = await addTeamMember(org, "accountant", A);
    await except(org, inAB, "allow", B);
    const receptionist = await addTeamMember(org, "receptionist", A);
    const companyNote = await writeNote(org.owner.id, org.orgId);
    const total = money(100000 + 20000 + 3000 + 7700 + sale.cost);

    const owner = await page(org, org.owner);
    expect(owner).toContain(total);
    expect(owner).toContain(companyNote.body.split("\n")[0]!.slice(2, 30));
    expect(owner).not.toContain('data-scope="branches"');

    const one = await page(org, inA);
    expect(one).toContain('data-scope="branches"');
    expect(one).toContain("الفرع الرئيسي");
    expect(one).not.toContain("فرع المعادي");
    expect(one).toContain(money(100000));
    expect(one).not.toContain(total);
    expect(one).not.toContain(money(10000 + 55500));           // the company's revenue
    expect(one).not.toContain(money(sale.total));              // branch B's cashier sales
    expect(one).not.toContain("لمبة");                         // branch B's product
    expect(one).toContain("لسه مفيش ملخص");                    // the company summary is not shown
    expect(one).toContain("مش متاح على مستوى الفرع");          // leads are withheld, not guessed

    const two = await page(org, inAB);
    expect(two).toContain("الفرع الرئيسي");
    expect(two).toContain("فرع المعادي");
    expect(two).not.toContain("فرع طنطا");
    expect(two).toContain(money(100000 + 20000 + sale.cost));
    expect(two).not.toContain(total);

    const none = await page(org, receptionist);
    expect(none).toContain("مالكش صلاحية تشوف التقارير");
    expect(none).not.toContain(money(100000));
  });
});
