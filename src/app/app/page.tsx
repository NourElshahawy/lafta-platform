// The company dashboard (D-UX-001, adapted per D-UX-ADAPT-001): one view of
// the company and its products, shaped by what the member may see and by what
// the company does. Permissions, branches and products that are on decide what
// may appear; the company's activities only decide what comes first
// (src/modules/dashboard/adaptive.ts). The order and look are a prototype
// (open questions Q-UX-03, Q-UX-05).
import Link from "next/link";
import { cookies } from "next/headers";
import { after } from "next/server";
import { runOrgJobs } from "@/modules/notifications/outbox";
import { withOrg } from "@/server/kernel/db";
import { logError } from "@/server/kernel/errors";
import { todaySummary } from "@/modules/dashboard/service";
import { attentionItems, branchComparison } from "@/modules/dashboard/overview";
import { planDashboard } from "@/modules/dashboard/adaptive";
import { onboardingCookie, planOnboarding } from "@/modules/dashboard/onboarding";
import { systemsChosen } from "@/modules/products/catalog";
import { crmSummary } from "@/modules/crm/service";
import { inventoryValue, reorderAlerts } from "@/modules/inventory/service";
import { opsSummary } from "@/modules/operations/service";
import { storeSummary } from "@/modules/store/service";
import { siteSummary } from "@/modules/website/service";
import { marketSummary } from "@/modules/marketplace/service";
import { analyticsReport } from "@/modules/analytics/service";
import { listRegisters, recentSales } from "@/modules/pos/service";
import { getActivities, listMembers } from "@/modules/orgs/service";
import { systemByKey } from "@/modules/products/registry";
import { clock, count, money, requireSession } from "./lib";
import { can } from "@/server/kernel/access";
import { Flash } from "./flash";
import { chosenBranch, navSystems, quickActions, visibleBranches } from "./shell/context";
import { dismissOnboarding } from "./actions";
import { Icon, iconFor, type IconName } from "./shell/icons";

