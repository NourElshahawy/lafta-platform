"use server";

import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { recordReceipt } from "@/modules/collections/service";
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
    const r = await withOrg(user.id, org.id, (tx, ctx) => recordReceipt(tx, ctx, {
      customerId,
      amount: poundsToPiasters(text(f, "amount")),
      method: method === "card" || method === "transfer" ? method : "cash",
      allocations,
      posSessionId: method === "cash" || method === "" ? text(f, "posSessionId") || null : null,
      idempotencyKey: text(f, "formKey") || undefined,
    }));
    target = `/app/erp/collections/receipts/${r.id}?ok=${encodeURIComponent(`اتسجّل التحصيل ${r.number} بـ ${money(r.amount)}.`)}`;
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
