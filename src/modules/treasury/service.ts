// Cash and bank protection.
//
// - Book balance: what the ledger says the cash (1101) or bank (1102) account
//   holds, from posted entries only.
// - Real bank balance: what the bank statement says, typed in by a person.
//   It is kept next to the book balance so the difference shows; it never
//   changes the ledger.
//
// Every payment out of cash or bank goes through `guardPayout`. A payment
// that would take the book balance below zero is refused, unless the payer
// holds payment.overdraw and the company's policy allows it; then it goes
// through (with the payer's reason, when written) and leaves an exception for
// someone else to review. Whether an overdraft is ever acceptable is an accountant's
// decision (open), so the policy is a company setting.
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { can, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { lockKey } from "@/server/kernel/idempotency";
import { toMinor } from "@/server/kernel/money";
import { orgToday } from "@/server/kernel/numbers";
import { ACCOUNT } from "@/modules/ledger/service";

export type FundsAccount = typeof ACCOUNT.cash | typeof ACCOUNT.bank;
export type OverdrawPolicy = "with_permission" | "never";

// ---------------------------------------------------------------- settings --

export async function getFundsSettings(tx: Tx): Promise<{ overdrawPolicy: OverdrawPolicy }> {
  const r = await tx.query<{ overdraw_policy: OverdrawPolicy }>(
    "SELECT overdraw_policy FROM funds_settings WHERE org_id = app_current_org()",
  );
  return { overdrawPolicy: r.rows[0]?.overdraw_policy ?? "with_permission" };
}

export const fundsSettingsSchema = z.object({ overdrawPolicy: z.enum(["with_permission", "never"]) });

export async function updateFundsSettings(tx: Tx, ctx: Ctx, input: z.input<typeof fundsSettingsSchema>) {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "org.manage");
  const d = fundsSettingsSchema.parse(input);
  const before = await getFundsSettings(tx);
  await tx.query(
    `INSERT INTO funds_settings (org_id, overdraw_policy, updated_by, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (org_id) DO UPDATE SET overdraw_policy = $2, updated_by = $3, updated_at = now()`,
    [ctx.orgId, d.overdrawPolicy, ctx.userId],
  );
  await audit(tx, ctx, "funds.settings", "organization", ctx.orgId, { before, after: d });
  return d;
}

// ---------------------------------------------------------------- balances --

/** Book balance (debit minus credit of posted entries), optionally up to a date. */
export async function bookBalance(tx: Tx, code: FundsAccount, upTo?: string): Promise<number> {
  const r = await tx.query<{ bal: string }>(
    `SELECT coalesce(sum(l.debit - l.credit), 0) AS bal
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
       JOIN accounts a ON a.id = l.account_id
      WHERE a.code = $1 AND ($2::date IS NULL OR e.entry_date <= $2::date)`,
    [code, upTo ?? null],
  );
  return toMinor(r.rows[0]!.bal);
}

export function accountFor(method: string): FundsAccount {
  return method === "cash" ? ACCOUNT.cash : ACCOUNT.bank;
}

export const overdrawReason = z.string().trim().min(3).max(500).optional();

export interface Payout {
  method: string;
  amount: number;
  branchId: string | null;
  sourceType: string;
  sourceId: string;
  /** Why the payer goes below the book balance (needs payment.overdraw); kept on the exception. */
  overdrawReason?: string;
}

/**
 * Checks a payment out of cash or bank before it is posted, in the same
 * transaction. Payments from the same account wait for each other, so two at
 * once cannot both pass on the same balance.
 */
