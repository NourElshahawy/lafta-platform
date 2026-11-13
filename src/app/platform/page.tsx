// The LAFTA platform operator's console (read-only, first version).
// Not a company dashboard: it shows the platform as a whole, as counts and
// company metadata. A company owner who opens it gets "not found".
import { notFound, redirect } from "next/navigation";
import { withUser } from "@/server/kernel/db";
import { currentUser } from "@/server/kernel/http";
import { ACTIVITIES } from "@/modules/orgs/activities";
import { PLANS, type PlanKey } from "@/modules/plans/service";
import { isPlatformOperator, platformAudit, platformSnapshot, serviceStates } from "@/modules/platform/service";
import { LogoutButton } from "../app/logout-button";

export const dynamic = "force-dynamic";

const n = (x: number) => new Intl.NumberFormat("ar-EG").format(x);
const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) : "—");
const PRODUCT_AR: Record<string, string> = { booking: "الحجوزات", crm: "العملاء", erp: "المخزون والحسابات", operations: "التشغيل", store: "المتجر", website: "الموقع", marketplace: "الدليل" };
const PLAN_STATUS_AR: Record<string, string> = { trialing: "تجربة", active: "شغال", past_due: "متأخر", cancelled: "ملغي" };
const STATE_AR: Record<string, string> = { off: "مقفول", on: "شغال", local: "محلي", not_built: "مش مبني" };
const ACTION_AR: Record<string, string> = { "console.view": "فتح اللوحة" };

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
  return (
    <main style={{ maxWidth: 1100 }} data-platform-console>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h1>لوحة مالك منصة لفتة</h1>
          <p className="muted">{user.name} · عرض فقط. الأرقام هنا عن المنصة كلها، من غير بيانات عملاء الشركات ولا فواتيرها ولا مرتباتها.</p>
        </div>
        <LogoutButton />
      </div>

      <h2>المنصة دلوقتي</h2>
      <div className="stats">
        <div className="card stat main"><div className="label">شركات مسجّلة</div><div className="value">{n(t.companies)}</div><div className="muted small">{n(t.companiesNew30d)} جديدة آخر 30 يوم</div></div>
        <div className="card stat"><div className="label">حسابات</div><div className="value">{n(t.accounts)}</div><div className="muted small">{n(t.accountsNew30d)} جديدة آخر 30 يوم</div></div>
        <div className="card stat"><div className="label">أعضاء شغالين في شركات</div><div className="value">{n(t.activeMembers)}</div></div>
        <div className="card stat"><div className="label">فروع</div><div className="value">{n(t.branches)}</div></div>
        <div className="card stat"><div className="label">جلسات دخول مفتوحة</div><div className="value">{n(t.openSessions)}</div></div>
        <div className="card stat"><div className="label">مشغّلين للمنصة</div><div className="value">{n(t.operators)}</div></div>
      </div>

      <h2>الشركات</h2>
      {s.companies.length === 0 ? <p className="muted">مفيش شركات مسجّلة.</p> : (
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead><tr><th>الشركة</th><th>النشاط</th><th>اتسجّلت</th><th>الباقة</th><th>فروع</th><th>أعضاء</th><th>أنظمة مقفولة</th><th>ظاهر للناس</th><th>نشاط آخر 30 يوم</th><th>آخر نشاط</th></tr></thead>
            <tbody>
              {s.companies.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{ACTIVITIES[c.activity as keyof typeof ACTIVITIES] ?? c.activity}</td>
                  <td>{day(c.createdAt)}</td>
                  <td>
                    {c.plan ? (PLANS[c.plan as PlanKey]?.nameAr ?? c.plan) : "—"}
                    {c.planStatus && <span className="badge">{PLAN_STATUS_AR[c.planStatus] ?? c.planStatus}</span>}
                    <div className="muted small">{c.planStatus === "trialing" ? `التجربة لحد ${day(c.trialEndsAt)}` : c.periodEnd ? `الفترة لحد ${day(c.periodEnd)}` : ""}</div>
                  </td>
                  <td>{n(c.branches)}</td>
                  <td>{n(c.members)}{c.invited > 0 && <span className="muted small"> · {n(c.invited)} متدعي</span>}{c.suspended > 0 && <span className="muted small"> · {n(c.suspended)} موقوف</span>}</td>
                  <td>{c.productsOff.length ? c.productsOff.map((p) => PRODUCT_AR[p] ?? p).join("، ") : <span className="muted">ولا واحد</span>}</td>
                  <td>{[c.storePublished && "متجر", c.sitePublished && "موقع", c.listed && "الدليل"].filter(Boolean).join("، ") || <span className="muted">لأ</span>}</td>
                  <td>{n(c.actions30d)} عملية{c.readingsThisMonth > 0 && <span className="muted small"> · {n(c.readingsThisMonth)} قراءة فاتورة الشهر ده</span>}</td>
                  <td>{day(c.lastActionAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">«نشاط» = عدد العمليات المسجّلة في سجل الشركة، من غير محتواها. مفيش هنا دخول على شركة ولا فتح لبياناتها.</p>

      <h2>الخدمات والتكاملات على السيرفر ده</h2>
      <table className="table">
        <thead><tr><th>الخدمة</th><th>الحالة</th><th>ملاحظة</th></tr></thead>
        <tbody>
          {services.map((x) => (<tr key={x.key} data-service={x.key} data-state={x.state}><td>{x.nameAr}</td><td><span className="badge">{STATE_AR[x.state]}</span></td><td className="muted">{x.noteAr}</td></tr>))}
        </tbody>
      </table>

      <h2>طوابير الرسايل (أعداد بس)</h2>
      <div className="stats">
        <div className="card stat"><div className="label">واتساب</div><div className="small">{Object.entries(s.queues.whatsapp).map(([k, v]) => `${k}: ${n(v)}`).join(" · ") || "فاضي"}</div></div>
        <div className="card stat"><div className="label">بريد الحسابات</div><div className="small">{Object.entries(s.queues.mail).map(([k, v]) => `${k}: ${n(v)}`).join(" · ") || "فاضي"}</div></div>
      </div>

      <h2>اعتمادات السياسات المسجّلة</h2>
      {s.policyApprovals.length === 0
        ? <p className="muted">مفيش اعتماد مسجّل. ترحيل المرتجعات مقفول لكل الشركات لحد ما يتسجّل اعتماد المؤسس والمحاسب.</p>
        : <ul className="list">{s.policyApprovals.map((p, i) => <li key={i}>{p.policy} · {p.allCompanies ? "كل الشركات" : "شركة واحدة"} · نسخة {p.version} · {day(p.recordedAt)}{p.revoked ? " · ملغي" : ""}</li>)}</ul>}

      <h2>سجل استخدام اللوحة</h2>
      <table className="table">
        <thead><tr><th>الوقت</th><th>المشغّل</th><th>الإجراء</th></tr></thead>
        <tbody>
          {audit.map((a, i) => (<tr key={i}><td>{new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(a.at))}</td><td>{a.operator}</td><td>{ACTION_AR[a.action] ?? a.action}{a.detail?.from === "api" ? " (من الـAPI)" : ""}</td></tr>))}
        </tbody>
      </table>
    </main>
  );
}
