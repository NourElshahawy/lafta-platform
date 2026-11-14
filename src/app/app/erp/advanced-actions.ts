"use server";

// Form actions for the cashier, payroll, manufacturing and fixed assets screens.
import { NEED_AR, decideApproval, executeApproved, reopenDraft, requestCollectionApproval, requestSaleApproval } from "@/modules/approvals/service";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { closeSession, createRegister, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { discardSaleDraft, resumeSaleDraft, saveSaleDraft, sellFromDraft } from "@/modules/pos/drafts";
import { createCustomer } from "@/modules/catalog/service";
import { approvePayrollRun, createEmployee, createPayrollRun, payPayrollRun, updatePayrollLine } from "@/modules/payroll/service";
import {
  cancelManufacturingOrder, completeManufacturingOrder, createBom, createManufacturingOrder, startManufacturingOrder,
} from "@/modules/manufacturing/service";
import { createAsset, disposeAsset, runDepreciation } from "@/modules/assets/service";
import { errorMessage, formNumber, formQty, money, poundsToPiasters, requireSession } from "../lib";
import { BASKET_ROWS, basketQuery, basketQueryFromSale } from "./pos/basket";

async function run(back: string, ok: string | ((r: never) => string), fn: (tx: Tx, ctx: Ctx) => Promise<unknown>): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, fn);
    target = `${back}?ok=${encodeURIComponent(typeof ok === "function" ? ok(r as never) : ok)}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => {
  const n = formNumber(text(f, k));
  return Number.isFinite(n) ? Math.round(n) : NaN;
};
const money0 = (f: FormData, k: string) => poundsToPiasters(text(f, k) || "0");

// ----------------------------------------------------------------- cashier --

export async function addRegisterAction(f: FormData) {
  await run("/app/erp/pos", "اتضافت نقطة البيع.", (tx, ctx) => createRegister(tx, ctx, { name: text(f, "name"), warehouseId: text(f, "warehouseId") }));
}

/** The first point of sale, and the one place the company sells from when it has none (D-POS-OWNER-001). */
export async function setupPosAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, (tx, ctx) =>
      setupPointOfSale(tx, ctx, { registerName: text(f, "registerName"), warehouseId: text(f, "warehouseId") || null, placeName: text(f, "placeName") || null }));
    // A first place adds the company's first branch: the side menu's branch list is drawn again.
    if (r.createdPlace) revalidatePath("/app", "layout");
    target = `/app/erp/pos?ok=${encodeURIComponent(r.createdPlace ? "نقطة البيع جاهزة، واتسجّل مكان البيع ومخزنه. الخطوة الجاية: الأصناف." : "نقطة البيع جاهزة.")}`;
  } catch (e) {
    target = `/app/erp/pos?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

/** A customer recorded at the counter, then chosen in the sale form. No CRM lead is made. */
export async function posCustomerAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    // The new customer's fields sit inside the sale form, so the basket comes along and goes back.
    const id = await withOrg(user.id, org.id, (tx, ctx) => createCustomer(tx, ctx, { name: text(f, "newCustomerName"), phone: text(f, "newCustomerPhone") || null }));
    target = `/app/erp/pos?${basketQuery(f, { customer: id, ok: "اتضاف العميل واتختار في البيع. الأصناف زي ما هي." })}`;
  } catch (e) {
    target = `/app/erp/pos?${basketQuery(f, { error: errorMessage(e) })}`;
  }
  redirect(target);
}

export async function openSessionAction(f: FormData) {
  await run("/app/erp/pos", "الوردية اتفتحت باسمك. تقدر تبيع دلوقتي.", (tx, ctx) => openSession(tx, ctx, text(f, "registerId"), money0(f, "openingCash")));
}

