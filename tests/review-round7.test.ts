// ERP phase 2, review of 8b4d83d. Written to run unchanged on 8b4d83d, where the reproductions fail:
//   M1  a return's refund and a correction of ANOTHER invoice of the same customer deadlocked
//       (40P01): one took the customer's credit then the bank, the other the bank then the credit.
//       Its neighbours of the same class: a receipt's reversal (bank, then credit) and a cashier
//       sale using credit (credit, then stock) against the cancellation of another invoice (stock,
//       then credit).
//   M2  a receipt's reversal was not checked at COMMIT against its journal entry or its purchase
//       credit move; the same for a receipt and a payment.
//   M3  the report of old rows left out a refund with no parts (an old cash refund of 100).
import { describe, expect, it } from "vitest";
import type { PoolClient } from "pg";
import type { User } from "@/modules/identity/service";
import type { Ctx } from "@/server/kernel/db";
import { addOpeningStock, createItem } from "@/modules/inventory/service";
import { listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { recordReceipt } from "@/modules/collections/service";
import { reverseReceipt } from "@/modules/collections/reversal";
import { creditBalance } from "@/modules/collections/credit";
import { adjustInvoice } from "@/modules/billing/adjustments";
import { approveReturn, createReturn, postReturn, refundReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { ACCOUNT, postSystemEntry, trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { orgToday } from "@/server/kernel/numbers";
import { withOrg } from "@/server/kernel/db";
import { as, asHistory, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };

async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  await recordReturnPolicyApproval(org.orgId);
  await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 500, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل واحد بفواتير كتير", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    return { itemId, customerId, registerId, sessionId };
  });
  return { org, ...base };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const own = <T,>(s: Shop, fn: Parameters<typeof as<T>>[2]) => as(s.org.owner, s.org.orgId, fn);
const books = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));
  const of = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return { cash: of("1101"), bank: of("1102"), receivable: of("1201"), stock: of("1301"), owedBack: 0 - of("2103"), credit: 0 - of("2104") };
};
/** The invariants of every round, written out (they also run on code older than the report view). */
const consistent = (s: Shop) => q<Record<string, number>>(s.org.owner, s.org.orgId,
  `SELECT (SELECT count(*)::int FROM invoices i WHERE i.paid <> (SELECT COALESCE(sum(amount), 0) FROM payments y WHERE y.invoice_id = i.id AND y.reversal_id IS NULL)) AS paid_not_rows,
          (SELECT count(*)::int FROM refunds f WHERE f.method = 'original' AND f.amount <> (SELECT COALESCE(sum(amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id)) AS refunds_not_parts,
          (SELECT count(*)::int FROM invoice_adjustments j WHERE j.created_at > now() - interval '1 hour' AND j.total - j.settled <> (SELECT COALESCE(sum(amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id)) AS corrections_not_parts,
          (SELECT count(*)::int FROM (SELECT customer_id FROM customer_credit_moves GROUP BY customer_id HAVING sum(amount) < 0) x) AS negative_credit`).then((r) => r[0]!);

/** Gives the customer purchase credit: a receipt of 1000 + `keep` on a small invoice, the rest kept with their agreement. */
async function giveCredit(s: Shop, keep: number) {
  const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 0, lines: [{ itemId: s.itemId, qty: 1 }] }));
  return own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 10000 + keep, method: "transfer", keepExcess: keep, customerAgreed: true, allocations: [{ invoiceId: sale.credit!.invoiceId, amount: 10000 }] }));
}
/** A sale of 1000 on credit: 200 from the customer's purchase credit, the 800 left by bank transfer. */
async function soldWithCreditAndTransfer(s: Shop) {
  const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 0, useCredit: 20000, lines: [{ itemId: s.itemId, qty: 10 }] }));
  const invoiceId = sale.credit!.invoiceId;
  await own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 80000, method: "transfer", allocations: [{ invoiceId, amount: 80000 }] }));
  return { saleId: sale.id, invoiceId };
}
async function postedReturn(s: Shop, saleId: string, qty: number) {
  const line = (await own(s, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", saleId))).lines[0]!.sourceLineId;
  const r = await own(s, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId, reason: "العميل رجّع بضاعة", lines: [{ sourceLineId: line, qty, condition: "sellable" }] }));
  await own(s, (tx, ctx) => submitReturn(tx, ctx, r.id));
  await own(s, (tx, ctx) => approveReturn(tx, ctx, r.id));
  await own(s, (tx, ctx) => postReturn(tx, ctx, r.id));
  return r.id;
}
/** Holds the customer's purchase-credit lock in a transaction of its own until released: the queue every path below meets. */
function holdCredit(s: Shop) {
  const g = gate();
  const held = own(s, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended(app_current_org()::text || ':customer_credit:' || $1, 0))", [s.customerId]);
    await g.p;
  });
  return { release: async () => { g.open(); await held; } };
}
/** Starts `first`, then `second`, both behind the held credit lock, then releases it: the order they queue in is forced. */
async function race(s: Shop, first: () => Promise<unknown>, second: () => Promise<unknown>) {
  const h = holdCredit(s);
  await sleep(250);
  const a = code(first());
  await sleep(400);
  const b = code(second());
  await sleep(400);
  await h.release();
  return [await a, await b];
}

