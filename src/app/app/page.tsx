import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { todaySummary } from "@/modules/dashboard/service";
import { clock, count, money, requireSession } from "./lib";

export default async function DashboardPage() {
  const { user, org } = await requireSession();
  const data = await withOrg(user.id, org.id, async (tx, ctx) => {
    const setup = await tx.query<{ services: number; providers: number }>(
      "SELECT (SELECT count(*)::int FROM services) AS services, (SELECT count(*)::int FROM providers) AS providers",
    );
    return {
      summary: can(ctx.access, "dashboard.view") ? await todaySummary(tx, ctx) : null,
      ready: setup.rows[0]!.services > 0 && setup.rows[0]!.providers > 0,
    };
  });
  const { summary, ready } = data;

  return (
    <>
      {summary && summary.bookings === 0 && summary.collected === 0 && (
        <div className="card next-step">
          {ready ? (
            <>
              <p><strong>مفيش حجوزات النهاردة لسه.</strong> الأرقام هتتحرك أول ما تعمل حجز وتصدر فاتورته وتحصّلها.</p>
              <Link className="button" href="/app/bookings">اعمل أول حجز</Link>
            </>
          ) : (
            <>
              <p><strong>ابدأ من هنا.</strong> ضيف خدمة بسعرها ومقدّم خدمة (دكتور أو كوافير)، وبعدها تقدر تحجز.</p>
              <Link className="button" href="/app/setup">ضيف الخدمات</Link>
            </>
          )}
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
          <p className="muted">
            آخر تحديث: {clock(summary.asOf, summary.timezone)}. الإيراد بيتحسب من القيود المحاسبية لما الفاتورة تطلع، والمحصّل لما الفلوس تتسجّل.
          </p>
        </>
      ) : (
        <p className="muted">مالكش صلاحية تشوف أرقام الداشبورد.</p>
      )}
    </>
  );
}
