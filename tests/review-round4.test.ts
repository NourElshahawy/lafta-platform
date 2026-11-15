// ERP phase 2, third independent review of 542b981. Two defects, each reproduced first:
//   P2-R4-01  one bank reference was recorded for two refunds (and for a refund and a correction)
//             under different request keys: one real transfer became two bank outflows;
//   P2-R4-02  the invoice summary left out money that went back to the customer through a
//             return: invoice 1000, 500 collected, 700 returned said «refunded 0» while the
//             drawer had paid 200.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, listItems } from "@/modules/inventory/service";
import { closeSession, listRegisters, openSession, recentSales, saleDebt, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { recordReceipt } from "@/modules/collections/service";
import { reverseReceipt } from "@/modules/collections/reversal";
import { creditBalance } from "@/modules/collections/credit";
import { getInvoiceDocument } from "@/modules/billing/service";
import { settlementWords } from "@/modules/billing/settlement-words";
import { adjustInvoice } from "@/modules/billing/adjustments";
import { bankRefundConflicts } from "@/modules/billing/money-back";
import { approveReturn, createReturn, creditReturnToCustomer, postReturn, refundReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, asHistory, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const money = (n: number) => String(n / 100);

/** A shop whose returns post, with an item at 100 (cost 60, 200 on hand), a customer, and one till with an open shift and an empty drawer. */
async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  await recordReturnPolicyApproval(org.orgId);
  await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 200, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الجولة الرابعة", phone: null });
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
const till = async (s: Shop) => (await own(s, (tx, ctx) => listRegisters(tx, ctx))).find((g) => g.id === s.registerId)!.openSession;
const sellOnCredit = (s: Shop, paidNow = 0, more: Record<string, unknown> = {}) =>
  own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow, lines: [{ itemId: s.itemId, qty: 10 }], ...more }));
const collect = (s: Shop, invoiceId: string, amount: number, method: "cash" | "transfer") =>
  own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount, method, allocations: [{ invoiceId, amount }], ...(method === "cash" ? { posSessionId: s.sessionId } : {}) }));
async function giveBack(s: Shop, saleId: string, qty: number) {
  const line = (await own(s, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", saleId))).lines[0]!.sourceLineId;
  const r = await own(s, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId, reason: "العميل رجّع بضاعة", lines: [{ sourceLineId: line, qty, condition: "sellable" }] }));
  await own(s, (tx, ctx) => submitReturn(tx, ctx, r.id));
  await own(s, (tx, ctx) => approveReturn(tx, ctx, r.id));
  const posted = await own(s, (tx, ctx) => postReturn(tx, ctx, r.id));
  return { id: r.id, ...posted };
}
const refund = (s: Shop, id: string, amount: number, more: Record<string, unknown> = {}) => own(s, (tx, ctx) => refundReturn(tx, ctx, id, { amount, ...more } as never));
const sent = (ref: string, key?: string) => ({ transferSent: true, transferRef: ref, ...(key ? { idempotencyKey: key } : {}) });
const adjust = (s: Shop, invoiceId: string, amount: number, more: Record<string, unknown> = {}) =>
  own(s, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId, kind: "value", amount, reason: "قيمة الفاتورة غلط", backAs: "original", ...more } as never));
