// ERP phase 2, review of e43cdb3. Reproduced on e43cdb3 first (each test below fails there):
//   HIGH    a receipt whose money had already gone back to the customer was reversed: the reversal
//           decided by comparing transaction START times (posted_at > received_at), and a return
//           whose posting started before the receipt and committed after it looked older;
//   MEDIUM  the database accepted a refund whose parts (300) were more than the refund (200): at
//           commit only the TRANSFER parts were compared, not the document, its entry or the return;
//   LOW     the form accepted «A-1» and «---», which the database refuses.
// And the neighbours found by the audit of this round: payment rows the app role could rewrite or
// delete, an invoice's «paid» it could set apart from its payments, and a reversal row that need
// not reverse its receipt.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, listItems } from "@/modules/inventory/service";
import { listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { recordReceipt } from "@/modules/collections/service";
import { reverseReceipt } from "@/modules/collections/reversal";
import { creditBalance } from "@/modules/collections/credit";
import { adjustInvoice } from "@/modules/billing/adjustments";
import { TRANSFER_REF_PATTERN } from "@/modules/billing/transfer-ref";
import { approveReturn, createReturn, creditReturnToCustomer, postReturn, refundReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { as, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A promise and the function that settles it: holds one transaction open while another runs. */
const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };

async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  await recordReturnPolicyApproval(org.orgId);
  await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 300, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الجولة السادسة", phone: null });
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
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));
  const of = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return { cash: of("1101"), bank: of("1102"), receivable: of("1201"), stock: of("1301"), owedBack: 0 - of("2103"), credit: 0 - of("2104") };
};
/** Everything an operation could write: after a refusal, all of it is as it was. */
const state = async (s: Shop) => ({
  books: await books(s.org),
  onHand: (await own(s, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!.onHand,
  credit: await own(s, (tx) => creditBalance(tx, s.customerId)),
  drawer: (await own(s, (tx, ctx) => listRegisters(tx, ctx))).find((g) => g.id === s.registerId)!.openSession,
  rows: (await q<Record<string, number>>(s.org.owner, s.org.orgId,
    `SELECT (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM journal_lines) AS lines, (SELECT count(*)::int FROM refunds) AS refunds,
            (SELECT count(*)::int FROM return_refund_parts) AS parts, (SELECT count(*)::int FROM receipt_reversals) AS reversals, (SELECT count(*)::int FROM payments WHERE reversal_id IS NOT NULL) AS reversed,
            (SELECT COALESCE(sum(paid), 0)::int FROM invoices) AS paid, (SELECT count(*)::int FROM customer_credit_moves) AS moves, (SELECT count(*)::int FROM audit_log) AS audited`))[0]!,
});
const sellOnCredit = (s: Shop, qty: number, paidNow = 0) =>
  own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow, lines: [{ itemId: s.itemId, qty }] }));
const collect = (s: Shop, invoiceId: string, amount: number, method: "cash" | "transfer" = "cash") =>
  own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount, method, allocations: [{ invoiceId, amount }], ...(method === "cash" ? { posSessionId: s.sessionId } : {}) }));
