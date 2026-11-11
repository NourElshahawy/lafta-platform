// The three P1 problems recorded by the platform audit (2026-11-10), and the
// guard on cancelling an invoiced booking:
//   A. notifications and task assignment follow the member's effective access
//      (an individual deny wins, also over a notification already sent);
//   B. a visitor cannot reserve a store's whole stock with unconfirmed orders;
//   C. an expense, an asset purchase and a stock transfer are applied once
//      per idempotency key, also when the requests arrive together;
//   D. a booking with an invoice is not cancelled directly (Q-BOOK-01 is open:
//      nothing is reversed or refunded).
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { withUser, withVisitor } from "@/server/kernel/db";
import { createSession, type User } from "@/modules/identity/service";
import { createBranch, listMembers, setMemberStatus } from "@/modules/orgs/service";
import { addException, removeException } from "@/modules/orgs/exceptions";
import { listNotifications, unreadCount } from "@/modules/notifications/service";
import { assignTask, createTask, listTasks, listWorkers, reportIncident } from "@/modules/operations/service";
import { createItem, createWarehouse, listWarehouses, stockIn, stockLevels, transferStock } from "@/modules/inventory/service";
import { cancelOrder, confirmOrder, listOrders, openPublicStore, placeOrder, saveProduct, saveStore, UNCONFIRMED } from "@/modules/store/service";
import { listExpenses, recordExpense } from "@/modules/expenses/service";
import { createAsset, listAssets } from "@/modules/assets/service";
import { bookBalance } from "@/modules/treasury/service";
import { createBooking, setBookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking } from "@/modules/billing/service";
import { orgToday } from "@/server/kernel/numbers";
import * as notificationsRoute from "@/app/api/orgs/[orgId]/notifications/route";
import * as expensesRoute from "@/app/api/orgs/[orgId]/expenses/route";
import * as bookingStatusRoute from "@/app/api/orgs/[orgId]/bookings/[bookingId]/status/route";
import { addTeamMember, as, newOrg, openingBalance, seedCatalog, type TestOrg } from "./helpers";

