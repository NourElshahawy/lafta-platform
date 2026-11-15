// ERP phase 2, after the third report: the refund of a RETURN follows the one rule for money
// going back (src/modules/billing/money-back.ts), the same code a correction of an invoice runs.
// The defect, reproduced on c9058f5 before the fix: a sale collected by card was refunded in cash
// out of a drawer filled by other sales, a card collection on a credit sale likewise, and a
// «transfer» was recorded with nobody confirming it.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, listItems } from "@/modules/inventory/service";
import { closeSession, listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { recordReceipt } from "@/modules/collections/service";
import { creditBalance } from "@/modules/collections/credit";
import { approveReturn, createReturn, creditReturnToCustomer, getReturn, postReturn, refundReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, asHistory, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

/** A shop whose returns post, with an item at 100 (cost 60, 40 on hand), a customer, and one till with an open shift and an empty drawer. */
async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  await recordReturnPolicyApproval(org.orgId);
  await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 40, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الرد", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    return { org, itemId, customerId, registerId, sessionId };
  });
}
type Shop = Awaited<ReturnType<typeof shop>>;
const own = <T,>(s: Shop, fn: Parameters<typeof as<T>>[2]) => as(s.org.owner, s.org.orgId, fn);
const books = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0)); // always balanced
  const of = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return { cash: of("1101"), bank: of("1102"), receivable: of("1201"), stock: of("1301"), owedBack: 0 - of("2103"), credit: 0 - of("2104") };
};
const onHand = async (s: Shop) => (await own(s, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!.onHand;
const till = async (s: Shop) => (await own(s, (tx, ctx) => listRegisters(tx, ctx))).find((g) => g.id === s.registerId)!.openSession;
const sellNow = (s: Shop, qty: number, method: "cash" | "card", more: Record<string, unknown> = {}) =>
  own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method, lines: [{ itemId: s.itemId, qty }], ...more }));
const sellOnCredit = (s: Shop, qty: number, paidNow: number, paidMethod: "cash" | "card" = "cash") =>
  own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow, paidMethod, lines: [{ itemId: s.itemId, qty }] }));
/** A later collection on the invoice; cash goes into the till's drawer unless `office`. */
const collect = (s: Shop, invoiceId: string, amount: number, method: "cash" | "card" | "transfer", office = false) =>
  own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount, method, allocations: [{ invoiceId, amount }], ...(method === "cash" && !office ? { posSessionId: s.sessionId } : {}) }));
/** Draft → review → approved → posted, by the owner. */
async function giveBack(s: Shop, saleId: string, qty: number) {
  const line = (await own(s, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", saleId))).lines[0]!.sourceLineId;
  const r = await own(s, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId, reason: "العميل رجّع بضاعة", lines: [{ sourceLineId: line, qty, condition: "sellable" }] }));
  await own(s, (tx, ctx) => submitReturn(tx, ctx, r.id));
  await own(s, (tx, ctx) => approveReturn(tx, ctx, r.id));
  const posted = await own(s, (tx, ctx) => postReturn(tx, ctx, r.id));
  return { id: r.id, ...posted };
}
const refund = (s: Shop, id: string, amount: number, more: Record<string, unknown> = {}, by: User = s.org.owner, orgId = s.org.orgId) =>
  as(by, orgId, (tx, ctx) => refundReturn(tx, ctx, id, { amount, ...more } as never));
