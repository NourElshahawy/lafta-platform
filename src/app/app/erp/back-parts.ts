// Words for money given back to a customer, part by part: by a correction of an invoice or by the
// refund of a return (one rule, billing/money-back). Each part went back the way it had come in,
// or stayed as the customer's purchase credit by their own choice. A transfer is said as what it
// is: recorded here, made at the bank by a person.
import { money } from "../lib";
import type { RefundSource } from "@/modules/billing/money-back";

const PAID_AR: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل", customer_credit: "رصيد مشتريات" };

export interface BackPartLike { method: string | null; backAs: string; amount: number; till?: string | null }

export function backPartText(p: BackPartLike): string {
  if (p.backAs === "cash") return `${money(p.amount)} كاش من درج ${p.till ? `«${p.till}»` : "الكاشير"}${p.method ? " (اتقبضوا كاش في نفس الدرج)" : ""}`;
  if (p.backAs === "transfer") return `${money(p.amount)} بتحويل بنكي${p.method ? " (اتقبضوا بتحويل؛ النظام مابيحوّلش فلوس: التحويل اتعمل من البنك، واللي سجّله أكّد إنه عمله وكتب رقمه)" : ""}`;
  if (p.method === "customer_credit") return `${money(p.amount)} رجعوا رصيد مشتريات للعميل (كانوا مدفوعين من رصيده)`;
  return `${money(p.amount)} فضلوا رصيد مشتريات للعميل باختياره${p.method ? ` (اتقبضوا ${PAID_AR[p.method] ?? p.method}، ومفيش فلوس خرجت)` : ""}`;
}

export const backPartsText = (parts: BackPartLike[]): string => parts.map(backPartText).join("، و");

/** How what is left of one collection would go back, said before anyone presses. `what`: «تصحيح» or «رد». */
export const sourceText = (s: Pick<RefundSource, "way" | "till">, what: string): string => ({
  cash: `كاش اتحط في درج «${s.till ?? "الكاشير"}»: بيرجع كاش من نفس الدرج (لازم ورديته مفتوحة وفيه المبلغ)`,
  transfer: "تحويل بنكي: بيرجع بتحويل. النظام مابيحوّلش فلوس: حوّل للعميل من البنك الأول، وبعدين أكّد تحت واكتب رقم التحويل",
  customer_credit: "من رصيد مشتريات العميل: بيرجع رصيد مشتريات",
  provider: `كارت: رد الكارت بيتم من مزوّد الدفع، وده مش متاح من هنا. أي ${what} يرجّع من المبلغ ده هيترفض كله، إلا لو العميل اختار إنه يفضل رصيد مشتريات`,
  no_till: `كاش اتقبض برّه درج الكاشير: مالوش درج يرجع منه. أي ${what} يرجّع من المبلغ ده هيترفض كله، إلا لو العميل اختار إنه يفضل رصيد مشتريات`,
}[s.way]);