describe("M1: two invoices of the same customer, two money paths at the same moment, in both orders: no deadlock, nothing twice", () => {
  // Each pair takes the customer's credit and the bank (or the stock) on DIFFERENT invoices: before the
  // fix one path took them in the other order, and the second one in the queue deadlocked.
  const pairs = {
    "a return's refund and a correction": async (s: Shop) => {
      await giveCredit(s, 50000);
      const a = await soldWithCreditAndTransfer(s), b = await soldWithCreditAndTransfer(s);
      const ret = await postedReturn(s, a.saleId, 10);
      return {
        x: () => own(s, (tx, ctx) => refundReturn(tx, ctx, ret, { amount: 100000, transferSent: true, transferRef: "PAIR-A-1" })),
        y: () => own(s, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId: b.invoiceId, kind: "value", amount: 100000, reason: "الفاتورة كلها غلط", backAs: "original", transferSent: true, transferRef: "PAIR-B-1" })),
      };
    },
    "a return's refund and the reversal of a receipt that kept credit": async (s: Shop) => {
      await giveCredit(s, 50000); // enough credit that the reversal may take back what its receipt kept, whichever runs first
      const kept = await giveCredit(s, 30000);
      const a = await soldWithCreditAndTransfer(s);
      const ret = await postedReturn(s, a.saleId, 10);
      return {
        x: () => own(s, (tx, ctx) => refundReturn(tx, ctx, ret, { amount: 100000, transferSent: true, transferRef: "PAIR-A-2" })),
        y: () => own(s, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId: kept.id, reason: "اتسجّل على العميل بالغلط" })),
      };
    },
    "a cashier sale paid with credit and the cancellation of another invoice of the same item": async (s: Shop) => {
      await giveCredit(s, 50000);
      const b = await soldWithCreditAndTransfer(s);
      return {
        x: () => own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, useCredit: 10000, lines: [{ itemId: s.itemId, qty: 3 }] })),
        y: () => own(s, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId: b.invoiceId, kind: "not_delivered", reason: "الفاتورة صدرت بالغلط", backAs: "original", transferSent: true, transferRef: "PAIR-B-3" })),
      };
    },
  };

  for (const [name, setup] of Object.entries(pairs)) {
    for (const order of ["x first", "y first"] as const) {
      it(`${name} (${order})`, async () => {
        const s = await shop(`محل ${name} ${order}`);
        const { x, y } = await setup(s);
        const before = await books(s.org);
        const [first, second] = order === "x first" ? await race(s, x, y) : await race(s, y, x);
        expect([first, second], "no deadlock (40P01) and no refusal").toEqual(["ok", "ok"]);
        expect(await consistent(s)).toEqual({ paid_not_rows: 0, refunds_not_parts: 0, corrections_not_parts: 0, negative_credit: 0 });
        // Each happened exactly once.
        const n = await q<{ refunds: number; adjustments: number; reversals: number; transfers: number }>(s.org.owner, s.org.orgId,
          `SELECT (SELECT count(*)::int FROM refunds) AS refunds, (SELECT count(*)::int FROM invoice_adjustments) AS adjustments,
                  (SELECT count(*)::int FROM receipt_reversals) AS reversals, (SELECT count(*)::int FROM journal_entries WHERE source_type IN ('refund', 'invoice_adjustment', 'receipt_reversal')) AS transfers`);
        expect(n[0]!.refunds + n[0]!.adjustments + n[0]!.reversals).toBe(name.startsWith("a cashier") ? 1 : 2);
        const after = await books(s.org);
        expect(after.credit).toBeGreaterThanOrEqual(0);
        expect(after.bank).toBeLessThanOrEqual(before.bank);
      });
    }
  }

  it("a lock wait that times out leaves nothing behind, and the same request retried later is recorded once", async () => {
    const s = await shop("محل انتظار القفل");
    await giveCredit(s, 50000);
    const b = await soldWithCreditAndTransfer(s);
    const before = await books(s.org);
    const fix = (timeout: boolean) => own(s, async (tx, ctx) => {
      if (timeout) await tx.query("SET LOCAL lock_timeout = '300ms'");
      return adjustInvoice(tx, ctx, { invoiceId: b.invoiceId, kind: "value", amount: 100000, reason: "الفاتورة كلها غلط", backAs: "original", transferSent: true, transferRef: "WAIT-1", idempotencyKey: "r7-wait-0001" });
    });
    const h = holdCredit(s);
    await sleep(250);
    expect(await code(fix(true))).toBe("55P03"); // lock_not_available: it gave up waiting
    await h.release();
    expect(await books(s.org)).toEqual(before);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM invoice_adjustments")).toEqual([{ n: 0 }]);
    const done = await fix(false);
    expect((await fix(false)).id).toBe(done.id); // the retry is the same correction
    expect((await books(s.org)).bank).toBe(before.bank - 80000);
  });
});

