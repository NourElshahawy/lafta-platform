// How an invoice stands now, in words that match the books: money received is one thing, a
// settlement without money (the customer's purchase credit, a credit note of a return or of a
// correction) is another, and what is still owed is the third. Nothing here calls a credit note
// «paid» or «collected».
import type { InvoiceSettlement } from "@/modules/billing/service";
import { money } from "../lib";

export function SettlementLines({ total, due, settlement }: { total: number; due: number; settlement: InvoiceSettlement }) {
  const nonCash = settlement.fromCredit + settlement.creditNotes;
  return (
    <dl className="settlement" aria-label="حساب الفاتورة دلوقتي">
      <dt>إجمالي الفاتورة</dt><dd>{money(total)}</dd>
      <dt>فلوس اتقبضت (كاش، كارت، تحويل)</dt><dd data-settlement="received">{money(settlement.received)}</dd>
      {settlement.givenBack > 0 && <><dt>منهم اترد للعميل بعد تصحيح الفاتورة</dt><dd data-settlement="back">{money(settlement.givenBack)}</dd></>}
      {settlement.keptAsCredit > 0 && <><dt>منهم فضل رصيد مشتريات للعميل بعد تصحيح الفاتورة</dt><dd data-settlement="kept">{money(settlement.keptAsCredit)}</dd></>}
      {settlement.fromCredit > 0 && <><dt>اتسوّى من رصيد مشتريات العميل (من غير فلوس)</dt><dd data-settlement="credit">{money(settlement.fromCredit)}</dd></>}
      {settlement.creditNotes > 0 && <><dt>اتسوّى بإشعارات دائنة: مرتجعات أو تصحيح (من غير فلوس)</dt><dd data-settlement="notes">{money(settlement.creditNotes)}</dd></>}
      <dt><strong>الباقي على العميل</strong></dt>
      <dd data-settlement="due"><strong>{due > 0 ? money(due) : nonCash > 0 || settlement.givenBack > 0 || settlement.keptAsCredit > 0 ? "مفيش: الفاتورة اتسوّت بالكامل" : "مفيش: الفاتورة اتسدّدت بالكامل"}</strong></dd>
    </dl>
  );
}
