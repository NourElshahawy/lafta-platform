"use server";

import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { recordReceipt } from "@/modules/collections/service";
import { reverseReceipt } from "@/modules/collections/reversal";
import { adjustInvoice } from "@/modules/billing/adjustments";
import { backPartsText } from "../back-parts";
import { errorMessage, latinNumber, money, poundsToPiasters, requireSession } from "../../lib";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Records one receipt with the split the person confirmed. Every amount is read exactly as typed. */
export async function recordReceiptAction(f: FormData) {
  const { user, org } = await requireSession();
  const customerId = text(f, "customerId");
  let target: string;
  try {
    const allocations: { invoiceId: string; amount: number }[] = [];
    for (const [k, v] of f.entries()) {
      if (!k.startsWith("alloc_")) continue;
      const raw = latinNumber(v);
      if (raw === "") continue;                    // nothing put on this invoice
      const amount = poundsToPiasters(raw);        // refuses a negative or malformed amount
      if (amount > 0) allocations.push({ invoiceId: k.slice("alloc_".length), amount });
    }
    const method = text(f, "method");
    const amount = poundsToPiasters(text(f, "amount"));
    // The customer's agreement is a ticked box, sent with this very request. With it, what is above
    // the split is kept as their purchase credit; without it nothing is, and an excess is refused.
    const customerAgreed = f.get("customerAgreed") === "on";
    const split = allocations.reduce((a, x) => a + x.amount, 0);
    const r = await withOrg(user.id, org.id, (tx, ctx) => recordReceipt(tx, ctx, {
      customerId,
      amount,
      keepExcess: customerAgreed && amount > split ? amount - split : 0,
      customerAgreed,
      method: method === "card" || method === "transfer" ? method : "cash",
      allocations,
      posSessionId: method === "cash" || method === "" ? text(f, "posSessionId") || null : null,
      idempotencyKey: text(f, "formKey") || undefined,
    }));
    target = `/app/erp/collections/receipts/${r.id}?ok=${encodeURIComponent(`اتسجّل التحصيل ${r.number} بـ ${money(r.amount)}.${r.creditKept ? ` ${money(r.creditKept)} منهم رصيد مشتريات للعميل بموافقته.` : ""}`)}`;
  } catch (e) {
    // Nothing was recorded. Back to the customer with the amount and the method as typed.
    const q = new URLSearchParams({ customer: customerId, error: errorMessage(e) });
    const amount = text(f, "amount").slice(0, 20);
    if (amount) q.set("amount", amount);
    const method = text(f, "method").slice(0, 10);
    if (method) q.set("method", method);
    target = `/app/erp/collections?${q.toString()}`;
  }
  redirect(target);
}

/** Reverses a receipt that was recorded wrongly: a linked reversal with the reason typed here. The receipt itself stays. */
export async function reverseReceiptAction(f: FormData) {
  const { user, org } = await requireSession();
  const receiptId = text(f, "receiptId");
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId, reason: text(f, "reason"), idempotencyKey: text(f, "formKey") || undefined }));
    target = `/app/erp/collections/receipts/${receiptId}?ok=${encodeURIComponent(`اتعكس الإيصال ${r.receiptNumber} بإشعار العكس ${r.number}: ${money(r.amount)} رجعت دين على العميل${r.creditTakenBack ? `، و${money(r.creditTakenBack)} اتشالت من رصيد مشترياته` : ""}.`)}`;
  } catch (e) {
    target = `/app/erp/collections/receipts/${receiptId}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

/**
 * Cancels an invoice issued by mistake whose goods never left the shop, or reduces the value of
 * one whose goods stay with the customer. The person says which; a linked credit note is issued.
 */
export async function adjustInvoiceAction(f: FormData) {
  const { user, org } = await requireSession();
  const invoiceId = text(f, "invoiceId");
  let target: string;
  try {
    const kind = text(f, "kind") === "not_delivered" ? "not_delivered" as const : "value" as const;
    // A cancellation puts goods back on the shelf: the person confirms, in this request, that they never left.
    if (kind === "not_delivered" && f.get("goodsInShop") !== "on") throw new Error("أكّد إن البضاعة ماخرجتش من المحل. لو البضاعة عند العميل: اختار «تصحيح قيمة»، أو اعمل مرتجع لو هترجع.");
    const backAs = text(f, "backAs");
    const r = await withOrg(user.id, org.id, (tx, ctx) => adjustInvoice(tx, ctx, {
      invoiceId, kind, reason: text(f, "reason"),
      ...(kind === "value" ? { amount: poundsToPiasters(text(f, "amount")) } : {}),
      // The form offers the way it came in, or the customer's own choice of purchase credit. Nothing else is sent.
      ...(backAs === "original" || backAs === "customer_credit" ? { backAs } : {}),
      customerAgreed: f.get("customerAgreed") === "on",
      transferSent: f.get("transferSent") === "on",
      // As typed: not trimmed here (a trimmed hidden character would no longer be seen); the database judges it.
      transferRef: String(f.get("transferRef") ?? "") || undefined,
      idempotencyKey: text(f, "formKey") || undefined,
    }));
    const done = r.kind === "not_delivered" ? `اتلغت الفاتورة بالإشعار ${r.number} والبضاعة رجعت للمخزون` : `اتصحّحت قيمة الفاتورة بالإشعار ${r.number} بـ ${money(r.total)} والمخزون ماتغيّرش`;
    const back = r.back > 0 ? ` من اللي دفعه العميل: ${backPartsText(r.backParts)}.` : "";
    target = `/app/erp/invoices/${invoiceId}/adjustments/${r.id}?ok=${encodeURIComponent(`${done}.${back}`)}`;
  } catch (e) {
    target = `/app/erp/invoices/${invoiceId}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}
