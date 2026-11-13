import { withOrg } from "@/server/kernel/db";
import { analyticsReport, latestNote, scopeBranchNames } from "@/modules/analytics/service";
import { Flash } from "../flash";
import { count, money, requireSession } from "../lib";
import { SOURCE_AR } from "../crm/labels";
import { writeNoteAction } from "./actions";
import { AnalyticsNav } from "./analytics-nav";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const monthAr = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;
const pct = (n: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 0 }).format(n)}٪`;
const width = (v: number, max: number) => `${max > 0 ? Math.max(0, (v / max) * 100) : 0}%`;

function Ranked({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  return (
    <ul className="ranked">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${r.text}`}>
          <span>{r.label}</span><span className="muted">{r.text}</span>
          <div className="bar-track" aria-hidden><div className="bar-fill" style={{ width: width(r.value, max) }} /></div>
        </li>
      ))}
    </ul>
  );
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) =>
    ctx.access.grants.has("reports.view") ? (async () => {
      // The service already limits the report and the note to the viewer's branches (D-REPORT-SCOPE-001).
      const a = await analyticsReport(tx, ctx);
      return { a, note: await latestNote(tx, ctx), branchNames: await scopeBranchNames(tx, a.scope) };
    })() : null);
  if (!d) return (<><AnalyticsNav /><p className="muted">مالكش صلاحية تشوف التقارير.</p></>);
  const { a, note, branchNames } = d;
  const change = a.lastMonth.revenue > 0 ? ((a.thisMonth.revenue - a.lastMonth.revenue) / a.lastMonth.revenue) * 100 : null;
  const noShowRate = a.thisMonth.bookings > 0 ? (a.thisMonth.noShows / a.thisMonth.bookings) * 100 : null;
  const max = Math.max(...a.months.flatMap((m) => [m.revenue, m.expenses]), 0);

  return (
    <>
      <AnalyticsNav />
      <Flash {...flash} />
      {a.scope.kind === "branches" ? (
        <p className="muted small" data-scope="branches">
          الأرقام دي للفروع اللي ليك صلاحية تقارير عليها بس ({branchNames.join("، ")})، مش إجمالي الشركة.
          القيود اللي مش متسجّلة على فرع، والعملاء الجداد، والعملاء المحتملين مش معروضين هنا لأنهم مش مربوطين بفرع.
        </p>
      ) : null}
      <h2>الشهر ده لحد النهارده</h2>
      <div className="stats">
        <div className="card stat main">
          <div className="label">الإيراد</div>
          <div className="value">{money(a.thisMonth.revenue)}</div>
          {change !== null ? <div className="muted small">{change >= 0 ? "أعلى" : "أقل"} {pct(Math.abs(change))} من الشهر اللي فات كله</div> : null}
        </div>
        <div className="card stat"><div className="label">الصافي (الإيراد ناقص المصروفات)</div><div className="value">{money(a.thisMonth.net)}</div></div>
        <div className="card stat">
          <div className="label">الحجوزات</div><div className="value">{count(a.thisMonth.bookings)}</div>
          {noShowRate !== null ? <div className="muted small">{pct(noShowRate)} ماجوش</div> : null}
        </div>
        <div className="card stat">
          <div className="label">عملاء رجعوا تاني (آخر 90 يوم)</div>
          <div className="value">{count(a.customers.returning90d)} من {count(a.customers.active90d)}</div>
        </div>
      </div>

      <h2>ملخص الأرقام</h2>
      <div className="card">
        {note ? (
          <>
            <p className="note">{note.body}</p>
            <p className="muted small">اتكتب {new Date(note.createdAt).toLocaleDateString("ar-EG")} بطلب من {note.by}. الملخص معمول من الأرقام اللي في الصفحة دي بس، من غير أسماء عملاء.</p>
          </>
        ) : <p className="muted">لسه مفيش ملخص.</p>}
        <form action={writeNoteAction}><button type="submit" className={note ? "secondary" : ""}>{note ? "اكتب ملخص جديد" : "اكتب ملخص للأرقام"}</button></form>
      </div>

      <h2>الإيراد والمصروفات آخر 6 شهور</h2>
      <div className="card">
        <p className="legend"><span>الإيراد</span><span className="out">المصروفات</span></p>
        <div className="bars" role="img" aria-label="الإيراد والمصروفات لكل شهر، الأرقام في الجدول تحت">
          {a.months.map((m) => (
            <div className="bar-group" key={m.month}>
              <span>{monthAr(m.month)}</span>
              <div className="bar-pair">
                <div className="bar-row" title={`${monthAr(m.month)} · الإيراد ${money(m.revenue)}`}>
                  <div className="bar-track"><div className="bar-fill" style={{ width: width(m.revenue, max) }} /></div><span>{money(m.revenue)}</span>
                </div>
                <div className="bar-row" title={`${monthAr(m.month)} · المصروفات ${money(m.expenses)}`}>
                  <div className="bar-track"><div className="bar-fill out" style={{ width: width(m.expenses, max) }} /></div><span className="muted">{money(m.expenses)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
        <details style={{ marginTop: 12 }}>
          <summary className="small">اعرض كجدول</summary>
          <table className="table">
            <thead><tr><th>الشهر</th><th>الإيراد</th><th>المصروفات</th><th>الصافي</th><th>الحجوزات</th><th>ماجوش</th><th>عملاء جداد</th></tr></thead>
            <tbody>
              {a.months.map((m) => (
                <tr key={m.month}><td>{monthAr(m.month)} {m.month.slice(0, 4)}</td><td>{money(m.revenue)}</td><td>{money(m.expenses)}</td><td>{money(m.net)}</td>
                  <td>{count(m.bookings)}</td><td>{count(m.noShows)}</td><td>{m.newCustomers === null ? "—" : count(m.newCustomers)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
        <p className="muted small">الأرقام من القيود المحاسبية. الشهر الأخير لسه ماخلصش.</p>
      </div>

      <h2>آخر 90 يوم</h2>
      <div className="panels">
        <div className="card">
          <h3>الإيراد حسب النوع</h3>
          <Ranked rows={[
            { label: "خدمات وحجوزات", value: a.revenueByKind.services, text: money(a.revenueByKind.services) },
            { label: "بيع منتجات", value: a.revenueByKind.sales, text: money(a.revenueByKind.sales) },
          ]} />
          <p className="muted small">من الكاشير {money(a.channels.pos)} · من المتجر الأونلاين {money(a.channels.online)}</p>
        </div>
        <div className="card">
          <h3>أكتر خدمات اتحجزت</h3>
          {a.topServices.length ? <Ranked rows={a.topServices.map((s) => ({ label: s.name, value: s.bookings, text: `${count(s.bookings)} حجز` }))} /> : <p className="muted small">مفيش حجوزات.</p>}
        </div>
        <div className="card">
          <h3>أكتر منتجات اتباعت</h3>
          {a.topItems.length ? <Ranked rows={a.topItems.map((s) => ({ label: s.name, value: s.amount, text: `${money(s.amount)} · ${count(s.qty)} قطعة` }))} /> : <p className="muted small">مفيش مبيعات منتجات.</p>}
        </div>
        <div className="card">
          <h3>العملاء المحتملين جايين منين</h3>
          {a.leadSources === null ? <p className="muted small">مش متاح على مستوى الفرع.</p> : a.leadSources.length ? <Ranked rows={a.leadSources.map((s) => ({ label: SOURCE_AR[s.source] ?? s.source, value: s.leads, text: `${count(s.leads)} · اتحوّل ${count(s.converted)}` }))} /> : <p className="muted small">مفيش عملاء محتملين.</p>}
        </div>
        <div className="card">
          <h3>أكبر المصروفات</h3>
          {a.expenseBreakdown.length ? <Ranked rows={a.expenseBreakdown.map((s) => ({ label: s.name, value: s.amount, text: money(s.amount) }))} /> : <p className="muted small">مفيش مصروفات.</p>}
        </div>
      </div>
    </>
  );
}
