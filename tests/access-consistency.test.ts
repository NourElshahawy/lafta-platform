// ERP phase 2, review of 6e4ab65 (BLOCK): a right taken away while an operation waited for a lock.
// The rule under test (src/server/kernel/authorize.ts, migration 0047): an operation reads access
// at ONE point, under the company's access lock held SHARED until it commits; every change of
// access takes that lock EXCLUSIVE in the database. So:
//   (a) a change made while an authorized operation waits (for the shift, the stock, the number
//       counter, an approval) waits for that operation: the operation is ordered before it;
//   (b) an operation that starts while a change is in progress waits for it, then reads the new
//       access and is refused;
//   (c) after the change, the next attempt, a retry of an earlier request included, is refused.
// What may never happen, and what these tests catch: an operation commits AFTER a change that took
// its right away has committed. Written to run unchanged on 6e4ab65, where the changes do not wait.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem } from "@/modules/inventory/service";
import { closeSession, listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { setMemberStatus } from "@/modules/orgs/service";
import { decideApproval, executeApproved, requestSaleApproval } from "@/modules/approvals/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };

async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 500, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    const warehouseId = (await tx.query<{ id: string }>("SELECT id FROM warehouses ORDER BY id LIMIT 1")).rows[0]!.id;
    return { itemId, customerId, registerId, sessionId, warehouseId };
  });
  // A first sale, so the counter row of POS numbers exists.
  await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: base.sessionId, method: "cash", lines: [{ itemId: base.itemId, qty: 1 }] }));
  return { org, ...base };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const own = <T,>(s: Shop, fn: Parameters<typeof as<T>>[2]) => as(s.org.owner, s.org.orgId, fn);
const membershipOf = (s: Shop, u: User) => withOrg(s.org.owner.id, s.org.orgId, async (tx) =>
  (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [u.id])).rows[0]!.id);
const sales = (s: Shop) => withOrg(s.org.owner.id, s.org.orgId, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM pos_sales")).rows[0]!.n);
/** A cashier with pos.sell, payment.collect, sale.credit and discount.give in the branch. */
async function cashierOf(s: Shop) {
  const u = await addTeamMember(s.org, "receptionist", s.org.branchId);
  const m = await membershipOf(s, u);
  for (const permission of ["sale.credit", "discount.give"] as const) await own(s, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission, effect: "allow" }));
  return { u, m };
}
/** Another transaction (the owner) holds `sql` until released. */
function hold(s: Shop, sql: string, params: unknown[]) {
  const g = gate();
  const held = own(s, async (tx) => { await tx.query(sql, params); await g.p; });
  return { release: async () => { g.open(); await held; } };
}
/** Settles in order: which of the named promises finished first. */
function track() {
  const order: string[] = [];
  const t = <T,>(name: string, p: Promise<T>) => p.then((v) => { order.push(name); return v; }, (e) => { order.push(name); throw e; });
  return { order, t };
}

/**
 * The core scenario: `op` starts holding its right and waits behind `lock`; while it waits, `revoke`
 * takes the right away. The change must not finish while the operation waits; the operation then
 * commits first, the change after; and the next try (`again`) is refused with `refused`.
 */
async function waitsForTheOperation(s: Shop, lock: { sql: string; params: unknown[] }, op: () => Promise<unknown>, revoke: () => Promise<unknown>, again: () => Promise<unknown>, refused: string) {
  const before = await sales(s);
  const h = hold(s, lock.sql, lock.params);
  await sleep(250);
  const { order, t } = track();
  const o = code(t("operation", op()));
  await sleep(300); // the operation is past its authorization point and waits for the lock
  const r = code(t("change", revoke()));
  await sleep(400);
  const changeFinishedWhileWaiting = order.includes("change");
  await h.release();
  const [oc, rc] = await Promise.all([o, r]);
  // The outcome, all of it at once: the change committed, the operation went through, and it finished
  // BEFORE the change. On 6e4ab65 the change commits while the operation waits, and the operation then
  // commits after it on the right that was removed ({ operation: "ok", order: ["change", "operation"] }),
  // or is refused by the late check when its wait came before it.
  expect({ change: rc, operation: oc, order, changeFinishedWhileWaiting }).toEqual({ change: "ok", operation: "ok", order: ["operation", "change"], changeFinishedWhileWaiting: false });
  expect(await code(again())).toBe(refused);
  return { added: (await sales(s)) - before };
}

