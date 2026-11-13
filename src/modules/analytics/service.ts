// Analytics across the systems: money by month from the ledger, bookings and
// no-shows, customers who come back, where leads come from, what sells, and
// where the money goes. Every number is read from records the other systems
// already keep; nothing here changes data except saving an AI note.
//
// Branch scope (D-REPORT-SCOPE-001): a person sees the numbers of the branches
// where they hold reports.view, and nothing else. Company-wide reports.view
// gives the company total. The filter is in every query below, on the branch
// the record itself carries. A record that carries no branch (a journal entry
// without one) is left out for a branch-limited viewer, and a figure whose
// records have no branch at all (new customers, leads) is withheld (null)
// rather than split between branches by guesswork.
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { branchesFor, type Access } from "@/server/kernel/access";
import { AppError, forbidden } from "@/server/kernel/errors";
import { audit } from "@/server/kernel/audit";
import { toMinor } from "@/server/kernel/money";
import { localDate } from "@/server/kernel/time";
import type { AiProvider } from "@/modules/ai/claude";
import { localSummary, LOCAL_SUMMARY } from "./summary";
import { requireOffered } from "@/modules/products/activation";

/** newCustomers is null when the viewer is limited to branches: customers are company records with no branch. */
export interface MonthRow { month: string; revenue: number; expenses: number; net: number; bookings: number; noShows: number; newCustomers: number | null }

/** Whose numbers a report or a saved summary holds: the whole company, or exactly these branches (sorted). */
export type ReportScope = { kind: "company" } | { kind: "branches"; branchIds: string[] };

/** Figures that cannot be tied to a branch from the records, so a branch-limited viewer does not get them. */
export type Withheld = "new_customers" | "lead_sources" | "entries_without_branch";

/**
 * The scope of reports.view for this member, after individual exceptions
 * (a deny always wins, see kernel/access.ts). A deny on one branch turns a
 * company-wide allow into "the other branches", which is a limited scope.
 */
export function reportScope(access: Access): ReportScope {
  const b = branchesFor(access, "reports.view");
  if (b === "*") return { kind: "company" };
  if (b.length === 0) throw forbidden("reports.view");
  return { kind: "branches", branchIds: [...b].sort() };
}

/** Names of the branches of a limited scope, for the line on the screen that says what the numbers cover. */
export async function scopeBranchNames(tx: Tx, scope: ReportScope): Promise<string[]> {
  if (scope.kind === "company") return [];
  const r = await tx.query<{ name: string }>("SELECT name FROM branches WHERE id = ANY ($1::uuid[]) ORDER BY name", [scope.branchIds]);
  return r.rows.map((x) => x.name);
}

const scopeParam = (s: ReportScope): string[] | null => (s.kind === "company" ? null : s.branchIds);
const sameScope = (a: ReportScope, b: ReportScope) => JSON.stringify(scopeParam(a)) === JSON.stringify(scopeParam(b));

export interface Analytics {
  /** What these numbers cover. Set on the server from the viewer's permission, never from the request. */
  scope: ReportScope;
  /** Empty for a company-wide viewer. */
  withheld: Withheld[];
  asOf: string;
  months: MonthRow[];
  /** This month so far against the whole of last month. */
  thisMonth: MonthRow;
  lastMonth: MonthRow;
  revenueByKind: { services: number; sales: number };
  topServices: { name: string; bookings: number }[];
  topItems: { name: string; qty: number; amount: number }[];
  /** null when the viewer is limited to branches: leads carry no branch. */
  leadSources: { source: string; leads: number; converted: number }[] | null;
  expenseBreakdown: { name: string; amount: number }[];
  customers: { active90d: number; returning90d: number };
  channels: { pos: number; online: number; invoices: number };
}

const empty = (month: string): MonthRow => ({ month, revenue: 0, expenses: 0, net: 0, bookings: 0, noShows: 0, newCustomers: 0 });