export async function guardPayout(tx: Tx, ctx: Ctx, p: Payout): Promise<{ exceptionId: string | null }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const code = accountFor(p.method);
  await lockKey(tx, "funds", code);
  const balance = await bookBalance(tx, code);
  if (balance - p.amount >= 0) return { exceptionId: null };

  const where = code === ACCOUNT.cash ? "cash" : "bank";
  const { overdrawPolicy } = await getFundsSettings(tx);
  const allowed = can(ctx.access, "payment.overdraw") || (p.branchId !== null && can(ctx.access, "payment.overdraw", p.branchId));
  if (overdrawPolicy === "never" || !allowed) {
    throw new AppError(409, "insufficient_funds", `the ${where} book balance is ${balance}; this payment of ${p.amount} would take it below zero`);
  }
  const reason = p.overdrawReason?.trim() || "بدون سبب مكتوب";
  const r = await tx.query<{ id: string }>(
    `INSERT INTO balance_exceptions (org_id, account_code, amount, balance_before, source_type, source_id, reason, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, code, p.amount, balance, p.sourceType, p.sourceId, reason, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "funds.overdraw", "balance_exception", id, { account: code, amount: p.amount, balanceBefore: balance, source: p.sourceType });
  return { exceptionId: id };
}

// -------------------------------------------------------------- exceptions --

export interface BalanceException {
  id: string; accountCode: string; amount: number; balanceBefore: number; sourceType: string; sourceId: string;
  reason: string; createdBy: string; createdAt: string; status: "pending_review" | "accepted" | "questioned";
  reviewNote: string | null; reviewedBy: string | null; reviewedAt: string | null;
}

export async function listBalanceExceptions(tx: Tx, ctx: Ctx, opts: { open?: boolean } = {}): Promise<BalanceException[]> {
  requirePermission(ctx.access, "journal.view");
  const r = await tx.query<{
    id: string; account_code: string; amount: string; balance_before: string; source_type: string; source_id: string; reason: string;
    maker: string; created_at: Date; status: BalanceException["status"]; review_note: string | null; reviewer: string | null; reviewed_at: Date | null;
  }>(
    `SELECT x.id, x.account_code, x.amount, x.balance_before, x.source_type, x.source_id, x.reason, u.name AS maker, x.created_at,
            x.status, x.review_note, v.name AS reviewer, x.reviewed_at
       FROM balance_exceptions x JOIN users u ON u.id = x.created_by LEFT JOIN users v ON v.id = x.reviewed_by
      WHERE ($1::boolean IS NOT TRUE OR x.status = 'pending_review')
      ORDER BY x.created_at DESC LIMIT 200`,
    [opts.open ?? null],
  );
  return r.rows.map((x) => ({
    id: x.id, accountCode: x.account_code, amount: toMinor(x.amount), balanceBefore: toMinor(x.balance_before),
    sourceType: x.source_type, sourceId: x.source_id, reason: x.reason, createdBy: x.maker, createdAt: x.created_at.toISOString(),
    status: x.status, reviewNote: x.review_note, reviewedBy: x.reviewer, reviewedAt: x.reviewed_at?.toISOString() ?? null,
  }));
}

export const reviewSchema = z.object({
  decision: z.enum(["accepted", "questioned"]),
  note: z.string().trim().max(500).optional(),
});

/** An accountant (or owner) marks an overdraft as accepted or questioned; not the person who made it. */
export async function reviewBalanceException(tx: Tx, ctx: Ctx, id: string, input: z.input<typeof reviewSchema>): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "journal.approve");
  const d = reviewSchema.parse(input);
  if (!z.uuid().safeParse(id).success) throw notFound("exception");
  const r = await tx.query<{ status: string; created_by: string }>(
    "SELECT status, created_by FROM balance_exceptions WHERE id = $1 FOR UPDATE", [id],
  );
  const x = r.rows[0];
  if (!x) throw notFound("exception");
  if (x.status !== "pending_review") throw new AppError(409, "bad_transition", "this exception was already reviewed");
  if (x.created_by === ctx.userId) throw new AppError(409, "review_same_person", "the person who made the payment cannot review it");
  if (d.decision === "questioned" && (!d.note || d.note.length < 3)) throw new AppError(400, "review_note", "write what is wrong");
  await tx.query(
    "UPDATE balance_exceptions SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() WHERE id = $1",
    [id, d.decision, d.note || null, ctx.userId],
  );
  await audit(tx, ctx, "funds.review", "balance_exception", id, { decision: d.decision });
}

// ------------------------------------------------------ real bank balance --

export const statementSchema = z.object({
  statementDate: z.iso.date(),
  balance: z.number().int(),
  note: z.string().trim().max(300).optional(),
});

/** The balance printed on the bank statement on that day. A correction is a newer entry. */
export async function recordBankStatement(tx: Tx, ctx: Ctx, input: z.input<typeof statementSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "journal.create");
  const d = statementSchema.parse(input);
  if (d.statementDate > (await orgToday(tx))) throw invalid("the statement date is in the future");
  const r = await tx.query<{ id: string }>(
    "INSERT INTO bank_statement_balances (org_id, statement_date, balance, note, entered_by) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [ctx.orgId, d.statementDate, d.balance, d.note ?? "", ctx.userId],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "funds.bank_statement", "bank_statement", id, { date: d.statementDate, balance: d.balance });
  return id;
}

export interface FundsOverview {
  cashBook: number;
  bankBook: number;
  /** The latest statement entered, and the book bank balance on that same day. */
  statement: { date: string; balance: number; bookOnDate: number; difference: number; note: string; enteredBy: string; enteredAt: string } | null;
  history: { date: string; balance: number; note: string; enteredBy: string; enteredAt: string }[];
  openExceptions: number;
  policy: OverdrawPolicy;
}

export async function fundsOverview(tx: Tx, ctx: Ctx): Promise<FundsOverview> {
  requirePermission(ctx.access, "journal.view");
  const cashBook = await bookBalance(tx, ACCOUNT.cash);
  const bankBook = await bookBalance(tx, ACCOUNT.bank);
  const { overdrawPolicy } = await getFundsSettings(tx);
  const h = await tx.query<{ statement_date: string; balance: string; note: string; maker: string; entered_at: Date }>(
    `SELECT to_char(s.statement_date, 'YYYY-MM-DD') AS statement_date, s.balance, s.note, u.name AS maker, s.entered_at
       FROM bank_statement_balances s JOIN users u ON u.id = s.entered_by
      ORDER BY s.statement_date DESC, s.entered_at DESC LIMIT 30`,
  );
  const history = h.rows.map((x) => ({ date: x.statement_date, balance: toMinor(x.balance), note: x.note, enteredBy: x.maker, enteredAt: x.entered_at.toISOString() }));
  let statement: FundsOverview["statement"] = null;
  const last = history[0];
  if (last) {
    const bookOnDate = await bookBalance(tx, ACCOUNT.bank, last.date);
    statement = { ...last, bookOnDate, difference: last.balance - bookOnDate };
  }
  const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM balance_exceptions WHERE status = 'pending_review'");
  return { cashBook, bankBook, statement, history, openExceptions: n.rows[0]!.n, policy: overdrawPolicy };
}
