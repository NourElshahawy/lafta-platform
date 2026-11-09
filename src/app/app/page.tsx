import Link from "next/link";
import { after } from "next/server";
import { runOrgJobs } from "@/modules/notifications/outbox";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { todaySummary } from "@/modules/dashboard/service";
import { attentionItems, branchComparison } from "@/modules/dashboard/overview";
import { crmSummary } from "@/modules/crm/service";
import { inventoryValue, reorderAlerts } from "@/modules/inventory/service";
import { opsSummary } from "@/modules/operations/service";
import { storeSummary } from "@/modules/store/service";
import { siteSummary } from "@/modules/website/service";
import { marketSummary } from "@/modules/marketplace/service";
import { analyticsReport } from "@/modules/analytics/service";
import { SYSTEMS } from "@/modules/products/registry";
import { clock, count, money, requireSession } from "./lib";
import { logError } from "@/server/kernel/errors";

export default async function DashboardPage() {
  const { user, org } = await requireSession();
  const data = await withOrg(user.id, org.id, async (tx, ctx) => {
    const setup = await tx.query<{ services: number; providers: number }>(
      "SELECT (SELECT count(*)::int FROM services) AS services, (SELECT count(*)::int FROM providers) AS providers",
    );
    return {
      summary: can(ctx.access, "dashboard.view") ? await todaySummary(tx, ctx) : null,
      ready: setup.rows[0]!.services > 0 && setup.rows[0]!.providers > 0,
      alerts: await attentionItems(tx, ctx),
      branches: await branchComparison(tx, ctx),
      crm: ctx.access.grants.has("crm.view") ? await crmSummary(tx, ctx) : null,
      stock: ctx.access.grants.has("inventory.view")
        ? { value: await inventoryValue(tx, ctx), low: (await reorderAlerts(tx, ctx)).length }
        : null,
      ops: ctx.access.grants.has("ops.view") ? await opsSummary(tx, ctx) : null,
      store: ctx.access.grants.has("store.view") ? await storeSummary(tx, ctx) : null,
      site: ctx.access.grants.has("site.view") ? await siteSummary(tx, ctx) : null,
      market: ctx.access.grants.has("market.manage") ? await marketSummary(tx, ctx) : null,
      month: ctx.access.grants.has("reports.view") ? (await analyticsReport(tx, ctx, 2)).thisMonth : null,
      allowed: new Set(SYSTEMS.filter((s) => !s.permission || ctx.access.grants.has(s.permission)).map((s) => s.key)),
    };
  });
  // Background work (reminders to customers) also runs when someone opens the
  // dashboard, after the page is sent, in case the scheduled job is not set up.
  after(() => runOrgJobs(org.id, fetch, { onlyIfDue: true }).catch((e) => logError("background jobs failed", e)));
  const { summary, ready, alerts, branches, crm, stock, ops, store, site, market, month, allowed } = data;

  const kpi: Record<string, string | null> = {
    booking: summary ? `${count(summary.bookings)} حجز النهاردة · ${money(summary.revenue)} إيراد` : null,
    crm: crm ? `${count(crm.openLeads)} عميل محتمل · فرص مفتوحة ${money(crm.pipelineValue)}` : null,
    erp: stock ? `مخزون بـ ${money(stock.value)}${stock.low ? ` · ${count(stock.low)} صنف قرّب يخلص` : ""}` : null,
    store: store ? (store.hasStore ? `${count(store.monthOrders)} طلب الشهر ده · ${money(store.monthSales)} اتسلّم${store.published ? "" : " · مش منشور"}` : "لسه ماعملتش المتجر") : null,
    website: site ? (site.hasSite ? `${site.published ? "منشور" : "مش منشور"} · ${count(site.pages)} صفحة · ${count(site.leads30d)} رسالة آخر 30 يوم` : "لسه ماعملتش الموقع") : null,
    marketplace: market ? (market.listed ? `ظاهر في الدليل · ${count(market.leads30d)} سؤال آخر 30 يوم` : "مش ظاهر في الدليل لسه") : null,
    ai: month ? `الشهر ده: إيراد ${money(month.revenue)} · مصروفات ${money(month.expenses)}` : null,
    operations: ops ? `${count(ops.openTasks)} مهمة مفتوحة${ops.overdueTasks ? ` · ${count(ops.overdueTasks)} متأخرة` : ""}` : null,
  };

  return (
    <>
      {summary && !ready && (
        <div className="card next-step">
          <p><strong>ابدأ من هنا.</strong> ضيف خدمة بسعرها ومقدّم خدمة (دكتور أو كوافير)، وبعدها تقدر تحجز.</p>
          <Link className="button" href="/app/setup">ضيف الخدمات</Link>
        </div>
      )}

      <h2>النهاردة</h2>
      {summary ? (
        <>
          <div className="stats">
            <div className="card stat main">
              <div className="label">الإيراد (قبل الضريبة)</div>
              <div className="value">{money(summary.revenue)}</div>
            </div>
            <div className="card stat">
              <div className="label">المحصّل</div>
              <div className="value">{money(summary.collected)}</div>
            </div>
            <div className="card stat">
              <div className="label">الحجوزات</div>
              <div className="value">{count(summary.bookings)}</div>
            </div>
          </div>
          <p className="muted small">
            آخر تحديث: {clock(summary.asOf, summary.timezone)}. الإيراد من القيود المحاسبية لما الفاتورة تطلع، والمحصّل لما الفلوس تتسجّل.
          </p>
        </>
      ) : (
        <p className="muted">مالكش صلاحية تشوف أرقام الشركة.</p>
      )}

      <h2>محتاج انتباهك</h2>
      {alerts.length === 0 ? (
        <p className="muted">مفيش حاجة مستنياك دلوقتي.</p>
      ) : (
        <ul className="alerts">
          {alerts.map((a) => (
            <li key={a.key} className={`card alert ${a.tone}`}>
              <Link href={a.href}>
                {a.count > 0 ? <><strong>{count(a.count)}</strong> </> : null}{a.textAr}
                {a.amount !== undefined ? <> · <bdi>{money(a.amount)}</bdi></> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <h2>الأنظمة</h2>
      <div className="systems">
        {SYSTEMS.map((s) => {
          const open = s.status === "live" && allowed.has(s.key);
          const body = (
            <>
              <div className="system-head">
                <strong>{s.nameAr}</strong>
                <span className={`badge ${s.status === "live" ? "completed" : ""}`}>{s.status === "live" ? "شغال" : "قيد البناء"}</span>
              </div>
              <p className="muted small">{s.summaryAr}</p>
              {open && kpi[s.key] ? <p className="small">{kpi[s.key]}</p> : null}
            </>
          );
          return open ? (
            <Link key={s.key} href={s.href} className="card system">{body}</Link>
          ) : (
            <div key={s.key} className="card system off" aria-disabled="true">{body}</div>
          );
        })}
      </div>

      {branches && branches.length > 0 && (
        <>
          <h2>الفروع هذا الشهر</h2>
          <table className="table">
            <thead>
              <tr><th>الفرع</th><th>الإيراد</th><th>الحجوزات</th></tr>
            </thead>
            <tbody>
              {branches.map((b) => (
                <tr key={b.branchId}><td>{b.name}</td><td>{money(b.revenue)}</td><td>{count(b.bookings)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
