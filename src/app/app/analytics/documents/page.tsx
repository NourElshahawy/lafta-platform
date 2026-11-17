import { randomUUID } from "node:crypto";
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { branchesFor } from "@/server/kernel/access";
import { listBranches } from "@/modules/orgs/service";
import { documentSummary, listDocuments } from "@/modules/ai/documents";
import { readerKind } from "@/modules/ai/providers";
import { expenseAccounts, listExpenses } from "@/modules/expenses/service";
import { orgToday } from "@/server/kernel/numbers";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { recordExpenseAction, uploadDocumentAction } from "../actions";
import { AnalyticsNav } from "../analytics-nav";
import { OverdrawField } from "../../erp/overdraw-field";
import { STATUS_AR } from "./labels";

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const reader = await readerKind();
  const aiOn = reader !== "manual";
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    if (!ctx.access.grants.has("expense.record")) return null;
    const scope = branchesFor(ctx.access, "expense.record");
    return {
      canOverdraw: ctx.access.grants.has("payment.overdraw"),
      docs: await listDocuments(tx, ctx),
      summary: await documentSummary(tx, ctx),
      expenses: await listExpenses(tx, ctx, 20),
      accounts: await expenseAccounts(tx, ctx),
      branches: (await listBranches(tx)).filter((b) => b.isActive && (scope === "*" || scope.includes(b.id))),
      today: await orgToday(tx),
    };
  });
  if (!d) return (<><AnalyticsNav /><p className="muted">مالكش صلاحية تسجّل مصروفات.</p></>);
  const branchSelect = d.branches.length > 1 ? (
    <label>الفرع<select name="branchId">{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
  ) : <input type="hidden" name="branchId" value={d.branches[0]?.id ?? ""} />;

  return (
    <>
      <AnalyticsNav />
      <Flash {...flash} />
      <h2>قراءة الفواتير والإيصالات</h2>
      <p className="muted">صوّر فاتورة أو إيصال (كهربا، إيجار، صيانة، مشتريات صغيرة) وارفعه. {reader === "local"
        ? "برنامج قراءة مجاني على السيرفر هيطلّع البيانات (عربي وإنجليزي)، وإنت تراجعها وتصلّحها قبل ما تتسجّل."
        : reader === "paid"
          ? "الذكاء الاصطناعي هيقرا البيانات، وإنت تراجعها قبل ما تتسجّل."
          : "مفيش برنامج قراءة متسطّب على السيرفر، فهتكتب البيانات بإيدك جنب الصورة."} نفس الملف لو اترفع تاني بيفتح نفس الفاتورة ومش بيتقري تاني.</p>
      <div className="stats">
        <div className="card stat main"><div className="label">مستني مراجعتك</div><div className="value">{count(d.summary.toReview + d.summary.failed)}</div></div>
        <div className="card stat"><div className="label">مصروفات الشهر ده</div><div className="value">{money(d.summary.monthExpenses)}</div></div>
      </div>

      <form action={uploadDocumentAction} className="card stack" style={{ marginTop: 16 }}>
        <label>صورة الفاتورة أو PDF (لحد 5 ميجا)
          <input type="file" name="file" required accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" />
        </label>
        {branchSelect}
        <button type="submit">{aiOn ? "ارفع واقرا البيانات" : "ارفع"}</button>
      </form>

      <h2>الملفات</h2>
      {d.docs.length === 0 ? <p className="muted">لسه مارفعتش أي فاتورة.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>الملف</th><th>المورد</th><th>الإجمالي</th><th>الحالة</th></tr></thead>
          <tbody>
            {d.docs.map((x) => (
              <tr key={x.id}>
                <td><Link href={`/app/erp/expenses/${x.id}`}>{x.fileName}</Link><div className="muted small">{x.branchName} · {x.createdBy}</div></td>
                <td>{x.reading?.supplierName || "—"}</td>
                <td>{x.reading?.total ? money(x.reading.total) : "—"}</td>
                <td><span className={`badge ${x.status === "posted" ? "completed" : ""}`}>{STATUS_AR[x.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      <h2>سجّل مصروف من غير ملف</h2>
      <form action={recordExpenseAction} className="card">
        <input type="hidden" name="formKey" value={randomUUID()} />
        {branchSelect}
        <label>التاريخ<input type="date" name="date" required max={d.today} defaultValue={d.today} /></label>
        <label>اتدفع لمين<input name="supplierName" required maxLength={120} placeholder="مثال: شركة الكهرباء" /></label>
        <label>رقم الإيصال (اختياري)<input name="supplierRef" maxLength={60} /></label>
        <label>نوع المصروف
          <select name="accountCode" defaultValue="5101">{d.accounts.map((a) => <option key={a.code} value={a.code}>{a.nameAr}</option>)}</select>
        </label>
        <label>المبلغ قبل الضريبة بالجنيه<input name="subtotal" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" required /></label>
        <label>ضريبة القيمة المضافة بالجنيه (لو موجودة)<input name="tax" type="text" data-number="" inputMode="decimal" min={0} step="0.01" defaultValue="0" /></label>
        <label>اتدفع من<select name="paidFrom" defaultValue="cash"><option value="cash">الخزنة (كاش)</option><option value="bank">البنك</option></select></label>
        <OverdrawField show={d.canOverdraw} />
        <label>ملاحظة<input name="description" maxLength={500} /></label>
        <button type="submit">سجّل المصروف</button>
      </form>

      <h2>آخر المصروفات</h2>
      {d.expenses.length === 0 ? <p className="muted">مفيش مصروفات متسجّلة.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>التاريخ</th><th>اتدفع لـ</th><th>النوع</th><th>الإجمالي</th></tr></thead>
          <tbody>
            {d.expenses.map((x) => (
              <tr key={x.id}>
                <td>{x.date}</td>
                <td>{x.supplierName}{x.supplierRef ? <span className="muted small"> · {x.supplierRef}</span> : null}{x.fromDocument ? <span className="badge">من فاتورة</span> : null}</td>
                <td>{x.accountName}</td>
                <td>{money(x.total)}<div className="muted small">{x.paidFrom === "cash" ? "كاش" : "بنك"}</div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </>
  );
}
