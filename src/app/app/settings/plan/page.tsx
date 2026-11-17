import { withOrg } from "@/server/kernel/db";
import { PLANS, planOverview } from "@/modules/plans/service";
import { count, ifAllowed, requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";

const limit = (n: number | null) => (n === null ? "من غير حد" : count(n));
/** A day of the OCR period, in the time zone that draws its month line. */
const day = (iso: string, timeZone: string) => new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long", year: "numeric", timeZone }).format(new Date(iso));
/** The period ends at 00:00 on the 1st of next month; show the last day it covers. */
const lastDay = (iso: string, timeZone: string) => day(new Date(Date.parse(iso) - 1).toISOString(), timeZone);
const STATUS: Record<string, string> = { trialing: "فترة تجريبية", active: "شغال", past_due: "متأخر في الدفع", cancelled: "ملغي" };

export default async function PlanPage() {
  const { user, org } = await requireSession();
  const overview = await ifAllowed(withOrg(user.id, org.id, (tx, ctx) => planOverview(tx, ctx)));
  if (!overview) return (<><SettingsNav title="باقة لفتة" /><p className="empty" data-denied="plan">مالكش صلاحية تشوف باقة الشركة. الصفحة دي لمن يدير الفريق.</p></>);
  const { subscription: s, usage: u } = overview;
  const meters = [
    { label: "الفروع", used: u.branches, max: s.plan.branches },
    { label: "الناس في الفريق", used: u.members, max: s.plan.members },
    { label: "فواتير اتقرت الشهر ده", used: u.aiDocsThisMonth, max: s.plan.aiDocsPerMonth },
  ];
  const p = u.ocrPeriod;
  const left = Math.max(0, s.plan.aiDocsPerMonth - u.aiDocsThisMonth);
  return (
    <>
      <SettingsNav title="باقة لفتة" lead="باقة الشركة، واللي اتستخدم منها." />
      {s.expired && <p className="flash error" role="alert">اشتراكك خلص. تقدر تشوف بياناتك، بس مش هتقدر تضيف فروع أو ناس أو تقرا فواتير جديدة لحد ما تجدد.</p>}
      <div className="stats">
        <div className="card stat main"><div className="label">باقتك</div><div className="value">{s.plan.nameAr}</div></div>
        <div className="card stat"><div className="label">الحالة</div><div className="value">{STATUS[s.status]}</div></div>
        {s.daysLeft !== null && (
          <div className="card stat"><div className="label">{s.status === "trialing" ? "فاضل في التجربة" : "فاضل في الفترة"}</div><div className="value">{count(Math.max(0, s.daysLeft))} يوم</div></div>
        )}
      </div>

      <h2>استخدامك</h2>
      <div className="stats">
        {meters.map((m) => (
          <div key={m.label} className="card stat">
            <div className="label">{m.label}</div>
            <div className="value">{count(m.used)} <span className="muted small">من {limit(m.max)}</span></div>
            {m.max !== null && (
              <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={m.max} aria-valuenow={m.used} aria-label={m.label}>
                <span style={{ width: `${Math.min(100, Math.round((m.used / Math.max(1, m.max)) * 100))}%` }} className={m.used >= m.max ? "full" : ""} />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="card" style={{ maxWidth: 620 }}>
        <p><strong>قراءة الفواتير الشهر ده:</strong> من {day(p.start, p.timeZone)} لحد {lastDay(p.end, p.timeZone)}.</p>
        <p>اتقرا {count(u.aiDocsThisMonth)}، وفاضل {count(left)} من {count(s.plan.aiDocsPerMonth)}.</p>
        <p className="muted small">الحصة بتتجدد أول كل شهر، واللي ما اتستخدمش ما بيترحّلش للشهر اللي بعده. الملف المكرر، والكتابة باليد، والقراءة اللي فشلت ما بيتحسبوش. العدد {count(s.plan.aiDocsPerMonth)} رقم مؤقت لسه ما اتعتمدش.</p>
      </div>

      <h2>الباقات</h2>
      <p className="muted">كل الباقات فيها كل أنظمة لفتة. الفرق في عدد الفروع والناس وعدد الفواتير اللي تتقري في الشهر (الأرقام دي لسه مقترحة). عشان تغيّر باقتك كلّم فريق لفتة.</p>
      <div style={{ overflowX: "auto" }}>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>الباقة</th><th>الفروع</th><th>الناس</th><th>قراءات فواتير في الشهر</th><th>السعر</th></tr></thead>
          <tbody>
            {Object.values(PLANS).filter((p) => p.key !== "trial").map((p) => (
              <tr key={p.key}>
                <td><strong>{p.nameAr}</strong>{p.key === s.plan.key && <span className="badge">باقتك</span>}<div className="muted small">{p.summaryAr}</div></td>
                <td>{limit(p.branches)}</td><td>{limit(p.members)}</td><td>{limit(p.aiDocsPerMonth)}</td>
                <td className="muted">هيتحدد قريب</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
    </>
  );
}