async function approvedReturn(s: Shop, saleId: string, qty: number) {
  const line = (await own(s, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", saleId))).lines[0]!.sourceLineId;
  const r = await own(s, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId, reason: "العميل رجّع بضاعة", lines: [{ sourceLineId: line, qty, condition: "sellable" }] }));
  await own(s, (tx, ctx) => submitReturn(tx, ctx, r.id));
  await own(s, (tx, ctx) => approveReturn(tx, ctx, r.id));
  return r.id;
}
const post = (s: Shop, id: string) => own(s, (tx, ctx) => postReturn(tx, ctx, id));
const refund = (s: Shop, id: string, amount: number, more: Record<string, unknown> = {}) => own(s, (tx, ctx) => refundReturn(tx, ctx, id, { amount, ...more } as never));
const reverse = (s: Shop, receiptId: string) => own(s, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId, reason: "اتسجّل على العميل بالغلط" }));
/** The invariants this round adds, written out (they also run on code older than the view money_back_inconsistencies). */
const consistent = (s: Shop) => q<{ paid_not_rows: number; reversed_but_given_back: number; refunds_not_parts: number }>(s.org.owner, s.org.orgId,
  `SELECT (SELECT count(*)::int FROM invoices i WHERE i.paid <> (SELECT COALESCE(sum(amount), 0) FROM payments y WHERE y.invoice_id = i.id AND y.reversal_id IS NULL)) AS paid_not_rows,
          (SELECT count(*)::int FROM payments y WHERE y.reversal_id IS NOT NULL AND (EXISTS (SELECT 1 FROM return_refund_parts f WHERE f.payment_id = y.id) OR EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id))) AS reversed_but_given_back,
          (SELECT count(*)::int FROM refunds f WHERE f.method = 'original' AND f.amount <> (SELECT COALESCE(sum(amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id)) AS refunds_not_parts`).then((r) => r[0]!);
/** Other people's cash in the same drawer, so a drawer that is short is never what stops a reversal. */
const otherCash = (s: Shop, qty: number) => own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty }] }));