export async function sellAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const lines: { itemId: string; qty: number; discount: number }[] = [];
    for (let i = 0; i < BASKET_ROWS; i++) {
      const itemId = text(f, `item_${i}`);
      // The quantity is used exactly as typed: an empty, zero or bad quantity is an error, never 1.
      if (itemId) lines.push({ itemId, qty: formQty(f, `qty_${i}`), discount: money0(f, `disc_${i}`) });
    }
    const method = text(f, "method");
    const onCredit = method === "credit";
    const input = {
      sessionId: text(f, "sessionId"),
      method: onCredit ? "credit" as const : method === "card" ? "card" as const : "cash" as const,
      customerId: text(f, "customerId") || null,
      lines,
      // The terms of a sale on credit, exactly as typed: an empty first payment is none, a wrong one is an error.
      ...(onCredit ? { paidNow: money0(f, "paidNow"), paidMethod: text(f, "paidMethod") === "card" ? "card" as const : "cash" as const, dueDate: text(f, "dueDate") || null } : {}),
      // The customer's purchase credit: only what was typed on purpose; empty is none.
      useCredit: money0(f, "useCredit"),
      idempotencyKey: text(f, "formKey") || undefined,
    };
    // A sale continued from a saved draft closes that draft with it, once (pos/drafts.ts).
    const draftId = text(f, "draftId");
    const r = await withOrg(user.id, org.id, (tx, ctx) => (draftId ? sellFromDraft(tx, ctx, input, draftId) : sell(tx, ctx, input)));
    // Straight to the receipt: the proof of the sale, ready to print.
    const fromCredit = r.creditApplied ? ` اتخصم ${money(r.creditApplied)} من رصيد مشتريات العميل (فاضل له ${money(r.creditLeft ?? 0)}).` : "";
    const said = (r.credit
      ? `اتسجّل البيع ${r.number} بـ ${money(r.total)} آجل: ${r.credit.paid > 0 ? `اتحصّل ${money(r.credit.paid)} و` : ""}الباقي على العميل ${money(r.credit.due)}.`
      : `اتسجّل البيع ${r.number} بـ ${money(r.total)}.`) + fromCredit;
    target = `/app/erp/pos/receipts/${r.id}?ok=${encodeURIComponent(said)}`;
  } catch (e) {
    // Nothing was recorded; the form comes back as the seller left it (pos/basket.ts).
    target = `/app/erp/pos?${basketQuery(f, { error: errorMessage(e) })}`;
  }
  redirect(target);
}

/** The sale exactly as the form holds it (the same reading as sellAction). */
function saleFromForm(f: FormData) {
  const lines: { itemId: string; qty: number; discount: number }[] = [];
  for (let i = 0; i < BASKET_ROWS; i++) {
    const itemId = text(f, `item_${i}`);
    if (itemId) lines.push({ itemId, qty: formQty(f, `qty_${i}`), discount: money0(f, `disc_${i}`) });
  }
  const method = text(f, "method");
  const onCredit = method === "credit";
  return {
    sessionId: text(f, "sessionId"),
    method: onCredit ? "credit" as const : method === "card" ? "card" as const : "cash" as const,
    customerId: text(f, "customerId") || null,
    lines,
    ...(onCredit ? { paidNow: money0(f, "paidNow"), paidMethod: text(f, "paidMethod") === "card" ? "card" as const : "cash" as const, dueDate: text(f, "dueDate") || null } : {}),
    useCredit: money0(f, "useCredit"),
  };
}

/** Puts the sale aside as the seller's own draft (a new one, or the next revision of the one being continued). Nothing is sold. */
export async function saveDraftAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const draftId = text(f, "draftId");
    const r = await withOrg(user.id, org.id, (tx, ctx) => saveSaleDraft(tx, ctx, saleFromForm(f), draftId ? { draftId, revision: Number(text(f, "draftRevision")) } : {}));
    target = `/app/erp/pos?ok=${encodeURIComponent(`اتحفظت المسودة بإجمالي ${money(r.total)}. مفيش بيع اتسجّل ولا بضاعة اتحجزت: كمّلها من «مسوداتي» تحت.`)}#drafts`;
  } catch (e) {
    target = `/app/erp/pos?${basketQuery(f, { error: errorMessage(e) })}`;
  }
  redirect(target);
}

/** Opens a saved draft in the sale form again. The draft stays until it is sold or thrown away. */
export async function resumeDraftAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const d = await withOrg(user.id, org.id, (tx, ctx) => resumeSaleDraft(tx, ctx, text(f, "draftId")));
    target = `/app/erp/pos?${basketQueryFromSale(d.payload as Parameters<typeof basketQueryFromSale>[0], { draft: d.id, rev: String(d.revision), ok: "المسودة اتفتحت في الفورم. راجعها واضغط «تأكيد البيع»: السعر والمخزون بيتراجعوا وقت التأكيد." })}`;
  } catch (e) {
    target = `/app/erp/pos?error=${encodeURIComponent(errorMessage(e))}#drafts`;
  }
  redirect(target);
}

export async function discardDraftAction(f: FormData) {
  await run("/app/erp/pos", "المسودة اتمسحت. مفيش حاجة كانت اتسجّلت.", (tx, ctx) => discardSaleDraft(tx, ctx, text(f, "draftId")));
}

