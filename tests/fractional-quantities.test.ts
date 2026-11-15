// Fractional quantities: cable sold by the meter. Stock, purchases, quotes,
// cashier sales and invoices take 2.5; whole-unit items still refuse it; the
// money math is exact and the books stay balanced.
import { randomUUID } from "node:crypto";
import { upgradeDbName } from "./test-db";
import { describe, expect, it } from "vitest";
import { Client } from "pg";
import "./helpers";
import { createShop, EGP, poLines, runAs, type Shop } from "../scripts/electrical-shop/shop";
import { bootstrap } from "../scripts/bootstrap-db";
import { migrate } from "../scripts/migrate";
import { AppError } from "@/server/kernel/errors";
import { lineAmount, qtyAdd, shareOf, toMilli } from "@/server/kernel/quantity";
import { countStock, createItem, inventoryValue, setItemDecimals, stockLevels, transferStock } from "@/modules/inventory/service";
import { approvePurchaseOrder, createPurchaseOrder, createVendorBill, receivePurchaseOrder } from "@/modules/purchasing/service";
import { getReceipt, openSession, sell } from "@/modules/pos/service";
import { confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import { getInvoiceDocument } from "@/modules/billing/service";
import { trialBalance } from "@/modules/ledger/service";

const code = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return e instanceof AppError ? e.code : (e as Error).message; }
};

async function shop(): Promise<Shop> {
  const tag = randomUUID().slice(0, 8);
  return createShop({ ownerEmail: `frac-${tag}@example.com`, ownerName: "مالك", ownerPassword: `Pw-${tag}-long`, teamDomain: `frac-${tag}.example.com` });
}

/** Cable sold by the meter, one decimal allowed, 12.50 EGP a meter. */
async function cable(s: Shop) {
  return runAs(s.owner.id, s.orgId)((tx, ctx) => createItem(tx, ctx, { name: "سلك 1.5 مم بالمتر", unit: "متر", salePrice: 1250, taxBp: 1400, qtyDecimals: 1 }));
}

async function buy(s: Shop, itemId: string, receipts: number[], unitCost: number, wh = s.whA) {
  const owner = runAs(s.owner.id, s.orgId);
  const total = receipts.reduce((a, q) => qtyAdd(a, q), 0);
  const po = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: wh, lines: [{ itemId, qty: total, unitCost }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id));
  const l = await poLines(owner, po.id);
  for (const q of receipts) await owner((tx, ctx) => receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: l.get(itemId)!, qty: q }] }));
  return po;
}

async function books(s: Shop) {
  const owner = runAs(s.owner.id, s.orgId);
  const tb = await owner((tx, ctx) => trialBalance(tx, ctx));
  const net = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return {
    balanced: tb.reduce((a, r) => a + r.debit, 0) === tb.reduce((a, r) => a + r.credit, 0),
    inventory: net("1301"),
    receivedNotBilled: net("2102"),
    stockValue: await owner((tx, ctx) => inventoryValue(tx, ctx)),
  };
}

describe("exact quantity math", () => {
  it("adds, multiplies and shares without floating point errors", () => {
    expect(qtyAdd(qtyAdd(0.1, 0.1), 0.1)).toBe(0.3);
    expect(lineAmount(2.5, 1250)).toBe(3125);
    expect(lineAmount(0.3, 333)).toBe(100); // 99.9 rounds half up to 100
    expect(lineAmount(1.005, 100)).toBe(101); // 100.5 → 101, where 1.005 * 100 in floating point is 100.49999
    expect(shareOf(16350, 2.5, 15)).toBe(2725);
    expect(shareOf(1000, 3, 3)).toBe(1000);
    expect(() => toMilli(2.0005)).toThrow(AppError);
  });
});