describe("HIGH: a receipt is reversed only when nothing was given or owed back because of it, whatever the order transactions started or committed in", () => {
  it("the reproduction: a return's posting starts before the receipt and commits after it, its refund is paid out of the receipt's cash; the receipt is not reversed", async () => {
    const s = await shop("محل ترتيب المعاملات");
    const sale = await sellOnCredit(s, 10);
    const invoiceId = sale.credit!.invoiceId;
    const ret = await approvedReturn(s, sale.id, 3);
    const g = gate();
    const posting = own(s, async (tx, ctx) => { await tx.query("SELECT now()"); await g.p; return postReturn(tx, ctx, ret); }); // its now() is taken here
    await sleep(300);
    const receipt = await collect(s, invoiceId, 100000); // committed while the posting waits: it starts later, commits first
    g.open();
    const posted = await posting;
    expect(posted).toMatchObject({ total: 30000, settled: 0 }); // the receipt had paid it all: 300 owed back
    const when = (await q<{ posted_before_received: boolean }>(s.org.owner, s.org.orgId,
      "SELECT d.posted_at < r.received_at AS posted_before_received FROM return_documents d, receipts r WHERE d.id = $1 AND r.id = $2", [ret, receipt.id]))[0]!;
    expect(when.posted_before_received).toBe(true); // the times say the opposite of what happened: that is what fooled e43cdb3
    await refund(s, ret, 30000); // 300 out of the drawer, given back from the receipt's payment
    await otherCash(s, 10); // 1000 of other people's cash: the drawer could pay the reversal
    const before = await state(s);
    expect(await code(reverse(s, receipt.id))).toBe("reversal_needs_review");
    expect(await state(s)).toEqual(before); // no reversal, no entry, no drawer movement, nothing owed again
    expect(before.books).toMatchObject({ receivable: 0, owedBack: 0 });
    // The database refuses it by itself: the reversal row and the payment written straight by the app role.
    expect(await code(q(s.org.owner, s.org.orgId, `WITH v AS (
        INSERT INTO receipt_reversals (org_id, branch_id, receipt_id, number, reason, amount, credit_taken_back, journal_entry_id, created_by)
        SELECT org_id, branch_id, id, 'REV-X', 'مباشر', amount, credit_kept, journal_entry_id, $2 FROM receipts WHERE id = $1 RETURNING id)
      UPDATE payments SET reversal_id = (SELECT id FROM v) WHERE receipt_id = $1`, [receipt.id, s.org.owner.id]))).toBe("rejected");
    expect(await state(s)).toEqual(before);
  });

  it("the other order: the receipt starts first and commits after the return; the return took the debt and nothing is owed back, so the receipt may be reversed and the books end right", async () => {
    const s = await shop("محل الترتيب العكسي");
    const sale = await sellOnCredit(s, 10);
    const invoiceId = sale.credit!.invoiceId;
    const ret = await approvedReturn(s, sale.id, 3);
    const g = gate();
    const receiving = own(s, async (tx, ctx) => { await tx.query("SELECT now()"); await g.p; return recordReceipt(tx, ctx, { customerId: s.customerId, amount: 70000, method: "cash", posSessionId: s.sessionId, allocations: [{ invoiceId, amount: 70000 }] }); });
    await sleep(300);
    expect(await post(s, ret)).toMatchObject({ total: 30000, settled: 30000 }); // 300 off the debt, nothing owed back
    g.open();
    const receipt = await receiving; // starts first, commits second: 700 pays the rest
    expect(await code(reverse(s, receipt.id))).toBe("ok");
    expect(await books(s.org)).toMatchObject({ cash: 0, receivable: 70000, owedBack: 0 }); // 700 owed again, nothing given twice
  });

  it("a return's posting and a reversal of the receipt at the same moment, both ways round: never a refund owed with nothing behind it", async () => {
    for (const first of ["posting", "reversal"] as const) {
      const s = await shop(`محل ترحيل وعكس ${first}`);
      const sale = await sellOnCredit(s, 10);
      const ret = await approvedReturn(s, sale.id, 3);
      const receipt = await collect(s, sale.credit!.invoiceId, 100000);
      await otherCash(s, 10); // the drawer can always pay the reversal
      // The first one runs to its end and holds its transaction open; then the second starts; then the first commits.
      const g = gate();
      const held = code(first === "posting"
        ? own(s, async (tx, ctx) => { await postReturn(tx, ctx, ret); await g.p; })
        : own(s, async (tx, ctx) => { await reverseReceipt(tx, ctx, { receiptId: receipt.id, reason: "اتسجّل على العميل بالغلط" }); await g.p; }));
      await sleep(300);
      const second = code(first === "posting" ? reverse(s, receipt.id) : post(s, ret));
      await sleep(300);
      g.open();
      const [a, b] = [await held, await second];
      const end = await books(s.org);
      if (first === "posting") {
        // The return took nothing off the debt (paid in full): 300 owed back, so the receipt stays.
        expect([a, b]).toEqual(["ok", "reversal_needs_review"]);
        expect(end).toMatchObject({ cash: 200000, receivable: 0, owedBack: 30000 });
      } else {
        // The receipt is undone first: the return then takes 300 off the debt it found, and owes nothing back.
        expect([a, b]).toEqual(["ok", "ok"]);
        expect(end).toMatchObject({ cash: 100000, receivable: 70000, owedBack: 0 });
      }
      expect(await consistent(s)).toEqual({ paid_not_rows: 0, reversed_but_given_back: 0, refunds_not_parts: 0 });
    }
  });

  it("a refund holding the receipt's money while its reversal is asked for: the reversal waits, then sees the refund and is refused", async () => {
    const s = await shop("محل رد ثم عكس");
    const sale = await sellOnCredit(s, 10);
    const ret = await approvedReturn(s, sale.id, 3);
    const receipt = await collect(s, sale.credit!.invoiceId, 100000);
    await post(s, ret);
    await otherCash(s, 10);
    const g = gate();
    const held = code(own(s, async (tx, ctx) => { await refundReturn(tx, ctx, ret, { amount: 30000 }); await g.p; }));
    await sleep(300);
    const second = code(reverse(s, receipt.id));
    await sleep(300);
    g.open();
    expect([await held, await second]).toEqual(["ok", "reversal_needs_review"]);
    expect(await books(s.org)).toMatchObject({ cash: 170000, receivable: 0, owedBack: 0 });
    expect(await consistent(s)).toEqual({ paid_not_rows: 0, reversed_but_given_back: 0, refunds_not_parts: 0 });
  });

  it("a correction that gave the receipt's money back, and a correction that owes nothing back, decide by what they are, not by when", async () => {
    const s = await shop("محل عكس وتصحيح");
    const a = await sellOnCredit(s, 10);
    const ra = await collect(s, a.credit!.invoiceId, 100000);
    await own(s, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId: a.credit!.invoiceId, kind: "value", amount: 20000, reason: "قيمة الفاتورة غلط", backAs: "original" })); // 200 back from the receipt's cash
    await otherCash(s, 10);
    const before = await state(s);
    expect(await code(reverse(s, ra.id))).toBe("reversal_needs_review");
    expect(await state(s)).toEqual(before);
    const b = await sellOnCredit(s, 10);
    const rb = await collect(s, b.credit!.invoiceId, 50000);
    await own(s, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId: b.credit!.invoiceId, kind: "value", amount: 20000, reason: "قيمة الفاتورة غلط" })); // off the debt only
    expect(await code(reverse(s, rb.id))).toBe("ok");
    expect(await consistent(s)).toEqual({ paid_not_rows: 0, reversed_but_given_back: 0, refunds_not_parts: 0 });
  });
});

