// The company dashboard (D-UX-001): one view of the company and its products,
// shaped by what the member may see. Owners and managers get the numbers for
// the branches they may see (or the one branch they chose); someone without
// company numbers (a cashier) gets their work for today instead.
import Link from "next/link";
import { after } from "next/server";
import { runOrgJobs } from "@/modules/notifications/outbox";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { logError } from "@/server/kernel/errors";
import { todaySummary } from "@/modules/dashboard/service";
import { attentionItems, branchComparison } from "@/modules/dashboard/overview";
import { crmSummary } from "@/modules/crm/service";
import { inventoryValue, reorderAlerts } from "@/modules/inventory/service";
import { opsSummary } from "@/modules/operations/service";
import { storeSummary } from "@/modules/store/service";
import { siteSummary } from "@/modules/website/service";
import { marketSummary } from "@/modules/marketplace/service";
import { analyticsReport } from "@/modules/analytics/service";
import { MATURITY_AR } from "@/modules/products/registry";
import { clock, count, money, requireSession } from "./lib";
import { Flash } from "./flash";
import { chosenBranch, navSystems, quickActions, visibleBranches } from "./shell/context";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const flash = await searchParams;
  const { user, org } = await requireSession();
  const data = await withOrg(user.id, org.id, async (tx, ctx) => {
    const has = (p: Parameters<typeof can>[1]) => ctx.access.grants.has(p);
    const vb = await visibleBranches(tx, ctx.access);
    const branch = await chosenBranch(vb.branches);
    const setup = await tx.query<{ services: number; providers: number }>(
      "SELECT (SELECT count(*)::int FROM services) AS services, (SELECT count(*)::int FROM providers) AS providers",
    );
    return {
      branch,
      summary: has("dashboard.view") ? await todaySummary(tx, ctx, new Date(), { branchId: branch?.id ?? null }) : null,
      bookingReady: setup.rows[0]!.services > 0 && setup.rows[0]!.providers > 0,
      alerts: await attentionItems(tx, ctx),
      branches: await branchComparison(tx, ctx),
      crm: has("crm.view") ? await crmSummary(tx, ctx) : null,
      stock: has("inventory.view") ? { value: await inventoryValue(tx, ctx), low: (await reorderAlerts(tx, ctx)).length } : null,
      ops: has("ops.view") ? await opsSummary(tx, ctx) : null,
      store: has("store.view") ? await storeSummary(tx, ctx) : null,
      site: has("site.view") ? await siteSummary(tx, ctx) : null,
      market: has("market.manage") ? await marketSummary(tx, ctx) : null,
      month: has("reports.view") ? (await analyticsReport(tx, ctx, 2)).thisMonth : null,
      systems: navSystems(ctx.access),
      quick: quickActions(ctx.access),
      manageOrg: has("org.manage"),
      bookingOn: has("booking.manage") && has("catalog.manage"),
    };
  });
  // Background work (reminders to customers) also runs when someone opens the
  // dashboard, after the page is sent, in case the scheduled job is not set up.
  after(() => runOrgJobs(org.id, fetch, { onlyIfDue: true }).catch((e) => logError("background jobs failed", e)));
  const { summary, alerts, branches, crm, stock, ops, store, site, market, month } = data;

  // "none" reads better than a lone Arabic zero (٠), which looks like a dot.
  const n = (x: number, one: string, none: string) => (x > 0 ? `${count(x)} ${one}` : none);
  const kpi: Record<string, string | null> = {
    booking: summary ? n(summary.bookings, "حجز النهاردة", "مفيش حجوزات النهاردة") : null,
    crm: crm ? `${n(crm.openLeads, "عميل محتمل مفتوح", "مفيش عملاء محتملين مفتوحين")}${crm.pipelineValue ? ` · فرص بـ ${money(crm.pipelineValue)}` : ""}` : null,
    erp: stock ? `مخزون بـ ${money(stock.value)}${stock.low ? ` · ${count(stock.low)} صنف قرّب يخلص` : ""}` : null,
    store: store ? (store.hasStore ? `${count(store.monthOrders)} طلب الشهر ده${store.published ? "" : " · مش منشور"}` : "لسه ماتعملش") : null,
    website: site ? (site.hasSite ? `${site.published ? "منشور" : "مش منشور"} · ${count(site.leads30d)} رسالة في 30 يوم` : "لسه ماتعملش") : null,
    marketplace: market ? (market.listed ? `ظاهر في الدليل · ${count(market.leads30d)} سؤال في 30 يوم` : "مش ظاهر في الدليل") : null,
    ai: month ? `الشهر ده: مصروفات ${money(month.expenses)}` : null,
    operations: ops ? `${n(ops.openTasks, "مهمة مفتوحة", "مفيش مهام مفتوحة")}${ops.overdueTasks ? ` · ${count(ops.overdueTasks)} متأخرة` : ""}` : null,
  };
  const products = data.systems.filter((s) => s.state === "open" || (s.state === "off" && data.manageOrg));
  const scopeName = data.branch ? data.branch.name : "كل الفروع اللي تقدر تشوفها";

  return (
    <div className="dash">
      <Flash {...flash} />
      <header className="dash-head">
        <h1>{org.name}</h1>
        <p className="muted">{summary ? <>النهاردة، {scopeName}. آخر تحديث {clock(summary.asOf, summary.timezone)}.</> : "شغلك النهاردة."}</p>
      </header>

      {summary ? (
        <section aria-label="أرقام النهاردة" className="figures">
          <div className="figure lead">
            <span className="figure-label">الإيراد قبل الضريبة</span>
            <span className="figure-value">{money(summary.revenue)}</span>
            <span className="figure-note">من القيود المحاسبية، مش من الحجوزات</span>
          </div>
          <div className="figure"><span className="figure-label">المحصّل</span><span className="figure-value">{money(summary.collected)}</span></div>
          <div className="figure"><span className="figure-label">الحجوزات</span><span className="figure-value">{count(summary.bookings)}</span></div>
          {month && <div className="figure"><span className="figure-label">إيراد الشهر</span><span className="figure-value">{money(month.revenue)}</span></div>}
        </section>
      ) : (
        data.quick.length > 0 && (
          <section aria-label="شغلك" className="today-work">
            <h2>تبدأ بإيه؟</h2>
            <ul className="work-list">{data.quick.map((q) => <li key={q.href}><Link className="button" href={q.href}>{q.labelAr}</Link></li>)}</ul>
          </section>
        )
      )}

      {data.bookingOn && !data.bookingReady && (
        <div className="card next-step">
          <p><strong>الحجوزات لسه ناقصها خطوة.</strong> ضيف خدمة بسعرها ومقدّم خدمة، وبعدها تقدر تحجز.</p>
          <Link className="button" href="/app/setup">ضيف الخدمات</Link>
        </div>
      )}

      <div className="dash-grid">
        <section aria-labelledby="attention">
          <h2 id="attention">محتاج انتباهك</h2>
          {alerts.length === 0 ? (
            <p className="empty">مفيش حاجة مستنياك دلوقتي.</p>
          ) : (
            <ul className="alerts">
              {alerts.map((a) => (
                <li key={a.key} className={`alert ${a.tone}`}>
                  <Link href={a.href}>
                    {a.count > 0 ? <strong>{count(a.count)} </strong> : null}{a.textAr}
                    {a.amount !== undefined ? <> · <bdi>{money(a.amount)}</bdi></> : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {branches && branches.length > 0 && (
          <section aria-labelledby="branches-month">
            <h2 id="branches-month">الفروع الشهر ده</h2>
            <div className="table-wrap">
              <table className="table compact">
                <thead><tr><th scope="col">الفرع</th><th scope="col" className="num">الإيراد</th><th scope="col" className="num">الحجوزات</th></tr></thead>
                <tbody>
                  {branches.map((b) => (
                    <tr key={b.branchId} className={data.branch?.id === b.branchId ? "chosen" : ""}>
                      <td>{b.name}</td><td className="num">{money(b.revenue)}</td><td className="num">{count(b.bookings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      <section aria-labelledby="products">
        <h2 id="products">المنتجات</h2>
        {products.length === 0 ? (
          <p className="empty">مفيش منتج مسموحلك تفتحه. اطلب من مدير الشركة يديك دور.</p>
        ) : (
          <ul className="products-grid">
            {products.map(({ system: s, state, entry }) => (
              <li key={s.key}>
                <Link href={state === "off" ? s.href : entry} className={`product-tile${state === "off" ? " off" : ""}`}>
                  <span className="tile-name">{s.nameAr}</span>
                  <span className={`state ${state === "off" ? "disabled" : s.maturity === "working" ? "posted" : "approved"}`}>
                    {state === "off" ? "غير مفعّل" : MATURITY_AR[s.maturity]}
                  </span>
                  <span className="tile-kpi">{state === "off" ? "بياناته محفوظة؛ فعّله من الإعدادات" : kpi[s.key] ?? s.summaryAr}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