const SENT = { transferSent: true, transferRef: "TRX-778812" };
/** Everything a refund could write: when a refund is refused, all of this is as it was. */
const state = async (s: Shop) => ({
  books: await books(s.org),
  onHand: await onHand(s),
  drawer: (await till(s))?.cashRefunds ?? null,
  credit: await own(s, (tx) => creditBalance(tx, s.customerId)),
  rows: (await q<Record<string, number>>(s.org.owner, s.org.orgId,
    `SELECT (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM refunds) AS refunds, (SELECT count(*)::int FROM return_refund_parts) AS parts,
            (SELECT count(*)::int FROM customer_credit_moves) AS moves, (SELECT count(*)::int FROM stock_moves) AS stock, (SELECT count(*)::int FROM balance_exceptions) AS exceptions,
            (SELECT count(*)::int FROM audit_log WHERE action IN ('return.refund', 'return.credit')) AS audited,
            (SELECT COALESCE(sum(refunded + credited), 0)::int FROM return_documents) AS settled`))[0]!,
});
const parts = (s: Shop, returnId?: string) => q<{ method: string; back_as: string; amount: string; pos_session_id: string | null; has_refund: boolean }>(s.org.owner, s.org.orgId,
  "SELECT method, back_as, amount::text, pos_session_id, refund_id IS NOT NULL AS has_refund FROM return_refund_parts WHERE ($1::uuid IS NULL OR return_id = $1) ORDER BY created_at, method, id", [returnId ?? null]);

