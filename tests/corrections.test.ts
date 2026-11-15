// ERP phase 2, independent review: the two linked corrections that were missing.
//   1. Reversing a collection receipt that was recorded wrongly (collections/reversal.ts).
//   2. Cancelling or correcting an issued invoice when no goods come back (billing/adjustments.ts).
// Neither edits or deletes what was issued; each is one linked record with a reason, by someone
// who holds a right of its own; each is balanced, happens once, and refuses what it cannot undo
// safely instead of guessing.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, listItems } from "@/modules/inventory/service";
import { closeSession, listRegisters, openSession, sell, setupPointOfSale, saleDebt } from "@/modules/pos/service";
import { getInvoiceDocument } from "@/modules/billing/service";
import { ADJUST_CREDIT_CONSENT_AR, adjustInvoice, getAdjustment, invoiceAdjustments } from "@/modules/billing/adjustments";
import { createCustomer } from "@/modules/catalog/service";
import { getReceiptRecord, recentReceipts, recordReceipt } from "@/modules/collections/service";
import { reverseReceipt } from "@/modules/collections/reversal";
import { creditBalance } from "@/modules/collections/credit";
import { approveReturn, createReturn, postReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { documentBrand } from "@/server/kernel/document";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

/** A shop with an item at 100 (cost 60, 20 on hand) and a customer who bought 10 on credit (1000) and paid `paidNow` at the till. */
async function sold(name: string, paidNow: number, vat: "not_registered" | "registered" = "not_registered") {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, vat));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 20, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل التصحيح", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    const sale = await sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow, lines: [{ itemId, qty: 10 }] });
    return { org, itemId, customerId, registerId, sessionId, sale, invoiceId: sale.credit!.invoiceId };
  });
}
type Sold = Awaited<ReturnType<typeof sold>>;
const books = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0)); // always balanced
  const of = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return { cash: of("1101"), bank: of("1102"), receivable: of("1201"), stock: of("1301"), owedBack: 0 - of("2103"), credit: 0 - of("2104"), revenue: 0 - of("4102"), returns: of("4103"), cogs: of("5102"), vat: 0 - of("2201") };
};
const debt = async (s: Sold) => (await as(s.org.owner, s.org.orgId, (tx) => saleDebt(tx, s.sale.id)))!;
const onHand = async (s: Sold) => (await as(s.org.owner, s.org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!.onHand;
const collect = (s: Sold, amount: number, more: Record<string, unknown> = {}, by: User = s.org.owner) =>
  as(by, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount, method: "cash", allocations: [{ invoiceId: s.invoiceId, amount: amount - Number(more.keepExcess ?? 0) }], ...more }));
const reverse = (s: Sold, receiptId: string, by: User = s.org.owner, more: Record<string, unknown> = {}) =>
  as(by, s.org.orgId, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId, reason: "اتسجّل على العميل الغلط", ...more }));
const adjust = (s: Sold, input: Record<string, unknown>, by: User = s.org.owner) =>
  as(by, s.org.orgId, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId: s.invoiceId, reason: "الفاتورة صدرت بالغلط", ...input } as never));
const register = async (s: Sold) => (await as(s.org.owner, s.org.orgId, (tx, ctx) => listRegisters(tx, ctx)))[0]!;
const counts = (s: Sold) => q<{ entries: number; payments: number; moves: number }>(s.org.owner, s.org.orgId,
  "SELECT (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM payments) AS payments, (SELECT count(*)::int FROM stock_moves) AS moves").then((r) => r[0]!);