describe("a right taken away while an operation waits: the change waits for it, never commits in between", () => {
  it("pos.sell taken away while a cash sale waits for the till shift", async () => {
    const s = await shop("سحب البيع وقت انتظار الوردية");
    const c = await cashierOf(s);
    const sale = (key?: string) => as(c.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }], ...(key ? { idempotencyKey: key } : {}) }));
    const r = await waitsForTheOperation(s, { sql: "SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", params: [s.sessionId] },
      () => sale("acc-retry-1"),
      () => own(s, (tx, ctx) => addException(tx, ctx, { membershipId: c.m, permission: "pos.sell", effect: "deny" })),
      () => sale("acc-retry-1"), // the retry of the request that sold: refused now, it does not return the sale to someone without the right
      "forbidden");
    expect(r.added).toBe(1);
  });

  it("sale.credit taken away while a sale on credit waits for the sale number", async () => {
    const s = await shop("سحب الآجل وقت انتظار الرقم");
    const c = await cashierOf(s);
    const sale = () => as(c.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }));
    const r = await waitsForTheOperation(s, { sql: "SELECT 1 FROM doc_counters WHERE kind = 'POS' FOR UPDATE", params: [] },
      sale,
      () => own(s, (tx, ctx) => addException(tx, ctx, { membershipId: c.m, permission: "sale.credit", effect: "deny" })),
      sale, "credit_not_allowed");
    expect(r.added).toBe(1);
  });

  it("discount.give taken away while a discounted sale waits for the stock", async () => {
    const s = await shop("سحب الخصم وقت انتظار المخزون");
    const c = await cashierOf(s);
    const sale = () => as(c.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1, discount: 500 }] }));
    await waitsForTheOperation(s, { sql: "SELECT 1 FROM stock_levels WHERE item_id = $1 AND warehouse_id = $2 FOR UPDATE", params: [s.itemId, s.warehouseId] },
      sale,
      () => own(s, (tx, ctx) => addException(tx, ctx, { membershipId: c.m, permission: "discount.give", effect: "deny" })),
      sale, "forbidden");
  });

  it("the membership ended while a sale waits for the shift", async () => {
    const s = await shop("إيقاف العضو وقت البيع");
    const c = await cashierOf(s);
    const sale = () => as(c.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }));
    await waitsForTheOperation(s, { sql: "SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", params: [s.sessionId] },
      sale, () => own(s, (tx, ctx) => setMemberStatus(tx, ctx, c.m, "suspended")), sale, "not_member");
  });

  it("closing and opening a shift: pos.sell taken away while they wait for the shift and the till", async () => {
    const s = await shop("سحب الصلاحية وقت قفل وفتح الوردية");
    const c = await cashierOf(s);
    await waitsForTheOperation(s, { sql: "SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", params: [s.sessionId] },
      () => as(c.u, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 0)),
      () => own(s, (tx, ctx) => addException(tx, ctx, { membershipId: c.m, permission: "pos.sell", effect: "deny", branchId: s.org.branchId })),
      () => as(c.u, s.org.orgId, (tx, ctx) => openSession(tx, ctx, s.registerId, 0)), "forbidden");
    const d = await cashierOf(s);
    await waitsForTheOperation(s, { sql: "SELECT 1 FROM pos_registers WHERE id = $1 FOR UPDATE", params: [s.registerId] },
      () => as(d.u, s.org.orgId, (tx, ctx) => openSession(tx, ctx, s.registerId, 0)),
      () => own(s, (tx, ctx) => addException(tx, ctx, { membershipId: d.m, permission: "pos.sell", effect: "deny" })),
      async () => { const id = await own(s, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM pos_sessions WHERE status = 'open'")).rows[0]!.id); return as(d.u, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, id, 0)); },
      "forbidden");
  });

  it("a change written straight to the table by the app role (not through the service) waits the same: the rule is in the database", async () => {
    const s = await shop("تعديل مباشر للصلاحيات");
    const c = await cashierOf(s);
    const sale = () => as(c.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }));
    await waitsForTheOperation(s, { sql: "SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", params: [s.sessionId] },
      sale,
      () => own(s, (tx) => tx.query("DELETE FROM permission_exceptions WHERE membership_id = $1 AND permission = 'sale.credit'", [c.m])),
      sale, "credit_not_allowed");
  });
});

