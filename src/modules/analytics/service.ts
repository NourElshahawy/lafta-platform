// Analytics across the systems: money by month from the ledger, bookings and
// no-shows, customers who come back, where leads come from, what sells, and
// where the money goes. Every number is read from records the other systems
// already keep; nothing here changes data except saving an AI note.
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { requireInAnyBranch } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { toMinor } from "@/server/kernel/money";
import { localDate } from "@/server/kernel/time";
import type { AiProvider } from "@/modules/ai/claude";
import { localSummary, LOCAL_SUMMARY } from "./summary";

export interface MonthRow { month: string; revenue: number; expenses: number; net: number; bookings: number; noShows: number; newCustomers: number }

export interface Analytics {
  asOf: string;
  months: MonthRow[];
  /** This month so far against the whole of last month. */
  thisMonth: MonthRow;
  lastMonth: MonthRow;
  revenueByKind: { services: number; sales: number };
  topServices: { name: string; bookings: number }[];
  topItems: { name: string; qty: number; amount: number }[];
  leadSources: { source: string; leads: number; converted: number }[];
  expenseBreakdown: { name: string; amount: number }[];
  customers: { active90d: number; returning90d: number };
  channels: { pos: number; online: number; invoices: number };
}

const empty = (month: string): MonthRow => ({ month, revenue: 0, expenses: 0, net: 0, bookings: 0, noShows: 0, newCustomers: 0 });

