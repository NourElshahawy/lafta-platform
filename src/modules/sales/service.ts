// Selling items: quote → confirmed order (stock reserved) → delivered (stock
// out at average cost, Dr cost of goods sold / Cr inventory) → invoiced
// (through billing, Dr receivables / Cr sales revenue / Cr VAT). Payment is
// collected with billing's recordPayment, like any invoice. A quote can come
// from a CRM deal (opportunityId).
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";
import { taxOf, toMinor } from "@/server/kernel/money";
import { saleTaxRate } from "@/modules/tax/status";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry } from "@/modules/ledger/service";
import { checkItemQty, isStockItem, lockStockLevels, release, reserve, stockOut, warehouseBranch } from "@/modules/inventory/service";
import { lineAmount } from "@/server/kernel/quantity";
import { invoiceSettlements, issueInvoiceForSalesOrder, type InvoiceSettlement, type InvoiceView } from "@/modules/billing/service";

export type SoStatus = "quote" | "confirmed" | "delivered" | "invoiced" | "cancelled";

export const quoteSchema = z.object({
  customerId: z.uuid(),
  warehouseId: z.uuid(),
  opportunityId: z.uuid().nullable().default(null),
  validUntil: z.iso.date().nullable().default(null),
  notes: z.string().max(1000).default(""),
  lines: z.array(z.object({
    itemId: z.uuid(),
    qty: z.number().positive(),
    /** Defaults to the item's sale price. */
    unitPrice: z.number().int().nonnegative().optional(),
    taxBp: z.number().int().min(0).max(10000).optional(),
  })).min(1),
});

