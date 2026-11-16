// Expenses paid on the spot: rent, electricity, a repair, a small supplier
// receipt. Each one posts Dr the expense account (and VAT on purchases) and
// Cr the cash box or the bank. Goods bought on a purchase order go through
// purchasing instead, so stock and supplier balances stay right.
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor, requirePermission, requireInAnyBranch } from "@/server/kernel/access";
import { once } from "@/server/kernel/idempotency";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { guardPayout, overdrawReason } from "@/modules/treasury/service";
import type { ExpenseKind } from "@/modules/ai/claude";

/** Expense accounts the system posts to by itself; people cannot pick them for an expense. */
const SYSTEM_EXPENSE_CODES = [ACCOUNT.costOfSales, ACCOUNT.countDifferences, ACCOUNT.cashOverShort, ACCOUNT.scrap, ACCOUNT.depreciation, ACCOUNT.salaries];

/** The account a kind of expense goes to by default. */
export const KIND_ACCOUNT: Record<ExpenseKind, string> = {
  general: "5101",
  supplies: "5101",
  maintenance: ACCOUNT.maintenance,
  rent: "5108",
  utilities: "5109",
};

export async function expenseAccounts(tx: Tx, ctx: Ctx): Promise<{ code: string; nameAr: string }[]> {
  requireInAnyBranch(ctx.access, "expense.record");
  const r = await tx.query<{ code: string; name_ar: string }>(
    "SELECT code, name_ar FROM accounts WHERE type = 'expense' AND is_active AND code <> ALL($1) ORDER BY code",
    [SYSTEM_EXPENSE_CODES],
  );
  return r.rows.map((x) => ({ code: x.code, nameAr: x.name_ar }));
}

export const expenseSchema = z.object({
  branchId: z.uuid(),
  date: z.iso.date(),
  supplierName: z.string().trim().min(1).max(120),
  supplierRef: z.string().trim().max(60).default(""),
  accountCode: z.string().regex(/^\d{4}$/),
  description: z.string().trim().max(500).default(""),
  subtotal: z.number().int().positive(),
  tax: z.number().int().nonnegative().default(0),
  paidFrom: z.enum(["cash", "bank"]),
  overdrawReason,
  /** The same key again returns the first expense instead of recording a second one. */
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export async function recordExpense(tx: Tx, ctx: Ctx, input: z.input<typeof expenseSchema>): Promise<{ id: string; total: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = expenseSchema.parse(input);
  requirePermission(ctx.access, "expense.record", d.branchId);
  const { idempotencyKey, overdrawReason: _reason, ...what } = d;
  return once(tx, ctx, "expense", idempotencyKey, what, () => recordExpenseOnce(tx, ctx, d));
}

async function recordExpenseOnce(tx: Tx, ctx: Ctx, d: z.output<typeof expenseSchema>): Promise<{ id: string; total: number }> {
  if (d.tax > d.subtotal) throw invalid("the VAT is more than the amount before VAT");
  if (d.date > (await orgToday(tx))) throw invalid("an expense cannot be dated in the future");
  const acc = await tx.query<{ id: string }>(
    "SELECT id FROM accounts WHERE code = $1 AND type = 'expense' AND is_active AND code <> ALL($2)",
    [d.accountCode, SYSTEM_EXPENSE_CODES],
  );
  if (!acc.rows[0]) throw invalid("pick an expense account");
  if (d.supplierRef) {
    const dup = await tx.query(
      "SELECT 1 FROM expenses WHERE lower(trim(supplier_name)) = lower(trim($1)) AND supplier_ref = $2",
      [d.supplierName, d.supplierRef],
    );
    if (dup.rowCount) throw new AppError(409, "duplicate_bill", "this supplier receipt number is already entered");
  }
  const total = d.subtotal + d.tax;
  const r = await tx.query<{ id: string }>(
    `INSERT INTO expenses (org_id, branch_id, expense_date, supplier_name, supplier_ref, account_id, description, subtotal, tax, total, paid_from, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [ctx.orgId, d.branchId, d.date, d.supplierName, d.supplierRef, acc.rows[0].id, d.description, d.subtotal, d.tax, total, d.paidFrom, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await guardPayout(tx, ctx, { method: d.paidFrom, amount: total, branchId: d.branchId, sourceType: "expense", sourceId: id, overdrawReason: d.overdrawReason });
  const lines: LineInput[] = [
    { accountCode: d.accountCode, debit: d.subtotal },
    { accountCode: d.paidFrom === "cash" ? ACCOUNT.cash : ACCOUNT.bank, credit: total },
  ];
  if (d.tax > 0) lines.push({ accountCode: ACCOUNT.vatReceivable, debit: d.tax });
  const entryId = await postSystemEntry(tx, ctx, {
    date: d.date, branchId: d.branchId, sourceType: "expense", sourceId: id, lines,
    memo: `مصروف: ${d.supplierName}${d.supplierRef ? ` (${d.supplierRef})` : ""}`,
  });
  await tx.query("UPDATE expenses SET journal_entry_id = $2 WHERE id = $1", [id, entryId]);
  await audit(tx, ctx, "expense.record", "expense", id, { total, account: d.accountCode });
  return { id, total };
}

export interface ExpenseView {
  id: string; date: string; supplierName: string; supplierRef: string; accountName: string; description: string;
  subtotal: number; tax: number; total: number; paidFrom: "cash" | "bank"; branchName: string; fromDocument: boolean;
}

export async function listExpenses(tx: Tx, ctx: Ctx, limit = 50): Promise<ExpenseView[]> {
  requireInAnyBranch(ctx.access, "expense.record");
  const scope = branchesFor(ctx.access, "expense.record");
  const r = await tx.query<{
    id: string; d: string; supplier_name: string; supplier_ref: string; account: string; description: string;
    subtotal: string; tax: string; total: string; paid_from: "cash" | "bank"; branch: string; doc: boolean;
  }>(
    `SELECT e.id, to_char(e.expense_date, 'YYYY-MM-DD') AS d, e.supplier_name, e.supplier_ref, a.name_ar AS account, e.description,
            e.subtotal, e.tax, e.total, e.paid_from, b.name AS branch,
            EXISTS (SELECT 1 FROM ai_documents x WHERE x.expense_id = e.id) AS doc
       FROM expenses e JOIN accounts a ON a.id = e.account_id JOIN branches b ON b.id = e.branch_id
      WHERE $1::uuid[] IS NULL OR e.branch_id = ANY($1)
      ORDER BY e.expense_date DESC, e.created_at DESC LIMIT $2`,
    [scope === "*" ? null : scope, limit],
  );
  return r.rows.map((x) => ({
    id: x.id, date: x.d, supplierName: x.supplier_name, supplierRef: x.supplier_ref, accountName: x.account, description: x.description,
    subtotal: toMinor(x.subtotal), tax: toMinor(x.tax), total: toMinor(x.total), paidFrom: x.paid_from, branchName: x.branch, fromDocument: x.doc,
  }));
}
