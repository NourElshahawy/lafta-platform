import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { localDate } from "@/server/kernel/time";
import { fundsOverview, listBalanceExceptions } from "@/modules/treasury/service";
import { bankRefundConflicts } from "@/modules/billing/money-back";
import { getOrganization } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { ifAllowed, money, requireSession } from "../../lib";
import { ErpNav } from "../erp-nav";
import { bankStatementAction, fundsSettingsAction, reviewExceptionAction } from "./actions";

const SOURCE_AR: Record<string, string> = {
  supplier_payment: "سداد مورد", expense: "مصروف", fixed_asset: "شراء أصل", payroll_payment: "صرف رواتب", refund: "رد فلوس مرتجع",
};
const STATUS_AR = { pending_review: "مستني مراجعة", accepted: "مقبول", questioned: "عليه ملاحظة" } as const;
const ACCOUNT_AR: Record<string, string> = { "1101": "الخزنة", "1102": "البنك" };
const REASON_AR: Record<string, string> = {
  not_registered: "رقمه مكرر مع رد أو تصحيح قبله",
  same_as_earlier: "رقمه هو نفس رقم تحويل قبله لو اتشالت الحروف المخفية",
  characters_not_accepted: "رقمه فيه حروف أو رموز مخفية أو مش مقبولة دلوقتي (اتساب زي ما هو)",
  amount_not_parts: "مبلغ التحويل مش مساوي للأجزاء اللي رجعت بيه",
};

