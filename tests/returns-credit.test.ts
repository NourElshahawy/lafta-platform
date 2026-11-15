// ERP phase 2, slice E: a return of a sale that is still owed.
// The credit note settles what is owed on its invoice first; only the rest is owed back to the
// customer, refunded by someone who may refund, or kept as purchase credit when the customer
// agrees. Nothing issued is edited: the invoice, its payments and the receipt stay; the return
// is a linked record approved by a manager. Stock comes back only for goods checked as sellable.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, listItems } from "@/modules/inventory/service";
import { listRegisters, openSession, sell, setupPointOfSale, saleDebt } from "@/modules/pos/service";
import { getInvoiceDocument } from "@/modules/billing/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { recordReceipt } from "@/modules/collections/service";
import { creditBalance } from "@/modules/collections/credit";
import {
  RETURN_CREDIT_CONSENT_AR, approveReturn, createReturn, creditReturnToCustomer, getReturn, postReturn, refundReturn, returnableLines,
  setLineCondition, submitReturn, updateReturnSettings,
} from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { balanceSheet } from "@/modules/reports/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

/** A shop whose return policy is approved and switched on, with an item at 100 (cost 60) and a customer who bought 10 on credit (1000) and paid `paidNow`. */
async function sold(name: string, paidNow: number, vat: "not_registered" | "registered" = "not_registered") {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, vat));
  await recordReturnPolicyApproval(org.orgId);
  await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 20, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل المرتجع", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    const sale = await sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow, lines: [{ itemId, qty: 10 }] });
    const lineId = (await returnableLines(tx, ctx, "pos_sale", sale.id)).lines[0]!.sourceLineId;
    return { org, itemId, customerId, sessionId, sale, invoiceId: sale.credit!.invoiceId, lineId };
  });
}
type Sold = Awaited<ReturnType<typeof sold>>;
const books = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));
  const of = (c: string) => { const r = tb.find((x) => x.code === c)!; return r.debit - r.credit; };
  return { cash: of("1101"), receivable: of("1201"), stock: of("1301"), owedBack: 0 - of("2103"), credit: 0 - of("2104"), revenue: 0 - of("4102"), returns: of("4103"), cogs: of("5102"), damaged: of("5110"), vat: 0 - of("2201") };
};
/** Draft → review → approved → posted, by the owner, for `qty` units in the given condition. */
async function returned(s: Sold, qty: number, condition: "sellable" | "damaged" = "sellable") {
  const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "العميل رجّع بضاعة", lines: [{ sourceLineId: s.lineId, qty, condition }] }));
  await as(s.org.owner, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, r.id));
  await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, r.id));
  const posted = await as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, r.id));
  return { id: r.id, ...posted };
}
const debt = (s: Sold) => as(s.org.owner, s.org.orgId, (tx) => saleDebt(tx, s.sale.id));
const onHand = async (s: Sold) => (await as(s.org.owner, s.org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!.onHand;

describe("a return of a sale on credit settles the debt first", () => {
  it("invoice 1000, paid 300, owed 700; a return of 200 leaves 500 owed and nothing to refund", async () => {
    const s = await sold("محل مرتجع 200", 30000);
    const before = await books(s.org);
    expect(before).toMatchObject({ cash: 30000, receivable: 70000, revenue: 100000 });
    const r = await returned(s, 2);
    expect(r).toMatchObject({ total: 20000, settled: 20000, cost: 12000 });
    expect(await debt(s)).toMatchObject({ total: 100000, paid: 50000, due: 50000 }); // 300 received + 200 by credit note
    const after = await books(s.org);
    // Dr مردودات المبيعات 200 / Cr العملاء 200; Dr المخزون 120 / Cr التكلفة 120. No cash, nothing owed back.
    expect(after).toEqual({ ...before, receivable: 50000, returns: 20000, stock: before.stock + 12000, cogs: before.cogs - 12000 });
    expect(await onHand(s)).toBe(12); // 10 left after the sale, 2 came back
    // The original documents are untouched, and the return is linked to them.
    const inv = await as(s.org.owner, s.org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, s.invoiceId));
    expect(inv.snapshot.total).toBe(100000);
    expect(inv.payments.map((p) => [p.method, p.amount])).toEqual([["cash", 30000], ["return", 20000]]);
    const view = await as(s.org.owner, s.org.orgId, (tx, ctx) => getReturn(tx, ctx, r.id));
    expect(view).toMatchObject({ status: "posted", total: 20000, settled: 20000, refunded: 0, credited: 0, owedBack: 0, sourceNumber: s.sale.number });
    expect(view.snapshot).toMatchObject({ kind: "credit_note", source: s.sale.number });
    // Nothing is owed back, so nothing can be paid back or turned into credit.
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 100, method: "cash" })))).toBe("invalid");
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 100, customerAgreed: true })))).toBe("invalid");
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => balanceSheet(tx, ctx, "2100-01-01"))).totalAssets).toBe((await as(s.org.owner, s.org.orgId, (tx, ctx) => balanceSheet(tx, ctx, "2100-01-01"))).totalLiabilitiesAndEquity);
  });

  it("invoice 1000, paid 900; a return of 200 settles the last 100 and owes 100 back: refunded in cash by someone who may, never forced into credit", async () => {
    const s = await sold("محل مرتجع فيه رد", 30000);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 60000, method: "cash", posSessionId: s.sessionId, allocations: [{ invoiceId: s.invoiceId, amount: 60000 }] })); // at the till: the drawer holds 900
    const before = await books(s.org); // cash 900, owed 100
    const r = await returned(s, 2);
    expect(r).toMatchObject({ total: 20000, settled: 10000 });
    expect(await debt(s)).toMatchObject({ paid: 100000, due: 0 });
    expect(await books(s.org)).toMatchObject({ receivable: 0, owedBack: 10000, cash: before.cash, credit: 0 });
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReturn(tx, ctx, r.id))).owedBack).toBe(10000);
    // Store credit only on the customer's word; the refund is the default and stays possible.
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 10000, customerAgreed: false })))).toBe("credit_needs_consent");
    expect(await as(s.org.owner, s.org.orgId, (tx) => creditBalance(tx, s.customerId))).toBe(0);
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 10001, method: "cash" })))).toBe("invalid"); // never more than is owed back
    await as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 10000, method: "cash", idempotencyKey: "refund-once-1" }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 10000, method: "cash", idempotencyKey: "refund-once-1" })); // a retry
    expect(await books(s.org)).toMatchObject({ cash: before.cash - 10000, owedBack: 0, receivable: 0 });
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 1, method: "cash" })))).toBe("invalid"); // no double refund
  });

  it("the same 100 owed back may be kept as purchase credit when the customer agrees: once, with the agreement recorded, and it is a liability", async () => {
    const s = await sold("محل مرتجع برصيد", 30000);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 60000, method: "cash", allocations: [{ invoiceId: s.invoiceId, amount: 60000 }] }));
    const before = await books(s.org);
    const r = await returned(s, 2);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 10000, customerAgreed: true }));
    expect(await books(s.org)).toMatchObject({ owedBack: 0, credit: 10000, cash: before.cash }); // Dr 2103 / Cr 2104, no money
    expect(await as(s.org.owner, s.org.orgId, (tx) => creditBalance(tx, s.customerId))).toBe(10000);
    const move = await q<{ kind: string; consent: { statement: string; recordedBy: string } }>(s.org.owner, s.org.orgId, "SELECT kind, consent FROM customer_credit_moves");
    expect(move).toEqual([{ kind: "returned", consent: expect.objectContaining({ statement: RETURN_CREDIT_CONSENT_AR, recordedBy: s.org.owner.id }) }]);
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 1, customerAgreed: true })))).toBe("duplicate");
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 1, method: "cash" })))).toBe("invalid");
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReturn(tx, ctx, r.id)))).toMatchObject({ credited: 10000, owedBack: 0 });
  });

  it("invoice 1000 paid in full, everything returned: nothing is owed, 1000 is owed back as a refund; the money received is not erased", async () => {
    const s = await sold("محل مرتجع كامل", 30000);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 70000, method: "cash", allocations: [{ invoiceId: s.invoiceId, amount: 70000 }] }));
    const r = await returned(s, 10);
    expect(r).toMatchObject({ total: 100000, settled: 0 });
    expect(await books(s.org)).toMatchObject({ cash: 100000, receivable: 0, owedBack: 100000, revenue: 100000, returns: 100000 });
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM payments WHERE method IN ('cash')")).toEqual([{ n: 2 }]); // both payments still there
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM receipts")).toEqual([{ n: 1 }]);
    expect(await onHand(s)).toBe(20);
  });

  it("an unpaid sale returned in full is the cancellation of its invoice: nothing is owed, nothing is refunded, the goods are back, and the invoice is still there", async () => {
    const s = await sold("محل إلغاء فاتورة", 0);
    const r = await returned(s, 10);
    expect(r).toMatchObject({ total: 100000, settled: 100000 });
    expect(await debt(s)).toMatchObject({ total: 100000, due: 0 });
    expect(await books(s.org)).toMatchObject({ cash: 0, receivable: 0, owedBack: 0, returns: 100000 });
    expect(await q(s.org.owner, s.org.orgId, "SELECT status, total::text FROM invoices")).toEqual([{ status: "paid", total: "100000" }]);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM pos_sales")).toEqual([{ n: 1 }]);
  });

  it("a VAT-registered shop: the tax of the returned part goes back with it (1140 owed, return of 228, 912 left)", async () => {
    const s = await sold("محل مرتجع بضريبة", 0, "registered");
    const before = await books(s.org);
    expect(before).toMatchObject({ receivable: 114000, vat: 14000 });
    const r = await returned(s, 2);
    expect(r).toMatchObject({ total: 22800, settled: 22800 });
    expect(await books(s.org)).toMatchObject({ receivable: 91200, vat: 11200, returns: 20000 });
  });
});