const EGP = (n: number) => n * 100;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");
const cookieFor = async (user: User) => `lafta_session=${await withUser(null, (tx) => createSession(tx, user.id))}`;
const req = (method: string, url: string, cookie: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`http://app.lafta.test${url}`, {
    method, headers: { host: "app.lafta.test", cookie, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function membershipOf(org: TestOrg, user: User): Promise<string> {
  return (await as(org.owner, org.orgId, (tx, ctx) => listMembers(tx, ctx))).find((m) => m.email === user.email)!.id;
}
const titles = async (org: TestOrg, u: User) => (await as(u, org.orgId, (tx, ctx) => listNotifications(tx, ctx))).map((n) => n.title);

describe("A. notifications and task assignment follow effective access", () => {
  it("a deny in a branch stops its notifications, an individual allow brings them, and an old notification hides when access is taken away", async () => {
    const org = await newOrg("شركة الإشعارات");
    const A = org.branchId;
    const B = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب" }));
    const admin = await addTeamMember(org, "admin"); // ops.manage company-wide by role
    const managerB = await addTeamMember(org, "branch_manager", B);
    const managerA = await addTeamMember(org, "branch_manager", A);
    const providerB = await addTeamMember(org, "provider", B); // ops.work only
    const adminM = await membershipOf(org, admin);
    const providerM = await membershipOf(org, providerB);
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await addException(tx, ctx, { membershipId: adminM, permission: "ops.manage", effect: "deny", branchId: B });
      await addException(tx, ctx, { membershipId: providerM, permission: "ops.manage", effect: "allow", branchId: B });
    });
    const other = await newOrg("شركة تانية للإشعارات");

    await as(managerB, org.orgId, (tx, ctx) => reportIncident(tx, ctx, { branchId: B, title: "تسريب في فرع ب", category: "safety", severity: "critical" }));
    expect(await titles(org, managerB)).toEqual([expect.stringContaining("تسريب في فرع ب")]);
    expect(await titles(org, providerB)).toHaveLength(1); // allowed individually
    expect(await titles(org, org.owner)).toHaveLength(1);
    expect(await titles(org, admin)).toEqual([]); // denied in B although the role is company-wide
    expect(await titles(org, managerA)).toEqual([]); // another branch
    expect(await titles(other, other.owner)).toEqual([]); // another company

    // The admin still hears about branch A.
    await as(managerA, org.orgId, (tx, ctx) => reportIncident(tx, ctx, { branchId: A, title: "عطل في فرع أ", category: "operational", severity: "high" }));
    expect(await titles(org, admin)).toEqual([expect.stringContaining("عطل في فرع أ")]);

    // Access taken away after the notification was sent: it disappears from the list, the count and the API.
    const managerM = await membershipOf(org, managerB);
    const deny = await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: managerM, permission: "ops.manage", effect: "deny", branchId: B }));
    expect(await titles(org, managerB)).toEqual([]);
    expect(await as(managerB, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(0);
    const res = await notificationsRoute.GET(req("GET", `/api/orgs/${org.orgId}/notifications`, await cookieFor(managerB)), { params: Promise.resolve({ orgId: org.orgId }) });
    expect(JSON.stringify(await res.json())).not.toContain("تسريب");
    // Nothing was deleted: with the access back, it shows again.
    await as(org.owner, org.orgId, (tx, ctx) => removeException(tx, ctx, deny));
    expect(await titles(org, managerB)).toHaveLength(1);
    expect(await as(managerB, org.orgId, (tx, ctx) => unreadCount(tx, ctx))).toBe(1);

    // A notification written before notifications stored their permission is checked by its kind.
    await as(org.owner, org.orgId, (tx, ctx) => tx.query(
      "INSERT INTO notifications (org_id, membership_id, kind, title) VALUES ($1, $2, 'incident_serious', 'قديم'), ($1, $2, 'unknown_kind', 'مجهول')", [ctx.orgId, providerM]));
    expect(await titles(org, providerB)).toEqual(expect.arrayContaining(["قديم"]));
    expect(await titles(org, providerB)).not.toContain("مجهول");
    const allow = await as(org.owner, org.orgId, (tx) => tx.query<{ id: string }>("SELECT id FROM permission_exceptions WHERE membership_id = $1 AND effect = 'allow'", [providerM]));
    await as(org.owner, org.orgId, (tx, ctx) => removeException(tx, ctx, allow.rows[0]!.id));
    expect(await titles(org, providerB)).toEqual([]);
  });

  it("a task goes only to someone who may work in that branch today, and is flagged when they no longer can", async () => {
    const org = await newOrg("شركة المهام");
    const A = org.branchId;
    const B = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب" }));
    const worker = await addTeamMember(org, "provider"); // ops.work company-wide
    const accountant = await addTeamMember(org, "accountant"); // no ops.work at all
    const workerM = await membershipOf(org, worker);
    const accountantM = await membershipOf(org, accountant);
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await addException(tx, ctx, { membershipId: workerM, permission: "ops.work", effect: "deny", branchId: B });
      await addException(tx, ctx, { membershipId: accountantM, permission: "ops.work", effect: "allow", branchId: B });
    });
    const workers = await as(org.owner, org.orgId, (tx, ctx) => listWorkers(tx, ctx));
    expect(workers.find((w) => w.membershipId === workerM)?.branchIds).toEqual([A]);
    expect(workers.find((w) => w.membershipId === accountantM)?.branchIds).toEqual([B]);

    const task = (branchId: string, m: string) => as(org.owner, org.orgId, (tx, ctx) => createTask(tx, ctx, { branchId, title: "جرد الرف", assigneeMembershipId: m }));
    expect(await code(task(B, workerM))).toBe("assignee_branch"); // denied there
    expect(await code(task(B, accountantM))).toBe("ok"); // allowed there individually
    expect(await code(task(A, accountantM))).toBe("assignee_branch");
    const id = await task(A, workerM);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => assignTask(tx, ctx, id, accountantM)))).toBe("assignee_branch");

    // The worker loses branch A: the task stays his on paper (nothing is moved by itself) but is flagged, and he no longer sees it.
    const mine = async () => (await as(org.owner, org.orgId, (tx, ctx) => listTasks(tx, ctx, { taskId: id })))[0]!;
    expect((await mine()).needsReassign).toBe(false);
    await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: workerM, permission: "ops.work", effect: "deny", branchId: A }));
    await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: workerM, permission: "ops.view", effect: "deny" }));
    expect(await mine()).toMatchObject({ needsReassign: true, assigneeMembershipId: workerM });
    expect(await code(as(worker, org.orgId, (tx, ctx) => listTasks(tx, ctx)))).toBe("forbidden");
    // A suspended assignee is flagged too.
    const id2 = await task(B, accountantM);
    await as(org.owner, org.orgId, (tx, ctx) => setMemberStatus(tx, ctx, accountantM, "suspended"));
    expect((await as(org.owner, org.orgId, (tx, ctx) => listTasks(tx, ctx, { taskId: id2 })))[0]!.needsReassign).toBe(true);
  });
});