describe("a manager's approval: the approver's rights are read at the operation's authorization point too", () => {
  async function approved(s: Shop) {
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId); // no sale.credit
    const manager = await addTeamMember(s.org, "admin"); // pos.manage and sale.credit, company-wide
    const input = { sessionId: s.sessionId, method: "credit" as const, customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] };
    const ask = () => as(cashier, s.org.orgId, (tx, ctx) => requestSaleApproval(tx, ctx, input));
    const a = await ask();
    await as(manager, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, a.requestId, "approve"));
    const b = await ask();
    await as(manager, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, b.requestId, "approve"));
    return { cashier, manager, m: await membershipOf(s, manager), a: a.requestId, b: b.requestId };
  }

  it("the manager's sale.credit taken away while the approved sale waits for the shift: the change waits; the next approved sale is refused", async () => {
    const s = await shop("سحب صلاحية المدير وقت التنفيذ");
    const x = await approved(s);
    const run = (id: string) => as(x.cashier, s.org.orgId, (tx, ctx) => executeApproved(tx, ctx, id));
    await waitsForTheOperation(s, { sql: "SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", params: [s.sessionId] },
      () => run(x.a),
      () => own(s, (tx, ctx) => addException(tx, ctx, { membershipId: x.m, permission: "sale.credit", effect: "deny" })),
      () => run(x.b), "approval_revoked");
    // Running the first one again returns the sale it made (the request is used), nothing new.
    const before = await sales(s);
    expect(await code(run(x.a))).toBe("ok");
    expect(await sales(s)).toBe(before);
  });

  it("the manager suspended while a sale approved by them waits for the stock", async () => {
    const s = await shop("إيقاف المدير وقت التنفيذ");
    const x = await approved(s);
    const run = (id: string) => as(x.cashier, s.org.orgId, (tx, ctx) => executeApproved(tx, ctx, id));
    await waitsForTheOperation(s, { sql: "SELECT 1 FROM stock_levels WHERE item_id = $1 AND warehouse_id = $2 FOR UPDATE", params: [s.itemId, s.warehouseId] },
      () => run(x.a), () => own(s, (tx, ctx) => setMemberStatus(tx, ctx, x.m, "suspended")), () => run(x.b), "approval_revoked");
  });
});

describe("the other direction: an operation that starts while a change is in progress waits for it and reads the new access", () => {
  it("a change not yet committed (sale.credit taken away): the sale waits, then is refused; nothing is sold", async () => {
    const s = await shop("بيع وقت تعديل الصلاحيات");
    const c = await cashierOf(s);
    const before = await sales(s);
    const g = gate();
    const change = own(s, async (tx, ctx) => { await addException(tx, ctx, { membershipId: c.m, permission: "sale.credit", effect: "deny" }); await g.p; });
    await sleep(300);
    const { order, t } = track();
    const sale = code(t("sale", as(c.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }))));
    await sleep(400);
    const finishedBeforeTheChange = order.includes("sale");
    g.open();
    await change;
    expect(await sale).toBe("credit_not_allowed");
    expect(finishedBeforeTheChange).toBe(false);
    expect(await sales(s)).toBe(before);
  });

  it("guards: sales by different cashiers do not wait for each other at the authorization point (the lock is shared)", async () => {
    const s = await shop("بيعتين مع بعض");
    const a = await cashierOf(s);
    const b = await cashierOf(s);
    const provider = await addTeamMember(s.org, "provider", s.org.branchId); // before: adding a member is a change of access
    const h = hold(s, "SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", [s.sessionId]);
    await sleep(250);
    const one = as(a.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }));
    await sleep(200);
    // While `one` holds the access lock shared and waits for the shift, another company member is not blocked
    // by it: a refused attempt (no right) answers at once.
    const t0 = Date.now();
    expect(await code(as(provider, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] })))).toBe("forbidden");
    expect(Date.now() - t0).toBeLessThan(1500);
    const two = as(b.u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }));
    await h.release();
    const [x, y] = await Promise.all([one, two]);
    expect(x.number).not.toBe(y.number);
  });
});
