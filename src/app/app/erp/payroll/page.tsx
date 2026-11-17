import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { localDate } from "@/server/kernel/time";
import { listEmployees, listPayrollRuns } from "@/modules/payroll/service";
import { getOrganization, listBranches } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { money, requireSession } from "../../lib";
import { addEmployeeAction, approveRunAction, createRunAction, payRunAction, updateLineAction } from "../advanced-actions";
import { ErpNav } from "../erp-nav";
import { OverdrawField } from "../overdraw-field";

const STATUS_AR: Record<string, string> = { draft: "مسودة", approved: "معتمد", paid: "اتصرف" };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    canOverdraw: ctx.access.grants.has("payment.overdraw"),
    month: localDate(new Date(), (await getOrganization(tx)).timezone).slice(0, 7),
    employees: await listEmployees(tx, ctx),
    // A payroll run covers the whole company: someone with payroll in some branches only sees their employees.
    companyWide: can(ctx.access, "payroll.manage"),
    runs: can(ctx.access, "payroll.manage") ? await listPayrollRuns(tx, ctx) : [],
    branches: await listBranches(tx),
    canApprove: can(ctx.access, "payroll.approve"),
  }));

  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>كشوف الرواتب</h2>
      {!d.companyWide && <p className="muted" data-denied="payroll-runs">كشف الرواتب بيغطي الشركة كلها، فمحتاج صلاحية الرواتب للشركة كلها. إنت شايف موظفين فروعك بس.</p>}
      <p className="muted small">المرتب = الأساسي × أيام الشغل ÷ 30 + البدلات − الخصومات. ضريبة الدخل والتأمينات لسه مش بتتحسب لوحدها: اكتبها في الخصومات لحد ما المحاسب يأكد القواعد.</p>
      <form action={createRunAction} className="inline-form">
        <label>الشهر<input name="period" type="month" defaultValue={d.month} required /></label>
        <button type="submit">اعمل كشف الشهر</button>
      </form>
      {d.runs.map((r) => (
        <section key={r.id} className="card stack">
          <div className="booking-head"><strong>{r.period}</strong><span className="badge">{STATUS_AR[r.status]}</span>
            <span>الإجمالي {money(r.gross)} · الخصومات {money(r.deductions)} · الصافي {money(r.net)}</span></div>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>الموظف</th><th>الأساسي</th><th>أيام</th><th>بدلات</th><th>خصومات</th><th>الصافي</th>{r.status === "draft" && <th></th>}</tr></thead>
            <tbody>
              {r.lines.map((l) => r.status === "draft" ? (
                <tr key={l.id}>
                  <td>{l.employeeName}</td><td>{money(l.baseSalary)}</td>
                  <td colSpan={4}>
                    <form action={updateLineAction} className="row" id={`l-${l.id}`}>
                      <input type="hidden" name="lineId" value={l.id} />
                      <input name="daysWorked" type="text" data-number="" inputMode="decimal" min={0} max={30} defaultValue={l.daysWorked} aria-label="أيام الشغل" />
                      <input name="allowances" type="text" data-number="" inputMode="decimal" min={0} step="0.01" defaultValue={l.allowances / 100} aria-label="البدلات" />
                      <input name="deductions" type="text" data-number="" inputMode="decimal" min={0} step="0.01" defaultValue={l.deductions / 100} aria-label="الخصومات" />
                      <span>{money(l.net)}</span>
                    </form>
                  </td>
                  <td><button form={`l-${l.id}`} className="secondary">احفظ</button></td>
                </tr>
              ) : (
                <tr key={l.id}><td>{l.employeeName}</td><td>{money(l.baseSalary)}</td><td>{l.daysWorked}</td><td>{money(l.allowances)}</td><td>{money(l.deductions)}</td><td>{money(l.net)}</td></tr>
              ))}
            </tbody>
          </table></div>
          <div className="row">
            {r.status === "draft" && d.canApprove && (
              <form action={approveRunAction}><input type="hidden" name="runId" value={r.id} /><button>اعتمد الكشف</button></form>
            )}
            {r.status === "draft" && !d.canApprove && <p className="muted small">الاعتماد للمالك.</p>}
            {r.status === "approved" && (
              <form action={payRunAction} className="row">
                <input type="hidden" name="runId" value={r.id} />
                <select name="method" defaultValue="transfer" aria-label="طريقة الصرف"><option value="transfer">تحويل بنكي</option><option value="cash">كاش</option></select>
                <OverdrawField show={d.canOverdraw} />
                <button>اصرف الرواتب</button>
              </form>
            )}
          </div>
        </section>
      ))}

      <h2>الموظفين</h2>
      {d.employees.length === 0 ? <p className="muted">مفيش موظفين لسه.</p> : (
        <ul className="list">{d.employees.map((e) => <li key={e.id}><strong>{e.name}</strong>{e.jobTitle ? ` · ${e.jobTitle}` : ""} · {e.branchName} · {money(e.baseSalary)} في الشهر</li>)}</ul>
      )}
      <form action={addEmployeeAction} className="card inline-form">
        <label>الاسم<input name="name" required /></label>
        <label>الوظيفة<input name="jobTitle" /></label>
        <label>الفرع<select name="branchId">{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>المرتب الأساسي بالجنيه<input name="baseSalary" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required /></label>
        <button type="submit">ضيف موظف</button>
      </form>
    </>
  );
}