describe("a return's refund leaves the place the money came into, never another", () => {
  it("a sale collected by card is not refunded out of a cash drawer filled by another sale: refused whole, nothing recorded; the customer may choose purchase credit", async () => {
    const s = await shop("محل مرتجع كارت");
    const card = await sellNow(s, 3, "card", { customerId: s.customerId }); // 300 by card
    await sellNow(s, 3, "cash"); // 300 of somebody else's cash in the same drawer
    const r = await giveBack(s, card.id, 3);
    expect(r).toMatchObject({ total: 30000, settled: 0 });
    const before = await state(s);
    expect(before.books).toMatchObject({ cash: 30000, bank: 30000, owedBack: 30000 });
    // The defect: «cash» used to succeed here, paying 300 out of the drawer with the card money still in the bank.
    expect(await code(refund(s, r.id, 30000, { method: "cash" }))).toBe("refund_back_original_only");
    expect(await code(refund(s, r.id, 30000, { method: "transfer", ...SENT }))).toBe("refund_back_original_only");
    // The way it came: a card refund goes through the card provider, which the platform does not do. No pretend refund.
    expect(await code(refund(s, r.id, 30000))).toBe("refund_back_provider");
    expect(await code(refund(s, r.id, 30000, { method: "card" }))).toBe("refund_back_provider");
    expect(await code(refund(s, r.id, 100))).toBe("refund_back_provider"); // a part of it is the same card money
    expect(await state(s)).toEqual(before);
    // What the screen is told before anyone presses.
    const view = await own(s, (tx, ctx) => getReturn(tx, ctx, r.id));
    expect(view).toMatchObject({ owedBack: 30000, refunds: [], backPlan: [{ method: "card", way: "provider", amount: 30000 }] });
    // Purchase credit is the customer's choice, never the shop's: not without their word.
    expect(await code(own(s, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 30000, customerAgreed: false })))).toBe("credit_needs_consent");
    expect(await state(s)).toEqual(before);
    await own(s, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 30000, customerAgreed: true }));
    expect(await books(s.org)).toEqual({ ...before.books, owedBack: 0, credit: 30000 }); // no money left the drawer or the bank
    expect(await parts(s)).toEqual([{ method: "card", back_as: "customer_credit", amount: "30000", pos_session_id: null, has_refund: false }]);
    expect((await till(s))!.cashRefunds).toBe(0);
    expect(await own(s, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 30000))).toMatchObject({ expected: 30000, difference: 0 });
  });

  it("a card collection on a credit sale is not refunded in cash either, whatever the drawer holds", async () => {
    const s = await shop("محل آجل بكارت");
    const sale = await sellOnCredit(s, 10, 50000, "card"); // 1000 on credit, 500 by card at the till
    await sellNow(s, 5, "cash"); // 500 cash in the drawer
    const r = await giveBack(s, sale.id, 10);
    expect(r).toMatchObject({ total: 100000, settled: 50000 }); // 500 off the debt, 500 owed back
    const before = await state(s);
    expect(await code(refund(s, r.id, 50000, { method: "cash" }))).toBe("refund_back_original_only");
    expect(await code(refund(s, r.id, 50000))).toBe("refund_back_provider");
    expect(await state(s)).toEqual(before);
    expect(before.books).toMatchObject({ cash: 50000, bank: 50000, owedBack: 50000, receivable: 0 });
  });

  it("cash and card on one sale: the newest collection goes back first, a card part stops the whole refund, and the cash part goes back to its drawer once the card part is settled", async () => {
    const s = await shop("محل كاش وكارت");
    const sale = await sellOnCredit(s, 10, 30000, "cash"); // 300 cash at the till
    await collect(s, sale.credit!.invoiceId, 70000, "card"); // then 700 by card
    const r = await giveBack(s, sale.id, 10); // paid in full: all 1000 is owed back
    expect(r).toMatchObject({ total: 100000, settled: 0 });
    const before = await state(s);
    expect((await own(s, (tx, ctx) => getReturn(tx, ctx, r.id))).backPlan).toMatchObject([
      { method: "card", way: "provider", amount: 70000 }, { method: "cash", way: "cash", amount: 30000, till: "الكاشير" },
    ]);
    // All of it: the card part cannot go back from here, so the cash part does not move either.
    expect(await code(refund(s, r.id, 100000))).toBe("refund_back_provider");
    // 300 only: newest first means it is still the card money. No picking the cash out of order.
    expect(await code(refund(s, r.id, 30000))).toBe("refund_back_provider");
    expect(await code(refund(s, r.id, 30000, { method: "cash" }))).toBe("refund_back_original_only");
    expect(await state(s)).toEqual(before);
    // The customer chooses to keep the card part as purchase credit; what is left is the cash, and it goes back to its drawer.
    await own(s, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 70000, customerAgreed: true }));
    const done = await refund(s, r.id, 30000, { idempotencyKey: "cash-part-0001" });
    expect((await refund(s, r.id, 30000, { idempotencyKey: "cash-part-0001" })).id).toBe(done.id); // a retry is the same refund
    expect(await parts(s)).toEqual([
      { method: "card", back_as: "customer_credit", amount: "70000", pos_session_id: null, has_refund: false },
      { method: "cash", back_as: "cash", amount: "30000", pos_session_id: s.sessionId, has_refund: true },
    ]);
    expect(await books(s.org)).toEqual({ ...before.books, cash: 0, owedBack: 0, credit: 70000 });
    expect((await till(s))!.cashRefunds).toBe(30000);
    expect(await code(refund(s, r.id, 1))).toBe("invalid"); // nothing is left
    expect(await own(s, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 0))).toMatchObject({ expected: 0, difference: 0 });
  });

  it("cash and transfer, collected in parts, returned three times: each refund follows the receipts newest first; a transfer needs the person's confirmation and the bank's reference", async () => {
    const s = await shop("محل كاش وتحويل");
    const sale = await sellOnCredit(s, 10, 20000, "cash"); // 200 cash at the till
    const invoiceId = sale.credit!.invoiceId;
    await collect(s, invoiceId, 30000, "transfer"); // 300 by bank transfer
    await collect(s, invoiceId, 50000, "cash"); // 500 cash at the till: paid in full
    expect(await books(s.org)).toMatchObject({ cash: 70000, bank: 30000, receivable: 0 });

    // 1. Three come back (300): from the newest collection, the 500 cash, in two payments.
    const one = await giveBack(s, sale.id, 3);
    expect(await code(refund(s, one.id, 10000, { method: "transfer", ...SENT }))).toBe("refund_back_original_only"); // cash never becomes a transfer
    await refund(s, one.id, 10000);
    await refund(s, one.id, 20000, { method: "cash" }); // naming the way it came in changes nothing
    expect(await parts(s, one.id)).toEqual([
      { method: "cash", back_as: "cash", amount: "10000", pos_session_id: s.sessionId, has_refund: true },
      { method: "cash", back_as: "cash", amount: "20000", pos_session_id: s.sessionId, has_refund: true },
    ]);
    expect(await books(s.org)).toMatchObject({ cash: 40000, bank: 30000, owedBack: 0 });

    // 2. Four more (400): the 200 left of that cash, then 200 of the transfer.
    const two = await giveBack(s, sale.id, 4);
    expect((await own(s, (tx, ctx) => getReturn(tx, ctx, two.id))).backPlan).toMatchObject([{ method: "cash", way: "cash", amount: 20000 }, { method: "transfer", way: "transfer", amount: 20000 }]);
    const before = await state(s);
    // Recording it here is not making the transfer: without the confirmation AND the reference nothing is written, the cash part included.
    expect(await code(refund(s, two.id, 40000))).toBe("refund_transfer_unconfirmed");
    expect(await code(refund(s, two.id, 40000, { transferSent: true }))).toBe("refund_transfer_unconfirmed");
    expect(await code(refund(s, two.id, 40000, { transferRef: "TRX-1" }))).toBe("refund_transfer_unconfirmed");
    expect(await code(refund(s, two.id, 40000, { method: "cash" }))).toBe("refund_back_original_only");
    expect(await state(s)).toEqual(before);
    const paid = await refund(s, two.id, 40000, { ...SENT, idempotencyKey: "mixed-refund-0001" });
    expect((await refund(s, two.id, 40000, { ...SENT, idempotencyKey: "mixed-refund-0001" })).id).toBe(paid.id);
    expect(await code(refund(s, two.id, 40000, { ...SENT, transferRef: "TRX-other", idempotencyKey: "mixed-refund-0001" }))).not.toBe("ok"); // the same key with another request
    expect(await parts(s, two.id)).toEqual([
      { method: "cash", back_as: "cash", amount: "20000", pos_session_id: s.sessionId, has_refund: true },
      { method: "transfer", back_as: "transfer", amount: "20000", pos_session_id: null, has_refund: true },
    ]);
    expect(await books(s.org)).toMatchObject({ cash: 20000, bank: 10000, owedBack: 0 });
    // One balanced entry for the refund: Dr owed back 400 / Cr cash 200 / Cr bank 200.
    const lines = await q<{ code: string; debit: string; credit: string }>(s.org.owner, s.org.orgId,
      `SELECT a.code, l.debit::text, l.credit::text FROM journal_lines l JOIN accounts a ON a.id = l.account_id
        WHERE l.entry_id = (SELECT journal_entry_id FROM refunds WHERE id = $1) ORDER BY a.code`, [paid.id]);
    expect(lines).toEqual([{ code: "1101", debit: "0", credit: "20000" }, { code: "1102", debit: "0", credit: "20000" }, { code: "2103", debit: "40000", credit: "0" }]);
    // Who said the transfer was made, and its reference, are kept: in the refund and in the audit log.
    expect(await q(s.org.owner, s.org.orgId, "SELECT method, transfer_ref, pos_session_id FROM refunds WHERE id = $1", [paid.id])).toEqual([{ method: "original", transfer_ref: "TRX-778812", pos_session_id: null }]);
    const log = await q<{ data: Record<string, unknown> }>(s.org.owner, s.org.orgId, "SELECT data FROM audit_log WHERE action = 'return.refund' AND data->>'refundId' = $1", [paid.id]);
    expect(log[0]!.data).toMatchObject({ amount: 40000, method: "original", transferConfirmedBy: s.org.owner.id, transferRef: "TRX-778812", backParts: [{ method: "cash", backAs: "cash", amount: 20000, fromDrawer: s.sessionId }, { method: "transfer", backAs: "transfer", amount: 20000 }] });
    expect((await own(s, (tx, ctx) => getReturn(tx, ctx, two.id))).refunds).toMatchObject([{ amount: 40000, method: "original", transferRef: "TRX-778812", parts: [{ backAs: "cash", till: "الكاشير" }, { backAs: "transfer", till: null }] }]);

    // 3. The last three (300): the 100 left of the transfer, then the first 200 cash.
    const three = await giveBack(s, sale.id, 3);
    expect(await code(refund(s, three.id, 30000, SENT))).toBe("transfer_ref_used"); // the second refund's transfer cannot be recorded again (third review)
    await refund(s, three.id, 30000, { transferSent: true, transferRef: "TRX-778813" });
    expect(await parts(s, three.id)).toEqual([
      { method: "cash", back_as: "cash", amount: "20000", pos_session_id: s.sessionId, has_refund: true },
      { method: "transfer", back_as: "transfer", amount: "10000", pos_session_id: null, has_refund: true },
    ]);
    // Everything collected went back exactly once, the way it came: cash 700 to the drawer, 300 to the bank.
    expect(await books(s.org)).toMatchObject({ cash: 0, bank: 0, owedBack: 0, receivable: 0, credit: 0 });
    expect(await onHand(s)).toBe(40);
    expect(await q(s.org.owner, s.org.orgId, "SELECT back_as, sum(amount)::int AS total FROM return_refund_parts GROUP BY back_as ORDER BY back_as")).toEqual([{ back_as: "cash", total: 70000 }, { back_as: "transfer", total: 30000 }]);
    expect((await till(s))!.cashRefunds).toBe(70000);
    expect(await own(s, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 0))).toMatchObject({ expected: 0, difference: 0 });

    // The database holds the same rule, whatever code writes the row.
    const pay = await q<{ id: string; method: string; branch_id: string }>(s.org.owner, s.org.orgId, "SELECT id, method, branch_id FROM payments WHERE invoice_id = $1 AND method = 'transfer'", [invoiceId]);
    const ins = (paymentId: string | null, saleId: string | null, method: string, backAs: string, session: string | null, returnId = three.id) => code(q(s.org.owner, s.org.orgId,
      `INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, payment_id, pos_sale_id, method, back_as, amount, pos_session_id)
       VALUES (app_current_org(), $1, $2, (SELECT id FROM refunds WHERE return_id = $2 LIMIT 1), $3, $4, $5, $6, 1, $7)`, [pay[0]!.branch_id, returnId, paymentId, saleId, method, backAs, session]));
    expect(await ins(pay[0]!.id, null, "transfer", "cash", s.sessionId)).toBe("rejected"); // a transfer as cash
    expect(await ins(pay[0]!.id, null, "cash", "cash", s.sessionId)).toBe("rejected"); // not that payment's way
    expect(await ins(pay[0]!.id, null, "transfer", "transfer", null)).toBe("rejected"); // more than the payment brought in
    expect(await ins(null, sale.id, "cash", "cash", s.sessionId)).toBe("rejected"); // a sale on credit has no till money of its own
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE return_refund_parts SET amount = 1"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM return_refund_parts"))).toBe("42501");
  });

  it("purchase credit used on a sale goes back as purchase credit, the cash to its drawer; nothing is turned into money that was not money", async () => {
    const s = await shop("محل رصيد على بيع");
    // The customer gets 200 of purchase credit: a cash sale of theirs comes back and they choose to keep it.
    const first = await sellNow(s, 2, "cash", { customerId: s.customerId });
    const r0 = await giveBack(s, first.id, 2);
    await own(s, (tx, ctx) => creditReturnToCustomer(tx, ctx, r0.id, { amount: 20000, customerAgreed: true }));
    expect(await own(s, (tx) => creditBalance(tx, s.customerId))).toBe(20000);
    // They buy 5 (500): 200 from their credit, 300 in cash.
    const sale = await sellNow(s, 5, "cash", { customerId: s.customerId, useCredit: 20000 });
    expect(await own(s, (tx) => creditBalance(tx, s.customerId))).toBe(0);
    const before = await books(s.org);
    const r = await giveBack(s, sale.id, 5);
    expect((await own(s, (tx, ctx) => getReturn(tx, ctx, r.id))).backPlan).toMatchObject([{ method: "customer_credit", way: "customer_credit", amount: 20000 }, { method: "cash", way: "cash", amount: 30000 }]);
    await refund(s, r.id, 50000);
    expect(await parts(s, r.id)).toEqual([
      { method: "cash", back_as: "cash", amount: "30000", pos_session_id: s.sessionId, has_refund: true },
      { method: "customer_credit", back_as: "customer_credit", amount: "20000", pos_session_id: null, has_refund: true },
    ]);
    expect(await own(s, (tx) => creditBalance(tx, s.customerId))).toBe(20000); // their credit is theirs again
    expect(await books(s.org)).toMatchObject({ cash: before.cash - 30000, credit: 20000, owedBack: 0 });
    expect(await own(s, (tx, ctx) => getReturn(tx, ctx, r.id))).toMatchObject({ refunded: 30000, credited: 20000, owedBack: 0, keptParts: [] });
    expect((await till(s))!.cashRefunds).toBe(30000);
  });

  it("cash collected outside a till is not paid out of a drawer; and a sale with refunds from before the collections were kept goes to the accountant", async () => {
    const s = await shop("محل تحصيل المكتب");
    const sale = await sellOnCredit(s, 10, 0);
    await collect(s, sale.credit!.invoiceId, 100000, "cash", true); // all 1000 at the office, in no drawer
    await sellNow(s, 6, "cash"); // 600 of other people's cash in the till
    const r = await giveBack(s, sale.id, 4); // 400 owed back
    const before = await state(s);
    expect(await code(refund(s, r.id, 40000))).toBe("refund_back_no_till");
    expect(await code(refund(s, r.id, 40000, { method: "cash" }))).toBe("refund_back_no_till");
    expect(await state(s)).toEqual(before);
    // A refund row from before the rule: money went back with no record of which collection it came from.
    const t = await shop("محل رد قديم");
    const old = await sellNow(t, 4, "cash");
    const ret = await giveBack(t, old.id, 4);
    // Written as history (the rules of today refuse such a row from the app: migration 0044).
    await asHistory(t.org.orgId, ["refunds", "return_documents"], async (c) => {
      await c.query("INSERT INTO refunds (org_id, return_id, amount, method, pos_session_id, paid_by) VALUES (app_current_org(), $1, 10000, 'cash', $2, $3)", [ret.id, t.sessionId, t.org.owner.id]);
      await c.query("UPDATE return_documents SET refunded = refunded + 10000 WHERE id = $1", [ret.id]);
    });
    expect(await code(refund(t, ret.id, 30000))).toBe("refund_needs_review");
    expect(await code(own(t, (tx, ctx) => creditReturnToCustomer(tx, ctx, ret.id, { amount: 30000, customerAgreed: true })))).not.toBe("ok");
    expect((await till(t))!.cashRefunds).toBe(10000); // the old row still counts against the drawer it left
  });
});

