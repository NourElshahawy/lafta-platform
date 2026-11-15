// How an invoice stands now, in words that match the books: money received is one thing, money
// that went back to the customer is another, a settlement without money (the customer's purchase
// credit, a credit note of a return or of a correction) is a third, and what is still owed, by
// the customer or to them, is said on its own. Nothing here calls a credit note «paid» or
// «collected», and money that went back is never left out (third review, P2-R4-02).
import type { InvoiceSettlement } from "@/modules/billing/service";
import { money } from "../lib";

export function SettlementLines({ total, due, settlement: s }: { total: number; due: number; settlement: InvoiceSettlement }) {
  const nonCash = s.fromCredit + s.creditNotes;
  const moneyOnly = nonCash === 0 && s.givenBack === 0 && s.keptAsCredit === 0 && s.creditReturned === 0 && s.owedBack === 0;
  return (
    <dl className="settlement" aria-label="حساب الفاتورة دلوقتي">
      <dt>إجمالي الفاتورة</dt><dd>{money(total)}</dd>
      <dt>فلوس اتقبضت (كاش، كارت، تحويل)</dt><dd data-settlement="received">{money(s.received)}</dd>
      {s.givenBackCash > 0 && <><dt>منهم اترد للعميل كاش من الدرج (مرتجع أو تصحيح)</dt><dd data-settlement="back-cash">{money(s.givenBackCash)}</dd></>}
      {s.givenBackBank > 0 && <><dt>منهم اترد للعميل بتحويل بنكي (مرتجع أو تصحيح)</dt><dd data-settlement="back-bank">{money(s.givenBackBank)}</dd></>}
      {s.givenBack > 0 && <><dt>صافي الفلوس اللي فضلت عند المحل من الفاتورة دي</dt><dd data-settlement="net">{money(s.netRetained)}</dd></>}
      {s.keptAsCredit > 0 && <><dt>منهم فضل رصيد مشتريات للعميل باختياره (مفيش فلوس خرجت)</dt><dd data-settlement="kept">{money(s.keptAsCredit)}</dd></>}
      {s.fromCredit > 0 && <><dt>اتسوّى من رصيد مشتريات العميل (من غير فلوس)</dt><dd data-settlement="credit">{money(s.fromCredit)}</dd></>}
      {s.creditReturned > 0 && <><dt>منهم رجع لرصيد مشتريات العميل (من غير فلوس)</dt><dd data-settlement="credit-back">{money(s.creditReturned)}</dd></>}
      {s.creditNotes > 0 && <><dt>اتسوّى بإشعارات دائنة: مرتجعات أو تصحيح (من غير فلوس)</dt><dd data-settlement="notes">{money(s.creditNotes)}</dd></>}
      {s.owedBack > 0 && <><dt>مستحق للعميل عن مرتجع ولسه ماتردّش</dt><dd data-settlement="owed-back">{money(s.owedBack)}</dd></>}
      <dt><strong>الباقي على العميل</strong></dt>
      <dd data-settlement="due"><strong>{due > 0 ? money(due) : moneyOnly ? "مفيش: الفاتورة اتسدّدت بالكامل" : "مفيش: الفاتورة اتسوّت بالكامل"}</strong></dd>
    </dl>
  );
}
