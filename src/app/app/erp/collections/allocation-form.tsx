"use client";

// One customer's payment and how it is split over what they owe (ERP phase 2, slice B).
// The split is SUGGESTED (due first, then issued first: modules/collections/allocate.ts) as the
// amount is typed, and every part can be changed before confirming. Display and convenience
// only: the server checks the customer, the invoices, each amount and the total again.
import { useState } from "react";
import { suggestAllocation, type OpenInvoice } from "@/modules/collections/allocate";
import { toLatin } from "../../shell/digits";
import { recordReceiptAction } from "./actions";

const fmt = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 });
const pounds = (piasters: number) => `${fmt.format(piasters / 100)} جنيه`;
/** Piasters from what was typed; NaN when it is not an amount (the field itself says so and blocks the form). */
const piasters = (v: string): number => { const t = toLatin(v).trim(); if (t === "") return 0; return /^\d+(\.\d{0,2})?\.?$|^\.\d{1,2}$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN; };
const typed = (p: number) => (p % 100 === 0 ? String(p / 100) : (p / 100).toFixed(2));

export function AllocationForm({ customerId, branchId, branchName, invoices, drawers, formKey, initialAmount, initialMethod }: {
  customerId: string; branchId: string; branchName: string;
  invoices: (OpenInvoice & { source: string })[];
  drawers: { sessionId: string; registerName: string }[];
  formKey: string; initialAmount: string; initialMethod: string;
}) {
  const totalDue = invoices.reduce((a, i) => a + i.due, 0);
  const fill = (amountText: string): Record<string, string> => {
    const a = piasters(amountText);
    const s = suggestAllocation(invoices, Number.isNaN(a) ? 0 : a);
    return Object.fromEntries(s.allocations.map((x) => [x.invoiceId, typed(x.amount)]));
  };
  const [amount, setAmount] = useState(initialAmount);
  const [split, setSplit] = useState<Record<string, string>>(() => fill(initialAmount));
  const [edited, setEdited] = useState(false);
  const [method, setMethod] = useState(["cash", "card", "transfer"].includes(initialMethod) ? initialMethod : "cash");

  const amountP = piasters(amount);
  const parts = invoices.map((i) => ({ i, p: piasters(split[i.id] ?? "") }));
  const splitP = parts.reduce((a, x) => a + (Number.isNaN(x.p) ? 0 : x.p), 0);
  const over = parts.filter((x) => !Number.isNaN(x.p) && x.p > x.i.due);
  const bad = Number.isNaN(amountP) || parts.some((x) => Number.isNaN(x.p));
  const diff = Number.isNaN(amountP) ? 0 : amountP - splitP;
  const excess = !Number.isNaN(amountP) && amountP > totalDue ? amountP - totalDue : 0;
  const [agreed, setAgreed] = useState(false);
  // An excess can be kept only when every invoice is paid in full by this payment and the customer said yes.
  const allPaid = splitP === totalDue && over.length === 0;
  const keep = excess > 0 && allPaid ? excess : 0;
  const ready = !bad && amountP > 0 && over.length === 0 && (excess === 0 ? diff === 0 : keep > 0 && agreed);

  const onAmount = (v: string) => { setAmount(v); setAgreed(false); if (!edited) setSplit(fill(v)); };
  const suggestAgain = () => { setEdited(false); setSplit(fill(amount)); };

  return (
    <form action={recordReceiptAction} className="stack collect-form">
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="branchId" value={branchId} />
      <input type="hidden" name="formKey" value={formKey} />
      <div className="field-grid">
        <label>المبلغ اللي دفعه العميل (جنيه)
          <input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" required value={amount} onChange={(e) => onAmount(e.target.value)} placeholder={`عليه ${typed(totalDue)}`} />
        </label>
        <label>طريقة الدفع
          <select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="cash">كاش</option><option value="card">كارت (تسجيل بس)</option><option value="transfer">تحويل</option>
          </select>
        </label>
        {method === "cash" && drawers.length > 0 && (
          <label className="wide">الكاش دخل فين؟
            <select name="posSessionId" defaultValue={drawers.length === 1 ? drawers[0]!.sessionId : ""}>
              <option value="">خزنة المحل (مش درج كاشير)</option>
              {drawers.map((d) => <option key={d.sessionId} value={d.sessionId}>درج {d.registerName} (الوردية المفتوحة)</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="table-wrap">
        <table className="table collect-table form-lines">
          <caption className="small muted">التوزيع المقترح: الفاتورة اللي ميعادها أقرب الأول، ولو مفيش ميعاد بيتحسب من تاريخ الفاتورة. تقدر تغيّر أي رقم قبل التأكيد.</caption>
          <thead><tr><th>الفاتورة</th><th>تاريخها</th><th>ميعاد السداد</th><th>الباقي عليها</th><th>من الدفعة دي (جنيه)</th><th>هيفضل</th></tr></thead>
          <tbody>
            {parts.map(({ i, p }) => (
              <tr key={i.id}>
                <td data-label="الفاتورة"><bdi dir="ltr">{i.number}</bdi> <span className="muted small">{i.source}</span></td>
                <td data-label="تاريخها"><bdi dir="ltr">{i.issueDate}</bdi></td>
                <td data-label="ميعاد السداد">{i.dueDate ? <bdi dir="ltr">{i.dueDate}</bdi> : <span className="muted">من غير ميعاد</span>}</td>
                <td data-label="الباقي عليها">{pounds(i.due)}</td>
                <td data-label="من الدفعة دي (جنيه)">
                  <input name={`alloc_${i.id}`} type="text" data-number="" inputMode="decimal" min={0} max={i.due / 100} step="0.01" aria-label={`من الدفعة لفاتورة ${i.number}`}
                    value={split[i.id] ?? ""} placeholder="0" onChange={(e) => { setEdited(true); setSplit((s) => ({ ...s, [i.id]: e.target.value })); }} />
                </td>
                <td data-label="هيفضل">{Number.isNaN(p) ? "—" : p > i.due ? <span className="error">أكتر من الباقي</span> : pounds(i.due - p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className={`collect-sum ${ready ? "ok" : ""}`} role="status">
        <span>المبلغ <strong>{Number.isNaN(amountP) ? "—" : pounds(amountP)}</strong></span>
        <span>الموزّع على الفواتير <strong>{pounds(splitP)}</strong></span>
        <span>{diff === 0 ? "التوزيع مظبوط" : keep > 0 ? <>زيادة عن كل اللي عليه <strong>{pounds(keep)}</strong></> : diff > 0 ? <>لسه ماتوزّعش <strong>{pounds(diff)}</strong></> : <>الموزّع زايد <strong>{pounds(-diff)}</strong></>}</span>
        <span>هيفضل على العميل في {branchName} <strong>{pounds(Math.max(0, totalDue - splitP))}</strong></span>
      </p>
      {excess > 0 && (
        <div className="card excess" role="group" aria-label="زيادة عن المستحق">
          <p><strong>المبلغ أكبر من كل اللي على العميل بـ {pounds(excess)}.</strong> الزيادة مابتتسجّلش على أي فاتورة. اسأل العميل:</p>
          <ul className="small">
            <li><strong>مش موافق يسيبها؟</strong> اكتب المبلغ المستحق بس ({typed(totalDue)}) ورجّعله الباقي دلوقتي. مفيش رصيد بيتسجّل.</li>
            <li><strong>موافق تفضل رصيد مشتريات عنده؟</strong> علّم على الموافقة تحت. الرصيد بيتستخدم في مشترياته الجاية ومابيتصرفش كاش من الكاشير.</li>
          </ul>
          {allPaid ? (
            <label className="row"><input type="checkbox" name="customerAgreed" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> العميل موافق إن {pounds(excess)} تفضل رصيد مشتريات عنده.</label>
          ) : <p className="muted small">الزيادة بتتحسب بعد ما كل فواتيره تاخد الباقي عليها بالكامل. استخدم «رجّع الاقتراح».</p>}
        </div>
      )}
      {edited && <p className="muted small">غيّرت التوزيع المقترح. <button type="button" className="ghost" onClick={suggestAgain}>رجّع الاقتراح</button></p>}
      <div className="row">
        <button className="primary big" disabled={!ready}>تأكيد التحصيل</button>
        {!ready && amountP > 0 && !bad && <span className="muted small">{excess > 0 ? "الزر بيشتغل بعد موافقة العميل على الزيادة، أو لما تكتب المبلغ المستحق بس." : "الزر بيشتغل لما مجموع التوزيع يساوي المبلغ ومفيش فاتورة واخدة أكتر من الباقي عليها."}</span>}
      </div>
    </form>
  );
}