describe("a refund is whole or nothing, once, under concurrency, and inside its company and its rights", () => {
  it("when one part cannot go back (a closed shift, a short drawer) or the transaction fails after it, no part is recorded: not the transfer, not the entry, not the audit line", async () => {
    const s = await shop("محل فشل جزء");
    const sale = await sellOnCredit(s, 10, 20000, "cash"); // 200 cash at the till
    await collect(s, sale.credit!.invoiceId, 80000, "transfer"); // 800 by transfer, the newest
    const r = await giveBack(s, sale.id, 10); // 1000 owed back: 800 by transfer, 200 from the drawer
    // The shift is closed and counted: the cash part has no drawer, so the transfer part is not recorded either.
    await own(s, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 20000));
    const before = await state(s);
    expect(await code(refund(s, r.id, 100000, SENT))).toBe("drawer_closed");
    expect(await state(s)).toEqual(before);
    // A new shift with 100 in the drawer: 200 does not fit. Still nothing, the confirmed transfer included.
    const next = await own(s, (tx, ctx) => openSession(tx, ctx, s.registerId, 10000));
    const open = await state(s);
    expect(await code(refund(s, r.id, 100000, SENT))).toBe("drawer_short");
    expect(await state(s)).toEqual(open);
    // The refund succeeds and then its transaction fails: nothing of it stays.
    expect(await code(own(s, async (tx, ctx) => { await refundReturn(tx, ctx, r.id, { amount: 80000, ...SENT }); throw Object.assign(new Error("boom"), { code: "boom" }); }))).toBe("boom");
    expect(await state(s)).toEqual(open);
    // The transfer part alone (newest first), then what the drawer holds.
    await refund(s, r.id, 80000, SENT);
    expect(await code(refund(s, r.id, 20000))).toBe("drawer_short");
    await refund(s, r.id, 10000);
    expect(await parts(s)).toEqual([
      { method: "transfer", back_as: "transfer", amount: "80000", pos_session_id: null, has_refund: true },
      { method: "cash", back_as: "cash", amount: "10000", pos_session_id: next, has_refund: true },
    ]);
    expect(await books(s.org)).toMatchObject({ cash: 10000, bank: 0, owedBack: 10000 });
    expect(await own(s, (tx, ctx) => closeSession(tx, ctx, next, 0))).toMatchObject({ expected: 0, difference: 0 });
  });

  it("the same return refunded twice at the same moment, and two returns of one sale at the same moment: the sale's money goes back once", async () => {
    const s = await shop("محل ردود في لحظة");
    const sale = await sellNow(s, 5, "cash"); // 500 in the drawer
    const a = await giveBack(s, sale.id, 3); // 300
    const b = await giveBack(s, sale.id, 2); // 200
    const results = await Promise.all([
      code(refund(s, a.id, 30000)), code(refund(s, a.id, 30000)), // the same return, twice, no key
      code(refund(s, b.id, 20000, { idempotencyKey: "same-moment-0001" })), code(refund(s, b.id, 20000, { idempotencyKey: "same-moment-0001" })), // one request sent twice
    ]);
    expect(results.slice(0, 2).sort()).toEqual(["invalid", "ok"]);
    expect(results.slice(2)).toEqual(["ok", "ok"]);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n, sum(amount)::int AS total FROM refunds")).toEqual([{ n: 2, total: 50000 }]);
    expect(await q(s.org.owner, s.org.orgId, "SELECT sum(amount)::int AS total FROM return_refund_parts WHERE pos_sale_id = $1", [sale.id])).toEqual([{ total: 50000 }]);
    expect(await books(s.org)).toMatchObject({ cash: 0, owedBack: 0 });
    expect((await till(s))!.cashRefunds).toBe(50000);
    // The sale brought in 500 and 500 went back: the database refuses one piaster more.
    const branch = (await q<{ branch_id: string }>(s.org.owner, s.org.orgId, "SELECT branch_id FROM return_documents WHERE id = $1", [a.id]))[0]!.branch_id;
    expect(await code(q(s.org.owner, s.org.orgId,
      `INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, pos_sale_id, method, back_as, amount, pos_session_id)
       VALUES (app_current_org(), $1, $2, (SELECT id FROM refunds WHERE return_id = $2), $3, 'cash', 'cash', 1, $4)`, [branch, a.id, sale.id, s.sessionId]))).toBe("rejected");
    expect(await own(s, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 0))).toMatchObject({ expected: 0, difference: 0 });
  });

  it("only who may refund, only in their company: a seller cannot, another company finds nothing and reads no part", async () => {
    const s = await shop("محل صلاحيات الرد");
    const sale = await sellNow(s, 3, "cash", { customerId: s.customerId });
    const r = await giveBack(s, sale.id, 3);
    const seller = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const other = await shop("محل تاني خالص");
    const before = await state(s);
    expect(await code(refund(s, r.id, 30000, {}, seller))).toBe("forbidden");
    expect(await code(as(seller, s.org.orgId, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 30000, customerAgreed: true })))).toBe("forbidden");
    expect(await code(refund(s, r.id, 30000, {}, other.org.owner, other.org.orgId))).toBe("not_found");
    expect(await state(s)).toEqual(before);
    await refund(s, r.id, 30000);
    expect(await q(other.org.owner, other.org.orgId, "SELECT count(*)::int AS n FROM return_refund_parts")).toEqual([{ n: 0 }]);
    // Another company cannot write a part against this company's return either.
    expect(await code(q(other.org.owner, other.org.orgId,
      `INSERT INTO return_refund_parts (org_id, branch_id, return_id, pos_sale_id, method, back_as, amount)
       VALUES (app_current_org(), $1, $2, $3, 'cash', 'customer_credit', 1)`, [other.org.branchId, r.id, sale.id]))).not.toBe("ok");
  });
});