const STATUS_AR = { ready: "مفعّل", needs_setup: "محتاج إعداد", off: "غير مفعّل" } as const;
const STATUS_CLASS = { ready: "posted", needs_setup: "approved", off: "disabled" } as const;
const METHOD_AR: Record<string, string> = { cash: "كاش", card: "كارت" };
const SYSTEM_ICON: Record<string, IconName> = { booking: "calendar", erp: "layers", crm: "users", operations: "check", store: "store", website: "file", marketplace: "grid", ai: "chart" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const flash = await searchParams;
  const { user, org } = await requireSession();
  const guideClosed = (await cookies()).get(onboardingCookie(org.id))?.value === "off";
  const data = await withOrg(user.id, org.id, async (tx, ctx) => {
    const has = (p: Parameters<typeof ctx.access.grants.has>[0]) => ctx.access.grants.has(p);
    const vb = await visibleBranches(tx, ctx.access);
    const branch = await chosenBranch(vb.branches);
    const systems = navSystems(ctx.access);
    const isOpen = (k: string) => systems.some((s) => s.system.key === k && s.state === "open");
    const tz = (await tx.query<{ timezone: string }>("SELECT timezone FROM organizations WHERE id = app_current_org()")).rows[0]!.timezone;
    // The chosen branch may be one where the member works without dashboard.view: no figures then, not an error.
    const mayView = branch ? can(ctx.access, "dashboard.view", branch.id) : has("dashboard.view");
    const summary = mayView ? await todaySummary(tx, ctx, new Date(), { branchId: branch?.id ?? null }) : null;
    const store = has("store.view") ? await storeSummary(tx, ctx) : null;
    const site = has("site.view") ? await siteSummary(tx, ctx) : null;
    // Whether each product the member can open has its first step done (for "needs setup").
    const setup: Record<string, boolean> = {};
    if (isOpen("booking")) {
      const r = await tx.query<{ ready: boolean }>("SELECT EXISTS (SELECT 1 FROM services) AND EXISTS (SELECT 1 FROM providers) AS ready");
      setup.booking = r.rows[0]!.ready;
    }
    if (isOpen("erp") && has("inventory.view")) {
      setup.erp = (await tx.query<{ any: boolean }>("SELECT EXISTS (SELECT 1 FROM items WHERE is_active) AS any")).rows[0]!.any;
    }
    if (store) setup.store = store.hasStore;
    if (site) setup.website = site.hasSite;
    const lowList = has("inventory.view") ? await reorderAlerts(tx, ctx) : [];
    const stock = has("inventory.view") ? { value: await inventoryValue(tx, ctx), low: lowList.length, list: lowList.slice(0, 5) } : null;
    const activities = await getActivities(tx);
    const plan = planDashboard({
      activities,
      systems: systems.map((s) => ({ key: s.system.key, state: s.state })),
      grants: { has },
      setup,
      actions: quickActions(ctx.access),
      figures: !!summary,
      owner: has("org.manage"),
      bookingsToday: summary?.bookings ?? null,
    });
    // A cashier's till: their registers and latest receipts, as on the cashier page (no amounts here).
    const till = plan.focus === "till" ? { registers: await listRegisters(tx, ctx), sales: (await recentSales(tx, ctx, 5)) } : null;
    // The first-run guide (owner only, optional): steps from facts already readable here, never new access.
    const guide = planOnboarding({
      activities, systems: systems.map((s) => ({ key: s.system.key, state: s.state })), grants: { has },
      owner: has("org.manage"), dismissed: guideClosed,
      facts: {
        hasItems: setup.erp, bookingReady: setup.booking, branches: vb.branches.length,
        systemsChosen: has("org.manage") && !guideClosed ? await systemsChosen(tx) : undefined,
        members: has("org.manage") && has("members.manage") && !guideClosed ? (await listMembers(tx, ctx)).length : undefined,
      },
    });
    return {
      tz, branch, summary, plan, systems, stock, store, site, till, guide,
      alerts: await attentionItems(tx, ctx),
      branches: summary ? await branchComparison(tx, ctx) : null,
      crm: has("crm.view") ? await crmSummary(tx, ctx) : null,
      ops: has("ops.view") ? await opsSummary(tx, ctx) : null,
      market: has("market.manage") ? await marketSummary(tx, ctx) : null,
      // The analytics report covers the whole company, so only for people whose report permission is company-wide.
      month: ctx.access.grants.get("reports.view") === "*" ? (await analyticsReport(tx, ctx, 2)).thisMonth : null,
    };
  });
  // Background work (reminders to customers) also runs when someone opens the
  // dashboard, after the page is sent, in case the scheduled job is not set up.
  after(() => runOrgJobs(org.id, fetch, { onlyIfDue: true }).catch((e) => logError("background jobs failed", e)));
  const { summary, plan, alerts, branches, crm, stock, ops, store, site, market, month, till, guide } = data;

  // Words instead of a lone Arabic zero (٠), which reads like a dot and says nothing.
  const n = (x: number, one: string, none: string) => (x > 0 ? `${count(x)} ${one}` : none);
  const kpi: Record<string, string | null> = {
    booking: summary ? n(summary.bookings, "حجز النهاردة", "مفيش حجوزات النهاردة") : null,
    crm: crm ? `${n(crm.openLeads, "عميل محتمل مفتوح", "مفيش عملاء محتملين مفتوحين")}${crm.pipelineValue && summary ? ` · فرص بـ ${money(crm.pipelineValue)}` : ""}` : null,
    erp: stock && summary ? `مخزون بـ ${money(stock.value)}${stock.low ? ` · ${count(stock.low)} صنف قرّب يخلص` : ""}` : null,
    store: store ? (store.hasStore ? `${n(store.monthOrders, "طلب الشهر ده", "مفيش طلبات الشهر ده")}${store.published ? "" : " · مش منشور"}` : "لسه ماتعملش") : null,
    website: site ? (site.hasSite ? `${site.published ? "منشور" : "مش منشور"} · ${n(site.leads30d, "رسالة في 30 يوم", "مفيش رسايل في 30 يوم")}` : "لسه ماتعملش") : null,
    marketplace: market ? (market.listed ? `ظاهر في الدليل · ${n(market.leads30d, "سؤال في 30 يوم", "مفيش أسئلة في 30 يوم")}` : "مش ظاهر في الدليل") : null,
    ai: month ? `الشهر ده: مصروفات ${money(month.expenses)}` : null,
    operations: ops ? `${n(ops.openTasks, "مهمة مفتوحة", "مفيش مهام مفتوحة")}${ops.overdueTasks ? ` · ${count(ops.overdueTasks)} متأخرة` : ""}` : null,
  };
  const scopeName = data.branch ? data.branch.name : "كل الفروع اللي تقدر تشوفها";
  const openSystems = plan.systems.filter((s) => s.status !== "off");
  const entryOf = (key: string) => data.systems.find((s) => s.system.key === key)!.entry;
  const openShift = till?.registers.find((g) => g.openSession);
  // The welcome line names only the systems this company works with (an ERP-only shop has no bookings).
  const on = (key: string) => openSystems.some((x) => x.key === key);
  const intro = on("booking") && on("erp") ? "الحجوزات والكاشير والمخزون والحسابات" : on("erp") ? "الكاشير والمخزون والحسابات" : on("booking") ? "الحجوزات والفواتير والتحصيل" : "شغل شركتك";

  return (
    <div className="dash">
      <Flash {...flash} />
      <header className={guide ? "welcome" : "dash-head"}>
        <h1>{guide ? <>ابدأ شغلك في لفتة <span className="mark">بسهولة</span></> : org.name}</h1>
        <p className="muted">
          {guide && <><strong>{org.name}</strong>: {intro} في مكان واحد. </>}
          {summary ? <>النهاردة، {scopeName}. آخر تحديث {clock(summary.asOf, summary.timezone)}.</> : data.branch ? <>شغلك النهاردة في {data.branch.name}.</> : "شغلك النهاردة."}
        </p>
      </header>

      {guide && (
        <section aria-labelledby="guide" className="guide card">
          <div className="guide-head">
            <Icon name="check" size={26} />
            <div>
            <h2 id="guide">{guide.steps.length === 1 ? "أول خطوة في لفتة" : guide.steps.length === 2 ? "أول خطوتين في لفتة" : `أول ${count(guide.steps.length)} خطوات في لفتة`}</h2>
            <p className="muted small">اختيارية، وتقدر تعملها بأي ترتيب. {guide.doneCount > 0 ? `خلصت ${count(guide.doneCount)} من ${count(guide.steps.length)}.` : ""}</p>
            </div>
          </div>
          <ol className="guide-steps">
            {guide.steps.map((s) => (
              <li key={s.key} className={s.done ? "done" : ""}>
                <h3>{s.titleAr}{s.done && <span className="state posted">تم</span>}</h3>
                <p className="small">{s.textAr}</p>
                <Link className={`button${s.done ? " secondary" : " primary"}`} href={s.href}>{s.done ? "افتحها" : s.buttonAr}</Link>
              </li>
            ))}
          </ol>
          <form action={dismissOnboarding} className="guide-close">
            <button type="submit" className="secondary">مش محتاج الخطوات دي، اقفلها</button>
          </form>
        </section>
      )}

      {till && (
        <section aria-labelledby="till" className="till card">
          <div className="till-main">
            <h2 id="till">الكاشير</h2>
            {till.registers.length === 0 ? (
              <p className="muted">مفيش كاشير متسجّل في فرعك لسه. اطلب من مدير الفرع يضيفه.</p>
            ) : openShift?.openSession ? (
              <p>الوردية مفتوحة على <strong>{openShift.name}</strong> من {clock(openShift.openSession.openedAt, data.tz)}، {n(openShift.openSession.count, "عملية بيع لحد دلوقتي", "ولسه مفيش بيع")}.</p>
            ) : (
              <p>مفيش وردية مفتوحة. افتح الوردية من صفحة الكاشير بعد ما تعدّ الفلوس اللي في الدرج.</p>
            )}
          </div>
          {till.registers.length > 0 && <Link className="button big" href="/app/erp/pos">{openShift ? "بيع جديد" : "افتح الوردية"}</Link>}
          {till.sales.length > 0 && (
            <div className="till-recent">
              <h3>آخر الإيصالات</h3>
              <ul className="plain-list">
                {till.sales.map((s) => (
                  <li key={s.id}><Link href={`/app/erp/pos/receipts/${s.id}`}>{s.number}</Link> <span className="muted small">{clock(s.createdAt, data.tz)} · {METHOD_AR[s.method] ?? s.method}</span></li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {summary && (
        <section aria-label="أرقام النهاردة" className="figures">
          <div className="figure lead">
            <span className="tile-icon"><Icon name="chart" /></span>
            <span className="figure-label">الإيراد قبل الضريبة</span>
            {summary.revenue !== 0 ? <span className="figure-value">{money(summary.revenue)}</span> : <span className="figure-value quiet">مفيش لسه</span>}
            <span className="figure-note">{summary.revenue !== 0 ? (plan.showBookings ? "من القيود المحاسبية، مش من الحجوزات" : "من القيود المحاسبية") : "مفيش مبيعات متقيّدة النهاردة"}</span>
          </div>
          <div className="figure">
            <span className="tile-icon"><Icon name="coins" /></span>
            <span className="figure-label">المحصّل</span>
            {summary.collected !== 0 ? <span className="figure-value">{money(summary.collected)}</span> : <span className="figure-value quiet">مفيش لسه</span>}
          </div>
          {plan.showBookings && (
            <div className="figure">
              <span className="tile-icon"><Icon name="calendar" /></span>
              <span className="figure-label">الحجوزات</span>
              {summary.bookings > 0 ? <span className="figure-value">{count(summary.bookings)}</span> : <span className="figure-value quiet">مفيش النهاردة</span>}
            </div>
          )}
          {plan.showLowStock && stock && (
            <div className="figure">
              <span className="tile-icon"><Icon name="box" /></span>
              <span className="figure-label">أصناف قرّبت تخلص</span>
              {stock.low > 0 ? <span className="figure-value">{count(stock.low)}</span> : <span className="figure-value quiet">مفيش</span>}
              <span className="figure-note">في كل المخازن</span>
            </div>
          )}
          {month && (
            <div className="figure">
              <span className="tile-icon"><Icon name="chart" /></span>
              <span className="figure-label">إيراد الشهر</span>
              <span className="figure-value">{money(month.revenue)}</span>
              <span className="figure-note">كل الشركة</span>
            </div>
          )}
        </section>
      )}

      {plan.primaryActions.length > 0 && (
        <section aria-labelledby="start" className="start">
          <h2 id="start" className="sr-only">{till ? "حاجات تانية" : "تبدأ بإيه؟"}</h2>
          <ul className="action-row">
            {(till ? plan.primaryActions.filter((a) => a.permission !== "pos.sell") : plan.primaryActions).map((q, i) => (
              <li key={q.href}><Link className={`button${i === 0 && !till ? " lead" : ""}`} href={q.href}><Icon name={iconFor(q.href)} size={22} />{q.labelAr}</Link></li>
            ))}
            {plan.moreActions.length > 0 && (
              <li>
                <details className="more-actions">
                  <summary><Icon name="plus" />كمان</summary>
                  <ul>{plan.moreActions.map((q) => <li key={q.href}><Link href={q.href}>{q.labelAr}</Link></li>)}</ul>
                </details>
              </li>
            )}
          </ul>
        </section>
      )}

      {plan.nextStep && !guide && (
        <div className="card next-step">
          <p><strong>{plan.nextStep.textAr}</strong></p>
          <Link className="button" href={plan.nextStep.href}>{plan.nextStep.buttonAr}</Link>
        </div>
      )}

      <div className="dash-grid">
        <section aria-labelledby="attention">
          <div className="section-head"><h2 id="attention"><Icon name="bell" />محتاج انتباهك</h2></div>
          {alerts.length === 0 ? (
            <p className="empty">مفيش حاجة مستنياك دلوقتي.</p>
          ) : (
            <ul className="alerts">
              {alerts.map((a) => {
                const body = (
                  <>
                    {a.count > 0 ? <strong>{count(a.count)} </strong> : null}{a.textAr}
                    {/* Amounts only for people who see the company's figures. */}
                    {a.amount !== undefined && summary ? <> · <bdi>{money(a.amount)}</bdi></> : null}
                  </>
                );
                return <li key={a.key} className={`alert card ${a.tone}`}><span className="tile-icon"><Icon name={a.tone === "critical" ? "alert" : a.href ? iconFor(a.href) : "clock"} size={18} /></span>{a.href ? <Link href={a.href}>{body}</Link> : <span>{body}</span>}</li>;
              })}
            </ul>
          )}
        </section>

        {plan.showLowStock && stock && stock.list.length > 0 && (
          <section aria-labelledby="low-stock">
            <div className="section-head">
              <h2 id="low-stock"><Icon name="box" />أصناف قرّبت تخلص</h2>
              <Link className="more" href="/app/erp/stock">المخزون <Icon name="back" size={16} /></Link>
            </div>
            <div className="table-wrap">
              <table className="table compact low-stock">
                <thead><tr><th scope="col">الصنف</th><th scope="col" className="num">الموجود</th><th scope="col" className="num">حد التنبيه</th></tr></thead>
                <tbody>
                  {stock.list.map((x) => (
                    <tr key={x.itemId}><td>{x.name}</td><td className="num"><span className="pill-danger">{count(x.onHand)}</span></td><td className="num">{count(x.reorderLevel)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {stock.low > stock.list.length && <p className="muted small">و{count(stock.low - stock.list.length)} صنف كمان في صفحة المخزون.</p>}
          </section>
        )}

        {branches && branches.length > 1 && (
          <section aria-labelledby="branches-month">
            <div className="section-head"><h2 id="branches-month"><Icon name="store" />الفروع الشهر ده</h2></div>
            <div className="table-wrap">
              <table className="table compact">
                <thead><tr><th scope="col">الفرع</th><th scope="col" className="num">الإيراد</th>{plan.showBookings && <th scope="col" className="num">الحجوزات</th>}</tr></thead>
                <tbody>
                  {branches.map((b) => (
                    <tr key={b.branchId} className={data.branch?.id === b.branchId ? "chosen" : ""}>
                      <td>{b.name}</td><td className="num">{b.revenue !== 0 ? money(b.revenue) : <span className="muted">مفيش</span>}</td>{plan.showBookings && <td className="num">{count(b.bookings)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      <section aria-labelledby="systems">
        <div className="section-head"><h2 id="systems"><Icon name="grid" />أنظمة الشركة</h2></div>
        {openSystems.length === 0 ? (
          <p className="empty">مفيش نظام مسموحلك تفتحه. اطلب من مدير الشركة يديك دور.</p>
        ) : (
          <ul className="products-grid">
            {openSystems.map(({ key, status, fits }) => {
              const s = systemByKey(key)!;
              return (
                <li key={key}>
                  <Link href={entryOf(key)} className={`product-tile${fits ? " fits" : ""}`}>
                    <span className="tile-icon"><Icon name={SYSTEM_ICON[key] ?? "grid"} /></span>
                    <span className="tile-name">{s.nameAr}</span>
                    <span className={`state ${STATUS_CLASS[status]}`}>{STATUS_AR[status]}</span>
                    <span className="tile-kpi">{kpi[key] ?? s.summaryAr}</span>
                    {s.maturity === "partial" && <span className="tile-maturity">نسخة أولى من لفتة، فيها أجزاء لسه ناقصة</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