describe("reversing a collection receipt that was recorded wrongly", () => {
  it("one linked reversal by someone who holds the right: the invoice is owed again, the money leaves the books, the receipt stays, and it happens once", async () => {
    const s = await sold("محل عكس التحصيل", 30000); // owes 700
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId); // collects by default
    const manager = await addTeamMember(s.org, "branch_manager", s.org.branchId);
    const admin = await addTeamMember(s.org, "admin");
    const wrong = await collect(s, 50000, {}, cashier); // 500 that should have been 50
    const before = await books(s.org);
    expect(before).toMatchObject({ cash: 80000, receivable: 20000 });
    // Collecting does not give the right to reverse; neither does managing the branch or the company's settings.
    for (const u of [cashier, manager, admin]) expect(await code(reverse(s, wrong.id, u))).toBe("forbidden");
    expect(await code(reverse(s, wrong.id, s.org.owner, { reason: "غلط" }))).toBe("ZodError"); // a reason, not a word
    const stranger = await newOrg("شركة غريبة عن العكس");
    expect(await code(as(stranger.owner, stranger.orgId, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId: wrong.id, reason: "محاولة من شركة تانية" })))).toBe("not_found");
    expect(await books(s.org)).toEqual(before);

    const rev = await reverse(s, wrong.id, s.org.owner, { idempotencyKey: "reverse-once-1" });
    expect(rev).toMatchObject({ receiptNumber: wrong.number, amount: 50000, creditTakenBack: 0, invoices: [{ invoiceId: s.invoiceId, amount: 50000 }] });
    expect(rev.number).toMatch(/^REV-\d{4}-\d{6}$/);
    // Dr العملاء 500 / Cr الخزينة 500: exactly the receipt's entry mirrored.
    expect(await books(s.org)).toEqual({ ...before, cash: 30000, receivable: 70000 });
    const lines = await q<{ code: string; debit: string; credit: string }>(s.org.owner, s.org.orgId,
      `SELECT a.code, l.debit::text, l.credit::text FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN journal_entries e ON e.id = l.entry_id
        WHERE e.source_type = 'receipt_reversal' AND e.source_id = $1 ORDER BY a.code`, [rev.id]);
    expect(lines).toEqual([{ code: "1101", debit: "0", credit: "50000" }, { code: "1201", debit: "50000", credit: "0" }]);
    expect(await debt(s)).toMatchObject({ paid: 30000, due: 70000, settlement: { received: 30000, fromCredit: 0, creditNotes: 0 } });
    // The receipt and its split are still there, marked as undone; nothing negative was written.
    const inv = await as(s.org.owner, s.org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, s.invoiceId));
    expect(inv.payments.map((p) => [p.method, p.amount, p.reversed])).toEqual([["cash", 30000, false], ["cash", 50000, true]]);
    expect(inv.status).toBe("issued");
    const rec = await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceiptRecord(tx, ctx, wrong.id));
    expect(rec).toMatchObject({ amount: 50000, canReverse: false, reversal: { number: rev.number, reason: "اتسجّل على العميل الغلط", by: s.org.owner.name } });
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => recentReceipts(tx, ctx)))[0]).toMatchObject({ id: wrong.id, reversed: true });
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM payments WHERE amount < 0")).toEqual([{ n: 0 }]);
    // Once: a retry of the same request returns the same reversal; any other attempt is refused.
    expect((await reverse(s, wrong.id, s.org.owner, { idempotencyKey: "reverse-once-1" })).id).toBe(rev.id);
    expect(await code(reverse(s, wrong.id))).toBe("already_reversed");
    expect(await code(reverse(s, wrong.id, s.org.owner, { idempotencyKey: "another-key-22" }))).toBe("already_reversed");
    expect(await books(s.org)).toMatchObject({ cash: 30000, receivable: 70000 });
    // Who, when, why and what, in the audit log.
    const log = await q<{ actor_user_id: string; data: Record<string, unknown> }>(s.org.owner, s.org.orgId, "SELECT actor_user_id, data FROM audit_log WHERE action = 'receipt.reverse'");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actor_user_id: s.org.owner.id, data: { receiptNumber: wrong.number, reason: "اتسجّل على العميل الغلط", amount: 50000, number: rev.number } });
    // The database holds the same lines: no second reversal, no edit or delete of either record, no un-reversing a row.
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE receipts SET amount = 1 WHERE id = $1", [wrong.id]))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM receipt_reversals"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE payments SET reversal_id = NULL WHERE receipt_id = $1", [wrong.id]))).toBe("rejected");
    // The right amount is then collected in the ordinary way.
    await collect(s, 5000, {}, cashier);
    expect(await debt(s)).toMatchObject({ paid: 35000, due: 65000 });
  });

  it("credit the receipt kept is taken back with it; once the customer has used that credit the reversal is refused and nothing moves", async () => {
    const s = await sold("محل عكس برصيد", 30000); // owes 700
    const first = await collect(s, 80000, { keepExcess: 10000, customerAgreed: true });
    expect(await as(s.org.owner, s.org.orgId, (tx) => creditBalance(tx, s.customerId))).toBe(10000);
    const rev = await reverse(s, first.id);
    expect(rev.creditTakenBack).toBe(10000);
    expect(await as(s.org.owner, s.org.orgId, (tx) => creditBalance(tx, s.customerId))).toBe(0);
    expect(await books(s.org)).toMatchObject({ cash: 30000, receivable: 70000, credit: 0 });
    // Again, and this time 40 of the kept 100 is spent on a sale before anyone notices the receipt was wrong.
    const second = await collect(s, 80000, { keepExcess: 10000, customerAgreed: true });
    await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, useCredit: 4000, lines: [{ itemId: s.itemId, qty: 1 }] }));
    const before = await books(s.org);
    const n = await counts(s);
    expect(await code(reverse(s, second.id))).toBe("reversal_needs_review");
    expect(await books(s.org)).toEqual(before);
    expect(await counts(s)).toEqual(n);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceiptRecord(tx, ctx, second.id))).reversal).toBeNull();
  });

  it("cash put in a till comes back out of that drawer while its shift is open; after the shift is counted the reversal is refused", async () => {
    const s = await sold("محل عكس من الدرج", 30000); // drawer 300
    const inDrawer = await collect(s, 20000, { posSessionId: s.sessionId });
    expect((await register(s)).openSession).toMatchObject({ cashCollected: 50000, cashRefunds: 0 });
    const rev = await reverse(s, inDrawer.id);
    expect(await q(s.org.owner, s.org.orgId, "SELECT pos_session_id FROM receipt_reversals WHERE id = $1", [rev.id])).toEqual([{ pos_session_id: s.sessionId }]);
    expect((await register(s)).openSession).toMatchObject({ cashCollected: 50000, cashRefunds: 20000 });
    const again = await collect(s, 20000, { posSessionId: s.sessionId });
    // The shift is closed and counted with that 200 in it: the count already settled the drawer.
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 50000))).toMatchObject({ expected: 50000, difference: 0 });
    const before = await books(s.org);
    expect(await code(reverse(s, again.id))).toBe("reversal_needs_review");
    expect(await books(s.org)).toEqual(before);
  });

  it("money owed back on the invoice after the receipt (a return) blocks the reversal; a reversal and a collection at the same moment never settle more than the invoice", async () => {
    const s = await sold("محل عكس بعد مرتجع", 30000);
    await recordReturnPolicyApproval(s.org.orgId);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
    const all = await collect(s, 70000); // paid in full
    const line = (await as(s.org.owner, s.org.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", s.sale.id))).lines[0]!.sourceLineId;
    const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "مرتجع بعد السداد", lines: [{ sourceLineId: line, qty: 2, condition: "sellable" }] }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, r.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, r.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, r.id)); // 200 owed back because the invoice was paid
    const before = await books(s.org);
    expect(before.owedBack).toBe(20000);
    expect(await code(reverse(s, all.id))).toBe("reversal_needs_review");
    expect(await books(s.org)).toEqual(before);

    const t = await sold("محل عكس وتحصيل في لحظة", 30000);
    const a = await collect(t, 50000);
    const [undo, pay] = await Promise.all([code(reverse(t, a.id)), code(collect(t, 20000))]);
    expect(undo).toBe("ok");
    expect(pay).toBe("ok"); // 200 fits whether it ran before or after the reversal
    const d = await debt(t);
    expect(d).toMatchObject({ paid: 50000, due: 50000, settlement: { received: 50000 } });
    expect(await books(t.org)).toMatchObject({ cash: 50000, receivable: 50000 });
    // Two reversals of one receipt at the same moment: one.
    const b = await collect(t, 10000);
    const both = await Promise.all([code(reverse(t, b.id)), code(reverse(t, b.id))]);
    expect([...both].sort()).toEqual(["already_reversed", "ok"]);
    expect(await q(t.org.owner, t.org.orgId, "SELECT count(*)::int AS n FROM receipt_reversals WHERE receipt_id = $1", [b.id])).toEqual([{ n: 1 }]);
  });
});

