import { randomUUID } from "node:crypto";
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getReturn } from "@/modules/returns/service";
import { documentBrand } from "@/server/kernel/document";
import { Flash } from "../../../flash";
import { count, errorMessage, money, requireSession } from "../../../lib";
import { PrintButton } from "../../../print-button";
import { DocumentSheet } from "../../document-sheet";
import { ErpNav } from "../../erp-nav";
import { OverdrawField } from "../../overdraw-field";
import { refundAction, returnCreditAction, returnStepAction } from "../actions";
import { CONDITION_AR, RETURN_KIND_AR, RETURN_STATUS_AR } from "../labels";

const METHOD: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل" };

function Step({ id, step, label, secondary, note }: { id: string; step: string; label: string; secondary?: boolean; note?: string }) {
  return (
    <form action={returnStepAction} className="row">
      <input type="hidden" name="returnId" value={id} />
      <input type="hidden" name="step" value={step} />
      {note && <input name="note" placeholder={note} required={step === "reject"} minLength={step === "reject" ? 3 : undefined} />}
      <button className={secondary ? "secondary" : undefined}>{label}</button>
    </form>
  );
}

export default async function ReturnPage({ params, searchParams }: { params: Promise<{ returnId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { returnId } = await params;
  const flash = await searchParams;
  const { user, org } = await requireSession();
  let r;
  try {
    r = await withOrg(user.id, org.id, async (tx, ctx) => ({ ...(await getReturn(tx, ctx, returnId)), canOverdraw: ctx.access.grants.has("payment.overdraw"), brand: await documentBrand(tx, "return", returnId) }));
  } catch (e) {
    return <><ErpNav /><section className="card"><p>{errorMessage(e)}</p><Link href="/app/erp/returns">ارجع للمرتجعات</Link></section></>;
  }
  // What is still to be settled: the return, less what it took off the debt of the invoice, what was paid back and what was kept as credit.
  const left = r.kind === "supplier" ? r.total - r.refunded : r.status === "posted" ? r.owedBack : r.total;
  return (
    <>
      <div className="no-print"><ErpNav /></div>
      <Flash {...flash} />
      <div className="no-print">
        <h2>{RETURN_KIND_AR[r.kind]} <bdi dir="ltr">{r.number}</bdi> <span className="badge">{RETURN_STATUS_AR[r.status]}</span></h2>
        <p>عن <bdi dir="ltr">{r.sourceNumber}</bdi>{r.partyName ? ` · ${r.partyName}` : ""} · عمله {r.createdBy}{r.approvedBy ? ` · اعتمده ${r.approvedBy}` : ""}</p>
        <p>السبب: {r.reason}{r.reviewNote ? ` · ملاحظة المراجعة: ${r.reviewNote}` : ""}</p>
        <table className="table">
          <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>قبل الضريبة</th><th>الضريبة</th>{r.kind !== "supplier" && <th>الحالة</th>}</tr></thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.id}>
                <td>{l.itemName}</td><td>{count(l.qty)} {l.unit}</td><td>{money(l.unitPrice)}</td><td>{money(l.subtotal)}</td><td>{money(l.tax)}</td>
                {r.kind !== "supplier" && (
                  <td>
                    {CONDITION_AR[l.condition ?? "inspect"]}
                    {r.can.review && ["draft", "pending_review", "approved"].includes(r.status) && (
                      <form action={returnStepAction} className="row small">
                        <input type="hidden" name="returnId" value={r.id} /><input type="hidden" name="step" value="condition" /><input type="hidden" name="lineId" value={l.id} />
                        <select name="condition" defaultValue={l.condition ?? "inspect"} aria-label="حالة الصنف بعد الفحص">
                          <option value="inspect">محتاج فحص</option><option value="sellable">سليم ويتباع تاني</option><option value="damaged">تالف</option>
                        </select>
                        <button className="secondary">احفظ</button>
                      </form>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p><strong>الإجمالي: {money(r.total)}</strong>{r.status === "posted" ? ` · اترد ${money(r.refunded)} · المتبقي ${money(left)}` : " (تقديري لحد الترحيل)"}</p>
        {r.status === "posted" && r.kind !== "supplier" && (r.settled > 0 || r.credited > 0) && (
          <p className="small" role="status">
            {r.settled > 0 && <>اتخصم من اللي على العميل في الفاتورة: <strong>{money(r.settled)}</strong>. </>}
            {r.credited > 0 && <>رصيد مشتريات للعميل بموافقته: <strong>{money(r.credited)}</strong>. </>}
            {left > 0 ? <>لسه مستحق للعميل: <strong>{money(left)}</strong>.</> : "مفيش مبلغ مستحق للعميل عن المرتجع ده."}
          </p>
        )}
        {r.status !== "posted" && r.kind !== "supplier" && <p className="muted small">لو الفاتورة لسه عليها مبلغ، المرتجع بيتخصم منه الأول، والباقي بس هو اللي بيترد للعميل.</p>}

        <div className="booking-actions">
          {r.status === "draft" && r.can.edit && <Step id={r.id} step="submit" label="ابعت للمراجعة" />}
          {(r.status === "draft" || r.status === "pending_review") && (r.can.edit || r.can.review) && <Step id={r.id} step="cancel" label="إلغاء المرتجع" secondary />}
          {r.status === "pending_review" && r.can.review && <Step id={r.id} step="approve" label="اعتمد" note="ملاحظة (اختياري)" />}
          {(r.status === "pending_review" || r.status === "approved") && r.can.review && <Step id={r.id} step="reject" label="ارفض" secondary note="سبب الرفض" />}
          {r.status === "approved" && r.can.review && (r.postingEnabled
            ? <Step id={r.id} step="post" label="رحّل للمخزون والحسابات" />
            : <p className="muted small">المرتجع معتمد، لكن الترحيل متوقف لحد ما سياسة المرتجعات تتعتمد.</p>)}
          {r.status === "posted" && r.can.refund && left > 0 && (
            <form action={refundAction} className="row">
              <input type="hidden" name="returnId" value={r.id} />
              <input type="hidden" name="formKey" value={randomUUID()} />
              <label>{r.kind === "supplier" ? "استلمنا من المورد" : "رد للعميل"}<input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" max={left / 100} defaultValue={left / 100} /></label>
              <select name="method" defaultValue="cash" aria-label="طريقة الرد"><option value="cash">كاش</option><option value="card">كارت</option><option value="transfer">تحويل</option></select>
              <OverdrawField show={r.canOverdraw} />
              <button>سجّل الرد</button>
              {r.kind === "pos_sale" && <p className="muted small full">الرد الكاش بيتصرف من درج الكاشير اللي اتباعت منه البيعة: لازم ورديته تكون مفتوحة والدرج فيه المبلغ. غير كده رد بتحويل.</p>}
            </form>
          )}
          {r.status === "posted" && r.kind !== "supplier" && r.can.refund && left > 0 && r.credited === 0 && r.partyName && (
            <form action={returnCreditAction} className="row return-credit">
              <input type="hidden" name="returnId" value={r.id} />
              <label>أو يفضل رصيد مشتريات للعميل (جنيه)<input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" max={left / 100} defaultValue={left / 100} /></label>
              <label className="row"><input type="checkbox" name="customerAgreed" required /> العميل موافق، وده اختياره (حقه يستلم المبلغ)</label>
              <button className="secondary">سجّله رصيد مشتريات</button>
            </form>
          )}
        </div>
        {r.refunds.length > 0 && (
          <ul className="small">{r.refunds.map((f, i) => <li key={i}>{new Date(f.paidAt).toLocaleDateString("ar-EG")} · {METHOD[f.method] ?? f.method} · {money(f.amount)} · {f.paidBy}</li>)}</ul>
        )}
      </div>
      {r.snapshot && (
        <>
          <div className="row no-print"><PrintButton label="اطبع الإشعار أو احفظه PDF" /></div>
          <DocumentSheet doc={r.snapshot} rebuilt={false} brand={r.brand} />
        </>
      )}
    </>
  );
}