/** The last `months` calendar months (this one included), in the organization's time zone. */
export async function analyticsReport(tx: Tx, ctx: Ctx, months = 6): Promise<Analytics> {
  const scope = reportScope(ctx.access);
  const limited = scope.kind === "branches";
  // null = no branch filter (company-wide). Otherwise only rows whose own branch is in the list;
  // a NULL branch never matches, so unassigned rows stay out.
  const br = scopeParam(scope);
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
        AND ($2::uuid[] IS NULL OR e.branch_id = ANY ($2::uuid[]))
      GROUP BY 1`,
    [from, br],
  );
  const bookings = await tx.query<{ month: string; n: number; no_show: number }>(
    `SELECT to_char((starts_at AT TIME ZONE $2)::date, 'YYYY-MM') AS month,
            count(*) FILTER (WHERE status IN ('confirmed', 'completed', 'no_show'))::int AS n,
            count(*) FILTER (WHERE status = 'no_show')::int AS no_show
       FROM bookings WHERE (starts_at AT TIME ZONE $2)::date BETWEEN $1::date AND $3::date
        AND ($4::uuid[] IS NULL OR branch_id = ANY ($4::uuid[])) GROUP BY 1`,
    [from, tz, today, br],
  );
  // Customers belong to the company, not to a branch: no number for a branch-limited viewer.
  const customers = limited ? null : await tx.query<{ month: string; n: number }>(
    "SELECT to_char((created_at AT TIME ZONE $2)::date, 'YYYY-MM') AS month, count(*)::int AS n FROM customers WHERE (created_at AT TIME ZONE $2)::date >= $1::date GROUP BY 1",
    [from, tz],
  );
  const rows = keys.map((k) => {
    const r = empty(k);
    const mo = money.rows.find((x) => x.month === k);
    if (mo) { r.revenue = toMinor(mo.revenue); r.expenses = toMinor(mo.expenses); r.net = r.revenue - r.expenses; }
    const b = bookings.rows.find((x) => x.month === k);
    if (b) { r.bookings = b.n; r.noShows = b.no_show; }
    r.newCustomers = customers ? customers.rows.find((x) => x.month === k)?.n ?? 0 : null;
    return r;
  });

  const kinds = await tx.query<{ code: string; amount: string }>(
    `SELECT a.code, coalesce(sum(l.credit - l.debit), 0) AS amount
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE e.status = 'posted' AND a.type = 'revenue' AND e.entry_date >= $1::date
        AND ($2::uuid[] IS NULL OR e.branch_id = ANY ($2::uuid[])) GROUP BY a.code`,
    [since90, br],
  );
  const kindSum = (pred: (c: string) => boolean) => kinds.rows.filter((x) => pred(x.code)).reduce((s, x) => s + toMinor(x.amount), 0);

  const topServices = await tx.query<{ name: string; n: number }>(
    `SELECT s.name, count(*)::int AS n FROM bookings b JOIN services s ON s.id = b.service_id
      WHERE b.status IN ('confirmed', 'completed') AND (b.starts_at AT TIME ZONE $2)::date BETWEEN $1::date AND $3::date
        AND ($4::uuid[] IS NULL OR b.branch_id = ANY ($4::uuid[]))
      GROUP BY s.name ORDER BY n DESC, s.name LIMIT 5`,
    [since90, tz, today, br],
  );
  const topItems = await tx.query<{ name: string; qty: string; amount: string }>(
    `SELECT i.name, sum(x.qty) AS qty, sum(x.amount) AS amount FROM (
        SELECT l.item_id, l.qty, round(l.unit_price * l.qty) - l.discount AS amount
          FROM pos_sale_lines l JOIN pos_sales s ON s.id = l.sale_id
          JOIN pos_sessions ps ON ps.id = s.session_id JOIN pos_registers pr ON pr.id = ps.register_id
         WHERE (s.created_at AT TIME ZONE $2)::date >= $1::date AND ($3::uuid[] IS NULL OR pr.branch_id = ANY ($3::uuid[]))
        UNION ALL
        SELECT l.item_id, l.qty, round(l.unit_price * l.qty)
          FROM sales_order_lines l JOIN sales_orders o ON o.id = l.so_id
         WHERE o.status IN ('delivered', 'invoiced') AND (o.created_at AT TIME ZONE $2)::date >= $1::date
           AND ($3::uuid[] IS NULL OR o.branch_id = ANY ($3::uuid[]))
      ) x JOIN items i ON i.id = x.item_id
      WHERE i.kind <> 'service'
      GROUP BY i.name ORDER BY amount DESC, i.name LIMIT 5`,
    [since90, tz, br],
  );
  // Leads carry no branch either: withheld for a branch-limited viewer.
  const leads = limited ? null : await tx.query<{ source: string; n: number; won: number }>(
    `SELECT source, count(*)::int AS n, count(*) FILTER (WHERE status = 'converted')::int AS won
       FROM crm_leads WHERE (created_at AT TIME ZONE $2)::date >= $1::date GROUP BY source ORDER BY n DESC`,
    [since90, tz],
  );
  const spend = await tx.query<{ name: string; amount: string }>(
    `SELECT a.name_ar AS name, sum(l.debit - l.credit) AS amount
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE e.status = 'posted' AND a.type = 'expense' AND e.entry_date >= $1::date
        AND ($2::uuid[] IS NULL OR e.branch_id = ANY ($2::uuid[]))
      GROUP BY a.name_ar HAVING sum(l.debit - l.credit) > 0 ORDER BY amount DESC LIMIT 6`,
    [since90, br],
  );
  const active = await tx.query<{ active: number; returning: number }>(
    `WITH visits AS (
        SELECT customer_id, count(*) AS n FROM (
          SELECT customer_id FROM bookings WHERE status IN ('confirmed', 'completed') AND (starts_at AT TIME ZONE $2)::date BETWEEN $1::date AND $3::date
             AND ($4::uuid[] IS NULL OR branch_id = ANY ($4::uuid[]))
          UNION ALL SELECT customer_id FROM invoices WHERE booking_id IS NULL AND issue_date >= $1::date
             AND ($4::uuid[] IS NULL OR branch_id = ANY ($4::uuid[]))
          UNION ALL SELECT s.customer_id FROM pos_sales s
             JOIN pos_sessions ps ON ps.id = s.session_id JOIN pos_registers pr ON pr.id = ps.register_id
            WHERE s.customer_id IS NOT NULL AND (s.created_at AT TIME ZONE $2)::date >= $1::date
              AND ($4::uuid[] IS NULL OR pr.branch_id = ANY ($4::uuid[]))
        ) v GROUP BY customer_id)
     SELECT count(*)::int AS active, count(*) FILTER (WHERE n > 1)::int AS returning FROM visits`,
    [since90, tz, today, br],
  );
  const channels = await tx.query<{ pos: string; online: string; invoices: string }>(
    // A delivered online order always has its sales order (a table constraint), and the sales order
    // records the branch it shipped from; that recorded branch is the order's branch here.
    `SELECT (SELECT coalesce(sum(s.total), 0) FROM pos_sales s
               JOIN pos_sessions ps ON ps.id = s.session_id JOIN pos_registers pr ON pr.id = ps.register_id
              WHERE (s.created_at AT TIME ZONE $2)::date >= $1::date AND ($3::uuid[] IS NULL OR pr.branch_id = ANY ($3::uuid[]))) AS pos,
            (SELECT coalesce(sum(so.total), 0) FROM store_orders so JOIN sales_orders o ON o.id = so.sales_order_id
              WHERE so.status = 'delivered' AND (so.created_at AT TIME ZONE $2)::date >= $1::date
                AND ($3::uuid[] IS NULL OR o.branch_id = ANY ($3::uuid[]))) AS online,
            (SELECT coalesce(sum(total), 0) FROM invoices WHERE issue_date >= $1::date
                AND ($3::uuid[] IS NULL OR branch_id = ANY ($3::uuid[]))) AS invoices`,
    [since90, tz, br],
  );
  const c = channels.rows[0]!;

  return {
    scope,
    withheld: limited ? ["new_customers", "lead_sources", "entries_without_branch"] : [],
    asOf: today,
    months: rows,
    thisMonth: rows[rows.length - 1]!,
    lastMonth: rows[rows.length - 2] ?? empty(""),
    revenueByKind: { services: kindSum((x) => x === "4101"), sales: kindSum((x) => x !== "4101") },
    topServices: topServices.rows.map((x) => ({ name: x.name, bookings: x.n })),
    topItems: topItems.rows.map((x) => ({ name: x.name, qty: Number(x.qty), amount: toMinor(x.amount) })),
    leadSources: leads ? leads.rows.map((x) => ({ source: x.source, leads: x.n, converted: x.won })) : null,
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
    covers: a.scope.kind === "company" ? "the whole company" : `only ${a.scope.branchIds.length} branch(es) of the company, not the company total`,
    as_of: a.asOf,
    months: a.months.map((m) => ({
      month: m.month, revenue: pounds(m.revenue), expenses: pounds(m.expenses), net: pounds(m.net),
      bookings: m.bookings, no_shows: m.noShows,
      ...(m.newCustomers === null ? {} : { new_customers: m.newCustomers }),
    })),
    note_on_this_month: "the last month in the list is not finished yet",
    last_90_days: {
      revenue_services: pounds(a.revenueByKind.services),
      revenue_product_sales: pounds(a.revenueByKind.sales),
      top_services_by_bookings: a.topServices,
      top_products_by_sales: a.topItems.map((x) => ({ name: x.name, qty: x.qty, amount: pounds(x.amount) })),
      ...(a.leadSources === null ? {} : { leads_by_source: a.leadSources }),
      biggest_expenses: a.expenseBreakdown.map((x) => ({ name: x.name, amount: pounds(x.amount) })),
      customers_active: a.customers.active90d,
      customers_returning: a.customers.returning90d,
      sales_cashier: pounds(a.channels.pos),
      sales_online_store_delivered: pounds(a.channels.online),
    },
  };
}

export interface Note { id: string; body: string; periodFrom: string; periodTo: string; createdAt: string; by: string; scope: ReportScope }

/**
 * Writes a short summary of the report and keeps it. By default the summary is
 * written locally by fixed rules (no cost). Only a paid provider that the
 * founder approved writes it with AI, between two short transactions.
 *
 * The summary is made from the writer's own scoped report and is stored with
 * that scope (D-REPORT-SCOPE-001), so it is later shown only to people whose
 * scope is the same.
 */
export async function writeNote(userId: string, orgId: string, ai: AiProvider | null = null): Promise<Note> {
  requireOffered("analytics"); // the analytics workspace is deferred on the platform (products/activation.ts)
  const { report, orgName } = await withOrg(userId, orgId, async (tx, ctx) => ({
    report: await analyticsReport(tx, ctx),
    orgName: (await tx.query<{ name: string }>("SELECT name FROM organizations WHERE id = app_current_org()")).rows[0]!.name,
  }));
  const paid = ai?.summarize ? ai : null;
  const body = paid ? await paid.summarize!(factsFor(report, orgName)) : localSummary(report);
  const writer = paid ? paid.model : LOCAL_SUMMARY;
  return withOrg(userId, orgId, async (tx, ctx) => {
    // Access is read again here. If it changed while the summary was being written, nothing is saved.
    if (!sameScope(reportScope(ctx.access), report.scope)) {
      throw new AppError(409, "scope_changed", "صلاحياتك على الفروع اتغيّرت وإحنا بنكتب الملخص. اطلبه تاني.");
    }
    const periodFrom = `${report.months[0]!.month}-01`;
    const r = await tx.query<{ id: string; created_at: Date }>(
      `INSERT INTO analytics_notes (org_id, period_from, period_to, body, model, created_by, branch_scope)
       VALUES ($1, $2, $3, $4, $5, $6, $7::uuid[]) RETURNING id, created_at`,
      [ctx.orgId, periodFrom, report.asOf, body, writer, ctx.userId, scopeParam(report.scope)],
    );
    await audit(tx, ctx, "analytics.note", "analytics_note", r.rows[0]!.id, { scope: report.scope.kind, branches: scopeParam(report.scope) });
    return { id: r.rows[0]!.id, body, periodFrom, periodTo: report.asOf, createdAt: r.rows[0]!.created_at.toISOString(), by: "", scope: report.scope };
  });
}

/**
 * The latest saved summary whose scope is exactly the viewer's scope: a
 * company-wide viewer gets the latest company summary, a branch-limited viewer
 * the latest one written for the same set of branches. A summary of a wider or
 * a different scope is never returned, and a narrower one is not shown either
 * because it would not describe the numbers this viewer sees beside it.
 */
export async function latestNote(tx: Tx, ctx: Ctx): Promise<Note | null> {
  const scope = reportScope(ctx.access);
  const r = await tx.query<{ id: string; body: string; f: string; t: string; created_at: Date; by: string }>(
    `SELECT n.id, n.body, to_char(n.period_from, 'YYYY-MM-DD') AS f, to_char(n.period_to, 'YYYY-MM-DD') AS t, n.created_at, u.name AS by
       FROM analytics_notes n JOIN users u ON u.id = n.created_by
      WHERE n.branch_scope IS NOT DISTINCT FROM $1::uuid[]
      ORDER BY n.created_at DESC LIMIT 1`,
    [scopeParam(scope)],
  );
  const x = r.rows[0];
  return x ? { id: x.id, body: x.body, periodFrom: x.f, periodTo: x.t, createdAt: x.created_at.toISOString(), by: x.by, scope } : null;
}
