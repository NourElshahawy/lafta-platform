// ERP phase 2, Codex review of 3d448a7 (CONDITIONAL): the cashier's sale locked the till shift
// (lockSession) BEFORE it checked pos.sell and sale.credit, so a member without the right waited
// behind another transaction's lock on that shift and got 55P03 (lock timeout) instead of a
// refusal. Written to run unchanged on 3d448a7, where the reproductions fail.
// Also here: the neighbours on the same shift and till (closing the shift, opening one, a
// discount without discount.give), a right taken away WHILE the sale waits for the shift (the last
// check inside the transaction reads the member's access again), and an honest sale that waits
// and then sells.
import { describe, expect, it } from "vitest";
import type { PoolClient } from "pg";
import type { User } from "@/modules/identity/service";
import type { Ctx } from "@/server/kernel/db";
import { addOpeningStock, createItem } from "@/modules/inventory/service";
import { closeSession, listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { trialBalance } from "@/modules/ledger/service";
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
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 500, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الآجل", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    return { itemId, customerId, registerId, sessionId };
  });
  return { org, ...base };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const own = <T,>(s: Shop, fn: Parameters<typeof as<T>>[2]) => as(s.org.owner, s.org.orgId, fn);
const state = async (s: Shop) => {
  const tb = await own(s, (tx, ctx) => trialBalance(tx, ctx));
  const r = await withOrg(s.org.owner.id, s.org.orgId, async (tx) => (await tx.query<{ sales: number; moves: number; open: number; inv: number }>(
    "SELECT (SELECT count(*)::int FROM pos_sales) AS sales, (SELECT count(*)::int FROM stock_moves) AS moves, (SELECT count(*)::int FROM pos_sessions WHERE status = 'open') AS open, (SELECT count(*)::int FROM invoices) AS inv",
  )).rows[0]!);
  return { books: tb.map((x) => `${x.code}:${x.debit}:${x.credit}`).join(","), ...r };
};

/** Another transaction (the owner) holds `lockSql` until released. */
function hold(s: Shop, lockSql: string, params: unknown[]) {
  const g = gate();
  const held = own(s, async (tx) => { await tx.query(lockSql, params); await g.p; });
  return { release: async () => { g.open(); await held; } };
}
const holdShift = (s: Shop) => hold(s, "SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", [s.sessionId]);
/** Runs `fn` as `user` with a lock wait limit of 2 s; returns the outcome code and how long it took. */
async function timed(s: Shop, user: User, fn: (tx: PoolClient, ctx: Ctx) => Promise<unknown>) {
  const t0 = Date.now();
  const c = await code(as(user, s.org.orgId, async (tx, ctx) => { await tx.query("SET LOCAL lock_timeout = '2s'"); return fn(tx as PoolClient, ctx); }));
  return { code: c, ms: Date.now() - t0 };
}
const membershipOf = async (s: Shop, u: User) => (await withOrg(s.org.owner.id, s.org.orgId, async (tx) =>
  (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [u.id])).rows[0]!.id));

describe("POS: the right to sell is checked before the till shift is locked", () => {
  it("a cash sale by a member without pos.sell, while another transaction holds the shift: forbidden at once, nothing changed", async () => {
    const s = await shop("كاشير بلا صلاحية بيع");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId); // no pos.sell
    const before = await state(s);
    const h = holdShift(s);
    await sleep(250);
    const r = await timed(s, provider, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }));
    const k = await timed(s, provider, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }], idempotencyKey: "no-right-key-1" }));
    await h.release();
    expect([r.code, k.code]).toEqual(["forbidden", "forbidden"]);
    expect(r.ms).toBeLessThan(1500);
    expect(k.ms).toBeLessThan(1500);
    expect(await state(s)).toEqual(before);
  });

  it("a sale on credit by a cashier without sale.credit, while the shift is held: credit_not_allowed at once, nothing changed", async () => {
    const s = await shop("كاشير بلا صلاحية آجل");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId); // pos.sell and payment.collect, not sale.credit
    const before = await state(s);
    const h = holdShift(s);
    await sleep(250);
    const r = await timed(s, cashier, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }));
    await h.release();
    expect(r.code).toBe("credit_not_allowed");
    expect(r.ms).toBeLessThan(1500);
    expect(await state(s)).toEqual(before);
  });

  it("neighbours on the same till: a discount without discount.give, closing and opening a shift without pos.sell, all at once while held", async () => {
    const s = await shop("جيران الوردية");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId); // no discount.give
    const provider = await addTeamMember(s.org, "provider", s.org.branchId); // no pos.sell
    const second = await own(s, async (tx, ctx) => (await setupPointOfSale(tx, ctx, { registerName: "كاشير تاني" }).catch(() => null))?.registerId ?? null);
    const before = await state(s);
    const h = holdShift(s);
    const hr = hold(s, "SELECT 1 FROM pos_registers FOR UPDATE", []);
    await sleep(250);
    const runs = [
      await timed(s, cashier, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1, discount: 500 }] })),
      await timed(s, provider, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 0)),
      await timed(s, provider, (tx, ctx) => openSession(tx, ctx, second ?? s.registerId, 0)),
    ];
    await h.release();
    await hr.release();
    for (const r of runs) { expect(r.code).toBe("forbidden"); expect(r.ms).toBeLessThan(1500); }
    expect(await state(s)).toEqual(before);
  });

  it("a right taken away while the sale waits for the shift: the change waits for the sale (ordered before it); the next sale is refused", async () => {
    // Round of 6e4ab65 read the access again late; that was not enough (a wait after it). Now the sale's
    // access is read under the access lock and no change can commit before the sale does (tests/access-consistency.test.ts).
    const s = await shop("صلاحية اتسحبت وقت البيع");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const m = await membershipOf(s, cashier);
    await own(s, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "sale.credit", effect: "allow" }));
    const before = await state(s);
    const credit = () => code(as(cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] })));
    const h = holdShift(s);
    await sleep(250);
    const order: string[] = [];
    const sale = credit().then((c) => { order.push("sale"); return c; });
    await sleep(300);
    const change = own(s, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "sale.credit", effect: "deny" })).then(() => order.push("change"));
    await sleep(300);
    expect(order).toEqual([]); // the change waits for the sale that is already past its authorization point
    await h.release();
    await Promise.all([sale, change]);
    expect(await sale).toBe("ok");
    expect(order).toEqual(["sale", "change"]);
    expect(await credit()).toBe("credit_not_allowed");
    expect((await state(s)).sales).toBe(before.sales + 1);
  });

  it("guard: a cashier who holds the rights waits for the shift and then sells, cash and on credit, once each", async () => {
    const s = await shop("بيع سليم بعد الانتظار");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const m = await membershipOf(s, cashier);
    await own(s, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "sale.credit", effect: "allow" }));
    const h = holdShift(s);
    await sleep(250);
    const cash = as(cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }], idempotencyKey: "honest-cash-1" }));
    const credit = as(cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 2000, lines: [{ itemId: s.itemId, qty: 1 }] }));
    await sleep(300);
    await h.release();
    const [a, b] = await Promise.all([cash, credit]);
    expect(a.total).toBe(10000);
    expect(b.credit?.due).toBe(8000);
    const again = await as(cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }], idempotencyKey: "honest-cash-1" }));
    expect(again.id).toBe(a.id);
    expect((await state(s)).sales).toBe(2);
  });
});
