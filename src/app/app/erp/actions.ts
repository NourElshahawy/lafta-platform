"use server";

// Form actions for the ERP screens. Same service code as the API, inside
// withOrg(), then back to the page with a short Arabic message.
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { addOpeningStock, setReorderLevel, changeItemPrice, countStock, createItem, createWarehouse, setItemDecimals, transferStock } from "@/modules/inventory/service";
import { vatStatus } from "@/modules/tax/status";
import {
  approvePurchaseOrder, cancelPurchaseOrder, createPurchaseOrder, createSupplier, createVendorBill, paySupplier, receivePurchaseOrder,
} from "@/modules/purchasing/service";
import { cancelSalesOrder, confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import { recordPayment } from "@/modules/billing/service";
import { errorMessage, formNumber, formQty, poundsToPiasters, requireSession } from "../lib";

async function run(back: string, ok: string, fn: (tx: Tx, ctx: Ctx) => Promise<unknown>): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    await withOrg(user.id, org.id, fn);
    target = `${back}?ok=${encodeURIComponent(ok)}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const LINE_ROWS = 4;

export async function addItemAction(f: FormData) {
  const cost = text(f, "refCost");
  await run("/app/erp/items", "اتضاف الصنف.", async (tx, ctx) => {
    // The tax field is on the form only for a VAT-registered company; otherwise the item carries no rate.
    const registered = (await vatStatus(tx)) === "registered";
    const refCost = cost === "" ? null : poundsToPiasters(cost);
    const kind = text(f, "kind") === "service" ? "service" : "stock";
    const id = await createItem(tx, ctx, {
      name: text(f, "name"),
      sku: text(f, "sku"),
      unit: text(f, "unit") || "قطعة",
      kind,
      salePrice: poundsToPiasters(f.get("salePrice") || "0"),
      taxBp: registered && text(f, "taxPercent") !== "" ? Math.round(formNumber(text(f, "taxPercent")) * 100) : 0,
      reorderLevel: formQty(f, "reorderLevel", { allowZero: true, label: "حد إعادة الطلب" }),
      qtyDecimals: formNumber(text(f, "qtyDecimals")),
      refCost,
    });
    // Stock the shop already has: recorded as opening stock at the purchase price given (never invented).
    const opening = kind === "stock" ? formQty(f, "openingQty", { allowZero: true, label: "الكمية الموجودة" }) : 0;
    if (opening > 0) await addOpeningStock(tx, ctx, { itemId: id, qty: opening, unitCost: refCost, warehouseId: text(f, "warehouseId") || null });
  });
}

export async function changePriceAction(f: FormData) {
  const itemId = text(f, "itemId");
  await run(`/app/erp/items/${encodeURIComponent(itemId)}`, "اتغيّر السعر. البيع الجديد بس هيتحسب بيه، والفواتير القديمة زي ما هي.", (tx, ctx) =>
    changeItemPrice(tx, ctx, { itemId, newPrice: poundsToPiasters(f.get("newPrice")), reason: text(f, "reason") }),
  );
}

export async function setDecimalsAction(f: FormData) {
  const itemId = text(f, "itemId");
  await run(`/app/erp/items/${encodeURIComponent(itemId)}`, "اتحفظ.", (tx, ctx) => setItemDecimals(tx, ctx, itemId, formNumber(text(f, "qtyDecimals"), NaN)));
}

export async function openingStockAction(f: FormData) {
  await run("/app/erp/stock", "اتسجّل رصيد أول المدة. ده مش مكسب: اتقيّد على «أرصدة افتتاحية».", (tx, ctx) =>
    addOpeningStock(tx, ctx, {
      itemId: text(f, "itemId"), warehouseId: text(f, "warehouseId") || null,
      qty: formQty(f, "qty", { label: "الكمية الموجودة" }), unitCost: poundsToPiasters(text(f, "unitCost")),
    }));
}

export async function reorderLevelAction(f: FormData) {
  await run("/app/erp/stock", "اتحفظ حد التنبيه.", (tx, ctx) => setReorderLevel(tx, ctx, text(f, "itemId"), formQty(f, "level", { allowZero: true, label: "حد التنبيه" })));
}

export async function addWarehouseAction(f: FormData) {
  await run("/app/erp/stock", "اتضاف المخزن.", (tx, ctx) => createWarehouse(tx, ctx, { name: text(f, "name"), branchId: text(f, "branchId") }));
}

export async function transferAction(f: FormData) {
  await run("/app/erp/stock", "اتنقلت البضاعة.", (tx, ctx) =>
    transferStock(tx, ctx, { itemId: text(f, "itemId"), fromWarehouseId: text(f, "from"), toWarehouseId: text(f, "to"), qty: formQty(f, "qty"), idempotencyKey: text(f, "formKey") || undefined }),
  );
}

export async function countAction(f: FormData) {
  const unitCost = text(f, "unitCost");
  await run("/app/erp/stock", "اتسجّل الجرد، والفرق اتقيّد في «فروقات الجرد».", (tx, ctx) =>
    countStock(tx, ctx, {
      warehouseId: text(f, "warehouseId"),
      reason: text(f, "reason"),
      lines: [{ itemId: text(f, "itemId"), counted: formQty(f, "counted", { allowZero: true, label: "العدد" }), unitCost: unitCost ? poundsToPiasters(unitCost) : undefined }],
    }),
  );
}

export async function addSupplierAction(f: FormData) {
  await run("/app/erp/purchases", "اتضاف المورد.", (tx, ctx) =>
    createSupplier(tx, ctx, { name: text(f, "name"), phone: text(f, "phone"), taxId: text(f, "taxId") }),
  );
}

export async function createPoAction(f: FormData) {
  await run("/app/erp/purchases", "اتعمل أمر الشراء، ومستني الاعتماد.", (tx, ctx) => {
    const lines: { itemId: string; qty: number; unitCost: number }[] = [];
    for (let i = 0; i < LINE_ROWS; i++) {
      const itemId = text(f, `item_${i}`);
      if (!itemId) continue;
      lines.push({ itemId, qty: formQty(f, `qty_${i}`), unitCost: poundsToPiasters(f.get(`cost_${i}`)) });
    }
    return createPurchaseOrder(tx, ctx, {
      supplierId: text(f, "supplierId"),
      warehouseId: text(f, "warehouseId"),
      expectedDate: text(f, "expectedDate") || null,
      lines,
    });
  });
}

export async function approvePoAction(f: FormData) {
  await run("/app/erp/purchases", "اتعتمد أمر الشراء.", (tx, ctx) => approvePurchaseOrder(tx, ctx, text(f, "poId")));
}

export async function cancelPoAction(f: FormData) {
  await run("/app/erp/purchases", "اتلغى أمر الشراء.", (tx, ctx) => cancelPurchaseOrder(tx, ctx, text(f, "poId")));
}

export async function receivePoAction(f: FormData) {
  await run("/app/erp/purchases", "اتستلمت البضاعة ودخلت المخزن.", (tx, ctx) => {
    const lines = f.getAll("lineId").map((id) => ({ lineId: String(id), qty: formQty(f, `qty_${String(id)}`, { allowZero: true }) }));
    return receivePurchaseOrder(tx, ctx, text(f, "poId"), { lines, idempotencyKey: text(f, "formKey") || undefined });
  });
}

export async function billPoAction(f: FormData) {
  await run("/app/erp/purchases", "اتسجّلت فاتورة المورد.", (tx, ctx) =>
    createVendorBill(tx, ctx, text(f, "poId"), { supplierRef: text(f, "supplierRef") }),
  );
}

export async function paySupplierAction(f: FormData) {
  await run("/app/erp/purchases", "اتسجّل السداد للمورد.", (tx, ctx) =>
    paySupplier(tx, ctx, {
      billId: text(f, "billId"),
      amount: poundsToPiasters(f.get("amount")),
      method: text(f, "method") === "cash" ? "cash" : "transfer",
      idempotencyKey: text(f, "formKey") || undefined,
      overdrawReason: text(f, "overdrawReason") || undefined,
    }),
  );
}

export async function createQuoteAction(f: FormData) {
  await run("/app/erp/sales", "اتعمل عرض السعر.", (tx, ctx) => {
    const lines: { itemId: string; qty: number; unitPrice?: number }[] = [];
    for (let i = 0; i < LINE_ROWS; i++) {
      const itemId = text(f, `item_${i}`);
      if (!itemId) continue;
      const price = text(f, `price_${i}`);
      lines.push({ itemId, qty: formQty(f, `qty_${i}`), unitPrice: price ? poundsToPiasters(price) : undefined });
    }
    return createQuote(tx, ctx, {
      customerId: text(f, "customerId"),
      warehouseId: text(f, "warehouseId"),
      opportunityId: text(f, "opportunityId") || null,
      lines,
    });
  });
}

export async function soStepAction(f: FormData) {
  const step = text(f, "step");
  const id = text(f, "soId");
  const messages: Record<string, string> = {
    confirm: "اتأكد الأمر والبضاعة اتحجزت.",
    deliver: "البضاعة اتسلّمت وخرجت من المخزن.",
    invoice: "اتعملت الفاتورة واتسجّل القيد.",
    cancel: "اتلغى الأمر.",
  };
  await run("/app/erp/sales", messages[step] ?? "تم.", (tx, ctx) => {
    if (step === "confirm") return confirmSalesOrder(tx, ctx, id);
    if (step === "deliver") return deliverSalesOrder(tx, ctx, id);
    if (step === "invoice") return invoiceSalesOrder(tx, ctx, id);
    return cancelSalesOrder(tx, ctx, id);
  });
}

export async function collectSaleAction(f: FormData) {
  await run("/app/erp/sales", "اتسجّل التحصيل.", (tx, ctx) =>
    recordPayment(tx, ctx, {
      invoiceId: text(f, "invoiceId"),
      amount: poundsToPiasters(f.get("amount")),
      method: text(f, "method") as "cash" | "card" | "transfer",
      idempotencyKey: text(f, "formKey") || undefined,
    }),
  );
}
