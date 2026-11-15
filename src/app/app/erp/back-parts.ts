// Words for money a correction of an invoice gave back, part by part (second review, P2-R3-01).
// Each part went back the way it had come in, or stayed as the customer's purchase credit by
// their own choice. A transfer is said as what it is: recorded here, made at the bank by a person.
import { money } from "../lib";

const PAID_AR: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل", customer_credit: "رصيد مشتريات" };

export interface BackPartLike { method: string | null; backAs: string; amount: number; till?: string | null }

export function backPartText(p: BackPartLike): string {
  if (p.backAs === "cash") return `${money(p.amount)} كاش من درج ${p.till ? `«${p.till}»` : "الكاشير"}${p.method ? " (اتقبضوا كاش في نفس الدرج)" : ""}`;
  if (p.backAs === "transfer") return `${money(p.amount)} بتحويل بنكي${p.method ? " (اتقبضوا بتحويل؛ النظام مابيحوّلش فلوس: التحويل اتعمل من البنك، واللي سجّل التصحيح أكّد إنه عمله)" : ""}`;
  if (p.method === "customer_credit") return `${money(p.amount)} رجعوا رصيد مشتريات للعميل (كانوا مدفوعين من رصيده)`;
  return `${money(p.amount)} فضلوا رصيد مشتريات للعميل باختياره${p.method ? ` (اتقبضوا ${PAID_AR[p.method] ?? p.method}، ومفيش فلوس خرجت)` : ""}`;
}

export const backPartsText = (parts: BackPartLike[]): string => parts.map(backPartText).join("، و");
