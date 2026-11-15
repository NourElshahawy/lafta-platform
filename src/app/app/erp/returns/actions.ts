"use server";

// Form actions for the returns screens: same service code as the API.
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import {
  approveReturn, cancelReturn, createReturn, creditReturnToCustomer, postReturn, refundReturn, rejectReturn, setLineCondition, submitReturn, updateReturnSettings,
  type Condition, type ReturnKind,
} from "@/modules/returns/service";
import { errorMessage, formNumber, formQty, money, poundsToPiasters, requireSession } from "../../lib";

async function run(back: string, ok: string | ((r: never) => string), fn: (tx: Tx, ctx: Ctx) => Promise<unknown>, next?: (r: never) => string): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, fn);
    const msg = typeof ok === "function" ? ok(r as never) : ok;
    target = `${next ? next(r as never) : back}?ok=${encodeURIComponent(msg)}`;
  } catch (e) {
    target = `${back}${back.includes("?") ? "&" : "?"}error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const KINDS: ReturnKind[] = ["pos_sale", "sales_order", "supplier"];
const CONDITIONS: Condition[] = ["sellable", "inspect", "damaged"];
const detail = (id: string) => `/app/erp/returns/${encodeURIComponent(id)}`;

export async function createReturnAction(f: FormData) {
  const kind = KINDS.find((k) => k === text(f, "kind")) ?? "pos_sale";
  const sourceId = text(f, "sourceId");
  const back = `/app/erp/returns/new?kind=${kind}&source=${encodeURIComponent(sourceId)}`;
  await run(back, (r: { number: string; total: number }) => `اتعمل المرتجع ${r.number} بـ ${money(r.total)}. ابعته للمراجعة.`, (tx, ctx) => {
    const lines: { sourceLineId: string; qty: number; condition?: Condition }[] = [];
    for (const lineId of f.getAll("lineId").map(String)) {
      if (!text(f, `qty_${lineId}`) || formNumber(text(f, `qty_${lineId}`)) === 0) continue;
      const condition = CONDITIONS.find((c) => c === text(f, `cond_${lineId}`));
      lines.push({ sourceLineId: lineId, qty: formQty(f, `qty_${lineId}`), condition });
    }
    return createReturn(tx, ctx, { kind, sourceId, reason: text(f, "reason"), lines, idempotencyKey: text(f, "formKey") || undefined });
  }, (r: { id: string }) => detail(r.id));
}

export async function returnStepAction(f: FormData) {
  const id = text(f, "returnId");
  const stepName = text(f, "step");
  const msg: Record<string, string> = {
    submit: "اتبعت للمراجعة.", approve: "اتعتمد المرتجع.", reject: "اترفض المرتجع.", cancel: "اتلغى المرتجع.",
    post: "اترحّل المرتجع: المخزون والقيود اتعملوا واتعمل الإشعار.", condition: "اتحفظت حالة الصنف.",
  };
  await run(detail(id), msg[stepName] ?? "تم.", (tx, ctx) => {
    switch (stepName) {
      case "submit": return submitReturn(tx, ctx, id);
      case "approve": return approveReturn(tx, ctx, id, text(f, "note"));
      case "reject": return rejectReturn(tx, ctx, id, text(f, "note"));
      case "cancel": return cancelReturn(tx, ctx, id);
      case "post": return postReturn(tx, ctx, id);
      case "condition": return setLineCondition(tx, ctx, id, text(f, "lineId"), (CONDITIONS.find((c) => c === text(f, "condition")) ?? "inspect"));
      default: throw new Error("unknown step");
    }
  });
}

export async function refundAction(f: FormData) {
  const id = text(f, "returnId");
  // A customer's refund sends no method: the money goes back the way it was collected. Only the
  // form of a supplier's return (money received) has the field.
  const method = text(f, "method");
  await run(detail(id), (r: { amount: number }) => `اتسجّل رد ${money(r.amount)}.`, (tx, ctx) =>
    refundReturn(tx, ctx, id, {
      amount: poundsToPiasters(f.get("amount")),
      ...(method === "cash" || method === "card" || method === "transfer" ? { method } : {}),
      transferSent: f.get("transferSent") === "on",
      // As typed: not trimmed here (a trimmed hidden character would no longer be seen); the database judges it.
      transferRef: String(f.get("transferRef") ?? "") || undefined,
      idempotencyKey: text(f, "formKey") || undefined,
      overdrawReason: text(f, "overdrawReason") || undefined,
    }),
  );
}

/** What a return still owes the customer, kept as their purchase credit: only with the «العميل موافق» box ticked. */
export async function returnCreditAction(f: FormData) {
  const id = text(f, "returnId");
  await run(detail(id), (r: { amount: number }) => `اتسجّل ${money(r.amount)} رصيد مشتريات للعميل بموافقته.`, (tx, ctx) =>
    creditReturnToCustomer(tx, ctx, id, { amount: poundsToPiasters(f.get("amount")), customerAgreed: f.get("customerAgreed") === "on" }));
}

export async function returnSettingsAction(f: FormData) {
  await run("/app/erp/returns", "اتحفظت سياسة المرتجعات.", (tx, ctx) =>
    updateReturnSettings(tx, ctx, {
      postingEnabled: text(f, "postingEnabled") === "on",
      windowDays: text(f, "windowDays") ? formNumber(text(f, "windowDays")) : null,
      refundNeedsSecondPerson: text(f, "refundNeedsSecondPerson") === "on",
    }),
  );
}