describe("B. unconfirmed online orders cannot hold a store's stock", () => {
  async function shop(stock: number) {
    const org = await newOrg("متجر الحماية");
    const slug = `guard-${randomUUID().slice(0, 8)}`;
    const s = await as(org.owner, org.orgId, async (tx, ctx) => {
      const wh = (await listWarehouses(tx, ctx))[0]!.id;
      await saveStore(tx, ctx, { name: "متجر", slug, warehouseId: wh, deliveryFee: 0, isPublished: true });
      const item = await createItem(tx, ctx, { name: "خلاط", salePrice: EGP(100) });
      await stockIn(tx, ctx, item, wh, stock, stock * EGP(60), { kind: "adjustment", refType: "test" });
      await saveProduct(tx, ctx, { itemId: item });
      return { wh, item };
    });
    let n = 0;
    const order = (qty: number, phone = `0100${String(1000000 + n++)}`) => withVisitor(async (tx, enter) => {
      await openPublicStore(tx, enter, slug);
      return placeOrder(tx, { name: "زائر", phone, address: "عنوان تجريبي", city: "القاهرة", paymentMethod: "cod", lines: [{ itemId: s.item, qty }] });
    });
    const reserved = async () => (await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === s.item)!.reserved;
    return { org, ...s, order, reserved };
  }

  it("made-up phone numbers hold at most the allowed share, also when the orders arrive together, and confirming frees room", async () => {
    const s = await shop(20);
    const ceiling = Math.ceil(20 * UNCONFIRMED.stockShare);
    // 12 orders of 3 units at the same moment, each with a different phone.
    const results = await Promise.all(Array.from({ length: 12 }, () => code(s.order(3))));
    const ok = results.filter((r) => r === "ok").length;
    expect(ok).toBe(Math.floor(ceiling / 3));
    expect(results.filter((r) => r === "held_for_review").length).toBe(12 - ok);
    expect(await s.reserved()).toBe(ok * 3);
    expect(await s.reserved()).toBeLessThanOrEqual(ceiling);
    // One by one: still refused, whatever the phone.
    for (let i = 0; i < 5; i++) expect(await code(s.order(3))).toBe("held_for_review");
    // A smaller order that fits is still taken: real customers are not locked out.
    expect(await code(s.order(ceiling - ok * 3))).toBe("ok");
    expect(await s.reserved()).toBe(ceiling);

    // Staff confirm one order (it becomes a sales order): its units no longer count as unconfirmed.
    const placed = await as(s.org.owner, s.org.orgId, (tx, ctx) => listOrders(tx, ctx, "placed"));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => confirmOrder(tx, ctx, placed[0]!.id));
    expect(await code(s.order(1))).toBe("ok");
    // Cancelling an unconfirmed order releases what it held.
    const before = await s.reserved();
    const second = (await as(s.org.owner, s.org.orgId, (tx, ctx) => listOrders(tx, ctx, "placed")))[0]!;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => cancelOrder(tx, ctx, second.id, "طلب وهمي"));
    expect(await s.reserved()).toBeLessThan(before);
  });

  it("one phone and one store have a ceiling of orders waiting for confirmation", async () => {
    const s = await shop(1000);
    for (let i = 0; i < UNCONFIRMED.perPhone; i++) expect(await code(s.order(1, "01012345678"))).toBe("ok");
    expect(await code(s.order(1, "01012345678"))).toBe("too_many_pending");
    expect(await code(s.order(1, "0101 234-5678"))).toBe("too_many_pending"); // the same number written differently
    for (let i = UNCONFIRMED.perPhone; i < UNCONFIRMED.perStore; i++) expect(await code(s.order(1))).toBe("ok");
    expect(await code(s.order(1))).toBe("store_busy");
    // The same request again (same key) still gets its own order back, not a refusal.
    const key = `k-${randomUUID()}`;
    const again = () => withVisitor(async (tx, enter) => {
      await openPublicStore(tx, enter, (await as(s.org.owner, s.org.orgId, (t) => t.query<{ slug: string }>("SELECT slug FROM stores"))).rows[0]!.slug);
      return placeOrder(tx, { name: "زائر", phone: "01099999999", address: "عنوان تجريبي", paymentMethod: "cod", lines: [{ itemId: s.item, qty: 1 }], idempotencyKey: key });
    });
    const first = (await as(s.org.owner, s.org.orgId, (tx, ctx) => listOrders(tx, ctx, "placed")))[0]!;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => cancelOrder(tx, ctx, first.id, "تجربة"));
    const [a, b] = await Promise.all([again(), again()]);
    expect(a.number).toBe(b.number);
  });
});