describe("cable by the meter", () => {
  it("buys 100.5 m in two receipts, sells 2.5 m at the cashier, and the cost, stock and books are exact", async () => {
    const s = await shop();
    const id = await cable(s);
    const po = await buy(s, id, [50.2, 50.3], 833);
    const owner = runAs(s.owner.id, s.orgId);
    await owner((tx, ctx) => createVendorBill(tx, ctx, po.id, { supplierRef: "CABLE-1" }));
    // Two partial receipts add up to the bill to the piaster: nothing left in "received, not billed".
    expect((await books(s)).receivedNotBilled).toBe(0);
    expect((await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === id)).toMatchObject({ qty: 100.5, value: lineAmount(100.5, 833) });

    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    const sale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: id, qty: 2.5 }] }));
    expect(sale.subtotal).toBe(3125);
    expect(sale.tax).toBe(438); // 14% of 31.25 = 4.375, rounded half up
    expect(sale.total).toBe(3563);
    expect(sale.cost).toBe(shareOf(lineAmount(100.5, 833), 2.5, 100.5));
    const left = (await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === id)!;
    expect(left.qty).toBe(98);
    expect(left.value).toBe(lineAmount(100.5, 833) - sale.cost);

    const receipt = await cashier((tx, ctx) => getReceipt(tx, ctx, sale.id));
    expect(receipt.snapshot.lines[0]).toMatchObject({ qty: 2.5, unit: "متر", unitPrice: 1250, total: 3563 });

    const b = await books(s);
    expect(b.balanced).toBe(true);
    expect(b.inventory).toBe(b.stockValue);
  });

  it("keeps the weighted average cost with fractions, and selling everything leaves zero value", async () => {
    const s = await shop();
    const id = await cable(s);
    await buy(s, id, [10.5], 1000);
    await buy(s, id, [4.5], 1300);
    const owner = runAs(s.owner.id, s.orgId);
    const lvl = (await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === id)!;
    expect(lvl).toMatchObject({ qty: 15, value: 16350, avgCost: 1090 });

    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    const a = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: id, qty: 2.5 }] }));
    expect(a.cost).toBe(2725);
    const b = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "card", lines: [{ itemId: id, qty: 12.5 }] }));
    expect(a.cost + b.cost).toBe(16350);
    expect((await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === id)).toBeUndefined();
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: id, qty: 0.1 }] })))).toBe("insufficient_stock");
    const books_ = await books(s);
    expect(books_.balanced).toBe(true);
    expect(books_.inventory).toBe(books_.stockValue);
  });

  it("quotes, delivers and invoices 2.5 m; transfers and counts in meters", async () => {
    const s = await shop();
    const id = await cable(s);
    await buy(s, id, [20], 800);
    const mgr = runAs(s.team.managerA.id, s.orgId);
    const so = await mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.contractor, warehouseId: s.whA, lines: [{ itemId: id, qty: 2.5 }] }));
    await mgr((tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
    expect((await mgr((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === id)).toMatchObject({ qty: 20, reserved: 2.5, available: 17.5 });
    await mgr((tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
    const inv = await mgr((tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
    expect(inv.total).toBe(3125 + 438);
    const doc = await mgr((tx, ctx) => getInvoiceDocument(tx, ctx, inv.id));
    expect(doc.snapshot.lines[0]).toMatchObject({ qty: 2.5, unitPrice: 1250 });

    const owner = runAs(s.owner.id, s.orgId);
    await owner((tx, ctx) => transferStock(tx, ctx, { itemId: id, fromWarehouseId: s.whA, toWarehouseId: s.whB, qty: 0.5 }));
    await owner((tx, ctx) => countStock(tx, ctx, { warehouseId: s.whA, reason: "جرد بالمتر", lines: [{ itemId: id, counted: 16.8 }] }));
    const rows = (await owner((tx, ctx) => stockLevels(tx, ctx))).filter((l) => l.itemId === id);
    expect(rows.map((r) => r.qty).sort()).toEqual([0.5, 16.8]);
    const b = await books(s);
    expect(b.balanced).toBe(true);
    expect(b.inventory).toBe(b.stockValue);
  });

  it("refuses more decimals than the item allows, a whole-unit item at 2.5, and zero", async () => {
    const s = await shop();
    const id = await cable(s);
    await buy(s, id, [5], 800);
    const owner = runAs(s.owner.id, s.orgId);
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: id, qty: 2.55 }] })))).toBe("bad_quantity");
    // A piece item stays whole everywhere.
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led9, qty: 2.5 }] })))).toBe("bad_quantity");
    expect(await code(owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: s.whA, lines: [{ itemId: s.items.led9, qty: 2.5, unitCost: 100 }] })))).toBe("bad_quantity");
    expect(await code(owner((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.walkIn, warehouseId: s.whA, lines: [{ itemId: s.items.led9, qty: 1.5 }] })))).toBe("bad_quantity");
    expect(await code(owner((tx, ctx) => countStock(tx, ctx, { warehouseId: s.whA, reason: "x", lines: [{ itemId: s.items.led9, counted: 0.5, unitCost: 10 }] })))).toBe("bad_quantity");
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: id, qty: 0 }] })))).not.toBe("ok");

    // Fewer decimals are refused while stock still holds finer quantities; more are allowed.
    await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: id, qty: 0.5 }] }));
    expect(await code(owner((tx, ctx) => setItemDecimals(tx, ctx, id, 0)))).toBe("decimals_in_use");
    expect(await code(owner((tx, ctx) => setItemDecimals(tx, ctx, id, 2)))).toBe("ok");
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: id, qty: 0.25 }] })))).toBe("ok");
    expect(await code(runAs(s.team.cashierA.id, s.orgId)((tx, ctx) => setItemDecimals(tx, ctx, id, 3)))).toBe("forbidden");
    const other = await shop();
    expect(await code(runAs(other.owner.id, other.orgId)((tx, ctx) => setItemDecimals(tx, ctx, id, 3)))).toBe("not_found");
  });
});