/** The last `months` calendar months (this one included), in the organization's time zone. */
export async function analyticsReport(tx: Tx, ctx: Ctx, months = 6): Promise<Analytics> {
  requireInAnyBranch(ctx.access, "reports.view");
  const tz = (await tx.query<{ timezone: string }>("SELECT timezone FROM organizations WHERE id = app_current_org()")).rows[0]!.timezone;
  const today = localDate(new Date(), tz);
  const [y, m] = today.split("-").map(Number) as [number, number];
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const from = `${keys[0]}-01`;
  const since90 = new Date(Date.parse(today) - 89 * 86400000).toISOString().slice(0, 10);

  const money = await tx.query<{ month: string; revenue: string; expenses: string }>(
    `SELECT to_char(e.entry_date, 'YYYY-MM') AS month,
            coalesce(sum(l.credit - l.debit) FILTER (WHERE a.type = 'revenue'), 0) AS revenue,
            coalesce(sum(l.debit - l.credit) FILTER (WHERE a.type = 'expense'), 0) AS expenses
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE e.status = 'posted' AND e.entry_date >= $1::date AND a.type IN ('revenue', 'expense')
      GROUP BY 1`,
    [from],
  );
  const bookings = await tx.query<{ month: string; n: number; no_show: number }>(
    `SELECT to_char((starts_at AT TIME ZONE $2)::date, 'YYYY-MM') AS month,
            count(*) FILTER (WHERE status IN ('confirmed', 'completed', 'no_show'))::int AS n,
            count(*) FILTER (WHERE status = 'no_show')::int AS no_show
       FROM bookings WHERE (starts_at AT TIME ZONE $2)::date BETWEEN $1::date AND $3::date GROUP BY 1`,
    [from, tz, today],
  );
  const customers = await tx.query<{ month: string; n: number }>(
    "SELECT to_char((created_at AT TIME ZONE $2)::date, 'YYYY-MM') AS month, count(*)::int AS n FROM customers WHERE (created_at AT TIME ZONE $2)::date >= $1::date GROUP BY 1",
    [from, tz],
  );
  const rows = keys.map((k) => {
    const r = empty(k);
    const mo = money.rows.find((x) => x.month === k);
    if (mo) { r.revenue = toMinor(mo.revenue); r.expenses = toMinor(mo.expenses); r.net = r.revenue - r.expenses; }
    const b = bookings.rows.find((x) => x.month === k);
    if (b) { r.bookings = b.n; r.noShows = b.no_show; }
    r.newCustomers = customers.rows.find((x) => x.month === k)?.n ?? 0;
    return r;
  });

  const kinds = await tx.query<{ code: string; amount: string }>(
    `SELECT a.code, coalesce(sum(l.credit - l.debit), 0) AS amount
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE e.status = 'posted' AND a.type = 'revenue' AND e.entry_date >= $1::date GROUP BY a.code`,
    [since90],
  );
  const kindSum = (pred: (c: string) => boolean) => kinds.rows.filter((x) => pred(x.code)).reduce((s, x) => s + toMinor(x.amount), 0);

  const topServices = await tx.query<{ name: string; n: number }>(
    `SELECT s.name, count(*)::int AS n FROM bookings b JOIN services s ON s.id = b.service_id
      WHERE b.status IN ('confirmed', 'completed') AND (b.starts_at AT TIME ZONE $2)::date BETWEEN $1::date AND $3::date
      GROUP BY s.name ORDER BY n DESC, s.name LIMIT 5`,
    [since90, tz, today],
  );
  const topItems = await tx.query<{ name: string; qty: string; amount: string }>(
    `SELECT i.name, sum(x.qty) AS qty, sum(x.amount) AS amount FROM (
        SELECT l.item_id, l.qty, round(l.unit_price * l.qty) - l.discount AS amount
          FROM pos_sale_lines l JOIN pos_sales s ON s.id = l.sale_id WHERE (s.created_at AT TIME ZONE $2)::date >= $1::date
        UNION ALL
        SELECT l.item_id, l.qty, round(l.unit_price * l.qty)
          FROM sales_order_lines l JOIN sales_orders o ON o.id = l.so_id
         WHERE o.status IN ('delivered', 'invoiced') AND (o.created_at AT TIME ZONE $2)::date >= $1::date
      ) x JOIN items i ON i.id = x.item_id
      WHERE i.kind <> 'service'
      GROUP BY i.name ORDER BY amount DESC, i.name LIMIT 5`,
    [since90, tz],
  );
  const leads = await tx.query<{ source: string; n: number; won: number }>(
    `SELECT source, count(*)::int AS n, count(*) FILTER (WHERE status = 'converted')::int AS won
       FROM crm_leads WHERE (created_at AT TIME ZONE $2)::date >= $1::date GROUP BY source ORDER BY n DESC`,
    [since90, tz],
  );
  const spend = await tx.query<{ name: string; amount: string }>(
    `SELECT a.name_ar AS name, sum(l.debit - l.credit) AS amount
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE e.status = 'posted' AND a.type = 'expense' AND e.entry_date >= $1::date
      GROUP BY a.name_ar HAVING sum(l.debit - l.credit) > 0 ORDER BY amount DESC LIMIT 6`,
    [since90],
  );
  const active = await tx.query<{ active: number; returning: number }>(
    `WITH visits AS (
        SELECT customer_id, count(*) AS n FROM (
          SELECT customer_id FROM bookings WHERE status IN ('confirmed', 'completed') AND (starts_at AT TIME ZONE $2)::date BETWEEN $1::date AND $3::date
          UNION ALL SELECT customer_id FROM invoices WHERE booking_id IS NULL AND issue_date >= $1::date
          UNION ALL SELECT customer_id FROM pos_sales WHERE customer_id IS NOT NULL AND (created_at AT TIME ZONE $2)::date >= $1::date
        ) v GROUP BY customer_id)
     SELECT count(*)::int AS active, count(*) FILTER (WHERE n > 1)::int AS returning FROM visits`,
    [since90, tz, today],
  );
  const channels = await tx.query<{ pos: string; online: string; invoices: string }>(
    `SELECT (SELECT coalesce(sum(total), 0) FROM pos_sales WHERE (created_at AT TIME ZONE $2)::date >= $1::date) AS pos,
            (SELECT coalesce(sum(total), 0) FROM store_orders WHERE status = 'delivered' AND (created_at AT TIME ZONE $2)::date >= $1::date) AS online,
            (SELECT coalesce(sum(total), 0) FROM invoices WHERE issue_date >= $1::date) AS invoices`,
    [since90, tz],
  );
  const c = channels.rows[0]!;

  return {
    asOf: today,
    months: rows,
    thisMonth: rows[rows.length - 1]!,
    lastMonth: rows[rows.length - 2] ?? empty(""),
    revenueByKind: { services: kindSum((x) => x === "4101"), sales: kindSum((x) => x !== "4101") },
    topServices: topServices.rows.map((x) => ({ name: x.name, bookings: x.n })),
    topItems: topItems.rows.map((x) => ({ name: x.name, qty: Number(x.qty), amount: toMinor(x.amount) })),
    leadSources: leads.rows.map((x) => ({ source: x.source, leads: x.n, converted: x.won })),
    expenseBreakdown: spend.rows.map((x) => ({ name: x.name, amount: toMinor(x.amount) })),
    customers: { active90d: active.rows[0]!.active, returning90d: active.rows[0]!.returning },
    // Online orders become invoices when delivered, so "invoices" already includes them.
    channels: { pos: toMinor(c.pos), online: toMinor(c.online), invoices: toMinor(c.invoices) },
  };
}