/** Saves the sale as a draft and asks a manager to approve this one sale. Nothing is sold by asking. */
export async function requestSaleApprovalAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const held = text(f, "draftId");
    const r = await withOrg(user.id, org.id, async (tx, ctx) => {
      const made = await requestSaleApproval(tx, ctx, saleFromForm(f));
      // The basket moved into the request: the seller's own saved copy is closed with it.
      if (held) await discardSaleDraft(tx, ctx, held);
      return made;
    });
    target = `/app/erp/pos?ok=${encodeURIComponent(`اتبعت طلب الموافقة للمدير (${r.needs.map((n) => NEED_AR[n]).join(" + ")}). البيع ماتسجّلش لسه: هيظهر تحت في «طلباتي» لما يتوافق عليه.`)}#requests`;
  } catch (e) {
    target = `/app/erp/pos?${basketQuery(f, { error: errorMessage(e) })}`;
  }
  redirect(target);
}

/** Runs an approved operation once and goes to its document. */
export async function executeApprovalAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, (tx, ctx) => executeApproved(tx, ctx, text(f, "requestId")));
    target = r.kind === "sale"
      ? `/app/erp/pos/receipts/${r.sale.id}?ok=${encodeURIComponent(`اتسجّل البيع ${r.sale.number} بـ ${money(r.sale.total)} بموافقة المدير.`)}`
      : `/app/erp/collections/receipts/${r.receipt.id}?ok=${encodeURIComponent(`اتسجّل التحصيل ${r.receipt.number} بـ ${money(r.receipt.amount)} بموافقة المدير.`)}`;
  } catch (e) {
    target = `/app/erp/pos?error=${encodeURIComponent(errorMessage(e))}#requests`;
  }
  redirect(target);
}

/** Takes a draft back into the sale form to change it; its request is cancelled. */
export async function reopenDraftAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const d = await withOrg(user.id, org.id, (tx, ctx) => reopenDraft(tx, ctx, text(f, "draftId")));
    target = d.kind === "sale"
      ? `/app/erp/pos?${basketQueryFromSale(d.payload as Parameters<typeof basketQueryFromSale>[0], { ok: "العملية رجعت للفورم زي ما كانت. عدّلها واطلب موافقة تاني أو بيعها كاش." })}`
      : `/app/erp/pos?ok=${encodeURIComponent("طلب التحصيل اتلغى. تقدر تطلبه تاني من إيصال البيع.")}#requests`;
  } catch (e) {
    target = `/app/erp/pos?error=${encodeURIComponent(errorMessage(e))}#requests`;
  }
  redirect(target);
}

/** A manager's decision, from their own account. */
export async function decideApprovalAction(f: FormData) {
  const approve = text(f, "decision") === "approve";
  await run("/app/erp/approvals", approve ? "اتسجّلت الموافقة. الكاشير هينفّذ العملية من عنده." : "اتسجّل الرفض. مفيش حاجة اتنفّذت.", (tx, ctx) =>
    decideApproval(tx, ctx, text(f, "requestId"), approve ? "approve" : "reject", text(f, "note")));
}

/** A cashier who may not collect asks a manager to approve one payment on one invoice. */
export async function requestCollectionApprovalAction(f: FormData) {
  const back = `/app/erp/pos/receipts/${encodeURIComponent(text(f, "saleId"))}`;
  const method = text(f, "method");
  await run(back, "اتبعت طلب الموافقة على التحصيل للمدير. مفيش فلوس اتسجّلت لسه: نفّذه من «طلباتي» في الكاشير بعد الموافقة.", (tx, ctx) =>
    requestCollectionApproval(tx, ctx, {
      invoiceId: text(f, "invoiceId"), amount: poundsToPiasters(text(f, "amount")),
      method: method === "card" || method === "transfer" ? method : "cash", posSessionId: text(f, "posSessionId") || null,
    }));
}

export async function closeSessionAction(f: FormData) {
  await run(
    "/app/erp/pos",
    (r: { difference: number }) =>
      r.difference === 0 ? "اتقفلت الوردية والخزينة مظبوطة." : r.difference < 0 ? `اتقفلت الوردية وفيه عجز ${money(-r.difference)}.` : `اتقفلت الوردية وفيه زيادة ${money(r.difference)}.`,
    (tx, ctx) => closeSession(tx, ctx, text(f, "sessionId"), money0(f, "countedCash")),
  );
}

// ----------------------------------------------------------------- payroll --

