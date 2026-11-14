// The manager's inbox (ERP phase 2, slice D): operations a cashier prepared and may not complete
// alone. Each is read and decided here, from the manager's own account; nothing is posted by a
// decision: an approval lets the cashier run that one operation, a refusal leaves their draft.
import { withOrg } from "@/server/kernel/db";
import { APPROVAL_MINUTES, NEED_AR, approvalInbox, type RequestView } from "@/modules/approvals/service";
import { Flash } from "../../flash";
import { clock, ifAllowed, money, requireSession } from "../../lib";
import { ErpNav } from "../erp-nav";
import { decideApprovalAction } from "../advanced-actions";

const METHOD: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل", credit: "آجل" };
const STATE: Record<RequestView["state"], string> = { pending: "مستني", approved: "اتوافق عليه (لسه ماتنفّذش)", rejected: "اترفض", cancelled: "اتلغى", used: "اتنفّذ", expired: "وقته خلص" };
const BLOCKED: Record<string, string> = {
  self: "ده طلبك انت: لازم مدير تاني يراجعه.",
  not_manager: "مش مدير الكاشير في الفرع ده.",
  "sale.credit": "محتاج صلاحية البيع بالآجل في الفرع ده علشان توافق عليه.",
  "payment.collect": "محتاج صلاحية التحصيل في الفرع ده علشان توافق عليه.",
};

function What({ r }: { r: RequestView }) {
  const s = r.summary;
  return (
    <>
      <p>
        <strong>{s.kind === "sale" ? "بيع" : "تحصيل"}</strong> · العميل: <strong>{s.customerName ?? "من غير عميل"}</strong> · الإجمالي <strong>{money(s.total)}</strong>
        {s.kind === "sale" && <> · الدفع: {METHOD[s.method] ?? s.method}</>}
      </p>
      <ul className="small">{s.lines.map((l, i) => <li key={i}>{l.text} · {money(l.amount)}</li>)}</ul>
      <p className="small">
        {s.kind === "sale" && s.method === "credit" && <>هيتسجّل على العميل <strong>{money(s.due)}</strong>{s.dueDate ? <> لحد <bdi dir="ltr">{s.dueDate}</bdi></> : " من غير ميعاد سداد"}. </>}
        {s.paidNow > 0 && <>فلوس هتتاخد دلوقتي: <strong>{money(s.paidNow)}</strong>{s.paidMethod ? ` (${METHOD[s.paidMethod] ?? s.paidMethod})` : ""}. </>}
        {s.creditUsed > 0 && <>هيتخصم من رصيد مشتريات العميل: <strong>{money(s.creditUsed)}</strong>. </>}
        {s.kind === "collection" && <>هيفضل على الفاتورة {money(s.due)}. </>}
      </p>
    </>
  );
}

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const flash = await searchParams;
  const { user, org } = await requireSession();
  const d = await ifAllowed(withOrg(user.id, org.id, async (tx, ctx) => ({
    ...(await approvalInbox(tx, ctx)),
    tz: (await tx.query<{ timezone: string }>("SELECT timezone FROM organizations WHERE id = app_current_org()")).rows[0]!.timezone,
  })));
  if (!d) return (<><ErpNav /><h2>موافقات المدير</h2><p className="empty" data-denied="approvals">الصفحة دي لمدير الكاشير. لو محتاجها اطلبها من صاحب الشركة.</p></>);
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>موافقات المدير</h2>
      <p className="muted">عمليات جهّزها كاشير ومش من صلاحياته يكمّلها لوحده. الموافقة لعملية واحدة بالظبط زي ما هي قدامك، ومابتدّيش الكاشير أي صلاحية دايمة. لو اتغيّر فيها حاجة بعد موافقتك بتبطل.</p>

      <h3>مستنية ردّك ({d.waiting.length})</h3>
      {d.waiting.length === 0 ? <p className="empty">مفيش طلبات مستنية.</p> : d.waiting.map((r) => (
        <section key={r.id} className="card approval" aria-label={`طلب من ${r.requesterName}`}>
          <p className="small muted">طلب من <strong>{r.requesterName}</strong> · {r.branchName} · {clock(r.createdAt, d.tz)} · صالح للرد لحد {clock(r.expiresAt, d.tz)}</p>
          <p><strong>المطلوب الموافقة عليه:</strong> {r.needs.map((n) => NEED_AR[n]).join(" + ")}</p>
          <What r={r} />
          {r.blocked ? <p className="flash error">{BLOCKED[r.blocked]}</p> : (
            <form action={decideApprovalAction} className="row">
              <input type="hidden" name="requestId" value={r.id} />
              <label>ملاحظة (مطلوبة لو هترفض)<input name="note" maxLength={300} /></label>
              <button type="submit" name="decision" value="approve" className="primary">وافق على العملية دي</button>
              <button type="submit" name="decision" value="reject" className="secondary">ارفض</button>
            </form>
          )}
          {!r.blocked && <p className="muted small">بعد الموافقة قدام الكاشير {APPROVAL_MINUTES} دقيقة ينفّذها من حسابه.</p>}
        </section>
      ))}

      {d.recent.length > 0 && (
        <>
          <h3>آخر الطلبات</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>الوقت</th><th>الكاشير</th><th>العميل</th><th>العملية</th><th>الإجمالي</th><th>الحالة</th><th>اللي ردّ</th></tr></thead>
              <tbody>
                {d.recent.map((r) => (
                  <tr key={r.id}>
                    <td>{clock(r.createdAt, d.tz)}</td><td>{r.requesterName}</td><td>{r.summary.customerName ?? "—"}</td>
                    <td>{r.summary.kind === "sale" ? "بيع" : "تحصيل"} · {r.needs.map((n) => NEED_AR[n]).join(" + ")}</td>
                    <td>{money(r.summary.total)}</td><td>{STATE[r.state]}{r.note ? ` · ${r.note}` : ""}</td><td>{r.decidedByName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
