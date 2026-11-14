// Today's numbers for the organization dashboard (decision G-DES-04).
// Revenue is read from posted journal lines, not from bookings or invoices,
// so the dashboard can never disagree with the books.
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor, requirePermission } from "@/server/kernel/access";
import { toMinor } from "@/server/kernel/money";
import { localDate } from "@/server/kernel/time";

export interface TodaySummary {
  date: string;
  currency: string;
  timezone: string;
  /** piasters, before tax */
  revenue: number;
  /** piasters collected today, all methods */
  collected: number;
  bookings: number;
  /** when these numbers were read */
  asOf: string;
}

/**
 * Today's numbers for the branches the member may see. With `branchId` only
 * that branch, which must be one of them (a member never sees the numbers of
 * a branch outside their permission).
 */
export async function todaySummary(tx: Tx, ctx: Ctx, now = new Date(), opts: { branchId?: string | null } = {}): Promise<TodaySummary> {
  const scope = branchesFor(ctx.access, "dashboard.view");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "dashboard.view");
  if (opts.branchId && scope !== "*" && !scope.includes(opts.branchId)) requirePermission(ctx.access, "dashboard.view", opts.branchId);
  const branches = opts.branchId ? [opts.branchId] : scope === "*" ? null : scope;

  const o = await tx.query<{ timezone: string; currency: string }>(
    "SELECT timezone, currency FROM organizations WHERE id = app_current_org()",
  );
  const { timezone, currency } = o.rows[0]!;
  const date = localDate(now, timezone);

  const r = await tx.query<{ revenue: string; collected: string; bookings: string; as_of: Date }>(
    `SELECT
       (SELECT coalesce(sum(l.credit - l.debit), 0)
          FROM journal_lines l
          JOIN journal_entries e ON e.id = l.entry_id
          JOIN accounts a ON a.id = l.account_id
         WHERE a.type = 'revenue' AND e.status = 'posted' AND e.entry_date = $1::date
           AND ($3::uuid[] IS NULL OR e.branch_id = ANY($3))) AS revenue,
       (SELECT coalesce(sum(amount), 0) FROM payments
         WHERE method IN ('cash', 'card', 'transfer') AND reversal_id IS NULL AND (received_at AT TIME ZONE $2)::date = $1::date
           AND ($3::uuid[] IS NULL OR branch_id = ANY($3))) AS collected,
       (SELECT count(*) FROM bookings
         WHERE (starts_at AT TIME ZONE $2)::date = $1::date
           AND status IN ('confirmed', 'completed')
           AND ($3::uuid[] IS NULL OR branch_id = ANY($3))) AS bookings,
       now() AS as_of`,
    [date, timezone, branches],
  );
  const row = r.rows[0]!;
  return {
    date,
    currency,
    timezone,
    revenue: toMinor(row.revenue),
    collected: toMinor(row.collected),
    bookings: Number(row.bookings),
    asOf: row.as_of.toISOString(),
  };
}