describe("upgrade to fractional quantities", () => {
  it("keeps every old whole quantity exactly and starts every item at whole units", async () => {
    const host = process.env.PGHOST ?? "localhost";
    const port = process.env.PGPORT ?? "5432";
    const adminUrl = process.env.ADMIN_DATABASE_URL ?? `postgres://postgres:postgres@${host}:${port}/postgres`;
    const dbName = upgradeDbName("qty"); // dropped and rebuilt: derived from the isolated test database (tests/test-db.ts)
    await bootstrap({ adminUrl, dbName, ownerPassword: "lafta_owner", appPassword: "lafta_app", reset: true });
    await migrate(`postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`, () => {}, "0017_prices_documents.sql");
    const su = new Client({ connectionString: adminUrl.replace(/\/[^/]*$/, `/${dbName}`) });
    await su.connect();
    try {
      const org = (await su.query<{ id: string }>("INSERT INTO organizations (name, business_type) VALUES ('قديمة', 'retail') RETURNING id")).rows[0]!.id;
      const user = (await su.query<{ id: string }>("INSERT INTO users (email, name) VALUES ('old-q@example.com', 'قديم') RETURNING id")).rows[0]!.id;
      const br = (await su.query<{ id: string }>("INSERT INTO branches (org_id, name) VALUES ($1, 'ف') RETURNING id", [org])).rows[0]!.id;
      const wh = (await su.query<{ id: string }>("INSERT INTO warehouses (org_id, branch_id, name) VALUES ($1, $2, 'م') RETURNING id", [org, br])).rows[0]!.id;
      const sup = (await su.query<{ id: string }>("INSERT INTO suppliers (org_id, name) VALUES ($1, 'مورد') RETURNING id", [org])).rows[0]!.id;
      const item = (await su.query<{ id: string }>("INSERT INTO items (org_id, name, reorder_level) VALUES ($1, 'لمبة', 4) RETURNING id", [org])).rows[0]!.id;
      await su.query("INSERT INTO stock_levels (org_id, item_id, warehouse_id, qty, value, reserved) VALUES ($1, $2, $3, 7, 700, 2)", [org, item, wh]);
      const po = (await su.query<{ id: string }>("INSERT INTO purchase_orders (org_id, branch_id, number, supplier_id, warehouse_id, created_by) VALUES ($1, $2, 'PO-1', $3, $4, $5) RETURNING id", [org, br, sup, wh, user])).rows[0]!.id;
      await su.query("INSERT INTO purchase_order_lines (org_id, po_id, item_id, qty, unit_cost, tax_bp, received_qty) VALUES ($1, $2, $3, 5, 100, 1400, 3)", [org, po, item]);

      await migrate(`postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`, () => {});
      const lvl = (await su.query("SELECT qty, reserved, value FROM stock_levels")).rows[0];
      expect(lvl).toEqual({ qty: 7, reserved: 2, value: "700" });
      expect((await su.query("SELECT qty, received_qty, billed_qty FROM purchase_order_lines")).rows[0]).toEqual({ qty: 5, received_qty: 3, billed_qty: 0 });
      expect((await su.query("SELECT qty_decimals, reorder_level FROM items")).rows[0]).toEqual({ qty_decimals: 0, reorder_level: 4 });
      const types = await su.query<{ table_name: string; data_type: string }>(
        "SELECT table_name, data_type FROM information_schema.columns WHERE column_name = 'qty' AND table_name IN ('stock_levels', 'pos_sale_lines', 'sales_order_lines') ORDER BY table_name",
      );
      expect(types.rows.map((r) => r.data_type)).toEqual(["numeric", "numeric", "numeric"]);
    } finally {
      await su.end();
    }
  });
});
