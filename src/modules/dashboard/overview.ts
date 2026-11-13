// Company dashboard pieces beyond today's numbers (DASHB-02, DASHB-04):
// things that need attention, and a comparison across branches. Each alert
// links to the system that owns it; reading an alert changes nothing.
import { brokenActiveBranches } from "@/modules/products/branches";
import { opsSummary } from "@/modules/operations/service";
import { storeSummary } from "@/modules/store/service";
import { siteSummary } from "@/modules/website/service";
import { documentSummary } from "@/modules/ai/documents";
import { marketSummary } from "@/modules/marketplace/service";
import { getSubscription } from "@/modules/plans/service";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilter, branchesFor, can } from "@/server/kernel/access";
import { toMinor } from "@/server/kernel/money";
import { localDate } from "@/server/kernel/time";

export interface Alert {
  key: string;
  textAr: string;
  count: number;
  amount?: number;
  /** Empty when there is no page for it the member can open. */
  href: string;
  tone: "warning" | "critical" | "info";
}

export async function attentionItems(tx: Tx, ctx: Ctx): Promise<Alert[]> {
  const alerts: Alert[] = [];
  if (can(ctx.access, "branches.manage")) {
    // A branch shown to customers that lost an essential setting (D-ORG-010): only its new customer actions are stopped.
    const broken = await brokenActiveBranches(tx);
    if (broken.length > 0) alerts.push({ key: "branch_not_ready", textAr: "فروع ظاهرة للعملاء ناقصها حاجة أساسية، والطلبات الجديدة فيها واقفة", count: broken.length, href: "/app/settings/products", tone: "critical" });
  }
  const scope = branchesFor(ctx.access, "invoice.issue");
  if (scope === "*" || scope.length > 0) {
    const r = await tx.query<{ n: number; due: string }>(
      `SELECT count(*)::int AS n, coalesce(sum(total - paid), 0) AS due FROM invoices
        WHERE status = 'issued' AND ($1::uuid[] IS NULL OR branch_id = ANY($1))`,
      [scope === "*" ? null : scope],
    );
    const x = r.rows[0]!;
    // Link to a page this member can open: bookings (where booking invoices are
    // collected), else the receivables report, else sales; otherwise no link.
    const where = can(ctx.access, "booking.view") ? "/app/bookings" : can(ctx.access, "reports.view") ? "/app/erp/reports#receivables" : can(ctx.access, "sales.manage") ? "/app/erp/sales" : "";
    if (x.n > 0) alerts.push({ key: "unpaid", textAr: "فواتير لسه ماتحصّلتش", count: x.n, amount: toMinor(x.due), href: where, tone: "warning" });
  }
  if (can(ctx.access, "journal.approve")) {
    const r = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM journal_entries WHERE source_type = 'manual' AND status = 'draft' AND created_by <> $1",
      [ctx.userId],
    );
    if (r.rows[0]!.n > 0) alerts.push({ key: "approve", textAr: "قيود يدوية مستنية موافقتك", count: r.rows[0]!.n, href: "", tone: "info" });
  }
  if (can(ctx.access, "journal.approve")) {
    const r = await tx.query<{ n: number; amount: string }>(
      "SELECT count(*)::int AS n, coalesce(sum(amount), 0) AS amount FROM balance_exceptions WHERE status = 'pending_review' AND created_by <> $1",
      [ctx.userId],
    );
    const x = r.rows[0]!;
    if (x.n > 0) alerts.push({ key: "overdraw", textAr: "مدفوعات عدّت رصيد الخزنة أو البنك ومستنية مراجعتك", count: x.n, amount: toMinor(x.amount), href: "/app/erp/treasury", tone: "critical" });
  }
  if (ctx.access.grants.has("crm.view")) {
    const r = await tx.query<{ urgent: number; overdue: number }>(
      `SELECT (SELECT count(*)::int FROM crm_tickets WHERE status IN ('open', 'in_progress') AND priority IN ('high', 'urgent')) AS urgent,
              (SELECT count(*)::int FROM crm_activities WHERE done_at IS NULL AND due_at < now()) AS overdue`,
    );
    const x = r.rows[0]!;
    if (x.urgent > 0) alerts.push({ key: "tickets", textAr: "تذاكر دعم مهمة مفتوحة", count: x.urgent, href: "/app/crm/tickets", tone: "critical" });
    if (x.overdue > 0) alerts.push({ key: "followups", textAr: "متابعات فات ميعادها", count: x.overdue, href: "/app/crm", tone: "warning" });
  }
  if (ctx.access.grants.has("inventory.view")) {
    const r = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM (
         SELECT i.id FROM items i
           LEFT JOIN (SELECT sl.item_id, sl.qty FROM stock_levels sl JOIN warehouses w ON w.id = sl.warehouse_id
                       WHERE $1::uuid[] IS NULL OR w.branch_id = ANY ($1)) l ON l.item_id = i.id
          WHERE i.is_active AND i.kind = 'stock' AND i.reorder_level > 0
          GROUP BY i.id HAVING COALESCE(sum(l.qty), 0) <= i.reorder_level) x`,
      [branchFilter(ctx.access, "inventory.view")],
    );
    if (r.rows[0]!.n > 0) alerts.push({ key: "reorder", textAr: "أصناف قرّبت تخلص من المخزن", count: r.rows[0]!.n, href: "/app/erp", tone: "warning" });
  }
  if (ctx.access.grants.has("purchase.approve")) {
    const r = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM purchase_orders WHERE status = 'draft' AND ($1::uuid[] IS NULL OR branch_id = ANY ($1))",
      [branchFilter(ctx.access, "purchase.approve")],
    );
    if (r.rows[0]!.n > 0) alerts.push({ key: "po", textAr: "أوامر شراء مستنية اعتمادك", count: r.rows[0]!.n, href: "/app/erp/purchases", tone: "info" });
  }
  if (ctx.access.grants.has("ops.view")) {
    const o = await opsSummary(tx, ctx);
    if (o.seriousIncidents > 0) alerts.push({ key: "incidents", textAr: "حوادث كبيرة لسه مفتوحة", count: o.seriousIncidents, href: "/app/ops/incidents", tone: "critical" });
    if (o.overdueTasks > 0) alerts.push({ key: "ops_overdue", textAr: "مهام تشغيل متأخرة", count: o.overdueTasks, href: "/app/ops", tone: "warning" });
    if (o.failedInspections > 0) alerts.push({ key: "inspections", textAr: "فحوصات ماعدتش آخر 7 أيام", count: o.failedInspections, href: "/app/ops/inspections", tone: "warning" });
    if (o.partsWaiting > 0 && ctx.access.grants.has("inventory.manage")) {
      alerts.push({ key: "parts", textAr: "قطع غيار مستنية تتصرف من المخزن", count: o.partsWaiting, href: "/app/ops/maintenance", tone: "info" });
    }
  }
  if (ctx.access.grants.has("store.view")) {
    const st = await storeSummary(tx, ctx);
    if (st.waiting > 0) alerts.push({ key: "store_new", textAr: "طلبات أونلاين جديدة مستنية تأكيد", count: st.waiting, href: "/app/store", tone: "critical" });
    if (st.toShip > 0) alerts.push({ key: "store_ship", textAr: "طلبات أونلاين مستنية تخرج للتوصيل", count: st.toShip, href: "/app/store", tone: "warning" });
  }
  if (ctx.access.grants.has("crm.view")) {
    const r = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM crm_tickets WHERE channel = 'website' AND created_by IS NULL AND status = 'open'",
    );
    if (r.rows[0]!.n > 0) alerts.push({ key: "portal_tickets", textAr: "طلبات من بوابة العملاء لسه ماحدش رد عليها", count: r.rows[0]!.n, href: "/app/crm/tickets", tone: "warning" });
  }
  if (ctx.access.grants.has("site.manage")) {
    const st = await siteSummary(tx, ctx);
    if (st.hasSite && st.unpublishedChanges > 0) alerts.push({ key: "site_drafts", textAr: "صفحات في الموقع فيها تعديلات مش منشورة", count: st.unpublishedChanges, href: "/app/website", tone: "info" });
  }
  if (ctx.access.grants.has("expense.record")) {
    const d = await documentSummary(tx, ctx);
    const n = d.toReview + d.failed;
    if (n > 0) alerts.push({ key: "documents", textAr: "فواتير مرفوعة مستنية مراجعتك قبل ما تتسجّل", count: n, href: "/app/analytics/documents", tone: "info" });
  }
  if (ctx.access.grants.has("market.manage")) {
    const m = await marketSummary(tx, ctx);
    if (m.openLeads > 0) alerts.push({ key: "market_leads", textAr: "أسئلة من دليل لفتة لسه ماحدش رد عليها", count: m.openLeads, href: "/app/crm", tone: "warning" });
  }
  if (ctx.access.grants.has("integrations.manage")) {
    const r = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM message_outbox WHERE status = 'failed' AND created_at > now() - interval '7 days'");
    if (r.rows[0]!.n > 0) alerts.push({ key: "messages_failed", textAr: "رسايل واتساب للعملاء ماوصلتش آخر 7 أيام", count: r.rows[0]!.n, href: "/app/settings/integrations", tone: "warning" });
    const i = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM integrations WHERE status = 'failed'");
    if (i.rows[0]!.n > 0) alerts.push({ key: "integration_failed", textAr: "ربط مع خدمة خارجية فيه مشكلة", count: i.rows[0]!.n, href: "/app/settings/integrations", tone: "critical" });
  }
  if (ctx.access.grants.has("members.manage")) {
    const s = await getSubscription(tx);
    if (s.expired) alerts.push({ key: "plan_expired", textAr: "اشتراكك في لفتة خلص، كلّمنا عشان تكمّل", count: 0, href: "/app/settings/plan", tone: "critical" });
    else if (s.status === "trialing" && s.daysLeft !== null && s.daysLeft <= 5) {
      alerts.push({ key: "trial_ending", textAr: "أيام فاضلة في الفترة التجريبية", count: s.daysLeft, href: "/app/settings/plan", tone: "warning" });
    }
  }
  return alerts;
}

export interface BranchRow {
  branchId: string;
  name: string;
  revenue: number;
  bookings: number;
}

/** This month's revenue (from the ledger) and bookings per branch, only for branches the member may see. */
export async function branchComparison(tx: Tx, ctx: Ctx): Promise<BranchRow[] | null> {
  const scope = branchesFor(ctx.access, "dashboard.view");
  if (scope !== "*" && scope.length === 0) return null;
  const o = await tx.query<{ timezone: string }>("SELECT timezone FROM organizations WHERE id = app_current_org()");
  const tz = o.rows[0]!.timezone;
  const monthStart = localDate(new Date(), tz).slice(0, 8) + "01";
  const r = await tx.query<{ id: string; name: string; revenue: string; bookings: number }>(
    `SELECT b.id, b.name,
            (SELECT coalesce(sum(l.credit - l.debit), 0) FROM journal_lines l
               JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
              WHERE e.branch_id = b.id AND e.status = 'posted' AND a.type = 'revenue' AND e.entry_date >= $1::date) AS revenue,
            (SELECT count(*)::int FROM bookings k
              WHERE k.branch_id = b.id AND k.status IN ('confirmed', 'completed')
                AND (k.starts_at AT TIME ZONE $2)::date >= $1::date) AS bookings
       FROM branches b
      WHERE b.is_active AND ($3::uuid[] IS NULL OR b.id = ANY($3))
      ORDER BY b.created_at`,
    [monthStart, tz, scope === "*" ? null : scope],
  );
  return r.rows.map((b) => ({ branchId: b.id, name: b.name, revenue: toMinor(b.revenue), bookings: b.bookings }));
}