describe("an invoice issued by mistake whose goods never left the shop is cancelled, not returned", () => {
  it("nothing collected: the debt, the revenue and the cost are undone, the goods are on the shelf again, and the invoice is still there with a linked credit note", async () => {
    const s = await sold("محل إلغاء فاتورة", 0);
    const before = await books(s.org);
    expect(before).toMatchObject({ receivable: 100000, revenue: 100000, cogs: 60000, stock: 60000 });
    expect(await onHand(s)).toBe(10);
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const manager = await addTeamMember(s.org, "branch_manager", s.org.branchId);
    const admin = await addTeamMember(s.org, "admin");
    for (const u of [cashier, manager, admin]) expect(await code(adjust(s, { kind: "not_delivered" }, u))).toBe("forbidden");
    const stranger = await newOrg("شركة غريبة عن الإلغاء");
    expect(await code(as(stranger.owner, stranger.orgId, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId: s.invoiceId, kind: "not_delivered", reason: "محاولة من شركة تانية" })))).toBe("not_found");
    expect(await code(adjust(s, { kind: "not_delivered", reason: "غلط" }))).toBe("ZodError");
    expect(await code(adjust(s, { kind: "not_delivered", amount: 5000 }))).toBe("invalid");       // a cancellation is the whole invoice
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "cash" }))).toBe("invalid");      // nothing was paid: nothing goes back
    expect(await books(s.org)).toEqual(before);

    const a = await adjust(s, { kind: "not_delivered", idempotencyKey: "cancel-once-01" });
    expect(a).toMatchObject({ kind: "not_delivered", total: 100000, settled: 100000, back: 0, backAs: null, costRestored: 60000 });
    expect(a.number).toMatch(/^ICN-\d{4}-\d{6}$/);
    // Dr المبيعات 1000 / Cr العملاء 1000; Dr المخزون 600 / Cr تكلفة المبيعات 600. No cash, no «returns».
    expect(await books(s.org)).toEqual({ ...before, receivable: 0, revenue: 0, cogs: 0, stock: 120000 });
    expect(await onHand(s)).toBe(20);
    const d = await debt(s);
    expect(d).toMatchObject({ total: 100000, paid: 100000, due: 0, settlement: { received: 0, fromCredit: 0, creditNotes: 100000 } }); // settled, never «paid»
    // The invoice is untouched; the credit note is its own document, with its kind in its title and the logo of its day.
    const inv = await as(s.org.owner, s.org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, s.invoiceId));
    expect(inv.snapshot.total).toBe(100000);
    expect(inv.payments.map((p) => [p.method, p.amount])).toEqual([["adjustment", 100000]]);
    const note = await as(s.org.owner, s.org.orgId, (tx, ctx) => getAdjustment(tx, ctx, a.id));
    expect(note).toMatchObject({ kind: "not_delivered", reason: "الفاتورة صدرت بالغلط", by: s.org.owner.name, invoiceNumber: inv.snapshot.number });
    expect(note.snapshot).toMatchObject({ kind: "credit_note", noteKind: "not_delivered", source: inv.snapshot.number, total: 100000 });
    expect(await as(s.org.owner, s.org.orgId, (tx) => documentBrand(tx, "adjustment", a.id))).toEqual({ logo: null, asIssued: true });
    const state = await as(s.org.owner, s.org.orgId, (tx, ctx) => invoiceAdjustments(tx, ctx, s.invoiceId));
    expect(state).toMatchObject({ cancelled: true, remaining: 0, blockedBy: "cancelled", canAdjust: true });
    // Once: a retry returns it; a second cancellation, a correction, a collection and a return are all refused.
    expect((await adjust(s, { kind: "not_delivered", idempotencyKey: "cancel-once-01" })).id).toBe(a.id);
    expect(await code(adjust(s, { kind: "not_delivered" }))).toBe("adjust_cancelled");
    expect(await code(adjust(s, { kind: "value", amount: 100 }))).toBe("adjust_cancelled");
    expect(await code(collect(s, 100))).toBe("already_paid");
    const line = (await as(s.org.owner, s.org.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", s.sale.id))).lines[0]!.sourceLineId;
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "مرتجع بعد الإلغاء", lines: [{ sourceLineId: line, qty: 1 }] })))).toBe("return_after_adjustment");
    expect(await onHand(s)).toBe(20); // the goods came back once
    const log = await q<{ actor_user_id: string; data: Record<string, unknown> }>(s.org.owner, s.org.orgId, "SELECT actor_user_id, data FROM audit_log WHERE action = 'invoice.adjust'");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actor_user_id: s.org.owner.id, data: { kind: "not_delivered", reason: "الفاتورة صدرت بالغلط", total: 100000, costRestored: 60000, number: a.number } });
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE invoice_adjustments SET total = 1"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM invoice_adjustments"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM invoices WHERE id = $1", [s.invoiceId]))).not.toBe("ok");
  });

  it("300 was collected with it in cash at the till: the 300 goes back from that till's drawer, or stays as purchase credit only with the customer's word; never by another way, never silently", async () => {
    const s = await sold("محل إلغاء فيه تحصيل", 30000); // drawer 300, owes 700
    const before = await books(s.org);
    expect(await code(adjust(s, { kind: "not_delivered" }))).toBe("adjust_back_needed");
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "customer_credit" }))).toBe("credit_needs_consent");
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "transfer" }))).toBe("adjust_back_original_only"); // it came in as cash
    expect(await books(s.org)).toEqual(before);
    expect(await onHand(s)).toBe(10);
    const a = await adjust(s, { kind: "not_delivered", backAs: "cash" });
    expect(a).toMatchObject({ total: 100000, settled: 70000, back: 30000, backAs: "original", backParts: [{ method: "cash", backAs: "cash", amount: 30000 }] });
    expect(await books(s.org)).toEqual({ ...before, cash: 0, receivable: 0, revenue: 0, cogs: 0, stock: 120000 });
    expect((await register(s)).openSession).toMatchObject({ cashCollected: 30000, cashRefunds: 30000 });
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 0))).toMatchObject({ expected: 0, difference: 0 });
    expect((await debt(s)).settlement).toEqual({ received: 30000, fromCredit: 0, creditNotes: 70000, givenBack: 30000, givenBackCash: 30000, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 0 });

    // The same with the shift already closed: there is no drawer to pay from; with the customer's word it becomes their credit.
    const t = await sold("محل إلغاء برصيد", 30000);
    await as(t.org.owner, t.org.orgId, (tx, ctx) => closeSession(tx, ctx, t.sessionId, 30000));
    expect(await code(adjust(t, { kind: "not_delivered", backAs: "cash" }))).toBe("drawer_closed");
    const c = await adjust(t, { kind: "not_delivered", backAs: "customer_credit", customerAgreed: true });
    expect(c).toMatchObject({ settled: 70000, back: 30000, backAs: "customer_credit" });
    expect(await as(t.org.owner, t.org.orgId, (tx) => creditBalance(tx, t.customerId))).toBe(30000);
    expect(await books(t.org)).toMatchObject({ cash: 30000, receivable: 0, revenue: 0, credit: 30000 }); // a liability, not income
    expect((await as(t.org.owner, t.org.orgId, (tx, ctx) => getAdjustment(tx, ctx, c.id))).consentStatement).toBe(ADJUST_CREDIT_CONSENT_AR);
  });

  it("two cancellations at once, or a cancellation and a collection at once: one of them, and the books stay balanced", async () => {
    const s = await sold("محل إلغاءين في لحظة", 0);
    const both = await Promise.all([code(adjust(s, { kind: "not_delivered" })), code(adjust(s, { kind: "not_delivered" }))]);
    expect([...both].sort()).toEqual(["adjust_cancelled", "ok"]);
    expect(await onHand(s)).toBe(20);
    expect(await books(s.org)).toMatchObject({ receivable: 0, revenue: 0, stock: 120000 });

    const t = await sold("محل إلغاء وتحصيل في لحظة", 0);
    const [cancel, pay] = await Promise.all([code(adjust(t, { kind: "not_delivered" })), code(collect(t, 100000))]);
    // Whichever got the invoice first: the other is refused (already settled, or money that must be given back explicitly).
    expect([[cancel, pay]]).toContainEqual(cancel === "ok" ? ["ok", "already_paid"] : ["adjust_back_needed", "ok"]);
    const b = await books(t.org);
    expect(b.receivable).toBe(0);
    expect((await debt(t)).paid).toBe(100000);
  });
});

