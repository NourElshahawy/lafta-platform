"use server";

// Form actions for the cashier, payroll, manufacturing and fixed assets screens.
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { closeSession, createRegister, openSession, sell } from "@/modules/pos/service";
import { approvePayrollRun, createEmployee, createPayrollRun, payPayrollRun, updatePayrollLine } from "@/modules/payroll/service";
import {
  cancelManufacturingOrder, completeManufacturingOrder, createBom, createManufacturingOrder, startManufacturingOrder,
} from "@/modules/manufacturing/service";
import { createAsset, disposeAsset, runDepreciation } from "@/modules/assets/service";
import { errorMessage, formQty, money, poundsToPiasters, requireSession } from "../lib";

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
  const n = Number(text(f, k) || "0");
  return Number.isFinite(n) ? Math.round(n) : NaN;
};
const money0 = (f: FormData, k: string) => poundsToPiasters(text(f, k) || "0");

// ----------------------------------------------------------------- cashier --

export async function addRegisterAction(f: FormData) {
  await run("/app/erp/pos", "اتضاف الكاشير.", (tx, ctx) => createRegister(tx, ctx, { name: text(f, "name"), warehouseId: text(f, "warehouseId") }));
}

export async function openSessionAction(f: FormData) {
  await run("/app/erp/pos", "اتفتحت الوردية.", (tx, ctx) => openSession(tx, ctx, text(f, "registerId"), money0(f, "openingCash")));
}

export async function sellAction(f: FormData) {
  await run("/app/erp/pos", (r: { number: string; total: number }) => `اتسجّل البيع ${r.number} بـ ${money(r.total)}.`, (tx, ctx) => {
    const lines: { itemId: string; qty: number; discount: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const itemId = text(f, `item_${i}`);
      // The quantity is used exactly as typed: an empty, zero or bad quantity is an error, never 1.
      if (itemId) lines.push({ itemId, qty: formQty(f, `qty_${i}`), discount: money0(f, `disc_${i}`) });
    }
    return sell(tx, ctx, {
      sessionId: text(f, "sessionId"),
      method: text(f, "method") === "card" ? "card" : "cash",
      customerId: text(f, "customerId") || null,
      lines,
      idempotencyKey: text(f, "formKey") || undefined,
    });
  });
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
    for (let i = 0; i < 4; i++) {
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
