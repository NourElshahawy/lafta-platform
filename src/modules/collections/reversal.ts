// Reversing a collection receipt that was recorded wrongly (ERP phase 2, review).
//
// A receipt is never edited or deleted. When one is wrong (the wrong customer, the wrong amount,
// money that was never taken) it is undone by ONE linked reversal:
//   - by someone who holds receipt.reverse in the receipt's branch. It is a right of its own:
//     taking money (payment.collect) does not give it. Owner only by default (PROPOSED);
//   - with a written reason, a number of its own and an audit record;
//   - exactly once (the table allows one reversal per receipt; a retry with the same key returns it);
//   - with one journal entry that mirrors the receipt's: Dr العملاء (what it had paid off) and
//     Dr رصيد مشتريات للعملاء (what it had kept as credit) / Cr the cash or bank it had debited.
//
// What it undoes: each invoice the receipt paid is owed that much again (the receipt's split rows
// stay, marked as undone; nothing negative is written), and credit it kept is taken back.
//
// What it refuses, with the reason, instead of guessing (the receipt and the books stay as they
// are, and the case goes to the accountant as a manual entry with its own approval):
//   - a cash receipt put in a till whose shift is already closed and counted: the count has
//     already settled that drawer against the receipt;
//   - credit the receipt kept that the customer has since used;
//   - money of this receipt that was given back (a part of a refund or of a correction drew on
//     its payment rows), and an invoice it paid on which a return or a correction OWES money back
//     (total > settled): that money is owed because the invoice was paid. Undoing the payment
//     would leave a refund with nothing behind it. This is decided by those RELATIONSHIPS, never
//     by comparing times: posted_at and received_at are when each transaction started, and a
//     return whose posting started before the receipt and committed after it once looked older
//     than the receipt it drew on (review of e43cdb3). The database refuses the same
//     (app_payment_reversal_guard, migration 0044);
//   - cash that is no longer there: the till's drawer, or the company's cash or bank in the
//     books, holds less than the receipt.
import { authorize } from "@/server/kernel/authorize";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { can, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";
import { lockKey } from "@/server/kernel/idempotency";
import { ascending, lockOrder } from "@/server/kernel/lock-order";
import { toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry } from "@/modules/ledger/service";
import { takeFromDrawer } from "@/modules/pos/drawer";
import { accountFor, bookBalance } from "@/modules/treasury/service";
import { creditBalance, lockCredit } from "./credit";

export const reversalSchema = z.object({
  receiptId: z.uuid(),
  /** Why the receipt is wrong, in the person's own words. */
  reason: z.string().trim().min(5).max(500),
  /** Same key again (a retried request) returns the first reversal. */
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export interface ReversalResult { id: string; number: string; receiptNumber: string; amount: number; creditTakenBack: number; invoices: { invoiceId: string; amount: number }[] }

const review = (why: string) => new AppError(409, "reversal_needs_review", why);

export async function reverseReceipt(tx: Tx, ctx: Ctx, input: z.input<typeof reversalSchema>): Promise<ReversalResult> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = reversalSchema.parse(input);
  // The receipt and who may reverse it, BEFORE any lock (a receipt never changes): a member
  // without the right is refused at once and never waits behind a reversal in progress.
  const r = await tx.query<{ id: string; number: string; branch_id: string; customer_id: string; amount: string; method: string; pos_session_id: string | null; credit_kept: string }>(
    "SELECT id, number, branch_id, customer_id, amount, method, pos_session_id, credit_kept FROM receipts WHERE id = $1", [d.receiptId],
  );
  const rec = r.rows[0];
  if (!rec) throw notFound("receipt"); // another company's too: row-level security
  requirePermission(ctx.access, "receipt.reverse", rec.branch_id);
  // One reversal at a time per receipt: a second request waits here and then finds the first.
  await lockKey(tx, "receipt_reversal", d.receiptId);
  const rows = await tx.query<{ invoice_id: string; amount: string }>("SELECT invoice_id, amount FROM payments WHERE receipt_id = $1 ORDER BY invoice_id", [rec.id]);
  const split = rows.rows.map((x) => ({ invoiceId: x.invoice_id, amount: toMinor(x.amount) }));
  const amount = toMinor(rec.amount), kept = toMinor(rec.credit_kept);

  const prior = await tx.query<{ id: string; number: string; idempotency_key: string | null }>("SELECT id, number, idempotency_key FROM receipt_reversals WHERE receipt_id = $1", [rec.id]);
  if (prior.rows[0]) {
    if (d.idempotencyKey && prior.rows[0].idempotency_key === d.idempotencyKey) {
      return { id: prior.rows[0].id, number: prior.rows[0].number, receiptNumber: rec.number, amount, creditTakenBack: kept, invoices: split };
    }
    throw new AppError(409, "already_reversed", `receipt ${rec.number} was already reversed by ${prior.rows[0].number}`);
  }

  // The invoices, locked in the same order a receipt locks them: a collection, a return or a
  // correction of the same invoice at this moment waits, and each sees what the other did.
  lockOrder(tx, "invoice", ascending(split.map((a) => a.invoiceId)));
  const inv = await tx.query<{ id: string; number: string; paid: string; pos_sale_id: string | null }>(
    "SELECT id, number, paid, pos_sale_id FROM invoices WHERE id = ANY ($1) ORDER BY id FOR UPDATE", [split.map((a) => a.invoiceId)],
  );
  const byId = new Map(inv.rows.map((x) => [x.id, x]));
  // Then the receipt's own payment rows: a refund or a correction drawing on one of them at this
  // moment holds it (its part locks the row it comes from); this waits, and then sees that part.
  lockOrder(tx, "payment", `receipt:${rec.id}`);
  await tx.query("SELECT id FROM payments WHERE receipt_id = $1 ORDER BY id FOR UPDATE", [rec.id]);
  const given = await tx.query<{ n: string }>(
    `SELECT (SELECT count(*) FROM return_refund_parts f JOIN payments y ON y.id = f.payment_id WHERE y.receipt_id = $1)
          + (SELECT count(*) FROM invoice_adjustment_refunds f JOIN payments y ON y.id = f.payment_id WHERE y.receipt_id = $1) AS n`, [rec.id],
  );
  if (Number(given.rows[0]!.n) > 0) throw review("money of this receipt was already given back to the customer (a refund of a return or a correction); the accountant must undo it by hand");
  for (const a of split) {
    const i = byId.get(a.invoiceId);
    if (!i || toMinor(i.paid) < a.amount) throw review("an invoice of this receipt no longer carries its payment");
    // Money owed back on this invoice is owed because it was paid: whatever the order the
    // documents were written in, taking a payment away would leave that refund with nothing
    // behind it. Returns of a cashier sale and of an invoiced order alike.
    const owed = await tx.query<{ n: string }>(
      `SELECT (SELECT count(*) FROM return_documents d WHERE d.kind <> 'supplier' AND d.status = 'posted' AND d.total > d.settled
                 AND (d.invoice_id = $1 OR ($2::uuid IS NOT NULL AND d.pos_sale_id = $2)))
            + (SELECT count(*) FROM invoice_adjustments j WHERE j.invoice_id = $1 AND j.total > j.settled) AS n`,
      [i.id, i.pos_sale_id],
    );
    if (Number(owed.rows[0]!.n) > 0) throw review(`money is owed back to the customer on invoice ${i.number} (a return or a correction); the accountant must undo it by hand`);
  }

  // The money leaves the place the receipt put it in.
  let sessionId: string | null = null;
  if (rec.method === "cash" && rec.pos_session_id) {
    lockOrder(tx, "shift", rec.pos_session_id, { after: ["receipt.reverse"] });
    const s = await tx.query<{ status: string }>("SELECT status FROM pos_sessions WHERE id = $1 FOR UPDATE", [rec.pos_session_id]);
    if (s.rows[0]?.status !== "open") throw review("the cash went into a till whose shift is closed and counted; the count already settled that drawer");
    sessionId = await takeFromDrawer(tx, rec.pos_session_id, amount);
  }
  // The customer's credit before the money (kernel/lock-order.ts).
  if (kept > 0) {
    await lockCredit(tx, rec.customer_id);
    if ((await creditBalance(tx, rec.customer_id)) < kept) throw review("the credit this receipt kept for the customer was already used");
  }
  const code = accountFor(rec.method);
  await lockKey(tx, "funds", code);
  const book = await bookBalance(tx, code);
  if (book < amount) throw new AppError(409, "insufficient_funds", `the ${code === ACCOUNT.cash ? "cash" : "bank"} book balance is ${book}; the receipt was ${amount}`);

  const today = await orgToday(tx);
  const id = randomUUID();
  const number = await nextNumber(tx, ctx.orgId, "REV", today);
  const settled = amount - kept;
  const entryId = await postSystemEntry(tx, ctx, {
    date: today, branchId: rec.branch_id, memo: `عكس تحصيل ${rec.number} (${number})`, sourceType: "receipt_reversal", sourceId: id,
    lines: [
      ...(settled > 0 ? [{ accountCode: ACCOUNT.receivable, debit: settled }] : []),
      ...(kept > 0 ? [{ accountCode: ACCOUNT.customerCredit, debit: kept }] : []),
      { accountCode: code, credit: amount },
    ],
  });
  await tx.query(
    `INSERT INTO receipt_reversals (id, org_id, branch_id, receipt_id, number, reason, amount, credit_taken_back, pos_session_id, journal_entry_id, idempotency_key, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [id, ctx.orgId, rec.branch_id, rec.id, number, d.reason, amount, kept, sessionId, entryId, d.idempotencyKey ?? null, ctx.userId],
  );
  await tx.query("UPDATE payments SET reversal_id = $2 WHERE receipt_id = $1", [rec.id, id]);
  for (const a of split) await tx.query("UPDATE invoices SET paid = paid - $2, status = 'issued' WHERE id = $1", [a.invoiceId, a.amount]);
  if (kept > 0) {
    await tx.query(
      `INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, reversal_id, journal_entry_id, created_by)
       VALUES ($1, $2, $3, $4, 'reversed', $5, $6, $7)`,
      [ctx.orgId, rec.branch_id, rec.customer_id, -kept, id, entryId, ctx.userId],
    );
  }
  await audit(tx, ctx, "receipt.reverse", "receipt", rec.id, { reversalId: id, number, receiptNumber: rec.number, reason: d.reason, amount, method: rec.method, invoices: split, creditTakenBack: kept, fromDrawer: sessionId });
  return { id, number, receiptNumber: rec.number, amount, creditTakenBack: kept, invoices: split };
}

export interface ReversalView { id: string; number: string; reason: string; by: string; at: string }

/** The reversal of a receipt, if it has one. Callers have checked who may read the receipt. */
export async function reversalOf(tx: Tx, receiptId: string): Promise<ReversalView | null> {
  const r = await tx.query<{ id: string; number: string; reason: string; name: string; created_at: Date }>(
    "SELECT v.id, v.number, v.reason, u.name, v.created_at FROM receipt_reversals v JOIN users u ON u.id = v.created_by WHERE v.receipt_id = $1", [receiptId],
  );
  const x = r.rows[0];
  return x ? { id: x.id, number: x.number, reason: x.reason, by: x.name, at: x.created_at.toISOString() } : null;
}

/** May this person reverse receipts of this branch (for the button on a receipt's page). */
export const canReverse = (ctx: Pick<Ctx, "access">, branchId: string): boolean => can(ctx.access, "receipt.reverse", branchId);