describe("C. one effect per idempotency key", () => {
  async function company() {
    const org = await newOrg("شركة عدم التكرار");
    await openingBalance(org, { bank: EGP(100_000) });
    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    const bank = () => as(org.owner, org.orgId, (tx) => bookBalance(tx, "1102"));
    return { org, today, bank };
  }

  it("an expense without a receipt number: double click, retry and simultaneous requests record it once", async () => {
    const { org, today, bank } = await company();
    const expense = (key: string | undefined, subtotal = EGP(500)) => as(org.owner, org.orgId, (tx, ctx) => recordExpense(tx, ctx, {
      branchId: org.branchId, date: today, supplierName: "كهربا", accountCode: "5109", subtotal, paidFrom: "bank", idempotencyKey: key,
    }));
    const key = `form-${randomUUID()}`;
    const five = await Promise.all(Array.from({ length: 5 }, () => expense(key)));
    expect(new Set(five.map((r) => r.id)).size).toBe(1);
    expect((await expense(key)).id).toBe(five[0]!.id); // a late retry
    expect(await bank()).toBe(EGP(100_000 - 500));
    expect(await as(org.owner, org.orgId, (tx, ctx) => listExpenses(tx, ctx))).toHaveLength(1);

    // The same key for something else is refused; a second real expense (its own key, or none) is recorded.
    expect(await code(expense(key, EGP(900)))).toBe("idempotency_conflict");
    await expense(`form-${randomUUID()}`);
    await expense(undefined);
    await expense(undefined);
    expect(await as(org.owner, org.orgId, (tx, ctx) => listExpenses(tx, ctx))).toHaveLength(4);
    expect(await bank()).toBe(EGP(100_000 - 4 * 500));

    // A failed attempt keeps no key: the same key works once the problem is fixed.
    const k2 = `form-${randomUUID()}`;
    const big = () => as(org.owner, org.orgId, (tx, ctx) => recordExpense(tx, ctx, {
      branchId: org.branchId, date: today, supplierName: "إيجار", accountCode: "5108", subtotal: EGP(98_500), paidFrom: "bank", idempotencyKey: k2,
    }));
    const manager = await addTeamMember(org, "branch_manager", org.branchId);
    expect(await code(as(manager, org.orgId, (tx, ctx) => recordExpense(tx, ctx, {
      branchId: org.branchId, date: today, supplierName: "إيجار", accountCode: "5108", subtotal: EGP(98_500), paidFrom: "bank", idempotencyKey: k2,
    })))).toBe("insufficient_funds");
    expect(await bank()).toBe(EGP(98_000));
    await openingBalance(org, { bank: EGP(1000) });
    expect(await code(big())).toBe("ok");
    expect(await bank()).toBe(EGP(500));

    // Through the API with the Idempotency-Key header.
    const cookie = await cookieFor(org.owner);
    const post = () => expensesRoute.POST(
      req("POST", `/api/orgs/${org.orgId}/expenses`, cookie, { branchId: org.branchId, date: today, supplierName: "نت", accountCode: "5109", subtotal: EGP(100), paidFrom: "bank" }, { "idempotency-key": "api-key-0001" }),
      { params: Promise.resolve({ orgId: org.orgId }) });
    const [r1, r2] = [await (await post()).json(), await (await post()).json()];
    expect(r1.id).toBe(r2.id);
    expect(await bank()).toBe(EGP(400));
  });

  it("buying an asset and moving stock happen once per key; without a key each request is its own operation", async () => {
    const { org, today, bank } = await company();
    const key = `form-${randomUUID()}`;
    const buy = (k?: string) => as(org.owner, org.orgId, (tx, ctx) => createAsset(tx, ctx, {
      name: "ماكينة قهوة", branchId: org.branchId, cost: EGP(12_000), lifeMonths: 36, startDate: today, paidFrom: "bank", idempotencyKey: k,
    }));
    const ids = await Promise.all([buy(key), buy(key), buy(key)]);
    expect(new Set(ids).size).toBe(1);
    expect(await as(org.owner, org.orgId, (tx, ctx) => listAssets(tx, ctx))).toHaveLength(1);
    expect(await bank()).toBe(EGP(88_000));
    await buy(); // a second machine, really bought
    expect(await as(org.owner, org.orgId, (tx, ctx) => listAssets(tx, ctx))).toHaveLength(2);

    const w = await as(org.owner, org.orgId, async (tx, ctx) => {
      const B = await createBranch(tx, ctx, { name: "فرع ب" });
      const from = (await listWarehouses(tx, ctx))[0]!.id;
      const to = await createWarehouse(tx, ctx, { name: "مخزن ب", branchId: B });
      const item = await createItem(tx, ctx, { name: "كرتونة" });
      await stockIn(tx, ctx, item, from, 10, EGP(100), { kind: "adjustment", refType: "test" });
      return { from, to, item };
    });
    const qty = async (warehouseId: string) => (await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === w.item && l.warehouseId === warehouseId)?.qty ?? 0;
    const move = (k?: string, n = 3) => as(org.owner, org.orgId, (tx, ctx) => transferStock(tx, ctx, { itemId: w.item, fromWarehouseId: w.from, toWarehouseId: w.to, qty: n, idempotencyKey: k }));
    const tk = `form-${randomUUID()}`;
    const moved = await Promise.all([move(tk), move(tk), move(tk), move(tk)]);
    expect(new Set(moved.map((m) => m.transferId)).size).toBe(1);
    expect([await qty(w.from), await qty(w.to)]).toEqual([7, 3]);
    expect(await code(move(tk, 4))).toBe("idempotency_conflict");
    await move();
    await move();
    expect([await qty(w.from), await qty(w.to)]).toEqual([1, 9]);
    // The key table is the company's own: another company cannot see or reuse it.
    const other = await newOrg("شركة تانية للمفاتيح");
    expect((await as(other.owner, other.orgId, (tx) => tx.query("SELECT 1 FROM operation_keys"))).rowCount).toBe(0);
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE operation_keys SET result = '{}'"))).rejects.toThrow();
  });
});

