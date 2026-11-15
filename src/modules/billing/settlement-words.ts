// How an invoice stands, in one line, for lists (the sales list, the cashier's recent sales).
//
// One wording for every list, from the same figures the invoice and the receipt pages show
// (billing/service invoiceSettlement). `invoices.paid` is everything that lowered the debt; only
// part of it may be money. A list never prints that sum as «paid» (second review, P2-R3-02):
//   received   money that came in (cash, card, transfer);
//   nonCash    settled without money: credit notes of returns and corrections, and the
//              customer's purchase credit;
//   due        what is still owed.
// «اتسدّدت» is said only when money alone settled the whole invoice; otherwise «اتسوّت بالكامل».
import type { InvoiceSettlement } from "./service";

export interface SettlementWords {
  state: "unpaid" | "part" | "settled";
  received: number; nonCash: number; givenBack: number; keptAsCredit: number; due: number;
  text: string;
}

export function settlementWords(total: number, s: InvoiceSettlement, money: (piasters: number) => string): SettlementWords {
  const nonCash = s.fromCredit + s.creditNotes;
  const due = total - s.received - nonCash;
  const figures = { received: s.received, nonCash, givenBack: s.givenBack, keptAsCredit: s.keptAsCredit, due };
  if (s.received === 0 && nonCash === 0) return { state: "unpaid", ...figures, text: `ماتقبضش حاجة · باقي ${money(due)}` };
  const parts: string[] = [];
  if (s.received > 0) parts.push(`اتقبض ${money(s.received)}`);
  if (s.givenBack > 0) parts.push(`اترد للعميل منهم ${money(s.givenBack)}`);
  if (s.keptAsCredit > 0) parts.push(`فضل منهم رصيد مشتريات للعميل ${money(s.keptAsCredit)}`);
  if (nonCash > 0) parts.push(`تسويات من غير فلوس ${money(nonCash)}`);
  if (due > 0) return { state: "part", ...figures, text: `${parts.join(" · ")} · باقي ${money(due)}` };
  const moneyOnly = nonCash === 0 && s.givenBack === 0 && s.keptAsCredit === 0;
  return { state: "settled", ...figures, text: `${moneyOnly ? "اتسدّدت" : "اتسوّت بالكامل"}: ${parts.join(" · ")}` };
}
