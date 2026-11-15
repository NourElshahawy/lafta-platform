import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, seedCatalog, type TestOrg } from "./helpers";
import {
  countStock, createItem, createWarehouse, listItems, listWarehouses, reorderAlerts, stockLevels, transferStock,
} from "@/modules/inventory/service";
import {
  approvePurchaseOrder, createPurchaseOrder, createSupplier, createVendorBill, paySupplier, receivePurchaseOrder,
} from "@/modules/purchasing/service";
import { cancelSalesOrder, confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import { recordPayment } from "@/modules/billing/service";
import { trialBalance } from "@/modules/ledger/service";
import { balanceSheet, incomeStatement, payables, receivables } from "@/modules/reports/service";
import { setupTransaction } from "@/server/kernel/lock-order";

async function warehouse(org: TestOrg) {
  const ws = await as(org.owner, org.orgId, (tx, ctx) => listWarehouses(tx, ctx));
  return ws[0]!.id;
}

/** Buys qty units at unitCost (piasters) into the warehouse: order, approve, receive. */
async function buy(org: TestOrg, itemId: string, warehouseId: string, qty: number, unitCost: number, taxBp = 1400) {
  return as(org.owner, org.orgId, async (tx, ctx) => {
    setupTransaction(tx); // a fixture: order, approve and receive at once
    const supplierId = await createSupplier(tx, ctx, { name: "مورد الأدوات" });
    const po = await createPurchaseOrder(tx, ctx, { supplierId, warehouseId, lines: [{ itemId, qty, unitCost, taxBp }] });
    await approvePurchaseOrder(tx, ctx, po.id);
    const line = await tx.query<{ id: string }>("SELECT id FROM purchase_order_lines WHERE po_id = $1", [po.id]);
    await receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: line.rows[0]!.id, qty }] });
    return { poId: po.id, supplierId, lineId: line.rows[0]!.id };
  });
}

const balanceOf = (tb: { code: string; debit: number; credit: number }[], code: string) => {
  const r = tb.find((x) => x.code === code);
  return r ? r.debit - r.credit : 0;
};