describe("M2: a receipt's reversal, a receipt and a payment agree with their journal entry and their purchase credit move at COMMIT, whoever writes", () => {
  /** A receipt of 700 by transfer: 500 on an invoice, 200 kept as purchase credit. */
  async function receiptKeepingCredit(s: Shop) {
    const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 0, lines: [{ itemId: s.itemId, qty: 5 }] }));
    const r = await own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 70000, method: "transfer", keepExcess: 20000, customerAgreed: true, allocations: [{ invoiceId: sale.credit!.invoiceId, amount: 50000 }] }));
    return { receiptId: r.id, invoiceId: sale.credit!.invoiceId };
  }
  interface HandReversal { creditAccount?: string; debitReceivable?: number; debitCredit?: number; move?: number | null; moveCustomer?: string; drawer?: string | null; amount?: number; sourceOther?: boolean }
  /** A reversal written by hand, straight in the tables, as other code could; each option bends one thing. Returns the reversal id. */
  async function handReversal(tx: PoolClient, ctx: Ctx, s: Shop, x: { receiptId: string; invoiceId: string }, o: HandReversal = {}): Promise<string> {
    const id = (await tx.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]!.id;
    const lines = [
      { accountCode: ACCOUNT.receivable, debit: o.debitReceivable ?? 50000 },
      ...((o.debitCredit ?? 20000) > 0 ? [{ accountCode: ACCOUNT.customerCredit, debit: o.debitCredit ?? 20000 }] : []),
      { accountCode: o.creditAccount ?? ACCOUNT.bank, credit: (o.debitReceivable ?? 50000) + (o.debitCredit ?? 20000) },
    ];
    const entry = await postSystemEntry(tx, ctx, { date: await orgToday(tx), branchId: s.org.branchId, memo: "عكس مكتوب باليد", sourceType: "receipt_reversal", sourceId: o.sourceOther ? x.invoiceId : id, lines });
    await tx.query(
      `INSERT INTO receipt_reversals (id, org_id, branch_id, receipt_id, number, reason, amount, credit_taken_back, pos_session_id, journal_entry_id, created_by)
       VALUES ($1, app_current_org(), $2, $3, 'REV-HAND', 'مكتوب باليد', $4, 20000, $5, $6, $7)`,
      [id, s.org.branchId, x.receiptId, o.amount ?? 70000, o.drawer ?? null, entry, s.org.owner.id]);
    await tx.query("UPDATE payments SET reversal_id = $2 WHERE receipt_id = $1", [x.receiptId, id]);
    await tx.query("UPDATE invoices SET paid = paid - 50000, status = 'issued' WHERE id = $1", [x.invoiceId]);
    if (o.move !== null) {
      await tx.query(`INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, reversal_id, journal_entry_id, created_by)
        VALUES (app_current_org(), $1, $2, $3, 'reversed', $4, $5, $6)`, [s.org.branchId, o.moveCustomer ?? s.customerId, o.move ?? -20000, id, entry, s.org.owner.id]);
    }
    return id;
  }
  /** One transaction as the app role: write, fire the deferred checks now, roll back. */
  const attempt = (s: Shop, fn: (tx: PoolClient, ctx: Ctx) => Promise<unknown>) => code(withOrg(s.org.owner.id, s.org.orgId, async (tx, ctx) => {
    await fn(tx as PoolClient, ctx);
    await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
    throw Object.assign(new Error("checked, rolled back"), { code: "passed" });
  }));

  it("a reversal written by hand passes only when its entry, its credit move, its drawer and its amounts are exactly its receipt's", async () => {
    const s = await shop("محل عكس مكتوب باليد");
    const x = await receiptKeepingCredit(s);
    const other = await own(s, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل تاني", phone: null }));
    const before = await books(s.org);
    expect(await attempt(s, (tx, ctx) => handReversal(tx, ctx, s, x))).toBe("passed"); // the honest one
    // each one thing off: refused at commit
    const wrong: Record<string, HandReversal> = {
      "the money leaves the cash box although it came by transfer": { creditAccount: ACCOUNT.cash },
      "the entry does not take the kept credit back": { debitReceivable: 70000, debitCredit: 0 },
      "no credit move": { move: null },
      "a credit move of another amount": { move: -10000 },
      "a credit move of another customer": { moveCustomer: other },
      "a drawer for a transfer": { drawer: s.sessionId },
      "an entry of another source": { sourceOther: true },
    };
    for (const [why, o] of Object.entries(wrong)) expect(await attempt(s, (tx, ctx) => handReversal(tx, ctx, s, x, o)), why).toBe("rejected");
    // another company's reversal of this receipt: refused by row-level security before anything else
    const t = await shop("محل تاني للعكس");
    expect(await code(q(t.org.owner, t.org.orgId, `INSERT INTO receipt_reversals (org_id, branch_id, receipt_id, number, reason, amount, credit_taken_back, journal_entry_id, created_by)
      SELECT app_current_org(), $1, $2, 'REV-X', 'شركة تانية', 70000, 20000, (SELECT id FROM journal_entries LIMIT 1), $3`, [t.org.branchId, x.receiptId, t.org.owner.id]))).not.toBe("ok");
    expect(await books(s.org)).toEqual(before);
    // and the service's own reversal is the honest one
    expect(await code(own(s, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId: x.receiptId, reason: "اتسجّل على العميل بالغلط" })))).toBe("ok");
    expect(await own(s, (tx) => creditBalance(tx, s.customerId))).toBe(0);
  });

  it("a receipt and a payment written by hand with an entry that is not theirs are refused at commit", async () => {
    const s = await shop("محل تحصيل مكتوب باليد");
    const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 0, lines: [{ itemId: s.itemId, qty: 5 }] }));
    const invoiceId = sale.credit!.invoiceId;
    const before = await books(s.org);
    const payment = (account: string, amount: number) => attempt(s, async (tx, ctx) => {
      const id = (await tx.query<{ id: string }>("INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, created_by) VALUES (app_current_org(), $1, $2, 10000, 'cash', $3) RETURNING id", [s.org.branchId, invoiceId, s.org.owner.id])).rows[0]!.id;
      const entry = await postSystemEntry(tx, ctx, { date: await orgToday(tx), branchId: s.org.branchId, memo: "تحصيل باليد", sourceType: "payment", sourceId: id,
        lines: [{ accountCode: account, debit: amount }, { accountCode: ACCOUNT.receivable, credit: amount }] });
      await tx.query("UPDATE payments SET journal_entry_id = $2 WHERE id = $1", [id, entry]);
      await tx.query("UPDATE invoices SET paid = paid + 10000 WHERE id = $1", [invoiceId]);
    });
    expect(await payment(ACCOUNT.cash, 10000)).toBe("passed");
    expect(await payment(ACCOUNT.bank, 10000)).toBe("rejected"); // cash posted to the bank
    expect(await payment(ACCOUNT.cash, 5000)).toBe("rejected"); // half of it posted
    expect(await attempt(s, async (tx) => { // no entry at all
      await tx.query("INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, created_by) VALUES (app_current_org(), $1, $2, 10000, 'cash', $3)", [s.org.branchId, invoiceId, s.org.owner.id]);
      await tx.query("UPDATE invoices SET paid = paid + 10000 WHERE id = $1", [invoiceId]);
    })).toBe("rejected");
    const receipt = (keptInEntry: number) => attempt(s, async (tx, ctx) => {
      const id = (await tx.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]!.id;
      const entry = await postSystemEntry(tx, ctx, { date: await orgToday(tx), branchId: s.org.branchId, memo: "إيصال باليد", sourceType: "payment", sourceId: id,
        lines: [{ accountCode: ACCOUNT.cash, debit: 10000 + keptInEntry }, { accountCode: ACCOUNT.receivable, credit: 10000 }, ...(keptInEntry ? [{ accountCode: ACCOUNT.customerCredit, credit: keptInEntry }] : [])] });
      await tx.query(`INSERT INTO receipts (id, org_id, branch_id, number, customer_id, amount, method, suggested, journal_entry_id, created_by)
        VALUES ($1, app_current_org(), $2, 'REC-HAND', $3, 10000, 'cash', '{}', $4, $5)`, [id, s.org.branchId, s.customerId, entry, s.org.owner.id]);
      await tx.query("INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, journal_entry_id, created_by, receipt_id) VALUES (app_current_org(), $1, $2, 10000, 'cash', $3, $4, $5)", [s.org.branchId, invoiceId, entry, s.org.owner.id, id]);
      await tx.query("UPDATE invoices SET paid = paid + 10000 WHERE id = $1", [invoiceId]);
    });
    expect(await receipt(0)).toBe("passed");
    expect(await receipt(3000)).toBe("rejected"); // its entry says 30 more came in and were kept, the receipt says not
    expect(await books(s.org)).toEqual(before);
  });
});