describe("what a return of a sale on credit refuses, and who may do it", () => {
  it("more than was sold, the same goods twice, goods not yet checked; damaged goods settle the debt but do not go back on the shelf", async () => {
    const s = await sold("محل رفض المرتجع", 30000);
    const make = (qty: number, condition: "sellable" | "inspect" | "damaged" = "sellable") =>
      as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "مرتجع", lines: [{ sourceLineId: s.lineId, qty, condition }] }));
    expect(await code(make(11))).toBe("over_return");
    expect(await code(make(-1))).toBe("ZodError");
    const first = await returned(s, 6);
    expect(first.settled).toBe(60000);
    expect(await code(make(5))).toBe("over_return"); // 6 of 10 already came back
    // Not checked yet: it cannot be posted, so no stock and no money move.
    const unchecked = await make(2, "inspect");
    await as(s.org.owner, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, unchecked.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, unchecked.id));
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, unchecked.id)))).toBe("needs_inspection");
    const stockBefore = await onHand(s);
    const line = (await as(s.org.owner, s.org.orgId, (tx, ctx) => getReturn(tx, ctx, unchecked.id))).lines[0]!.id;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setLineCondition(tx, ctx, unchecked.id, line, "damaged"));
    const posted = await as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, unchecked.id));
    expect(posted.settled).toBe(10000); // only 100 was still owed (700 − 600): the other 100 is owed back
    expect(await onHand(s)).toBe(stockBefore); // damaged goods are not saleable stock
    expect(await books(s.org)).toMatchObject({ damaged: 12000, receivable: 0, owedBack: 10000 });
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, unchecked.id)))).toBe("bad_transition"); // not twice
  });

  it("a cashier (even one who sells on credit and collects) cannot approve, post or refund a return; a manager must; another company sees nothing", async () => {
    const s = await sold("محل صلاحيات المرتجع", 30000);
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const m = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM memberships WHERE user_id = $1", [cashier.id]))[0]!.id;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "sale.credit", effect: "allow" }));
    const r = await as(cashier, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "العميل رجّع", lines: [{ sourceLineId: s.lineId, qty: 2, condition: "sellable" }] }));
    await as(cashier, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, r.id)); // the draft is kept for the manager
    expect(await code(as(cashier, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, r.id)))).toBe("forbidden");
    expect(await code(as(cashier, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, r.id)))).toBe("forbidden");
    expect(await debt(s)).toMatchObject({ due: 70000 }); // a request changes nothing
    await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, r.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, r.id));
    expect(await code(as(cashier, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 100, method: "cash" })))).toBe("forbidden");
    expect(await code(as(cashier, s.org.orgId, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 100, customerAgreed: true })))).toBe("forbidden");
    const other = await newOrg("شركة غريبة عن المرتجع");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => getReturn(tx, ctx, r.id)))).toBe("not_found");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => postReturn(tx, ctx, r.id)))).toBe("not_found");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "مرتجع", lines: [{ sourceLineId: s.lineId, qty: 1 }] })))).toBe("not_found");
  });

  it("a return and a collection of the same invoice at the same moment never settle more than is owed", async () => {
    const s = await sold("محل مرتجع وتحصيل", 30000); // owes 700
    const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "مرتجع", lines: [{ sourceLineId: s.lineId, qty: 5, condition: "sellable" }] }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, r.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, r.id));
    const [post, pay] = await Promise.all([
      code(as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, r.id))),                                                                       // 500 by credit note
      code(as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 70000, method: "cash", allocations: [{ invoiceId: s.invoiceId, amount: 70000 }] }))), // all 700 in cash
    ]);
    expect(post).toBe("ok");
    const d = await debt(s);
    expect(d!.paid).toBeLessThanOrEqual(100000);
    const b = await books(s.org);
    if (pay === "ok") {
      // The payment got in first: the invoice was paid, so the whole return is owed back.
      expect([d!.due, b.receivable, b.owedBack]).toEqual([0, 0, 50000]);
    } else {
      // The return got in first: 200 is still owed, and the payment of 700 was refused, not cut down.
      expect(pay).toBe("over_allocation");
      expect([d!.due, b.receivable, b.owedBack]).toEqual([20000, 20000, 0]);
    }
  });
});

