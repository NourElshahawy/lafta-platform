"use client";

// The lines of a cashier sale: one line to start, «إضافة صنف آخر» for more, each extra line can be
// removed, and the total is shown as the seller types (founder review of 2026-11-14). The fields keep
// the names the sale action reads (item_0, qty_0, disc_0, …), numbered in the order shown.
// Display only: prices, discounts, stock and tax are decided again on the server when the sale is made.
import { useEffect, useRef, useState } from "react";

import { toLatin } from "../../shell/digits";
import { requestSaleApprovalAction } from "../advanced-actions";

export interface SaleItem { id: string; name: string; price: number; /** What the till's stock place has; undefined for a service. */ available?: number }
export interface SaleLine { item: string; qty: string; disc: string }

const pounds = (piasters: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(piasters / 100)} جنيه`;
const num = (v: string) => { const n = Number(toLatin(String(v))); return Number.isFinite(n) && n > 0 ? n : 0; };
let seq = 0;
const row = (l: SaleLine) => ({ ...l, key: ++seq });

/** How the sale is paid. A cashier who may not sell on credit sees cash and card only, as before. */
export interface SalePay {
  canCredit: boolean; canCollect: boolean; /** The company's date today (the earliest due date). */ today: string;
  method: "cash" | "card" | "credit"; paidNow: string; paidMethod: "cash" | "card"; dueDate: string;
  /** Purchase credit by customer id (piasters), for customers who have some; and what was asked for, as typed. */
  credits: Record<string, number>; useCredit: string;
  /** Fixed discount by customer id, in basis points, for customers who have one. Applied on the server from the customer's record. */
  discounts: Record<string, number>;
}

export function SaleLines({ items, initial, canDiscount, max, taxNote, pay }: {
  items: SaleItem[]; initial: SaleLine[]; canDiscount: boolean; max: number; /** Shown under the total for a VAT-registered company. */ taxNote: string | null;
  pay: SalePay;
}) {
  // Someone who may not sell on credit, take a payment or use a customer's credit may still
  // prepare it: the form then asks a manager to approve that one sale instead of selling.
  const [method, setMethod] = useState<SalePay["method"]>(pay.method);
  const [paidNow, setPaidNow] = useState(pay.paidNow);
  // The customer is chosen in the same form, above this component: follow that choice.
  const root = useRef<HTMLDivElement>(null);
  const [customer, setCustomer] = useState("");
  const [useCredit, setUseCredit] = useState(pay.useCredit);
  useEffect(() => {
    const select = root.current?.closest("form")?.elements.namedItem("customerId");
    if (!(select instanceof HTMLSelectElement)) return;
    setCustomer(select.value);
    // Another customer: their credit is theirs; nothing is carried over.
    const onChange = () => { setCustomer(select.value); setUseCredit(""); };
    select.addEventListener("change", onChange);
    return () => select.removeEventListener("change", onChange);
  }, []);
  const available = pay.credits[customer] ?? 0;
  const customerBp = pay.discounts[customer] ?? 0;
  const start = initial.filter((l) => l.item);
  const [rows, setRows] = useState(() => (start.length ? start : [{ item: "", qty: "1", disc: "" }]).map(row));
  const set = (key: number, patch: Partial<SaleLine>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const byId = new Map(items.map((i) => [i.id, i]));
  // The same arithmetic as the server: the cashier's discount plus the customer's fixed rate on the line, rounded half up.
  const lineTotal = (r: SaleLine) => {
    const it = byId.get(r.item);
    if (!it) return 0;
    const gross = Math.round(it.price * num(r.qty));
    return Math.max(0, gross - Math.round(num(r.disc) * 100) - Math.floor((gross * customerBp + 5000) / 10000));
  };
  const total = rows.reduce((a, r) => a + lineTotal(r), 0);
  const paid = Math.round(num(paidNow) * 100);
  const fromCredit = available > 0 ? Math.round(num(useCredit) * 100) : 0;
  const suggested = Math.min(available, total);
  const typed = (p: number) => (p % 100 === 0 ? String(p / 100) : (p / 100).toFixed(2));
  // What this sale needs that the seller does not hold. Shown, and the form's own «تأكيد البيع» gives way to a request.
  const needs = [
    ...(method === "credit" && !pay.canCredit ? ["البيع بالآجل"] : []),
    ...(!pay.canCollect && ((method === "credit" && paid > 0) || fromCredit > 0) ? [method === "credit" && paid > 0 ? "استلام الدفعة" : "استخدام رصيد العميل"] : []),
  ];
  useEffect(() => {
    const form = root.current?.closest("form");
    if (form) form.dataset.needsApproval = needs.length > 0 ? "1" : "0";
  }, [needs.length]);
  return (
    <div className="sale-lines" ref={root}>
      {rows.map((r, i) => {
        const it = byId.get(r.item);
        const short = it && it.available !== undefined && num(r.qty) > it.available;
        return (
          <div className="sale-line" key={r.key}>
            <label className="sale-item">{i === 0 ? "الصنف" : `الصنف ${i + 1}`}
              <select name={`item_${i}`} required={i === 0} value={r.item} onChange={(e) => set(r.key, { item: e.target.value })}>
                <option value="">اختار صنف</option>
                {items.map((x) => <option key={x.id} value={x.id}>{x.name} · {pounds(x.price)}{x.available === undefined ? "" : x.available > 0 ? ` · متاح ${new Intl.NumberFormat("ar-EG").format(x.available)}` : " · مفيش في المخزن"}</option>)}
              </select>
            </label>
            <label className="sale-qty">الكمية
              <input name={`qty_${i}`} type="text" data-number="" inputMode="decimal" min={0.001} step="any" value={r.qty} onChange={(e) => set(r.key, { qty: e.target.value })} />
            </label>
            {canDiscount && (
              <label className="sale-disc">خصم (جنيه)
                <input name={`disc_${i}`} type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="0" value={r.disc} onChange={(e) => set(r.key, { disc: e.target.value })} />
              </label>
            )}
            <span className="sale-line-total" aria-label="إجمالي الصنف">{it ? pounds(lineTotal(r)) : "—"}</span>
            {rows.length > 1 && <button type="button" className="ghost sale-remove" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`احذف الصنف ${i + 1}`}>حذف</button>}
            {short && <p className="error small full">الكمية أكبر من المتاح ({new Intl.NumberFormat("ar-EG").format(it!.available!)}).</p>}
          </div>
        );
      })}
      {rows.length < max && <button type="button" className="secondary sale-add" onClick={() => setRows((rs) => [...rs, row({ item: "", qty: "1", disc: "" })])}>+ إضافة صنف آخر</button>}
      {customerBp > 0 && <p className="sale-fixed-discount small" role="status">العميل ده له خصم ثابت <strong>{new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(customerBp / 100)}٪</strong> على كل صنف: متطبّق في الإجمالي.</p>}
      <p className="sale-total" role="status"><span>الإجمالي</span><strong>{pounds(total)}</strong></p>
      {taxNote && <p className="muted small">{taxNote}</p>}
      {available > 0 && (
        <div className="sale-credit" role="group" aria-label="رصيد مشتريات العميل">
          <p className="full"><strong>للعميل رصيد مشتريات {pounds(available)}.</strong> مابيتخصمش لوحده: اكتب المبلغ اللي العميل عايز يستخدمه، كله أو جزء منه.</p>
          {(
            <>
              <label>استخدم من الرصيد (جنيه){pay.canCollect ? "" : " · محتاج موافقة مدير"}
                <input name="useCredit" type="text" data-number="" inputMode="decimal" min={0} max={suggested / 100} step="0.01" placeholder="0 = من غير الرصيد" value={useCredit} onChange={(e) => setUseCredit(e.target.value)} />
              </label>
              {suggested > 0 && <button type="button" className="secondary" onClick={() => setUseCredit(typed(suggested))}>استخدم {pounds(suggested)} (المقترح)</button>}
              {fromCredit > 0 && (
                <p className="sale-owed full" role="status">
                  <span>هيتخصم من الرصيد <strong>{pounds(Math.min(fromCredit, suggested))}</strong></span>
                  <span>المطلوب من العميل دلوقتي <strong>{pounds(Math.max(0, total - fromCredit - (method === "credit" ? paid : 0)))}{method === "credit" ? " (آجل)" : ""}</strong></span>
                  <span>هيفضل له رصيد <strong>{pounds(Math.max(0, available - fromCredit))}</strong></span>
                </p>
              )}
            </>
          )}
        </div>
      )}
      <div className="sale-pay">
        <label>الدفع
          <select name="method" value={method} onChange={(e) => setMethod(e.target.value as SalePay["method"])}>
            <option value="cash">كاش</option>
            <option value="card">كارت (تسجيل بس)</option>
            <option value="credit">{pay.canCredit ? "آجل (على حساب العميل)" : "آجل (محتاج موافقة مدير)"}</option>
          </select>
        </label>
        {method === "credit" && (
          <>
            {(
              <>
                <label>المدفوع دلوقتي (جنيه){pay.canCollect ? "" : " · محتاج موافقة مدير"}
                  <input name="paidNow" type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="0 = مفيش دفعة" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} />
                </label>
                {paid > 0 && (
                  <label>الدفعة دي
                    <select name="paidMethod" defaultValue={pay.paidMethod}><option value="cash">كاش</option><option value="card">كارت (تسجيل بس)</option></select>
                  </label>
                )}
              </>
            )}
            <label>ميعاد السداد (اختياري)
              <input name="dueDate" type="date" min={pay.today} defaultValue={pay.dueDate} dir="ltr" />
            </label>
            <p className="sale-owed full" role="status">
              <span>المدفوع دلوقتي <strong>{pounds(Math.min(paid, total))}</strong></span>
              <span>الباقي على العميل <strong>{pounds(Math.max(0, total - paid - fromCredit))}</strong></span>
            </p>
            <p className="muted small full">
              البيع الآجل لازم يكون على عميل مختار فوق. الدفعة بتتسجّل كتحصيل مستقل عن البيعة.
              {paid >= total && total > 0 ? " المدفوع بيغطي البيعة كلها: اختار «كاش» أو «كارت» بدل الآجل." : ""}
              {taxNote ? " الباقي النهائي بيتحسب بعد الضريبة ويظهر في الإيصال." : ""}
            </p>
          </>
        )}
      </div>
      {needs.length > 0 && (
        <div className="card needs-approval" role="group" aria-label="محتاج موافقة مدير">
          <p><strong>العملية دي محتاجة موافقة مدير:</strong> {needs.join(" + ")} مش من صلاحياتك.</p>
          <p className="muted small">هتتحفظ زي ما هي وتتبعت للمدير يراجعها من حسابه. مفيش بيع ولا دين ولا فلوس هتتسجّل قبل موافقته، والأصناف مش هتضيع.</p>
          <button type="submit" formAction={requestSaleApprovalAction} className="primary big">اطلب موافقة المدير على العملية دي</button>
        </div>
      )}
    </div>
  );
}