describe("MEDIUM: a refund, its return, a correction and their entries agree at every commit, whoever writes", () => {
  /** 800 cash with the sale, then 100 cash and 100 by transfer: a refund of 200 is 100 transfer + 100 cash (newest first). */
  async function mixed(name: string) {
    const s = await shop(name);
    const sale = await sellOnCredit(s, 10, 80000);
    const invoiceId = sale.credit!.invoiceId;
    await collect(s, invoiceId, 10000, "cash");
    await collect(s, invoiceId, 10000, "transfer");
    const ret = await approvedReturn(s, sale.id, 10);
    await post(s, ret);
    const r = await refund(s, ret, 20000, { transferSent: true, transferRef: "MIX-200" });
    const oldest = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM payments WHERE invoice_id = $1 AND method = 'cash' AND amount = 80000", [invoiceId]))[0]!.id;
    return { s, invoiceId, ret, refundId: r.id, oldest, branch: s.org.branchId };
  }

  it("the reproduction: one more cash part of 100 on a mixed refund of 200 is refused at commit, and so is every other piece out of line", async () => {
    const x = await mixed("محل جزء نقدي زيادة");
    expect(await q(x.s.org.owner, x.s.org.orgId, "SELECT back_as, amount::int FROM return_refund_parts WHERE refund_id = $1 ORDER BY back_as", [x.refundId]))
      .toEqual([{ back_as: "cash", amount: 10000 }, { back_as: "transfer", amount: 10000 }]);
    const before = await state(x.s);
    const app = (sql: string, params: unknown[] = []) => code(q(x.s.org.owner, x.s.org.orgId, sql, params));
    // a cash part from the oldest payment, which still has room (the defect: refund 200, parts 300)
    expect(await app("INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, payment_id, method, back_as, amount, pos_session_id) VALUES (app_current_org(), $1, $2, $3, $4, 'cash', 'cash', 10000, $5)",
      [x.branch, x.ret, x.refundId, x.oldest, x.s.sessionId])).toBe("rejected");
    // the same part as purchase credit the customer «chose», with no move and no agreement
    expect(await app("INSERT INTO return_refund_parts (org_id, branch_id, return_id, payment_id, method, back_as, amount) VALUES (app_current_org(), $1, $2, $3, 'cash', 'customer_credit', 10000)",
      [x.branch, x.ret, x.oldest])).toBe("rejected");
    // the return saying it paid back more, or less, than its parts
    expect(await app("UPDATE return_documents SET refunded = refunded + 10000 WHERE id = $1", [x.ret])).toBe("rejected");
    expect(await app("UPDATE return_documents SET refunded = 0 WHERE id = $1", [x.ret])).toBe("rejected");
    // a refund row with no parts and no entry, and one in an old single method
    expect(await app("INSERT INTO refunds (org_id, return_id, amount, method, paid_by) VALUES (app_current_org(), $1, 10000, 'original', $2)", [x.ret, x.s.org.owner.id])).toBe("rejected");
    expect(await app("INSERT INTO refunds (org_id, return_id, amount, method, paid_by) VALUES (app_current_org(), $1, 10000, 'cash', $2)", [x.ret, x.s.org.owner.id])).toBe("rejected");
    // the refund pointed at another entry
    expect(await app("UPDATE refunds SET journal_entry_id = (SELECT id FROM journal_entries WHERE id <> refunds.journal_entry_id LIMIT 1) WHERE id = $1", [x.refundId])).toBe("rejected");
    expect(await state(x.s)).toEqual(before);
  });

  it("purchase credit kept by the customer's choice: its move, its parts and the return's figure must agree", async () => {
    const x = await mixed("محل رصيد بالاختيار");
    await own(x.s, (tx, ctx) => creditReturnToCustomer(tx, ctx, x.ret, { amount: 10000, customerAgreed: true }));
    const before = await state(x.s);
    const app = (sql: string, params: unknown[] = []) => code(q(x.s.org.owner, x.s.org.orgId, sql, params));
    // a credit move with no part, and the return's credited figure raised alone
    expect(await app(`INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, return_id, journal_entry_id, created_by, consent)
      VALUES (app_current_org(), $1, $2, 5000, 'returned', $3, (SELECT journal_entry_id FROM refunds WHERE id = $5), $4, '{"agreed": true}')`, [x.branch, x.s.customerId, x.ret, x.s.org.owner.id, x.refundId])).toBe("rejected");
    expect(await app("UPDATE return_documents SET credited = credited + 5000 WHERE id = $1", [x.ret])).toBe("rejected");
    expect(await state(x.s)).toEqual(before);
  });

  it("a correction: its parts, its entry and its credit move must be what it gave back", async () => {
    const s = await shop("محل تصحيح متسق");
    const sale = await sellOnCredit(s, 10, 20000); // 200 cash with the sale
    const invoiceId = sale.credit!.invoiceId;
    await collect(s, invoiceId, 10000); // then 100 cash: newest first, a correction gives back from this one
    const fix = await own(s, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId, kind: "value", amount: 80000, reason: "قيمة الفاتورة غلط", backAs: "original" })); // 700 off the debt, 100 back
    expect(fix).toMatchObject({ settled: 70000, back: 10000, backParts: [{ method: "cash", backAs: "cash", amount: 10000 }] });
    // the older payment (the 200 with the sale) still has room: only the consistency rule can refuse a part from it
    const older = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM payments WHERE invoice_id = $1 AND method = 'cash' AND amount = 20000", [invoiceId]))[0]!.id;
    const entry = (await q<{ journal_entry_id: string }>(s.org.owner, s.org.orgId, "SELECT journal_entry_id FROM invoice_adjustments WHERE id = $1", [fix.id]))[0]!.journal_entry_id;
    const before = await state(s);
    const app = (sql: string, params: unknown[] = []) => code(q(s.org.owner, s.org.orgId, sql, params));
    // a second part: the correction gave back 100; its parts would say 200, and its entry credits nothing for it
    expect(await app("INSERT INTO invoice_adjustment_refunds (org_id, branch_id, adjustment_id, payment_id, method, back_as, amount) VALUES (app_current_org(), $1, $2, $3, 'cash', 'customer_credit', 10000)",
      [s.org.branchId, fix.id, older])).toBe("rejected");
    // a purchase credit move on the correction that its parts do not have
    expect(await app("INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, adjustment_id, journal_entry_id, created_by) VALUES (app_current_org(), $1, $2, 5000, 'adjusted', $3, $4, $5)",
      [s.org.branchId, s.customerId, fix.id, entry, s.org.owner.id])).toBe("rejected");
    expect(await state(s)).toEqual(before);
  });

  it("payment rows and an invoice's «paid»: never rewritten or deleted by the app role, and «paid» is always its live payments", async () => {
    const s = await shop("محل صفوف التحصيل");
    const sale = await sellOnCredit(s, 10, 30000);
    const invoiceId = sale.credit!.invoiceId;
    const r = await collect(s, invoiceId, 20000);
    const before = await state(s);
    const app = (sql: string, params: unknown[] = []) => code(q(s.org.owner, s.org.orgId, sql, params));
    expect(await app("UPDATE payments SET amount = amount + 5000 WHERE invoice_id = $1", [invoiceId])).toBe("rejected");
    expect(await app("UPDATE payments SET method = 'transfer' WHERE invoice_id = $1 AND method = 'cash'", [invoiceId])).toBe("rejected");
    expect(await app("UPDATE payments SET invoice_id = invoice_id, received_at = now() - interval '1 day' WHERE invoice_id = $1", [invoiceId])).toBe("rejected");
    expect(await app("UPDATE payments SET journal_entry_id = NULL WHERE invoice_id = $1", [invoiceId])).toBe("rejected");
    expect(await app("DELETE FROM payments WHERE receipt_id = $1", [r.id])).toBe("rejected");
    expect(await app("UPDATE invoices SET paid = paid + 1000 WHERE id = $1", [invoiceId])).toBe("rejected");
    expect(await app("INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, created_by) SELECT org_id, branch_id, id, 1000, 'cash', $2 FROM invoices WHERE id = $1", [invoiceId, s.org.owner.id])).toBe("rejected");
    // a reversal row that does not reverse its whole receipt
    expect(await app(`INSERT INTO receipt_reversals (org_id, branch_id, receipt_id, number, reason, amount, credit_taken_back, journal_entry_id, created_by)
      SELECT org_id, branch_id, id, 'REV-Y', 'مباشر', amount, credit_kept, journal_entry_id, $2 FROM receipts WHERE id = $1`, [r.id, s.org.owner.id])).toBe("rejected");
    expect(await state(s)).toEqual(before);
    // The honest reversal still works.
    expect(await code(reverse(s, r.id))).toBe("ok");
  });
});