export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await ifAllowed(withOrg(user.id, org.id, async (tx, ctx) => ({
    o: await fundsOverview(tx, ctx),
    exceptions: await listBalanceExceptions(tx, ctx),
    refConflicts: await bankRefundConflicts(tx, ctx),
    today: localDate(new Date(), (await getOrganization(tx)).timezone),
    canEnter: can(ctx.access, "journal.create"),
    canReview: can(ctx.access, "journal.approve"),
    canSettings: can(ctx.access, "org.manage"),
  })));
  if (!d) return (<><ErpNav /><p className="muted" data-denied="treasury">أرصدة الخزنة والبنك على مستوى الشركة كلها، ومحتاجة صلاحية الاطلاع على القيود للشركة كلها مش لفرع واحد.</p></>);
  const st = d.o.statement;
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>الخزنة والبنك</h2>
      {d.refConflicts.length > 0 && (
        <section className="card" data-ref-conflicts={d.refConflicts.length}>
          <h3>تحويلات رد للعملاء محتاجة مراجعة يدوية</h3>
          <p className="small">الردود دي اتسجّلت قبل القواعد الحالية لرقم التحويل: ممكن يكون تحويل واحد اتسجّل حركتين في البنك، أو رقمه فيه حروف مخفية، أو مبلغه مش مطابق. النظام ماغيّرش ولا مسح فيها حاجة. راجعها مع كشف البنك والمحاسب.</p>
          <ul className="small">
            {d.refConflicts.map((c) => (
              <li key={c.sourceId + c.reason} data-reason={c.reason}>{c.source === "refund" ? "رد مرتجع" : "تصحيح فاتورة"} · {money(c.amount)} · مرجع التحويل: <bdi dir="ltr">{c.reference}</bdi> · {new Date(c.recordedAt).toLocaleDateString("ar-EG")} · {REASON_AR[c.reason]}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="stats">
        <div className="card stat"><div className="label">رصيد الخزنة في الدفاتر</div><div className="value">{money(d.o.cashBook)}</div></div>
        <div className="card stat"><div className="label">رصيد البنك في الدفاتر</div><div className="value">{money(d.o.bankBook)}</div></div>
        <div className="card stat">
          <div className="label">رصيد البنك الحقيقي (من الكشف)</div>
          {st ? (
            <>
              <div className="value">{money(st.balance)}</div>
              <p className="small">حسب كشف البنك يوم <bdi dir="ltr">{st.date}</bdi>. الدفاتر في نفس اليوم: {money(st.bookOnDate)}.</p>
              <p className={st.difference === 0 ? "small" : "small error"}>
                {st.difference === 0 ? "مطابق للدفاتر." : `الفرق: ${money(Math.abs(st.difference))} ${st.difference < 0 ? "البنك أقل من الدفاتر" : "البنك أكتر من الدفاتر"}. راجعه مع المحاسب (مصاريف بنك، تحويل لسه ماوصلش، شيك لسه ماتصرفش).`}
              </p>
            </>
          ) : <p className="muted small">لسه محدش سجّل رصيد من كشف البنك.</p>}
        </div>
      </div>
      <p className="muted small">
        رصيد الدفاتر هو اللي السيستم حاسبه من القيود. الرصيد الحقيقي هو اللي في كشف البنك، وبيتكتب بإيد المحاسب، ومابيغيّرش القيود.
        أي دفعة أكبر من رصيد الدفاتر بتترفض للموظف العادي.
        {d.o.policy === "never"
          ? " الشركة مش سامحة بالصرف بالزيادة لأي حد."
          : " اللي عنده صلاحية «الصرف بأكتر من رصيد الخزنة أو البنك» (المالك افتراضيًا) يقدر يكمّل، والدفعة بتظهر هنا لحد تاني يراجعها."}
      </p>

      <h3>مدفوعات عدّت الرصيد</h3>
      {d.exceptions.length === 0 ? <p className="muted">مفيش.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>اليوم</th><th>من</th><th>النوع</th><th>المبلغ</th><th>الرصيد قبلها</th><th>السبب</th><th>مين</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {d.exceptions.map((x) => (
              <tr key={x.id}>
                <td><bdi dir="ltr">{x.createdAt.slice(0, 10)}</bdi></td><td>{ACCOUNT_AR[x.accountCode]}</td><td>{SOURCE_AR[x.sourceType] ?? x.sourceType}</td>
                <td>{money(x.amount)}</td><td>{money(x.balanceBefore)}</td><td>{x.reason}</td><td>{x.createdBy}</td>
                <td><span className="badge">{STATUS_AR[x.status]}</span>{x.reviewNote ? <div className="small">{x.reviewNote} ({x.reviewedBy})</div> : null}</td>
                <td>
                  {d.canReview && x.status === "pending_review" && (
                    <form action={reviewExceptionAction} className="row">
                      <input type="hidden" name="exceptionId" value={x.id} />
                      <input name="note" placeholder="ملاحظة" aria-label="ملاحظة المراجعة" />
                      <button type="submit" name="decision" value="accepted">مقبول</button>
                      <button type="submit" name="decision" value="questioned" className="secondary">عليه ملاحظة</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {d.canEnter && (
        <form action={bankStatementAction} className="card stack">
          <h3>سجّل رصيد البنك من الكشف</h3>
          <label>تاريخ الكشف<input name="statementDate" type="date" defaultValue={d.today} max={d.today} required /></label>
          <label>الرصيد بالجنيه (بالسالب لو الحساب مكشوف)<input name="balance" inputMode="decimal" required /></label>
          <label>ملاحظة<input name="note" maxLength={300} /></label>
          <button type="submit">سجّل</button>
        </form>
      )}
      {d.o.history.length > 1 && (
        <details className="card"><summary>أرصدة الكشوف اللي فاتت</summary>
          <ul>{d.o.history.map((h) => <li key={h.enteredAt}><bdi dir="ltr">{h.date}</bdi>: {money(h.balance)} — {h.enteredBy}{h.note ? ` (${h.note})` : ""}</li>)}</ul>
        </details>
      )}

      {d.canSettings && (
        <form action={fundsSettingsAction} className="card stack">
          <h3>سياسة الصرف بأكتر من الرصيد</h3>
          <p className="muted small">ده قرار محاسب: هل ينفع أصلًا الصرف بأكتر من الرصيد اللي في الدفاتر؟ لحد ما يتقرر، المسموح هو صاحب الصلاحية بس ومع مراجعة.</p>
          <label className="row"><input type="radio" name="overdrawPolicy" value="with_permission" defaultChecked={d.o.policy === "with_permission"} /> صاحب الصلاحية بس، والدفعة تتراجع</label>
          <label className="row"><input type="radio" name="overdrawPolicy" value="never" defaultChecked={d.o.policy === "never"} /> ممنوع لأي حد</label>
          <button type="submit">احفظ</button>
        </form>
      )}
    </>
  );
}
