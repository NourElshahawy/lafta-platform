import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { localDate } from "@/server/kernel/time";
import { trialBalance } from "@/modules/ledger/service";
import { balanceSheet, incomeStatement, payables, receivables, type AgeingRow, type StatementLine } from "@/modules/reports/service";
import { getOrganization } from "@/modules/orgs/service";
import { money, requireSession } from "../../lib";
import { ErpNav } from "../erp-nav";

function Lines({ rows }: { rows: StatementLine[] }) {
  return <>{rows.map((r) => <tr key={r.code}><td>{r.code} {r.nameAr}</td><td>{money(r.amount)}</td></tr>)}</>;
}

function Ageing({ rows, empty }: { rows: AgeingRow[]; empty: string }) {
  if (rows.length === 0) return <p className="muted">{empty}</p>;
  return (
    <div className="table-wrap"><table className="table">
      <thead><tr><th>الاسم</th><th>لحد 30 يوم</th><th>31-60</th><th>61-90</th><th>أكتر من 90</th><th>الإجمالي</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.partyId}><td>{r.name}</td><td>{money(r.current)}</td><td>{money(r.d31to60)}</td><td>{money(r.d61to90)}</td><td>{money(r.over90)}</td><td><strong>{money(r.total)}</strong></td></tr>
        ))}
      </tbody>
    </table></div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const { user, org } = await requireSession();
  const sp = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    if (!can(ctx.access, "reports.view")) return null;
    const today = localDate(new Date(), (await getOrganization(tx)).timezone);
    const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : today.slice(0, 8) + "01";
    const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today;
    return {
      today, from, to,
      pl: await incomeStatement(tx, ctx, from, to),
      bs: await balanceSheet(tx, ctx, today),
      ar: await receivables(tx, ctx),
      ap: await payables(tx, ctx),
      tb: await trialBalance(tx, ctx),
    };
  });

  if (!d) return (<><ErpNav /><p className="muted">التقارير المالية للمالك والمدير والمحاسب بس.</p></>);
  return (
    <>
      <ErpNav />
      <h2>قائمة الدخل</h2>
      <form className="inline-form" method="get">
        <label>من<input name="from" type="date" defaultValue={d.from} /></label>
        <label>إلى<input name="to" type="date" defaultValue={d.to} /></label>
        <button type="submit" className="secondary">اعرض</button>
      </form>
      <div className="table-wrap"><table className="table">
        <tbody>
          <tr><th colSpan={2}>الإيرادات</th></tr>
          <Lines rows={d.pl.revenue} />
          <tr><th colSpan={2}>المصروفات والتكاليف</th></tr>
          <Lines rows={d.pl.expenses} />
          <tr><th>صافي الربح</th><th>{money(d.pl.netIncome)}</th></tr>
        </tbody>
      </table></div>

      <h2>الميزانية النهاردة</h2>
      <div className="table-wrap"><table className="table">
        <tbody>
          <tr><th colSpan={2}>الأصول</th></tr>
          <Lines rows={d.bs.assets} />
          <tr><th>إجمالي الأصول</th><th>{money(d.bs.totalAssets)}</th></tr>
          <tr><th colSpan={2}>الالتزامات</th></tr>
          <Lines rows={d.bs.liabilities} />
          <tr><th colSpan={2}>حقوق الملكية</th></tr>
          <Lines rows={d.bs.equity} />
          <tr><td>أرباح الفترة</td><td>{money(d.bs.currentEarnings)}</td></tr>
          <tr><th>إجمالي الالتزامات وحقوق الملكية</th><th>{money(d.bs.totalLiabilitiesAndEquity)}</th></tr>
        </tbody>
      </table></div>
      <p className="muted small">{d.bs.totalAssets === d.bs.totalLiabilitiesAndEquity ? "الميزانية متوازنة." : "الميزانية مش متوازنة، راجع المحاسب."}</p>

      <h2 id="receivables">ليك عند العملاء</h2>
      <Ageing rows={d.ar} empty="مفيش فلوس متأخرة عند العملاء." />
      <h2>عليك للموردين</h2>
      <Ageing rows={d.ap} empty="مفيش فلوس عليك للموردين." />

      <h2>ميزان المراجعة</h2>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th></tr></thead>
        <tbody>{d.tb.filter((r) => r.debit || r.credit).map((r) => <tr key={r.code}><td>{r.code} {r.nameAr}</td><td>{money(r.debit)}</td><td>{money(r.credit)}</td></tr>)}</tbody>
      </table></div>
    </>
  );
}