/** A sale of 1000 on credit, all of it collected by bank transfer. */
async function paidByTransfer(s: Shop) {
  const sale = await sellOnCredit(s);
  await collect(s, sale.credit!.invoiceId, 100000, "transfer");
  return { saleId: sale.id, invoiceId: sale.credit!.invoiceId };
}
/** Everything a refund or a correction could write: after a refusal all of it is as it was. */
const state = async (s: Shop) => ({
  books: await books(s.org),
  onHand: (await own(s, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!.onHand,
  rows: (await q<Record<string, number>>(s.org.owner, s.org.orgId,
    `SELECT (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM journal_lines) AS lines, (SELECT count(*)::int FROM refunds) AS refunds,
            (SELECT count(*)::int FROM return_refund_parts) AS parts, (SELECT count(*)::int FROM invoice_adjustments) AS adjustments, (SELECT count(*)::int FROM invoice_adjustment_refunds) AS adjustment_parts,
            (SELECT count(*)::int FROM bank_refund_transfers) AS transfers, (SELECT count(*)::int FROM stock_moves) AS stock, (SELECT count(*)::int FROM payments) AS payments,
            (SELECT count(*)::int FROM audit_log WHERE action IN ('return.refund', 'return.credit', 'invoice.adjust')) AS audited`))[0]!,
});
const transfers = (s: Shop) => q<{ reference: string; reference_key: string; amount: string; of: string }>(s.org.owner, s.org.orgId,
  "SELECT reference, reference_key, amount::text, CASE WHEN refund_id IS NOT NULL THEN 'refund' ELSE 'adjustment' END AS of FROM bank_refund_transfers ORDER BY created_at, reference_key");

describe("P2-R4-01: one bank transfer back is one bank movement, whatever document or request records it", () => {
  it("the same reference under another request key is refused for a second return and for a correction; nothing moves; a different reference still goes", async () => {
    const s = await shop("محل مرجع مكرر");
    const [a, b, c] = [await paidByTransfer(s), await paidByTransfer(s), await paidByTransfer(s)];
    const ra = await giveBack(s, a.saleId, 5), rb = await giveBack(s, b.saleId, 5);
    const start = await books(s.org);
    expect(start).toMatchObject({ bank: 300000, owedBack: 100000 });
    const first = await refund(s, ra.id, 50000, sent("TRX-1001", "r4-first-0001"));
    const before = await state(s);
    expect(before.books.bank).toBe(250000);
    // The defect: each of these used to post its own 500 out of the bank on the one reference.
    expect(await code(refund(s, rb.id, 50000, sent("TRX-1001", "r4-second-0002")))).toBe("transfer_ref_used");
    expect(await code(refund(s, rb.id, 50000, sent("TRX-1001")))).toBe("transfer_ref_used"); // no key at all
    expect(await code(adjust(s, c.invoiceId, 50000, sent("TRX-1001", "r4-third-0003")))).toBe("transfer_ref_used"); // a correction, the other service
    expect(await state(s)).toEqual(before); // no entry, no line, no refund, no part, no stock, no audit line
    // The same request again (same key, same content) is still the first refund, not a duplicate and not a refusal.
    expect((await refund(s, ra.id, 50000, sent("TRX-1001", "r4-first-0001"))).id).toBe(first.id);
    expect(await state(s)).toEqual(before);
    // Each real transfer has its own reference.
    await refund(s, rb.id, 50000, sent("TRX-1002"));
    const fixed = await adjust(s, c.invoiceId, 50000, sent("TRX-1003"));
    expect(await transfers(s)).toEqual([
      { reference: "TRX-1001", reference_key: "TRX-1001", amount: "50000", of: "refund" },
      { reference: "TRX-1002", reference_key: "TRX-1002", amount: "50000", of: "refund" },
      { reference: "TRX-1003", reference_key: "TRX-1003", amount: "50000", of: "adjustment" },
    ]);
    expect(await books(s.org)).toMatchObject({ bank: 150000, owedBack: 0 }); // three transfers, three bank movements of 500
    // And the other way round: a reference a correction recorded cannot be used by a return.
    const rc = await giveBack(s, a.saleId, 2);
    expect(await code(refund(s, rc.id, 20000, sent("TRX-1003")))).toBe("transfer_ref_used");
    expect(fixed.backParts).toMatchObject([{ method: "transfer", backAs: "transfer", amount: 50000 }]);
    // The bank account is the books' one bank account; the reference was recorded by the person, with their name.
    expect(await q(s.org.owner, s.org.orgId, "SELECT DISTINCT account_code, confirmed_by FROM bank_refund_transfers")).toEqual([{ account_code: "1102", confirmed_by: s.org.owner.id }]);
  });

  it("spaces, letter case and Arabic digits do not make a new reference; invisible marks are refused (review of 9587a77); punctuation stays, so nothing a bank tells apart is merged", async () => {
    const s = await shop("محل مرجع بأشكال");
    const a = await paidByTransfer(s), b = await paidByTransfer(s);
    const ra = await giveBack(s, a.saleId, 2), rb = await giveBack(s, b.saleId, 6);
    await refund(s, ra.id, 20000, sent("  trx-1001  "));
    expect(await transfers(s)).toEqual([{ reference: "  trx-1001  ", reference_key: "TRX-1001", amount: "20000", of: "refund" }]); // kept exactly as written, compared in its normal form
    const before = await state(s);
    for (const same of ["TRX-1001", "trx-1001", " Trx - 1001 ", "TRX-١٠٠١", "TRX-۱۰۰۱"]) {
      expect(await code(refund(s, rb.id, 10000, sent(same))), same).toBe("transfer_ref_used");
    }
    // Hidden direction marks and a no-break space are no longer seen through quietly: such a reference is refused as written.
    for (const hidden of ["‏TRX-1001‎", "trx- 1001", "‏‎-"]) expect(await code(refund(s, rb.id, 10000, sent(hidden))), JSON.stringify(hidden)).toBe("transfer_ref_invalid");
    // Too little to identify a transfer is not a confirmation at all.
    for (const empty of ["", "  ", "1 2"]) expect(await code(refund(s, rb.id, 10000, sent(empty))), JSON.stringify(empty)).toBe("refund_transfer_unconfirmed");
    expect(await state(s)).toEqual(before);
    // Different references stay different: no accidental collision by stripping punctuation.
    for (const other of ["TRX1001", "TRX-1001/2", "TRX_1001", "TRX-10010"]) expect(await code(refund(s, rb.id, 10000, sent(other))), other).toBe("ok");
    expect((await transfers(s)).map((t) => t.reference_key).sort()).toEqual(["TRX-1001", "TRX-1001/2", "TRX-10010", "TRX1001", "TRX_1001"]);
  });

  it("two different requests with one reference at the same moment: exactly one is recorded, between two returns and between a return and a correction", async () => {
    const s = await shop("محل مرجع في لحظة");
    const [a, b, c, d] = [await paidByTransfer(s), await paidByTransfer(s), await paidByTransfer(s), await paidByTransfer(s)];
    const ra = await giveBack(s, a.saleId, 3), rb = await giveBack(s, b.saleId, 3), rc = await giveBack(s, c.saleId, 3);
    const before = await books(s.org);
    const two = await Promise.all([
      code(refund(s, ra.id, 30000, sent("SAME-7001", "r4-race-a-0001"))),
      code(refund(s, rb.id, 30000, sent("same-7001", "r4-race-b-0002"))),
    ]);
    expect([...two].sort()).toEqual(["ok", "transfer_ref_used"]);
    const mixed = await Promise.all([
      code(refund(s, rc.id, 30000, sent("SAME-7002", "r4-race-c-0003"))),
      code(adjust(s, d.invoiceId, 30000, sent(" SAME-7002", "r4-race-d-0004"))),
    ]);
    expect([...mixed].sort()).toEqual(["ok", "transfer_ref_used"]);
    // Two transfers were recorded, so the bank moved twice by 300, not four times.
    expect((await transfers(s)).map((t) => t.reference_key)).toEqual(["SAME-7001", "SAME-7002"]);
    expect((await books(s.org)).bank).toBe(before.bank - 60000);
    // One request sent twice at the same moment is one refund (its key), not a refusal.
    const rd = await giveBack(s, a.saleId, 2);
    const twin = await Promise.all([0, 1].map(() => refund(s, rd.id, 20000, sent("SAME-7003", "r4-twin-0005")).then((r) => r.id)));
    expect(twin[0]).toBe(twin[1]);
    expect((await books(s.org)).bank).toBe(before.bank - 80000);
  });

  it("one transfer for several documents, or for two refunds of one return, is refused (not built); a failed transaction frees its reference", async () => {
    const s = await shop("محل تحويل لمستندين");
    const a = await paidByTransfer(s);
    const r1 = await giveBack(s, a.saleId, 3), r2 = await giveBack(s, a.saleId, 2);
    // The refund succeeds and then its transaction fails: nothing of it stays, the reference included.
    const before = await state(s);
    expect(await code(own(s, async (tx, ctx) => { await refundReturn(tx, ctx, r1.id, { amount: 10000, ...sent("ONE-5001") }); throw Object.assign(new Error("boom"), { code: "boom" }); }))).toBe("boom");
    expect(await state(s)).toEqual(before);
    await refund(s, r1.id, 10000, sent("ONE-5001")); // so it can be used by the refund that does happen
    const mid = await state(s);
    // The customer was sent ONE transfer of 500 for both returns: recording it on the second document would be a second bank movement.
    expect(await code(refund(s, r2.id, 20000, sent("ONE-5001")))).toBe("transfer_ref_used");
    // And on the same return, a second refund with the same reference is a second bank movement too.
    expect(await code(refund(s, r1.id, 20000, sent("ONE-5001")))).toBe("transfer_ref_used");
    expect(await state(s)).toEqual(mid);
    expect(await books(s.org)).toMatchObject({ bank: 90000, owedBack: 40000 });
  });

  it("the database refuses it by itself: a second row for a reference, an amount that is not the document's, a part by transfer with no registered transfer; rows are not rewritten; companies do not see or block each other", async () => {
    const s = await shop("محل قيود القاعدة");
    const a = await paidByTransfer(s), b = await paidByTransfer(s);
    const ra = await giveBack(s, a.saleId, 4), rb = await giveBack(s, b.saleId, 4);
    const paid = await refund(s, ra.id, 20000, sent("DB-3001"));
    const branch = s.org.branchId;
    const ins = (reference: string, amount: number, refundId: string, more = "") => code(q(s.org.owner, s.org.orgId,
      `INSERT INTO bank_refund_transfers (org_id, branch_id, reference, amount, refund_id, confirmed_by${more ? ", " + more.split("=")[0] : ""})
       VALUES (app_current_org(), $1, $2, $3, $4, $5${more ? ", " + more.split("=")[1] : ""})`, [branch, reference, amount, refundId, s.org.owner.id]));
    // A second refund row written before today's rules (as history: the app may not commit a refund without its parts and entry).
    let other = "";
    await asHistory(s.org.orgId, ["refunds"], async (c) => {
      other = (await c.query<{ id: string }>("INSERT INTO refunds (org_id, return_id, amount, method, paid_by, transfer_ref) VALUES (app_current_org(), $1, 10000, 'original', $2, 'db-3001') RETURNING id", [rb.id, s.org.owner.id])).rows[0]!.id;
    });
    const pay = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM payments WHERE invoice_id = $1 AND method = 'transfer'", [b.invoiceId]))[0]!.id;
    // Other code writes a real part by transfer for that refund and then its transfer, with the reference already taken (in
    // another spelling): the UNIQUE (company, bank account, reference in its normal form) refuses it, and the part goes with it.
    const bypass = (reference: string) => code(withOrg(s.org.owner.id, s.org.orgId, async (tx) => {
      await tx.query("INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, payment_id, method, back_as, amount) VALUES (app_current_org(), $1, $2, $3, $4, 'transfer', 'transfer', 10000)", [branch, rb.id, other, pay]);
      await tx.query("INSERT INTO bank_refund_transfers (org_id, branch_id, reference, amount, refund_id, confirmed_by) VALUES (app_current_org(), $1, $2, 10000, $3, $4)", [branch, reference, other, s.org.owner.id]);
      if (reference === "DB-FREE") throw Object.assign(new Error("undo"), { code: "undo" }); // a free reference passes every constraint; undone so the books stay true
    }));
    expect(await bypass(" db-3001 ")).toBe("duplicate");
    expect(await bypass("DB-٣٠٠١")).toBe("duplicate");
    expect(await bypass("DB-FREE")).toBe("undo");
    expect(await ins("DB-3002", 10000, other)).toBe("rejected"); // that refund sent nothing by transfer
    expect(await ins("DB-3003", 20000, paid.id)).not.toBe("ok"); // one transfer per refund
    expect(await ins("DB-3004", 10000, other, "from_history=true")).toBe("rejected"); // only a migration marks history
    expect(await ins("DB-3005", 10000, other, "account_code='1101'")).toBe("rejected"); // the books have one bank account
    expect(await ins("ab", 10000, other)).toBe("rejected"); // too short to identify a transfer
    // A part that goes back by transfer with no transfer registered for it does not survive the commit.
    expect(await code(q(s.org.owner, s.org.orgId,
      "INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, payment_id, method, back_as, amount) VALUES (app_current_org(), $1, $2, $3, $4, 'transfer', 'transfer', 10000)", [branch, rb.id, other, pay]))).toBe("rejected");
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM return_refund_parts WHERE refund_id = $1", [other])).toEqual([{ n: 0 }]);
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE bank_refund_transfers SET reference = 'x'"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM bank_refund_transfers"))).toBe("42501");
    // That hand-written refund row has a reference and no registered transfer: it is listed for a person, and only for who may read the books.
    expect(await own(s, (tx, ctx) => bankRefundConflicts(tx, ctx))).toMatchObject([{ source: "refund", sourceId: other, reference: "db-3001", amount: 0 }]);
    const seller = await addTeamMember(s.org, "receptionist", s.org.branchId);
    expect(await code(as(seller, s.org.orgId, (tx, ctx) => bankRefundConflicts(tx, ctx)))).toBe("forbidden");
    // Another company: its own bank, its own references. It may use the same text, and reads none of these rows.
    const t = await shop("محل تاني بنفس المرجع");
    const x = await paidByTransfer(t);
    const rx = await giveBack(t, x.saleId, 2);
    expect(await code(refund(t, rx.id, 20000, sent("DB-3001")))).toBe("ok");
    expect(await transfers(t)).toHaveLength(1);
    expect(await own(t, (tx, ctx) => bankRefundConflicts(tx, ctx))).toEqual([]);
    expect(await code(refund(s, ra.id, 20000, sent("DB-3001"), ))).toBe("transfer_ref_used"); // still taken in the first company
  });
});