const pounds = (p: number) => Math.round(p) / 100;

/** The numbers the AI sees: pounds, no names of people, nothing else. */
export function factsFor(a: Analytics, orgName: string): unknown {
  return {
    company: orgName,
    as_of: a.asOf,
    months: a.months.map((m) => ({
      month: m.month, revenue: pounds(m.revenue), expenses: pounds(m.expenses), net: pounds(m.net),
      bookings: m.bookings, no_shows: m.noShows, new_customers: m.newCustomers,
    })),
    note_on_this_month: "the last month in the list is not finished yet",
    last_90_days: {
      revenue_services: pounds(a.revenueByKind.services),
      revenue_product_sales: pounds(a.revenueByKind.sales),
      top_services_by_bookings: a.topServices,
      top_products_by_sales: a.topItems.map((x) => ({ name: x.name, qty: x.qty, amount: pounds(x.amount) })),
      leads_by_source: a.leadSources,
      biggest_expenses: a.expenseBreakdown.map((x) => ({ name: x.name, amount: pounds(x.amount) })),
      customers_active: a.customers.active90d,
      customers_returning: a.customers.returning90d,
      sales_cashier: pounds(a.channels.pos),
      sales_online_store_delivered: pounds(a.channels.online),
    },
  };
}

export interface Note { id: string; body: string; periodFrom: string; periodTo: string; createdAt: string; by: string }

/**
 * Writes a short summary of the report and keeps it. By default the summary is
 * written locally by fixed rules (no cost). Only a paid provider that the
 * founder approved writes it with AI, between two short transactions.
 */
export async function writeNote(userId: string, orgId: string, ai: AiProvider | null = null): Promise<Note> {
  const { report, orgName } = await withOrg(userId, orgId, async (tx, ctx) => ({
    report: await analyticsReport(tx, ctx),
    orgName: (await tx.query<{ name: string }>("SELECT name FROM organizations WHERE id = app_current_org()")).rows[0]!.name,
  }));
  const paid = ai?.summarize ? ai : null;
  const body = paid ? await paid.summarize!(factsFor(report, orgName)) : localSummary(report);
  const writer = paid ? paid.model : LOCAL_SUMMARY;
  return withOrg(userId, orgId, async (tx, ctx) => {
    requireInAnyBranch(ctx.access, "reports.view");
    const periodFrom = `${report.months[0]!.month}-01`;
    const r = await tx.query<{ id: string; created_at: Date }>(
      `INSERT INTO analytics_notes (org_id, period_from, period_to, body, model, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
      [ctx.orgId, periodFrom, report.asOf, body, writer, ctx.userId],
    );
    await audit(tx, ctx, "analytics.note", "analytics_note", r.rows[0]!.id, {});
    return { id: r.rows[0]!.id, body, periodFrom, periodTo: report.asOf, createdAt: r.rows[0]!.created_at.toISOString(), by: "" };
  });
}

export async function latestNote(tx: Tx, ctx: Ctx): Promise<Note | null> {
  requireInAnyBranch(ctx.access, "reports.view");
  const r = await tx.query<{ id: string; body: string; f: string; t: string; created_at: Date; by: string }>(
    `SELECT n.id, n.body, to_char(n.period_from, 'YYYY-MM-DD') AS f, to_char(n.period_to, 'YYYY-MM-DD') AS t, n.created_at, u.name AS by
       FROM analytics_notes n JOIN users u ON u.id = n.created_by ORDER BY n.created_at DESC LIMIT 1`,
  );
  const x = r.rows[0];
  return x ? { id: x.id, body: x.body, periodFrom: x.f, periodTo: x.t, createdAt: x.created_at.toISOString(), by: x.by } : null;
}