describe("D. a booking with an invoice is not cancelled directly", () => {
  it("refused in the service, the API and the database; nothing is reversed; a booking without an invoice still cancels", async () => {
    const org = await newOrg("عيادة الفواتير");
    const cat = await seedCatalog(org);
    const at = (h: number) => new Date(Date.UTC(2032, 2, 1, h)).toISOString();
    const invoiced = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: at(8) }));
    const free = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: at(10) }));
    await as(org.owner, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, invoiced));
    const entries = () => as(org.owner, org.orgId, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM journal_entries")).rows[0]!.n);
    const before = await entries();

    for (const next of ["cancelled", "no_show"] as const) {
      expect(await code(as(org.owner, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, invoiced, next)))).toBe("booking_invoiced");
    }
    const res = await bookingStatusRoute.POST(
      req("POST", `/api/orgs/${org.orgId}/bookings/${invoiced}/status`, await cookieFor(org.owner), { status: "cancelled" }),
      { params: Promise.resolve({ orgId: org.orgId, bookingId: invoiced }) });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("booking_invoiced");
    // The database refuses on any other path too.
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [invoiced]))).rejects.toMatchObject({ code: "rejected" });
    const state = await as(org.owner, org.orgId, (tx) => tx.query<{ status: string }>("SELECT status FROM bookings WHERE id = $1", [invoiced]));
    expect(state.rows[0]!.status).toBe("confirmed");
    expect(await entries()).toBe(before); // no reversal, no refund

    // Completing it is still fine, and so is cancelling a booking nobody invoiced.
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, invoiced, "completed")))).toBe("ok");
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, free, "cancelled")))).toBe("ok");
  });
});
