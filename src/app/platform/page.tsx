// The LAFTA platform operator's console (read-only, first version).
// Not a company dashboard: it shows the platform as a whole, as counts and
// company metadata. A company owner who opens it gets "not found".
// Design polish of 2026-11-13: the LAFTA frame (side menu, top bar, light/dark, collapse), cards for
// the counts and a table that scrolls inside its own frame. The same data and checks as before:
// nothing here reads a company's customers, amounts, documents or staff, and nothing acts on a company.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { withUser } from "@/server/kernel/db";
import { currentUser } from "@/server/kernel/http";
import { ACTIVITIES } from "@/modules/orgs/activities";
import { PLANS, type PlanKey } from "@/modules/plans/service";
import { isPlatformOperator, platformAudit, platformSnapshot, serviceStates } from "@/modules/platform/service";
import { LogoutButton } from "../app/logout-button";
import { Brand } from "../app/shell/brand";
import { Icon, type IconName } from "../app/shell/icons";
import { RailToggle } from "../app/shell/rail-toggle";
import { PopCloser } from "../app/shell/pop-closer";
import { ThemeFollowDevice, ThemeToggle } from "../app/shell/theme-toggle";
import { SectionNav } from "./section-nav";

export const dynamic = "force-dynamic";

const n = (x: number) => new Intl.NumberFormat("ar-EG").format(x);
const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) : "—");
const PRODUCT_AR: Record<string, string> = { booking: "الحجوزات", crm: "العملاء", erp: "المخزون والحسابات", operations: "التشغيل", store: "المتجر", website: "الموقع", marketplace: "الدليل" };
const PLAN_STATUS_AR: Record<string, string> = { trialing: "تجربة", active: "شغال", past_due: "متأخر", cancelled: "ملغي" };
const PLAN_STATUS_CLASS: Record<string, string> = { trialing: "approved", active: "posted", past_due: "pending", cancelled: "disabled" };
const STATE_AR: Record<string, string> = { off: "مقفول", on: "شغال", local: "محلي", not_built: "مش مبني" };
const STATE_CLASS: Record<string, string> = { off: "draft", on: "posted", local: "approved", not_built: "planned" };
const ACTION_AR: Record<string, string> = { "console.view": "فتح اللوحة" };

const SECTIONS: { id: string; label: string; icon: IconName }[] = [
  { id: "overview", label: "نظرة عامة", icon: "home" },
  { id: "companies", label: "الشركات", icon: "store" },
  { id: "services", label: "الخدمات والتكاملات", icon: "settings" },
  { id: "queues", label: "طوابير الرسايل", icon: "bell" },
  { id: "policies", label: "اعتمادات السياسات", icon: "file" },
  { id: "audit", label: "سجل استخدام اللوحة", icon: "clock" },
];

