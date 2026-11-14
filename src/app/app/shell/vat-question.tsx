// The one tax question a company answers before its first sale document (ERP-TAX-STATUS-2026-11-14):
// is it registered for VAT or not. Shown where selling starts while the answer is missing, and in
// the company's settings to change it. Only the owner (org.manage) answers; the action checks again.
import type { VatStatus } from "@/modules/tax/status";
import { VAT_STATUS_AR } from "@/modules/tax/status";
import { vatStatusAction } from "../settings/actions";

export function VatQuestion({ status, back, canAnswer }: { status: VatStatus; /** The page to return to. */ back: string; canAnswer: boolean }) {
  const unknown = status === "unknown";
  return (
    <section className={`card vat-question${unknown ? " needs-answer" : ""}`} aria-labelledby="vat-q">
      <h3 id="vat-q">{unknown ? "سؤال واحد قبل أول فاتورة: المحل مسجّل في ضريبة القيمة المضافة؟" : "ضريبة القيمة المضافة"}</h3>
      {!unknown && <p>الحالة دلوقتي: <strong>{VAT_STATUS_AR[status]}</strong>.</p>}
      <p className="muted small">
        لو مش مسجّل: فواتيرك بتطلع بسعر البيع من غير أي ضريبة قيمة مضافة. لو مسجّل: كل صنف بيتحسب عليه النسبة المكتوبة عليه.
        التسجيل في الضرايب عمومًا (بطاقة ضريبية) مش معناه إنك مسجّل في القيمة المضافة. لو مش متأكد اسأل محاسبك. الفواتير اللي طلعت قبل كده ما بتتغيّرش.
      </p>
      {canAnswer ? (
        <form action={vatStatusAction} className="vat-answers">
          <input type="hidden" name="back" value={back} />
          <button type="submit" name="status" value="not_registered" className={status === "not_registered" ? "" : "secondary"}>لا، مش مسجّل</button>
          <button type="submit" name="status" value="registered" className={status === "registered" ? "" : "secondary"}>أيوه، مسجّل</button>
        </form>
      ) : unknown ? <p className="muted">صاحب الشركة هو اللي بيجاوب على السؤال ده. البيع هيشتغل أول ما يجاوب.</p> : null}
    </section>
  );
}