export async function createQuote(tx: Tx, ctx: Ctx, input: z.input<typeof quoteSchema>): Promise<{ id: string; number: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = quoteSchema.parse(input);
  const branchId = await warehouseBranch(tx, d.warehouseId);
  requirePermission(ctx.access, "sales.manage", branchId);
  const c = await tx.query("SELECT 1 FROM customers WHERE id = $1", [d.customerId]);
  if (!c.rowCount) throw notFound("customer");

  const number = await nextNumber(tx, ctx.orgId, "SO", await orgToday(tx));
  const r = await tx.query<{ id: string }>(
    `INSERT INTO sales_orders (org_id, branch_id, number, customer_id, warehouse_id, opportunity_id, valid_until, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [ctx.orgId, branchId, number, d.customerId, d.warehouseId, d.opportunityId, d.validUntil, d.notes, ctx.userId],
  );
  const id = r.rows[0]!.id;
  const rate = await saleTaxRate(tx); // the company's VAT status decides (modules/tax/status.ts)
  for (const l of d.lines) {
    const it = await tx.query<{ sale_price: string; tax_bp: number }>("SELECT sale_price, tax_bp FROM items WHERE id = $1 AND is_active", [l.itemId]);
    if (!it.rows[0]) throw notFound("item");
    await checkItemQty(tx, l.itemId, l.qty);
    const listPrice = toMinor(it.rows[0].sale_price);
    if ((l.unitPrice !== undefined && l.unitPrice !== listPrice) || (l.taxBp !== undefined && l.taxBp !== it.rows[0].tax_bp)) {
      requirePermission(ctx.access, "price.override", branchId);
      await audit(tx, ctx, "so.price_change", "sales_order", id, { itemId: l.itemId, listPrice, unitPrice: l.unitPrice ?? listPrice, taxBp: l.taxBp ?? it.rows[0].tax_bp });
    }
    await tx.query(
      "INSERT INTO sales_order_lines (org_id, so_id, item_id, qty, unit_price, tax_bp) VALUES ($1, $2, $3, $4, $5, $6)",
      [ctx.orgId, id, l.itemId, l.qty, l.unitPrice ?? toMinor(it.rows[0].sale_price), rate(l.taxBp ?? it.rows[0].tax_bp)],
    );
  }
  await audit(tx, ctx, "so.quote", "sales_order", id, { number });
  return { id, number };
}

async function lockSo(tx: Tx, id: string) {
  const r = await tx.query<{ status: SoStatus; branch_id: string; warehouse_id: string; customer_id: string; number: string }>(
    "SELECT status, branch_id, warehouse_id, customer_id, number FROM sales_orders WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!r.rows[0]) throw notFound("sales order");
  return r.rows[0];
}

async function soLines(tx: Tx, id: string) {
  const r = await tx.query<{ item_id: string; name: string; sku: string | null; unit: string; qty: number; unit_price: string; tax_bp: number }>(
    `SELECT l.item_id, i.name, i.sku, i.unit, l.qty, l.unit_price, l.tax_bp FROM sales_order_lines l JOIN items i ON i.id = l.item_id
      WHERE l.so_id = $1 ORDER BY l.item_id`,
    [id],
  );
  return r.rows;
}

/** The stock rows of an order's lines, ascending, before any of them moves (kernel/lock-order.ts). */
async function lockSoStock(tx: Tx, ctx: Ctx, id: string, warehouseId: string): Promise<void> {
  const stocked: { itemId: string; warehouseId: string }[] = [];
  for (const l of await soLines(tx, id)) if (await isStockItem(tx, l.item_id)) stocked.push({ itemId: l.item_id, warehouseId });
  await lockStockLevels(tx, ctx.orgId, stocked);
}

/** The customer accepted: reserve the stock. Refused when there is not enough available. */
export async function confirmSalesOrder(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const so = await lockSo(tx, id);
  requirePermission(ctx.access, "sales.manage", so.branch_id);
  if (so.status !== "quote") throw new AppError(409, "bad_transition", `a ${so.status} order cannot be confirmed`);
  await lockSoStock(tx, ctx, id, so.warehouse_id);
  for (const l of await soLines(tx, id)) {
    if (await isStockItem(tx, l.item_id)) await reserve(tx, ctx, l.item_id, so.warehouse_id, l.qty);
  }
  await tx.query("UPDATE sales_orders SET status = 'confirmed' WHERE id = $1", [id]);
  await audit(tx, ctx, "so.confirm", "sales_order", id);
}

export async function cancelSalesOrder(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const so = await lockSo(tx, id);
  requirePermission(ctx.access, "sales.manage", so.branch_id);
  if (so.status !== "quote" && so.status !== "confirmed") {
    throw new AppError(409, "bad_transition", "a delivered order cannot be cancelled");
  }
  if (so.status === "confirmed") {
    await lockSoStock(tx, ctx, id, so.warehouse_id);
    for (const l of await soLines(tx, id)) {
      if (await isStockItem(tx, l.item_id)) await release(tx, l.item_id, so.warehouse_id, l.qty);
    }
  }
  await tx.query("UPDATE sales_orders SET status = 'cancelled' WHERE id = $1", [id]);
  await audit(tx, ctx, "so.cancel", "sales_order", id);
}

/** Goods leave the warehouse: stock out at average cost and post the cost of sales. */
export async function deliverSalesOrder(tx: Tx, ctx: Ctx, id: string): Promise<{ cost: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const so = await lockSo(tx, id);
  requirePermission(ctx.access, "sales.manage", so.branch_id);
  if (so.status !== "confirmed") throw new AppError(409, "bad_transition", `a ${so.status} order cannot be delivered`);
  await lockSoStock(tx, ctx, id, so.warehouse_id);
  let cost = 0;
  for (const l of await soLines(tx, id)) {
    if (await isStockItem(tx, l.item_id)) {
      cost += await stockOut(tx, ctx, l.item_id, so.warehouse_id, l.qty, { kind: "delivery", refType: "sales_order", refId: id }, true);
    }
  }
  let entryId: string | null = null;
  if (cost > 0) {
    entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: so.branch_id, memo: `تسليم ${so.number}`, sourceType: "delivery", sourceId: id,
      lines: [
        { accountCode: ACCOUNT.costOfSales, debit: cost },
        { accountCode: ACCOUNT.inventory, credit: cost },
      ],
    });
  }
  await tx.query("UPDATE sales_orders SET status = 'delivered', cost = $2, delivery_entry_id = $3 WHERE id = $1", [id, cost, entryId]);
  await audit(tx, ctx, "so.deliver", "sales_order", id, { cost });
  return { cost };
}

export async function invoiceSalesOrder(tx: Tx, ctx: Ctx, id: string): Promise<InvoiceView> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const so = await lockSo(tx, id);
  requirePermission(ctx.access, "sales.manage", so.branch_id);
  if (so.status !== "delivered") throw new AppError(409, "bad_transition", `a ${so.status} order cannot be invoiced`);
  const lines = await soLines(tx, id);
  const invoice = await issueInvoiceForSalesOrder(tx, ctx, {
    salesOrderId: id,
    branchId: so.branch_id,
    customerId: so.customer_id,
    orderNumber: so.number,
    lines: lines.map((l) => ({ description: l.name, sku: l.sku, unit: l.unit, quantity: l.qty, unitPrice: toMinor(l.unit_price), taxBp: l.tax_bp })),
  });
  await tx.query("UPDATE sales_orders SET status = 'invoiced' WHERE id = $1", [id]);
  return invoice;
}

export interface SoView {
  id: string;
  number: string;
  status: SoStatus;
  customerId: string;
  customerName: string;
  warehouseName: string;
  createdAt: string;
  subtotal: number;
  tax: number;
  total: number;
  cost: number;
  lines: { itemName: string; qty: number; unitPrice: number }[];
  /** `paid` is everything that lowered the debt, money or not; `settlement` says how. */
  invoice: { id: string; number: string; total: number; paid: number; settlement: InvoiceSettlement } | null;
}

export async function listSalesOrders(tx: Tx, ctx: Ctx): Promise<SoView[]> {
  requireInAnyBranch(ctx.access, "sales.manage");
  const scope = branchesFor(ctx.access, "sales.manage");
  const r = await tx.query<{ id: string; number: string; status: SoStatus; customer_id: string; customer: string; warehouse: string; created_at: Date; cost: string; inv_id: string | null; inv_number: string | null; inv_total: string | null; inv_paid: string | null }>(
    `SELECT s.id, s.number, s.status, s.customer_id, c.name AS customer, w.name AS warehouse, s.created_at, s.cost,
            i.id AS inv_id, i.number AS inv_number, i.total AS inv_total, i.paid AS inv_paid
       FROM sales_orders s JOIN customers c ON c.id = s.customer_id JOIN warehouses w ON w.id = s.warehouse_id
       LEFT JOIN invoices i ON i.sales_order_id = s.id
      WHERE ($1::uuid[] IS NULL OR s.branch_id = ANY($1))
      ORDER BY s.created_at DESC LIMIT 100`,
    [scope === "*" ? null : scope],
  );
  const lines = await tx.query<{ so_id: string; name: string; qty: number; unit_price: string; tax_bp: number }>(
    `SELECT l.so_id, i.name, l.qty, l.unit_price, l.tax_bp FROM sales_order_lines l JOIN items i ON i.id = l.item_id
      WHERE l.so_id = ANY($1) ORDER BY i.name`,
    [r.rows.map((s) => s.id)],
  );
  const how = await invoiceSettlements(tx, r.rows.flatMap((s) => (s.inv_id ? [s.inv_id] : [])));
  return r.rows.map((s) => {
    const ls = lines.rows.filter((l) => l.so_id === s.id);
    const subtotal = ls.reduce((a, l) => a + lineAmount(l.qty, toMinor(l.unit_price)), 0);
    const tax = ls.reduce((a, l) => a + taxOf(lineAmount(l.qty, toMinor(l.unit_price)), l.tax_bp), 0);
    return {
      id: s.id, number: s.number, status: s.status, customerId: s.customer_id, customerName: s.customer, warehouseName: s.warehouse,
      createdAt: s.created_at.toISOString(), subtotal, tax, total: subtotal + tax, cost: toMinor(s.cost),
      lines: ls.map((l) => ({ itemName: l.name, qty: l.qty, unitPrice: toMinor(l.unit_price) })),
      invoice: s.inv_id ? { id: s.inv_id, number: s.inv_number!, total: toMinor(s.inv_total), paid: toMinor(s.inv_paid), settlement: how.get(s.inv_id)! } : null,
    };
  });
}