describe("an invoice whose amount was wrong while the goods stay with the customer is reduced in value, and stock is not touched", () => {
  it("an overcharge of 200 on an unpaid 1000: 800 is owed, revenue is 800, and the shelf and the cost of sales do not move", async () => {
    const s = await sold("محل تصحيح قيمة", 0);
    const before = await books(s.org);
    const n = await counts(s);
    expect(await code(adjust(s, { kind: "value" }))).toBe("invalid"); // how much?
    expect(await code(adjust(s, { kind: "value", amount: 100001 }))).toBe("adjust_too_much");
    const a = await adjust(s, { kind: "value", amount: 20000, reason: "السعر اتكتب أعلى من المتفق عليه" });
    expect(a).toMatchObject({ kind: "value", total: 20000, settled: 20000, back: 0, costRestored: 0 });
    expect(await books(s.org)).toEqual({ ...before, receivable: 80000, revenue: 80000 }); // stock and cost of sales unchanged
    expect(await onHand(s)).toBe(10);                                                     // nothing came back
    expect((await counts(s)).moves).toBe(n.moves);                                        // no stock movement at all
    expect(await debt(s)).toMatchObject({ paid: 20000, due: 80000, settlement: { received: 0, creditNotes: 20000 } });
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getAdjustment(tx, ctx, a.id))).snapshot).toMatchObject({ noteKind: "value", total: 20000 });
    // Corrections add up to the invoice at most; a corrected invoice is not also «cancelled as not delivered».
    expect(await code(adjust(s, { kind: "value", amount: 80001 }))).toBe("adjust_too_much");
    expect(await code(adjust(s, { kind: "not_delivered" }))).toBe("adjust_exists");
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => invoiceAdjustments(tx, ctx, s.invoiceId)))).toMatchObject({ cancelled: false, remaining: 80000, blockedBy: null });
    // The rest is collected as usual.
    await collect(s, 80000);
    expect(await debt(s)).toMatchObject({ due: 0, settlement: { received: 80000, creditNotes: 20000 } });
    // Now everything owed is paid: a further correction is money to give back, explicitly.
    expect(await code(adjust(s, { kind: "value", amount: 5000 }))).toBe("adjust_back_needed");
    const back = await adjust(s, { kind: "value", amount: 5000, backAs: "customer_credit", customerAgreed: true });
    expect(back).toMatchObject({ settled: 0, back: 5000 });
    expect(await books(s.org)).toMatchObject({ receivable: 0, revenue: 75000, credit: 5000, cash: 80000, stock: before.stock, cogs: before.cogs });
  });

  it("an invoice partly settled from the customer's purchase credit never turns that credit into cash when it is cancelled", async () => {
    const s = await sold("محل إلغاء فيه رصيد", 0);
    await collect(s, 100000 + 20000, { keepExcess: 20000, customerAgreed: true }); // pays the first sale, keeps 200 as credit
    const second = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, useCredit: 20000, lines: [{ itemId: s.itemId, qty: 5 }] }));
    const t = { ...s, sale: second, invoiceId: second.credit!.invoiceId };
    expect(await debt(t)).toMatchObject({ total: 50000, paid: 20000, due: 30000, settlement: { received: 0, fromCredit: 20000 } });
    expect(await code(adjust(t, { kind: "not_delivered", backAs: "cash" }))).toBe("adjust_back_original_only");
    expect(await code(adjust(t, { kind: "not_delivered", backAs: "transfer" }))).toBe("adjust_back_original_only");
    // The way it came: it was the customer's credit, so it is their credit again, with no new agreement to ask for.
    const a = await adjust(t, { kind: "not_delivered", backAs: "original" });
    expect(a).toMatchObject({ settled: 30000, back: 20000, backAs: "original", backParts: [{ method: "customer_credit", backAs: "customer_credit", amount: 20000 }] });
    expect(await as(s.org.owner, s.org.orgId, (tx) => creditBalance(tx, s.customerId))).toBe(20000); // the credit is the customer's again
    expect(await books(s.org)).toMatchObject({ cash: 120000, credit: 20000, receivable: 0, revenue: 100000 });
  });

  it("a VAT-registered shop: the correction carries the invoice's own tax in proportion (1140: 228 takes 28 of tax, the rest takes the remaining 112)", async () => {
    const s = await sold("محل تصحيح بضريبة", 0, "registered");
    expect(await books(s.org)).toMatchObject({ receivable: 114000, revenue: 100000, vat: 14000 });
    await adjust(s, { kind: "value", amount: 22800 });
    expect(await books(s.org)).toMatchObject({ receivable: 91200, revenue: 80000, vat: 11200 });
    await adjust(s, { kind: "value", amount: 91200 });
    expect(await books(s.org)).toMatchObject({ receivable: 0, revenue: 0, vat: 0, stock: 60000, cogs: 60000 }); // the goods stayed with the customer
  });

  it("a sale that has a return, open or posted, is not corrected here; and the same request sent twice is one correction", async () => {
    const s = await sold("محل تصحيح عليه مرتجع", 0);
    const line = (await as(s.org.owner, s.org.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", s.sale.id))).lines[0]!.sourceLineId;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "مرتجع مفتوح", lines: [{ sourceLineId: line, qty: 1 }] }));
    expect(await code(adjust(s, { kind: "value", amount: 1000 }))).toBe("adjust_has_returns");
    expect(await code(adjust(s, { kind: "not_delivered" }))).toBe("adjust_has_returns");
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => invoiceAdjustments(tx, ctx, s.invoiceId))).blockedBy).toBe("returns");

    const t = await sold("محل تصحيح مرتين", 0);
    const one = await adjust(t, { kind: "value", amount: 1000, idempotencyKey: "value-once-001" });
    const two = await adjust(t, { kind: "value", amount: 1000, idempotencyKey: "value-once-001" });
    expect(two.id).toBe(one.id);
    expect(await code(adjust(t, { kind: "value", amount: 2000, idempotencyKey: "value-once-001" }))).not.toBe("ok"); // the same key for another request
    expect(await q(t.org.owner, t.org.orgId, "SELECT count(*)::int AS n FROM invoice_adjustments")).toEqual([{ n: 1 }]);
    expect((await books(t.org)).receivable).toBe(99000);
  });
});
