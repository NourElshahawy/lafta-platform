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
import { backPartsText, sourceText } from "../../back-parts";
import { TRANSFER_REF_HINT_AR, TRANSFER_REF_PATTERN } from "@/modules/billing/transfer-ref";

const METHOD: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل", original: "بنفس طريقة التحصيل" };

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
        <div className="table-wrap"><table className="table">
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
        </table></div>
        <p><strong>الإجمالي: {money(r.total)}</strong>{r.status === "posted" ? ` · اترد ${money(r.refunded)} · المتبقي ${money(left)}` : " (تقديري لحد الترحيل)"}</p>
        {r.status === "posted" && r.kind !== "supplier" && (r.settled > 0 || r.credited > 0) && (
          <p className="small" role="status">
            {r.settled > 0 && <>اتخصم من اللي على العميل في الفاتورة: <strong>{money(r.settled)}</strong>. </>}
            {r.credited > 0 && <>رصيد مشتريات للعميل: <strong>{money(r.credited)}</strong>{r.keptParts.length > 0 ? " (منهم بموافقته بدل الاسترداد: " + money(r.keptParts.reduce((a, p) => a + p.amount, 0)) + ")" : ""}. </>}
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
          {r.status === "posted" && r.kind === "supplier" && r.can.refund && left > 0 && (
            <form action={refundAction} className="row">
              <input type="hidden" name="returnId" value={r.id} />
              <input type="hidden" name="formKey" value={randomUUID()} />
              <label>استلمنا من المورد<input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" max={left / 100} defaultValue={left / 100} /></label>
              <select name="method" defaultValue="cash" aria-label="طريقة الاستلام"><option value="cash">كاش</option><option value="card">كارت</option><option value="transfer">تحويل</option></select>
              <button>سجّل الاستلام</button>
            </form>
          )}
          {/* A customer's money goes back the way it was collected. The server breaks the amount down by what was
              really collected for this sale, newest first, and refuses the whole refund when a part cannot go
              back that way. Nobody picks a way here. */}
          {r.status === "posted" && r.kind !== "supplier" && r.can.refund && left > 0 && (
            <form action={refundAction} className="row return-refund">
              <input type="hidden" name="returnId" value={r.id} />
              <input type="hidden" name="formKey" value={randomUUID()} />
              <fieldset className="full back-choice">
                <legend>المبلغ بيرجع للعميل بنفس الطريقة اللي اتحصّل بيها (الأحدث أولًا). لو رديت {money(left)} كلهم:</legend>
                <ul className="small back-sources">
                  {r.backPlan.map((s, i) => <li key={i} data-way={s.way}>{money(s.amount)} · {sourceText(s, "رد")}</li>)}
                </ul>
              </fieldset>
              <label>رد للعميل<input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" max={left / 100} defaultValue={left / 100} /></label>
              {r.backPlan.some((s) => s.way === "transfer") && (
                <>
                  <label className="row"><input type="checkbox" name="transferSent" /> أؤكد إني حوّلت للعميل من البنك المبلغ اللي هيرجع بتحويل. التسجيل هنا مش تحويل</label>
                  <label>رقم التحويل أو مرجعه من البنك<input name="transferRef" maxLength={100} pattern={TRANSFER_REF_PATTERN} title={TRANSFER_REF_HINT_AR} dir="ltr" /><span className="muted small">{TRANSFER_REF_HINT_AR}</span></label>
                </>
              )}
              <OverdrawField show={r.canOverdraw} />
              <button>سجّل الرد</button>
            </form>
          )}
          {r.status === "posted" && r.kind !== "supplier" && r.can.refund && left > 0 && r.keptParts.length === 0 && r.partyName && (
            <form action={returnCreditAction} className="row return-credit">
              <input type="hidden" name="returnId" value={r.id} />
              <label>أو يفضل رصيد مشتريات للعميل (جنيه)<input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" max={left / 100} defaultValue={left / 100} /></label>
              <label className="row"><input type="checkbox" name="customerAgreed" required /> العميل موافق، وده اختياره (حقه يستلم المبلغ)</label>
              <button className="secondary">سجّله رصيد مشتريات</button>
            </form>
          )}
        </div>
        {r.refunds.length > 0 && (
          <ul className="small" data-refunds="">{r.refunds.map((f, i) => (
            <li key={i}>
              {new Date(f.paidAt).toLocaleDateString("ar-EG")} · {METHOD[f.method] ?? f.method} · {money(f.amount)} · {f.paidBy}
              {f.parts.length > 0 && <>: {backPartsText(f.parts)}</>}
              {f.transferRef && <> · مرجع التحويل: <bdi dir="ltr">{f.transferRef}</bdi></>}
            </li>
          ))}</ul>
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