describe("P2-R4-02: the invoice summary says what was received, what went back, what is kept, and what is owed either way", () => {
  const summary = async (s: Shop, saleId: string) => (await own(s, (tx) => saleDebt(tx, saleId)))!;
  const listRow = async (s: Shop, saleId: string) => (await own(s, (tx, ctx) => recentSales(tx, ctx, 50))).find((p) => p.id === saleId)!;

  it("invoice 1000, 500 collected in cash, 700 returned: received 500, 500 settled by the credit note, 200 paid back in cash, 300 kept, nothing owed; the books and the drawer say the same", async () => {
    const s = await shop("محل ملخص المرتجع");
    const sale = await sellOnCredit(s, 50000); // 500 cash at the till
    const invoiceId = sale.credit!.invoiceId;
    const r = await giveBack(s, sale.id, 7); // 700: 500 off the debt, 200 owed back
    expect(r).toMatchObject({ total: 70000, settled: 50000 });
    // Before the refund is paid: nothing went back yet, and the 200 is said as owed to the customer.
    let d = await summary(s, sale.id);
    expect(d).toMatchObject({ total: 100000, paid: 100000, due: 0 });
    expect(d.settlement).toEqual({ received: 50000, fromCredit: 0, creditNotes: 50000, givenBack: 0, givenBackCash: 0, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 20000, netRetained: 50000 });
    expect(settlementWords(d.total, d.settlement, money).text).toBe("اتسوّت بالكامل: اتقبض 500 · تسويات من غير فلوس 500 · مستحق للعميل ولسه ماتردّش 200");
    expect((await books(s.org)).owedBack).toBe(d.settlement.owedBack);
    await refund(s, r.id, 20000);
    // The defect: this said givenBack 0 while the drawer had paid 200.
    d = await summary(s, sale.id);
    expect(d.settlement).toEqual({ received: 50000, fromCredit: 0, creditNotes: 50000, givenBack: 20000, givenBackCash: 20000, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 30000 });
    const w = settlementWords(d.total, d.settlement, money);
    expect(w).toMatchObject({ state: "settled", received: 50000, givenBack: 20000, netRetained: 30000, nonCash: 50000, owedBack: 0, due: 0 });
    expect(w.text).toBe("اتسوّت بالكامل: اتقبض 500 · اترد للعميل منهم 200 · صافي الفلوس 300 · تسويات من غير فلوس 500");
    // The same figures everywhere they are shown: the receipt page, the invoice page, the sales list.
    expect((await own(s, (tx, ctx) => getInvoiceDocument(tx, ctx, invoiceId))).settlement).toEqual(d.settlement);
    expect((await listRow(s, sale.id)).settlement).toEqual(d.settlement);
    // And they are the books: the only cash in this shop is this invoice's, the drawer paid exactly what the summary says.
    const b = await books(s.org);
    expect(b).toMatchObject({ cash: d.settlement.netRetained, bank: 0, receivable: 0, owedBack: 0 });
    expect(await till(s)).toMatchObject({ cashRefunds: d.settlement.givenBackCash });
    expect(await own(s, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 30000))).toMatchObject({ expected: 30000, difference: 0 });
    // The summary is read from the posted records: the entries of this invoice's refunds credit cash by the same 200.
    const posted = await q<{ cash: string; bank: string }>(s.org.owner, s.org.orgId,
      `SELECT COALESCE(sum(l.credit) FILTER (WHERE a.code = '1101'), 0)::text AS cash, COALESCE(sum(l.credit) FILTER (WHERE a.code = '1102'), 0)::text AS bank
         FROM refunds f JOIN return_documents d ON d.id = f.return_id JOIN journal_lines l ON l.entry_id = f.journal_entry_id JOIN accounts a ON a.id = l.account_id
        WHERE d.invoice_id = $1`, [invoiceId]);
    expect(posted).toEqual([{ cash: String(d.settlement.givenBackCash), bank: String(d.settlement.givenBackBank) }]);
  });

  it("several returns, refunds in parts, cash and transfer together: each refund is counted once, by the way it went back, and what is kept is cash plus bank", async () => {
    const s = await shop("محل ملخص مخلوط");
    const sale = await sellOnCredit(s, 20000); // 200 cash at the till
    const invoiceId = sale.credit!.invoiceId;
    await collect(s, invoiceId, 30000, "transfer");
    await collect(s, invoiceId, 50000, "cash"); // paid in full: 700 cash, 300 bank
    const one = await giveBack(s, sale.id, 3);
    await refund(s, one.id, 10000);
    expect((await summary(s, sale.id)).settlement).toMatchObject({ received: 100000, creditNotes: 0, givenBack: 10000, givenBackCash: 10000, owedBack: 20000, netRetained: 90000 });
    await refund(s, one.id, 20000);
    const two = await giveBack(s, sale.id, 4);
    await refund(s, two.id, 40000, sent("SUM-2001")); // 200 cash + 200 by transfer
    const d = await summary(s, sale.id);
    expect(d.settlement).toEqual({ received: 100000, fromCredit: 0, creditNotes: 0, givenBack: 70000, givenBackCash: 50000, givenBackBank: 20000, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 30000 });
    expect(settlementWords(d.total, d.settlement, money).text).toBe("اتسوّت بالكامل: اتقبض 1000 · اترد للعميل منهم 700 · صافي الفلوس 300");
    const b = await books(s.org);
    expect(b.cash + b.bank).toBe(d.settlement.netRetained);
    expect(b).toMatchObject({ cash: 20000, bank: 10000, owedBack: 0 });
    expect(await till(s)).toMatchObject({ cashRefunds: 50000 });
    expect((await own(s, (tx, ctx) => getInvoiceDocument(tx, ctx, invoiceId))).settlement).toEqual(d.settlement);
  });

  it("purchase credit is never called money: credit used and credit going back, and money the customer chose to keep as credit, each have their own line", async () => {
    const s = await shop("محل ملخص ورصيد");
    // The customer gets 200 of purchase credit first: a cash sale of theirs comes back and they keep it.
    const first = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 2 }] }));
    const r0 = await giveBack(s, first.id, 2);
    await own(s, (tx, ctx) => creditReturnToCustomer(tx, ctx, r0.id, { amount: 20000, customerAgreed: true }));
    const start = await books(s.org); // cash 200, credit 200
    // 1000 on credit: 200 from their purchase credit, 300 cash now, 500 cash later.
    const sale = await sellOnCredit(s, 30000, { useCredit: 20000 });
    const invoiceId = sale.credit!.invoiceId;
    await collect(s, invoiceId, 50000, "cash");
    expect((await summary(s, sale.id)).settlement).toEqual({ received: 80000, fromCredit: 20000, creditNotes: 0, givenBack: 0, givenBackCash: 0, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 80000 });
    const r = await giveBack(s, sale.id, 10); // everything: 1000 owed back
    await own(s, (tx, ctx) => creditReturnToCustomer(tx, ctx, r.id, { amount: 10000, customerAgreed: true })); // they keep 100 as credit, by choice
    await refund(s, r.id, 90000); // 700 cash to the drawer, their 200 of credit back as credit
    const d = await summary(s, sale.id);
    expect(d.settlement).toEqual({ received: 80000, fromCredit: 20000, creditNotes: 0, givenBack: 70000, givenBackCash: 70000, givenBackBank: 0, keptAsCredit: 10000, creditReturned: 20000, owedBack: 0, netRetained: 10000 });
    expect(settlementWords(d.total, d.settlement, money).text).toBe("اتسوّت بالكامل: اتقبض 800 · اترد للعميل منهم 700 · صافي الفلوس 100 · فضل منهم رصيد مشتريات للعميل 100 · تسويات من غير فلوس 200 · رجع لرصيد مشتريات العميل 200");
    const b = await books(s.org);
    expect(b.cash - start.cash).toBe(d.settlement.netRetained); // the 100 still in the shop is the 100 the customer left as credit
    expect(b.credit).toBe(start.credit - 20000 + d.settlement.creditReturned + d.settlement.keptAsCredit);
    expect(await own(s, (tx) => creditBalance(tx, s.customerId))).toBe(30000);
    expect(b.owedBack).toBe(0);
  });

  it("a return that owes nothing back, a correction that gives cash back, and a reversed receipt: nothing is invented and nothing is counted twice", async () => {
    const s = await shop("محل ملخص حالات");
    // No refund: 1000, 300 collected, 200 returned: the wording of the earlier round stands, unchanged.
    const a = await sellOnCredit(s);
    await collect(s, a.credit!.invoiceId, 30000, "cash");
    await giveBack(s, a.id, 2);
    const da = await summary(s, a.id);
    expect(da.settlement).toEqual({ received: 30000, fromCredit: 0, creditNotes: 20000, givenBack: 0, givenBackCash: 0, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 30000 });
    expect(settlementWords(da.total, da.settlement, money).text).toBe("اتقبض 300 · تسويات من غير فلوس 200 · باقي 500");
    // A correction (no goods back): 1000, 600 collected in cash, corrected by 700: 400 off the debt, 300 back in cash.
    const b = await sellOnCredit(s, 60000);
    await adjust(s, b.credit!.invoiceId, 70000);
    const db = await summary(s, b.id);
    expect(db.settlement).toEqual({ received: 60000, fromCredit: 0, creditNotes: 40000, givenBack: 30000, givenBackCash: 30000, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 30000 });
    expect(settlementWords(db.total, db.settlement, money).text).toBe("اتسوّت بالكامل: اتقبض 600 · اترد للعميل منهم 300 · صافي الفلوس 300 · تسويات من غير فلوس 400");
    // A wrong receipt, reversed: it was never this invoice's money, in or out.
    const c = await sellOnCredit(s, 10000);
    const wrong = await collect(s, c.credit!.invoiceId, 40000, "cash");
    await own(s, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId: wrong.id, reason: "اتسجّل على عميل غلط" }));
    expect((await summary(s, c.id)).settlement).toEqual({ received: 10000, fromCredit: 0, creditNotes: 0, givenBack: 0, givenBackCash: 0, givenBackBank: 0, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 10000 });
    // The three invoices together are the shop's cash: 300 + 300 + 100.
    expect(await books(s.org)).toMatchObject({ cash: da.settlement.netRetained + db.settlement.netRetained + 10000, bank: 0, owedBack: 0 });
    // Another company reads none of it.
    const t = await shop("محل تاني للملخص");
    expect(await code(as(t.org.owner, t.org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, b.credit!.invoiceId)))).toBe("not_found");
  });
});