describe("M3: the report of old rows shows every refund whose money back has no parts, and changes nothing", () => {
  it("an old cash refund of 100 with no parts, and the return that counts it, are listed; the rows stay exactly as they were", async () => {
    const s = await shop("محل رد قديم بلا أجزاء");
    const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 3 }] }));
    const ret = await postedReturn(s, sale.id, 3);
    // Written as history: a refund in the old single method, with no part, as rows from before migration 0041 are.
    await asHistory(s.org.orgId, ["refunds", "return_documents"], async (c) => {
      await c.query("INSERT INTO refunds (org_id, return_id, amount, method, pos_session_id, paid_by) VALUES (app_current_org(), $1, 10000, 'cash', $2, $3)", [ret, s.sessionId, s.org.owner.id]);
      await c.query("UPDATE return_documents SET refunded = refunded + 10000 WHERE id = $1", [ret]);
    });
    const rows = () => q<{ refunds: string; returns: string }>(s.org.owner, s.org.orgId,
      "SELECT (SELECT string_agg(amount::text || method, ',' ORDER BY id) FROM refunds) AS refunds, (SELECT string_agg(refunded::text || '/' || credited::text, ',') FROM return_documents) AS returns");
    const before = await rows();
    const report = await q<{ source: string; reason: string; amount: string; parts: string }>(s.org.owner, s.org.orgId, "SELECT source, reason, amount::text, parts::text FROM money_back_inconsistencies ORDER BY source");
    expect(report).toEqual([
      { source: "refund", reason: "refund_without_parts", amount: "10000", parts: "0" },
      { source: "return", reason: "money_back_untraced", amount: "10000", parts: "0" },
    ]);
    expect(await rows()).toEqual(before); // reading the report changed nothing
  });
});
