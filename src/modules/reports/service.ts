// Financial reports, all read from posted journal lines (or from open
// invoices and bills for the ageing lists), so they agree with the books.
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { invalid } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export interface StatementLine { code: string; nameAr: string; amount: number }

export interface IncomeStatement {
  from: string;
  to: string;
  revenue: StatementLine[];
  expenses: StatementLine[];
  totalRevenue: number;
  totalExpenses: number;
  netIncome: number;
}

/** Revenue minus expenses for entries dated from..to (inclusive). */
export async function incomeStatement(tx: Tx, ctx: Ctx, from: string, to: string): Promise<IncomeStatement> {
  requirePermission(ctx.access, "reports.view");
  if (!isDate(from) || !isDate(to) || from > to) throw invalid("bad date range");
  const r = await tx.query<{ code: string; name_ar: string; type: string; amount: string }>(
    `SELECT a.code, a.name_ar, a.type,
            sum(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit ELSE l.debit - l.credit END) AS amount
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
       JOIN accounts a ON a.id = l.account_id
      WHERE a.type IN ('revenue', 'expense') AND e.entry_date BETWEEN $1 AND $2
      GROUP BY a.code, a.name_ar, a.type
     HAVING sum(l.debit) <> sum(l.credit)
      ORDER BY a.code`,
    [from, to],
  );
  const rows = r.rows.map((x) => ({ code: x.code, nameAr: x.name_ar, type: x.type, amount: toMinor(x.amount) }));
  const revenue = rows.filter((x) => x.type === "revenue").map(({ type: _t, ...x }) => x);
  const expenses = rows.filter((x) => x.type === "expense").map(({ type: _t, ...x }) => x);
  const totalRevenue = revenue.reduce((s, x) => s + x.amount, 0);
  const totalExpenses = expenses.reduce((s, x) => s + x.amount, 0);
  return { from, to, revenue, expenses, totalRevenue, totalExpenses, netIncome: totalRevenue - totalExpenses };
}

export interface BalanceSheet {
  asOf: string;
  assets: StatementLine[];
  liabilities: StatementLine[];
  equity: StatementLine[];
  /** Revenue minus expenses so far, not yet closed into capital. */
  currentEarnings: number;
  totalAssets: number;
  totalLiabilitiesAndEquity: number;
}

export async function balanceSheet(tx: Tx, ctx: Ctx, asOf: string): Promise<BalanceSheet> {
  requirePermission(ctx.access, "reports.view");
  if (!isDate(asOf)) throw invalid("bad date");
  const r = await tx.query<{ code: string; name_ar: string; type: string; dr: string; cr: string }>(
    `SELECT a.code, a.name_ar, a.type, sum(l.debit) AS dr, sum(l.credit) AS cr
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
       JOIN accounts a ON a.id = l.account_id
      WHERE e.entry_date <= $1
      GROUP BY a.code, a.name_ar, a.type
      ORDER BY a.code`,
    [asOf],
  );
  const line = (x: { code: string; name_ar: string }, amount: number) => ({ code: x.code, nameAr: x.name_ar, amount });
  const assets: StatementLine[] = [];
  const liabilities: StatementLine[] = [];
  const equity: StatementLine[] = [];
  let currentEarnings = 0;
  for (const x of r.rows) {
    const dr = toMinor(x.dr);
    const cr = toMinor(x.cr);
    if (x.type === "asset") { if (dr !== cr) assets.push(line(x, dr - cr)); }
    else if (x.type === "liability") { if (dr !== cr) liabilities.push(line(x, cr - dr)); }
    else if (x.type === "equity") { if (dr !== cr) equity.push(line(x, cr - dr)); }
    else currentEarnings += cr - dr;
  }
  const sum = (xs: StatementLine[]) => xs.reduce((s, x) => s + x.amount, 0);
  return {
    asOf, assets, liabilities, equity, currentEarnings,
    totalAssets: sum(assets),
    totalLiabilitiesAndEquity: sum(liabilities) + sum(equity) + currentEarnings,
  };
}

export interface AgeingRow {
  partyId: string;
  name: string;
  current: number; // 0-30 days
  d31to60: number;
  d61to90: number;
  over90: number;
  total: number;
}

function age(rows: { party_id: string; name: string; days: number; due: string }[]): AgeingRow[] {
  const by = new Map<string, AgeingRow>();
  for (const x of rows) {
    const row = by.get(x.party_id) ?? { partyId: x.party_id, name: x.name, current: 0, d31to60: 0, d61to90: 0, over90: 0, total: 0 };
    const due = toMinor(x.due);
    if (x.days <= 30) row.current += due;
    else if (x.days <= 60) row.d31to60 += due;
    else if (x.days <= 90) row.d61to90 += due;
    else row.over90 += due;
    row.total += due;
    by.set(x.party_id, row);
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}

/** What customers still owe, by how old the invoice is. */
export async function receivables(tx: Tx, ctx: Ctx): Promise<AgeingRow[]> {
  requirePermission(ctx.access, "reports.view");
  const r = await tx.query<{ party_id: string; name: string; days: number; due: string }>(
    `SELECT c.id AS party_id, c.name, (current_date - i.issue_date)::int AS days, i.total - i.paid AS due
       FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.paid < i.total`,
  );
  return age(r.rows);
}

/** What the business still owes suppliers, by how old the bill is. */
export async function payables(tx: Tx, ctx: Ctx): Promise<AgeingRow[]> {
  requirePermission(ctx.access, "reports.view");
  const r = await tx.query<{ party_id: string; name: string; days: number; due: string }>(
    `SELECT s.id AS party_id, s.name, (current_date - b.bill_date)::int AS days, b.total - b.paid AS due
       FROM vendor_bills b JOIN suppliers s ON s.id = b.supplier_id WHERE b.paid < b.total`,
  );
  return age(r.rows);
}