describe("LOW: the form, the service and the database accept exactly the same bank references", () => {
  it("every sample, and a few thousand random ones, are judged the same by the browser pattern and by PostgreSQL", async () => {
    const s = await shop("محل نفس القاعدة كلها");
    const browser = new RegExp(`^(?:${TRANSFER_REF_PATTERN})$`, "v");
    const samples = ["A-1", "---", "ab", "ab ", "1 2", "1 2 ", "A--1--", "  A1B  ", "ABC", "A B C", "BANK-011", "٠١٢", "۱۲۳", "a/b/c", "A_1.2:3#4",
      "x".repeat(100), "x".repeat(101), "   ", "BANK-­011", "BANK‑011", "بنك-011", "﻿BANK", "BANK(011)"];
    const alphabet = ["A", "z", "7", "٣", "۵", " ", "-", "/", "_", ".", ":", "#", "­", "​", " ", "‑", "(", "ب", "\t"];
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let i = 0; i < 3000; i++) samples.push(Array.from({ length: 1 + rnd(8) }, () => alphabet[rnd(alphabet.length)]).join(""));
    const db = await own(s, async (tx) => (await tx.query<{ ok: boolean }>("SELECT app_transfer_ref_problem(x) IS NULL AS ok FROM unnest($1::text[]) WITH ORDINALITY AS t(x, n) ORDER BY n", [samples])).rows.map((r) => r.ok));
    const disagree = samples.filter((x, i) => x !== "" && browser.test(x) !== db[i]);
    expect(disagree).toEqual([]);
    // and the service: a short reference is not a confirmation, whatever the form showed
    const sale = await sellOnCredit(s, 10);
    await collect(s, sale.credit!.invoiceId, 100000, "transfer");
    const ret = await approvedReturn(s, sale.id, 2);
    await post(s, ret);
    for (const short of ["A-1", "---", "ab "]) expect(await code(refund(s, ret, 20000, { transferSent: true, transferRef: short })), short).toBe("refund_transfer_unconfirmed");
  });
});