export async function addEmployeeAction(f: FormData) {
  await run("/app/erp/payroll", "اتضاف الموظف.", (tx, ctx) =>
    createEmployee(tx, ctx, { name: text(f, "name"), branchId: text(f, "branchId"), jobTitle: text(f, "jobTitle"), baseSalary: money0(f, "baseSalary") }),
  );
}

export async function createRunAction(f: FormData) {
  await run("/app/erp/payroll", "اتعمل كشف الرواتب. راجعه وبعدين اعتمده.", (tx, ctx) => createPayrollRun(tx, ctx, text(f, "period")));
}

export async function updateLineAction(f: FormData) {
  await run("/app/erp/payroll", "اتعدّل السطر.", (tx, ctx) =>
    updatePayrollLine(tx, ctx, text(f, "lineId"), {
      daysWorked: int(f, "daysWorked"), allowances: money0(f, "allowances"), deductions: money0(f, "deductions"), note: text(f, "note"),
    }),
  );
}

export async function approveRunAction(f: FormData) {
  await run("/app/erp/payroll", "اتعتمد كشف الرواتب واتقيّد.", (tx, ctx) => approvePayrollRun(tx, ctx, text(f, "runId")));
}

export async function payRunAction(f: FormData) {
  await run("/app/erp/payroll", "اتصرفت الرواتب.", (tx, ctx) => payPayrollRun(tx, ctx, text(f, "runId"), text(f, "method") === "cash" ? "cash" : "transfer", { overdrawReason: text(f, "overdrawReason") || undefined }));
}

// ----------------------------------------------------------- manufacturing --

export async function addBomAction(f: FormData) {
  await run("/app/erp/manufacturing", (r: { version: number }) => `اتحفظت الوصفة (إصدار ${r.version}).`, (tx, ctx) => {
    const lines: { itemId: string; qty: number }[] = [];
    for (let i = 0; i < BASKET_ROWS; i++) {
      const itemId = text(f, `item_${i}`);
      if (itemId) lines.push({ itemId, qty: formQty(f, `qty_${i}`) });
    }
    return createBom(tx, ctx, { itemId: text(f, "productId"), outputQty: formQty(f, "outputQty", { label: "كمية الإنتاج" }), lines });
  });
}

export async function addMoAction(f: FormData) {
  await run("/app/erp/manufacturing", "اتعمل أمر الإنتاج.", (tx, ctx) =>
    createManufacturingOrder(tx, ctx, { bomId: text(f, "bomId"), warehouseId: text(f, "warehouseId"), qty: formQty(f, "qty") }),
  );
}

export async function moStepAction(f: FormData) {
  const id = text(f, "moId");
  const step = text(f, "step");
  await run("/app/erp/manufacturing", step === "start" ? "الخامات اتصرفت والإنتاج بدأ." : step === "cancel" ? "اتلغى الأمر." : "الإنتاج دخل المخزن.", (tx, ctx) => {
    if (step === "start") return startManufacturingOrder(tx, ctx, id);
    if (step === "cancel") return cancelManufacturingOrder(tx, ctx, id);
    return completeManufacturingOrder(tx, ctx, id, { producedQty: formQty(f, "producedQty", { allowZero: true, label: "الكمية المنتجة" }), scrapQty: formQty(f, "scrapQty", { allowZero: true, label: "الهالك" }) });
  });
}

// ------------------------------------------------------------------ assets --

export async function addAssetAction(f: FormData) {
  await run("/app/erp/assets", "اتضاف الأصل واتقيّد.", (tx, ctx) =>
    createAsset(tx, ctx, {
      name: text(f, "name"), branchId: text(f, "branchId"), cost: money0(f, "cost"), salvage: money0(f, "salvage"),
      lifeMonths: int(f, "lifeMonths"), startDate: text(f, "startDate"), paidFrom: text(f, "paidFrom") === "cash" ? "cash" : "bank",
      overdrawReason: text(f, "overdrawReason") || undefined, idempotencyKey: text(f, "formKey") || undefined,
    }),
  );
}

export async function depreciateAction(f: FormData) {
  await run("/app/erp/assets", (r: { assets: number; total: number }) => r.assets === 0 ? "مفيش إهلاك جديد للشهر ده." : `اتقيّد إهلاك ${r.assets} أصل بـ ${money(r.total)}.`, (tx, ctx) =>
    runDepreciation(tx, ctx, text(f, "period")),
  );
}

export async function disposeAssetAction(f: FormData) {
  await run("/app/erp/assets", "اتشال الأصل من الدفاتر.", (tx, ctx) => disposeAsset(tx, ctx, text(f, "assetId")));
}