describe("a cash refund of a cashier sale comes out of that till's own drawer (independent review, finding 2)", () => {
  const closeShift = (s: Sold, counted: number) => as(s.org.owner, s.org.orgId, async (tx, ctx) => (await import("@/modules/pos/service")).closeSession(tx, ctx, s.sessionId, counted));
  const registerOf = async (s: Sold) => (await as(s.org.owner, s.org.orgId, (tx, ctx) => listRegisters(tx, ctx)))[0]!;

  it("a closed shift, or a drawer with less than the refund, refuses it even though the company's cash is enough; a drawer that holds it pays once", async () => {
    const s = await sold("محل درج الرد", 30000); // 300 in the drawer
    // 600 more is collected at the same till: the drawer holds 900.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 60000, method: "cash", posSessionId: s.sessionId, allocations: [{ invoiceId: s.invoiceId, amount: 60000 }] }));
    const r = await returned(s, 5); // 500: settles the last 100, owes 400 back
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReturn(tx, ctx, r.id))).owedBack).toBe(40000);
    const refund = (amount: number, key?: string) => code(as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount, method: "cash", ...(key ? { idempotencyKey: key } : {}) })));
    expect((await books(s.org)).cash).toBe(90000);
    // The shift is closed and counted (the 900 left the drawer with it): there is no drawer to pay from.
    await closeShift(s, 90000);
    expect(await refund(10000)).toBe("drawer_closed");
    expect((await books(s.org)).owedBack).toBe(40000); // nothing moved
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM refunds")).toEqual([{ n: 0 }]);
    // A new shift with 250 in the drawer: 400 still does not fit, 250 does, once.
    const reg = await registerOf(s);
    const next = await as(s.org.owner, s.org.orgId, (tx, ctx) => openSession(tx, ctx, reg.id, 25000));
    expect(await refund(40000)).toBe("drawer_short");
    expect(await refund(25000, "drawer-refund-1")).toBe("ok");
    expect(await refund(25000, "drawer-refund-1")).toBe("ok"); // a retry of the same request: the first refund
    expect(await refund(1)).toBe("drawer_short");                // the drawer is empty now
    // The company's cash is 900 and more; this drawer held 250. The refund left THIS drawer, kept against the collection it came from.
    expect(await q(s.org.owner, s.org.orgId, "SELECT method, amount::text FROM refunds")).toEqual([{ method: "original", amount: "25000" }]);
    expect(await q(s.org.owner, s.org.orgId, "SELECT method, back_as, amount::text, pos_session_id FROM return_refund_parts")).toEqual([{ method: "cash", back_as: "cash", amount: "25000", pos_session_id: next }]);
    expect((await registerOf(s)).openSession).toMatchObject({ cashRefunds: 25000 });
    const closed = await as(s.org.owner, s.org.orgId, async (tx, ctx) => (await import("@/modules/pos/service")).closeSession(tx, ctx, next, 0));
    expect(closed).toMatchObject({ expected: 0, difference: 0 });
    expect(await books(s.org)).toMatchObject({ cash: 65000, owedBack: 15000 });
    // What is still owed back came in as cash: it does not become a «transfer» (it waits for the drawer, or the customer chooses credit).
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 15000, method: "transfer", transferSent: true, transferRef: "TRX-1", overdrawReason: "رد بتحويل" })))).toBe("refund_back_original_only");
    expect(await books(s.org)).toMatchObject({ cash: 65000, owedBack: 15000 });
  });

  it("two refunds at the same moment cannot both come out of the same money in the drawer", async () => {
    const s = await sold("محل ردّين في لحظة", 0);
    // Two cash sales of 2 (200 each) at the till, and the credit sale paid there too. The shift is then closed
    // and counted, and the next one starts with 200: the drawer holds one of the two refunds, not both.
    const cashSale = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 2 }] }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 100000, method: "cash", posSessionId: s.sessionId, allocations: [{ invoiceId: s.invoiceId, amount: 100000 }] }));
    const a = await returned(s, 2); // 200 owed back
    const lineB = (await as(s.org.owner, s.org.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", cashSale.id))).lines[0]!.sourceLineId;
    const b = await as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: cashSale.id, reason: "مرتجع البيع النقدي", lines: [{ sourceLineId: lineB, qty: 2, condition: "sellable" }] }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, b.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, b.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, b.id)); // another 200 owed back
    await closeShift(s, 120000);
    await as(s.org.owner, s.org.orgId, async (tx, ctx) => openSession(tx, ctx, (await listRegisters(tx, ctx))[0]!.id, 20000));
    const both = await Promise.all([a.id, b.id].map((id) => code(as(s.org.owner, s.org.orgId, (tx, ctx) => refundReturn(tx, ctx, id, { amount: 20000, method: "cash" })))));
    expect([...both].sort()).toEqual(["drawer_short", "ok"]);
    expect((await registerOf(s)).openSession).toMatchObject({ cashRefunds: 20000 });
    expect(await books(s.org)).toMatchObject({ cash: 100000, owedBack: 20000 });
  });
});

describe("an invoice says what was money and what was not (independent review, finding 4)", () => {
  it("invoice 1000: 300 and 400 received, 300 settled by a credit note: 700 received, 300 by credit notes, nothing owed, never «1000 paid»", async () => {
    const s = await sold("محل عرض التسوية", 30000);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 40000, method: "cash", allocations: [{ invoiceId: s.invoiceId, amount: 40000 }] }));
    await returned(s, 3);
    const d = (await debt(s))!;
    expect(d).toMatchObject({ total: 100000, paid: 100000, due: 0, settlement: { received: 70000, fromCredit: 0, creditNotes: 30000 } });
    const inv = await as(s.org.owner, s.org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, s.invoiceId));
    expect(inv.settlement).toEqual({ received: 70000, fromCredit: 0, creditNotes: 30000, givenBack: 0, givenBackCash: 0, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 70000 });
    // The books say the same: cash 700, credit notes 300, nothing owed and nothing owed back.
    expect(await books(s.org)).toMatchObject({ cash: 70000, returns: 30000, receivable: 0, owedBack: 0 });
    // The three always add up to what the invoice counts as settled.
    expect(inv.settlement.received + inv.settlement.fromCredit + inv.settlement.creditNotes).toBe(inv.paid);
  });
});
