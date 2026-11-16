// A customer's purchase credit (ERP phase 2, slice C).
//
// Credit is kept for a customer only from the excess of a receipt, only when the customer agreed
// then, and it is used only on a later sale, in whole or in part, after an explicit confirmation
// by someone who may collect (payment.collect). It is a liability of the shop («رصيد مشتريات
// للعملاء», 2104): never income when kept, and never cash when used. There is no cash-out here:
// money the law says must go back to a customer goes through the returns flow, not this.
//
// Every addition and every use is one row of customer_credit_moves (insert-only). The balance is
// their sum. A use takes a lock on the customer's credit first, so two sales at once cannot both
// spend the same credit; the database also refuses a balance below zero.
import { authorize } from "@/server/kernel/authorize";
import type { Ctx, Tx } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { lockKey } from "@/server/kernel/idempotency";
import { toMinor } from "@/server/kernel/money";

/** What the shop owes the customer in purchases, in piasters. Callers decide who may read it. */
export async function creditBalance(tx: Tx, customerId: string): Promise<number> {
  const r = await tx.query<{ b: string }>("SELECT COALESCE(sum(amount), 0) AS b FROM customer_credit_moves WHERE customer_id = $1", [customerId]);
  return toMinor(r.rows[0]!.b);
}

/** One lock per customer for the length of the transaction: everything that changes their credit takes it first. */
export async function lockCredit(tx: Tx, customerId: string): Promise<void> {
  await lockKey(tx, "customer_credit", customerId);
}

/** Credit kept from a receipt's excess. The caller has checked the agreement and posted the entry. */
export async function keepCredit(tx: Tx, ctx: Ctx, m: { customerId: string; branchId: string; amount: number; receiptId: string; journalEntryId: string }): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  await tx.query(
    `INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, receipt_id, journal_entry_id, created_by)
     VALUES ($1, $2, $3, $4, 'kept', $5, $6, $7)`,
    [ctx.orgId, m.branchId, m.customerId, m.amount, m.receiptId, m.journalEntryId, ctx.userId],
  );
}

/**
 * Credit used on a sale. Call lockCredit first, in the same transaction. Refuses more than the
 * customer has. The caller has checked the permission and posts the entry.
 */
export async function useCredit(tx: Tx, ctx: Ctx, m: { customerId: string; branchId: string; amount: number; posSaleId: string; journalEntryId: string }): Promise<number> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const balance = await creditBalance(tx, m.customerId);
  if (m.amount > balance) throw new AppError(409, "credit_not_enough", `the customer has ${balance} of credit, not ${m.amount}`);
  await tx.query(
    `INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, pos_sale_id, journal_entry_id, created_by)
     VALUES ($1, $2, $3, $4, 'applied', $5, $6, $7)`,
    [ctx.orgId, m.branchId, m.customerId, -m.amount, m.posSaleId, m.journalEntryId, ctx.userId],
  );
  return balance - m.amount;
}

/** Customers who have credit, with how much: for the cashier's suggestion and the collections page. */
export async function customersWithCredit(tx: Tx): Promise<{ customerId: string; name: string; balance: number }[]> {
  const r = await tx.query<{ id: string; name: string; b: string }>(
    `SELECT c.id, c.name, sum(m.amount) AS b FROM customer_credit_moves m JOIN customers c ON c.id = m.customer_id
      GROUP BY c.id, c.name HAVING sum(m.amount) > 0 ORDER BY c.name`,
  );
  return r.rows.map((x) => ({ customerId: x.id, name: x.name, balance: toMinor(x.b) }));
}