export default async function PlatformPage() {
  const user = await currentUser();
  if (!user) redirect("/platform/login");
  const d = await withUser(user.id, async (tx) => {
    if (!(await isPlatformOperator(tx))) return null;
    return { s: await platformSnapshot(tx, "page"), services: await serviceStates(tx), audit: await platformAudit(tx, 30) };
  });
  // A company owner, or anyone else who is not an operator: this page does not exist for them.
  if (!d) notFound();
  const { s, services, audit } = d;
  const t = s.totals;
  const figures: { label: string; value: number; note?: string; icon: IconName }[] = [
    { label: "شركات مسجّلة", value: t.companies, note: `${n(t.companiesNew30d)} جديدة آخر 30 يوم`, icon: "store" },
    { label: "حسابات", value: t.accounts, note: `${n(t.accountsNew30d)} جديدة آخر 30 يوم`, icon: "user" },
    { label: "أعضاء شغالين في شركات", value: t.activeMembers, icon: "users" },
    { label: "فروع", value: t.branches, icon: "layers" },
    { label: "جلسات دخول مفتوحة", value: t.openSessions, icon: "clock" },
    { label: "مشغّلين للمنصة", value: t.operators, icon: "settings" },
  ];
  return (
    <div className="app platform-console" data-platform-console>
      <PopCloser />
      <input type="checkbox" id="nav-toggle" className="nav-toggle" aria-hidden="true" tabIndex={-1} />
      <aside className="rail" aria-label="التنقل">
        <div className="rail-head">
          <div className="rail-top">
            <Link href="/platform" className="brand" aria-label="لفتة، لوحة مالك المنصة"><Brand /></Link>
            <RailToggle />
            <label htmlFor="nav-toggle" className="menu-close" role="button" tabIndex={0} aria-label="اقفل القائمة"><Icon name="close" /></label>
          </div>
          <div className="org-card" title="منصة لفتة">
            <span className="tile-icon"><Icon name="grid" /></span>
            <div className="org-card-text">
              <span className="org-card-name">منصة لفتة</span>
              <span className="org-card-sub">لوحة المالك · عرض فقط</span>
            </div>
          </div>
        </div>
        <SectionNav sections={SECTIONS} />
        <div className="rail-foot">
          <div className="rail-link rail-account" title={user.name}>
            <span className="avatar"><Icon name="user" size={18} /></span>
            <span className="label"><strong>{user.name}</strong><small>مشغّل المنصة</small></span>
          </div>
        </div>
      </aside>
      <label htmlFor="nav-toggle" className="scrim" aria-hidden="true" />

      <div className="work">
        <header className="bar">
          <label htmlFor="nav-toggle" className="menu-btn" role="button" tabIndex={0} aria-label="القائمة"><Icon name="menu" /></label>
          <p className="bar-title"><strong>لوحة مالك منصة لفتة</strong> <span className="state approved">عرض فقط</span></p>
          <div className="bar-actions">
            <ThemeToggle />
            <details className="pop">
              <summary className="user-chip" aria-label={`حسابك: ${user.name}`}>
                <span className="avatar"><Icon name="user" /></span>
                <span className="user-name">{user.name}</span>
                <Icon name="chevron" className="chev" />
              </summary>
              <div className="pop-panel">
                <p className="pop-head"><strong>{user.name}</strong>مشغّل المنصة</p>
                <ThemeFollowDevice />
                <LogoutButton />
              </div>
            </details>
          </div>
        </header>

        <main className="page">
          <section id="overview" className="console-part" aria-labelledby="overview-title">
            <header className="page-head">
              <div className="page-head-text">
                <h1 id="overview-title">المنصة دلوقتي</h1>
                <p className="page-lead">{user.name} · عرض فقط. الأرقام هنا عن المنصة كلها، من غير بيانات عملاء الشركات ولا فواتيرها ولا مرتباتها.</p>
              </div>
            </header>
            <div className="figures">
              {figures.map((f) => (
                <div key={f.label} className="figure">
                  <span className="tile-icon"><Icon name={f.icon} /></span>
                  <span className="figure-label">{f.label}</span>
                  <span className="figure-value">{n(f.value)}</span>
                  {f.note && <span className="figure-note">{f.note}</span>}
                </div>
              ))}
            </div>
          </section>

          <section id="companies" className="console-part" aria-labelledby="companies-title">
            <div className="section-head">
              <h2 id="companies-title"><Icon name="store" />الشركات <span className="count">{n(s.companies.length)}</span></h2>
            </div>
            {s.companies.length === 0 ? <p className="empty">مفيش شركات مسجّلة.</p> : (
              <div className="table-wrap">
                <table className="table companies-table">
                  <thead><tr><th>الشركة</th><th>الباقة</th><th>فروع</th><th>أعضاء</th><th>أنظمة مقفولة</th><th>ظاهر للناس</th><th>نشاط آخر 30 يوم</th><th>آخر نشاط</th></tr></thead>
                  <tbody>
                    {s.companies.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div className="company-cell">
                            <strong>{c.name}</strong>
                            <span className="muted small">{ACTIVITIES[c.activity as keyof typeof ACTIVITIES] ?? c.activity} · اتسجّلت {day(c.createdAt)}</span>
                          </div>
                        </td>
                        <td>
                          <span className="plan-name">{c.plan ? (PLANS[c.plan as PlanKey]?.nameAr ?? c.plan) : "—"}</span>
                          {c.planStatus && <span className={`state ${PLAN_STATUS_CLASS[c.planStatus] ?? ""}`}>{PLAN_STATUS_AR[c.planStatus] ?? c.planStatus}</span>}
                          <div className="muted small">{c.planStatus === "trialing" ? `التجربة لحد ${day(c.trialEndsAt)}` : c.periodEnd ? `الفترة لحد ${day(c.periodEnd)}` : ""}</div>
                        </td>
                        <td className="num">{n(c.branches)}</td>
                        <td className="num">{n(c.members)}{c.invited > 0 && <span className="muted small"> · {n(c.invited)} متدعي</span>}{c.suspended > 0 && <span className="muted small"> · {n(c.suspended)} موقوف</span>}</td>
                        <td>{c.productsOff.length ? c.productsOff.map((p) => PRODUCT_AR[p] ?? p).join("، ") : <span className="muted">ولا واحد</span>}</td>
                        <td>{[c.storePublished && "متجر", c.sitePublished && "موقع", c.listed && "الدليل"].filter(Boolean).join("، ") || <span className="muted">لأ</span>}</td>
                        <td>{n(c.actions30d)} عملية{c.readingsThisMonth > 0 && <span className="muted small"> · {n(c.readingsThisMonth)} قراءة فاتورة الشهر ده</span>}</td>
                        <td className="date">{day(c.lastActionAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="muted small">«نشاط» = عدد العمليات المسجّلة في سجل الشركة، من غير محتواها. مفيش هنا دخول على شركة ولا فتح لبياناتها.</p>
          </section>

          <section id="services" className="console-part" aria-labelledby="services-title">
            <div className="section-head"><h2 id="services-title"><Icon name="settings" />الخدمات والتكاملات على السيرفر ده</h2></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>الخدمة</th><th>الحالة</th><th>ملاحظة</th></tr></thead>
                <tbody>
                  {services.map((x) => (<tr key={x.key} data-service={x.key} data-state={x.state}><td>{x.nameAr}</td><td><span className={`state ${STATE_CLASS[x.state] ?? ""}`}>{STATE_AR[x.state]}</span></td><td className="muted">{x.noteAr}</td></tr>))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="queues" className="console-part" aria-labelledby="queues-title">
            <div className="section-head"><h2 id="queues-title"><Icon name="bell" />طوابير الرسايل (أعداد بس)</h2></div>
            <div className="stats">
              <div className="card stat"><div className="label">واتساب</div><div className="small">{Object.entries(s.queues.whatsapp).map(([k, v]) => `${k}: ${n(v)}`).join(" · ") || "فاضي"}</div></div>
              <div className="card stat"><div className="label">بريد الحسابات</div><div className="small">{Object.entries(s.queues.mail).map(([k, v]) => `${k}: ${n(v)}`).join(" · ") || "فاضي"}</div></div>
            </div>
          </section>

          <section id="policies" className="console-part" aria-labelledby="policies-title">
            <div className="section-head"><h2 id="policies-title"><Icon name="file" />اعتمادات السياسات المسجّلة</h2></div>
            {s.policyApprovals.length === 0
              ? <p className="empty">مفيش اعتماد مسجّل. ترحيل المرتجعات مقفول لكل الشركات لحد ما يتسجّل اعتماد المؤسس والمحاسب.</p>
              : <ul className="card list">{s.policyApprovals.map((p, i) => <li key={i}>{p.policy} · {p.allCompanies ? "كل الشركات" : "شركة واحدة"} · نسخة {p.version} · {day(p.recordedAt)}{p.revoked ? " · ملغي" : ""}</li>)}</ul>}
          </section>

          <section id="audit" className="console-part" aria-labelledby="audit-title">
            <div className="section-head"><h2 id="audit-title"><Icon name="clock" />سجل استخدام اللوحة</h2></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>الوقت</th><th>المشغّل</th><th>الإجراء</th></tr></thead>
                <tbody>
                  {audit.map((a, i) => (<tr key={i}><td>{new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(a.at))}</td><td>{a.operator}</td><td>{ACTION_AR[a.action] ?? a.action}{a.detail?.from === "api" ? " (من الـAPI)" : ""}</td></tr>))}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