describe("ERP", () => {
  it("every new organization gets a main warehouse", async () => {
    const org = await newOrg();
    const ws = await as(org.owner, org.orgId, (tx, ctx) => listWarehouses(tx, ctx));
    expect(ws.map((w) => w.name)).toEqual(["المخزن الرئيسي"]);
  });

  it("purchase: partial receipt keeps the order open; bill and payment clear the supplier balance", async () => {
    const org = await newOrg();
    const wh = await warehouse(org);
    const itemId = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "شامبو", salePrice: 15000 }));
    const { poId, lineId } = await as(org.owner, org.orgId, async (tx, ctx) => {
      const supplierId = await createSupplier(tx, ctx, { name: "شركة النيل" });
      const po = await createPurchaseOrder(tx, ctx, { supplierId, warehouseId: wh, lines: [{ itemId, qty: 10, unitCost: 10000 }] });
      const line = await tx.query<{ id: string }>("SELECT id FROM purchase_order_lines WHERE po_id = $1", [po.id]);
      return { poId: po.id, lineId: line.rows[0]!.id };
    });

    // Not approved yet: cannot receive.
    await expect(as(org.owner, org.orgId, (tx, ctx) => receivePurchaseOrder(tx, ctx, poId, { lines: [{ lineId, qty: 4 }] })))
      .rejects.toMatchObject({ code: "bad_transition" });
    await as(org.owner, org.orgId, (tx, ctx) => approvePurchaseOrder(tx, ctx, poId));

    const key = "receipt-key-0001";
    const first = await as(org.owner, org.orgId, (tx, ctx) => receivePurchaseOrder(tx, ctx, poId, { lines: [{ lineId, qty: 4 }], idempotencyKey: key }));
    const again = await as(org.owner, org.orgId, (tx, ctx) => receivePurchaseOrder(tx, ctx, poId, { lines: [{ lineId, qty: 4 }], idempotencyKey: key }));
    expect(again.receiptId).toBe(first.receiptId);
    let status = await as(org.owner, org.orgId, (tx) => tx.query("SELECT status FROM purchase_orders WHERE id = $1", [poId]));
    expect(status.rows[0].status).toBe("partially_received");

    await expect(as(org.owner, org.orgId, (tx, ctx) => receivePurchaseOrder(tx, ctx, poId, { lines: [{ lineId, qty: 7 }] })))
      .rejects.toMatchObject({ status: 400 });
    await as(org.owner, org.orgId, (tx, ctx) => receivePurchaseOrder(tx, ctx, poId, { lines: [{ lineId, qty: 6 }] }));
    status = await as(org.owner, org.orgId, (tx) => tx.query("SELECT status FROM purchase_orders WHERE id = $1", [poId]));
    expect(status.rows[0].status).toBe("received");

    const bill = await as(org.owner, org.orgId, (tx, ctx) => createVendorBill(tx, ctx, poId, { supplierRef: "F-778" }));
    expect(bill.total).toBe(114000); // 10 × 100 + 14%
    await expect(as(org.owner, org.orgId, (tx, ctx) => createVendorBill(tx, ctx, poId, { supplierRef: "F-779" })))
      .rejects.toMatchObject({ code: "nothing_to_bill" });

    let tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(balanceOf(tb, "1301")).toBe(100000);
    expect(balanceOf(tb, "2102")).toBe(0);
    expect(balanceOf(tb, "1401")).toBe(14000);
    expect(balanceOf(tb, "2101")).toBe(-114000);
    expect((await as(org.owner, org.orgId, (tx, ctx) => payables(tx, ctx)))[0]!.total).toBe(114000);

    await as(org.owner, org.orgId, (tx, ctx) => paySupplier(tx, ctx, { billId: bill.id, amount: 114000, method: "transfer" }));
    tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(balanceOf(tb, "2101")).toBe(0);
    expect(balanceOf(tb, "1102")).toBe(-114000);
    expect(await as(org.owner, org.orgId, (tx, ctx) => payables(tx, ctx))).toEqual([]);
  });

  it("the same supplier invoice number cannot be entered twice", async () => {
    const org = await newOrg();
    const wh = await warehouse(org);
    const itemId = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "صبغة" }));
    const a = await buy(org, itemId, wh, 2, 5000);
    await as(org.owner, org.orgId, (tx, ctx) => createVendorBill(tx, ctx, a.poId, { supplierRef: "INV-1", lines: [{ lineId: a.lineId, qty: 1 }] }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => createVendorBill(tx, ctx, a.poId, { supplierRef: "INV-1" })))
      .rejects.toMatchObject({ code: "duplicate_bill" });
  });

  it("sale: confirm reserves stock, delivery costs it at average cost, invoice and payment post to the books", async () => {
    const org = await newOrg("محل أدوات كهربائية");
    const cat = await seedCatalog(org);
    const wh = await warehouse(org);
    const itemId = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "لمبة LED", salePrice: 30000, reorderLevel: 6 }));
    await buy(org, itemId, wh, 10, 10000); // 10 @ 100
    await buy(org, itemId, wh, 10, 20000); // 10 @ 200 → average 150

    const so = await as(org.owner, org.orgId, (tx, ctx) => createQuote(tx, ctx, { customerId: cat.customerId, warehouseId: wh, lines: [{ itemId, qty: 15 }] }));
    await as(org.owner, org.orgId, (tx, ctx) => confirmSalesOrder(tx, ctx, so.id));

    // Only 5 left unreserved: a second order for 6 is refused.
    const so2 = await as(org.owner, org.orgId, (tx, ctx) => createQuote(tx, ctx, { customerId: cat.customerId, warehouseId: wh, lines: [{ itemId, qty: 6 }] }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => confirmSalesOrder(tx, ctx, so2.id))).rejects.toMatchObject({ code: "insufficient_stock" });

    const { cost } = await as(org.owner, org.orgId, (tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
    expect(cost).toBe(15 * 15000);
    const invoice = await as(org.owner, org.orgId, (tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
    expect(invoice.subtotal).toBe(15 * 30000);
    expect(invoice.total).toBe(Math.round(15 * 30000 * 1.14));
    await expect(as(org.owner, org.orgId, (tx, ctx) => invoiceSalesOrder(tx, ctx, so.id))).rejects.toMatchObject({ code: "bad_transition" });

    expect((await as(org.owner, org.orgId, (tx, ctx) => receivables(tx, ctx)))[0]!.current).toBe(invoice.total);
    await as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: invoice.id, amount: invoice.total, method: "cash" }));
    expect(await as(org.owner, org.orgId, (tx, ctx) => receivables(tx, ctx))).toEqual([]);

    const pl = await as(org.owner, org.orgId, (tx, ctx) => incomeStatement(tx, ctx, "2000-01-01", "2999-12-31"));
    expect(pl.revenue.find((x) => x.code === "4102")!.amount).toBe(450000);
    expect(pl.expenses.find((x) => x.code === "5102")!.amount).toBe(225000);
    expect(pl.netIncome).toBe(225000);
    const bs = await as(org.owner, org.orgId, (tx, ctx) => balanceSheet(tx, ctx, "2999-12-31"));
    expect(bs.totalAssets).toBe(bs.totalLiabilitiesAndEquity);
    expect(bs.assets.find((x) => x.code === "1301")!.amount).toBe(5 * 15000);

    // 5 left, reorder level 6 → alert.
    const alerts = await as(org.owner, org.orgId, (tx, ctx) => reorderAlerts(tx, ctx));
    expect(alerts).toMatchObject([{ itemId, onHand: 5 }]);
  });

  it("cancelling a confirmed order gives the reserved stock back", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const wh = await warehouse(org);
    const itemId = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مكواة شعر", salePrice: 90000 }));
    await buy(org, itemId, wh, 3, 50000);
    const so = await as(org.owner, org.orgId, (tx, ctx) => createQuote(tx, ctx, { customerId: cat.customerId, warehouseId: wh, lines: [{ itemId, qty: 3 }] }));
    await as(org.owner, org.orgId, (tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
    expect((await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]!.available).toBe(0);
    await as(org.owner, org.orgId, (tx, ctx) => cancelSalesOrder(tx, ctx, so.id));
    expect((await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]!.available).toBe(3);
  });

  it("a stock count posts the difference; a transfer moves stock without touching the books", async () => {
    const org = await newOrg();
    const wh = await warehouse(org);
    const itemId = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "كريم" }));
    await buy(org, itemId, wh, 10, 4000);

    const res = await as(org.owner, org.orgId, (tx, ctx) =>
      countStock(tx, ctx, { warehouseId: wh, reason: "جرد آخر الشهر", lines: [{ itemId, counted: 8 }] }));
    expect(res).toMatchObject({ loss: 8000, gain: 0 });
    let tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(balanceOf(tb, "5103")).toBe(8000);
    expect(balanceOf(tb, "1301")).toBe(32000);

    const wh2 = await as(org.owner, org.orgId, (tx, ctx) => createWarehouse(tx, ctx, { name: "مخزن الفرع", branchId: org.branchId }));
    await as(org.owner, org.orgId, (tx, ctx) => transferStock(tx, ctx, { itemId, fromWarehouseId: wh, toWarehouseId: wh2, qty: 3 }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => transferStock(tx, ctx, { itemId, fromWarehouseId: wh, toWarehouseId: wh2, qty: 6 })))
      .rejects.toMatchObject({ code: "insufficient_stock" });
    const levels = await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx));
    expect(levels.map((l) => [l.warehouseId, l.qty, l.value]).sort()).toEqual([[wh, 5, 20000], [wh2, 3, 12000]].sort());
    tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(balanceOf(tb, "1301")).toBe(32000);
  });

  it("stock history cannot be edited by the app, and stock can never go negative", async () => {
    const org = await newOrg();
    const wh = await warehouse(org);
    const itemId = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مشط" }));
    await buy(org, itemId, wh, 1, 1000);
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE stock_moves SET qty = 100"))).rejects.toThrow(/permission denied/);
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE stock_levels SET qty = -1"))).rejects.toThrow(/check constraint/);
  });

  it("roles: a branch manager cannot approve purchases, a receptionist cannot see stock, other organizations see nothing", async () => {
    const org = await newOrg();
    const other = await newOrg("Org Other");
    const wh = await warehouse(org);
    const itemId = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "سر المهنة" }));
    const manager = await addTeamMember(org, "branch_manager", org.branchId);
    const po = await as(manager, org.orgId, async (tx, ctx) => {
      const supplierId = await createSupplier(tx, ctx, { name: "مورد" });
      return createPurchaseOrder(tx, ctx, { supplierId, warehouseId: wh, lines: [{ itemId, qty: 1, unitCost: 100 }] });
    });
    await expect(as(manager, org.orgId, (tx, ctx) => approvePurchaseOrder(tx, ctx, po.id))).rejects.toMatchObject({ status: 403 });

    const receptionist = await addTeamMember(org, "receptionist", org.branchId);
    await expect(as(receptionist, org.orgId, (tx, ctx) => listItems(tx, ctx))).rejects.toMatchObject({ status: 403 });
    expect(await as(other.owner, other.orgId, (tx, ctx) => listItems(tx, ctx))).toEqual([]);
  });
});
