// Items, warehouses and stock. Stock is valued at weighted average cost per
// item and warehouse: a receipt adds its cost, an issue takes out
// qty × average. Every change writes an append-only stock_moves row and
// updates stock_levels in the same transaction; the database refuses
// negative stock and reserving more than is on hand.
import { authorize } from "@/server/kernel/authorize";
import { randomUUID } from "node:crypto";
import { ascending, lockOrder } from "@/server/kernel/lock-order";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilter, branchesFor, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import { once } from "@/server/kernel/idempotency";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { orgToday } from "@/server/kernel/numbers";
import { assertQty, lineAmount, QTY_DECIMALS_MAX, qtyCmp, qtySub, shareOf, toMilli } from "@/server/kernel/quantity";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";

// ------------------------------------------------------------------ items --

export const itemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  sku: z.string().trim().max(60).optional().transform((v) => v || null),
  unit: z.string().trim().min(1).max(30).default("قطعة"),
  kind: z.enum(["stock", "service"]).default("stock"),
  salePrice: z.number().int().nonnegative().default(0),
  taxBp: z.number().int().min(0).max(10000).default(1400),
  reorderLevel: z.number().nonnegative().default(0),
  /** Decimals a quantity of this item may have: 0 = whole units only (default), up to 3 (e.g. 2.5 m of cable). */
  qtyDecimals: z.number().int().min(0).max(QTY_DECIMALS_MAX).default(0),
  /** What the shop usually buys it for: a reference to show an expected price difference. Never the stock's cost. */
  refCost: z.number().int().nonnegative().nullable().default(null),
});

export async function createItem(tx: Tx, ctx: Ctx, input: z.input<typeof itemSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requireInAnyBranch(ctx.access, "inventory.manage");
  const d = itemSchema.parse(input);
  assertQty(d.reorderLevel, d.qtyDecimals, { allowZero: true });
  const r = await tx.query<{ id: string }>(
    `INSERT INTO items (org_id, sku, name, unit, kind, sale_price, tax_bp, reorder_level, qty_decimals, ref_cost)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [ctx.orgId, d.sku, d.name, d.unit, d.kind, d.salePrice, d.taxBp, d.reorderLevel, d.qtyDecimals, d.refCost],
  );
  const id = r.rows[0]!.id;
  await tx.query(
    "INSERT INTO item_price_changes (org_id, item_id, old_price, new_price, reason, changed_by) VALUES ($1, $2, NULL, $3, $4, $5)",
    [ctx.orgId, id, d.salePrice, "سعر الصنف أول ما اتضاف", ctx.userId],
  );
  await audit(tx, ctx, "item.create", "item", id, { name: d.name });
  return id;
}

/**
 * Lets an item be counted in decimals (cable by the meter) or back to whole
 * units. Going to fewer decimals is refused while stock or open lines still
 * hold a quantity that would not fit. Old records are never changed.
 */
export async function setItemDecimals(tx: Tx, ctx: Ctx, itemId: string, decimals: number): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requireInAnyBranch(ctx.access, "inventory.manage");
  if (!z.uuid().safeParse(itemId).success) throw notFound("item");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > QTY_DECIMALS_MAX) throw invalid("decimals must be 0 to 3");
  const r = await tx.query<{ qty_decimals: number }>("SELECT qty_decimals FROM items WHERE id = $1 FOR UPDATE", [itemId]);
  if (!r.rows[0]) throw notFound("item");
  const step = 10 ** (QTY_DECIMALS_MAX - decimals);
  if (decimals < r.rows[0].qty_decimals) {
    const misfit = await tx.query(
      `SELECT 1 FROM stock_levels WHERE item_id = $1 AND (mod(qty * 1000, $2) <> 0 OR mod(reserved * 1000, $2) <> 0)
       UNION ALL SELECT 1 FROM purchase_order_lines WHERE item_id = $1 AND (mod(qty * 1000, $2) <> 0 OR mod(received_qty * 1000, $2) <> 0)
       LIMIT 1`,
      [itemId, step],
    );
    if (misfit.rowCount) throw new AppError(409, "decimals_in_use", "stock or open orders of this item still have finer quantities");
  }
  await tx.query("UPDATE items SET qty_decimals = $2 WHERE id = $1", [itemId, decimals]);
  await audit(tx, ctx, "item.decimals", "item", itemId, { from: r.rows[0].qty_decimals, to: decimals });
}

// ----------------------------------------------------------------- prices --
// An item has one sale price for the whole company. Changing it needs
// price.manage (owner and admin by default) and a reason, and is kept in the
// item's price history. The new price applies to new sales and quotes only:
// every sale, quote and invoice already made keeps the price written on it.
// Prices per branch, scheduled prices and who else may change prices are open
// decisions; until then only this single company-wide price exists.

export const priceChangeSchema = z.object({
  itemId: z.uuid(),
  newPrice: z.number().int().nonnegative(),
  reason: z.string().trim().max(300),
});

export async function changeItemPrice(
  tx: Tx, ctx: Ctx, input: z.input<typeof priceChangeSchema>,
): Promise<{ oldPrice: number; newPrice: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  // Company-wide, because the price is the same in every branch.
  requirePermission(ctx.access, "price.manage");
  const d = priceChangeSchema.parse(input);
  if (d.reason.length < 3) throw new AppError(400, "price_reason", "write why the price changed");
  const r = await tx.query<{ sale_price: string }>("SELECT sale_price FROM items WHERE id = $1 AND is_active FOR UPDATE", [d.itemId]);
  if (!r.rows[0]) throw notFound("item");
  const oldPrice = toMinor(r.rows[0].sale_price);
  if (oldPrice === d.newPrice) throw new AppError(409, "same_price", "this is already the item's price");
  await tx.query("UPDATE items SET sale_price = $2 WHERE id = $1", [d.itemId, d.newPrice]);
  await tx.query(
    "INSERT INTO item_price_changes (org_id, item_id, old_price, new_price, reason, changed_by) VALUES ($1, $2, $3, $4, $5, $6)",
    [ctx.orgId, d.itemId, oldPrice, d.newPrice, d.reason, ctx.userId],
  );
  await audit(tx, ctx, "item.price_change", "item", d.itemId, { oldPrice, newPrice: d.newPrice, reason: d.reason });
  return { oldPrice, newPrice: d.newPrice };
}

/**
 * The barcodes of an item (ERP phase 3, P3-DATA-IMPORT-007): each one the item's alone in the company,
 * with the selling or packaging unit it is printed on. A unit is a label: no conversion is stored.
 */
export async function itemBarcodes(tx: Tx, ctx: Ctx, itemId: string): Promise<{ barcode: string; unit: string }[]> {
  requireInAnyBranch(ctx.access, "inventory.view");
  if (!z.uuid().safeParse(itemId).success) throw notFound("item");
  const r = await tx.query<{ barcode: string; unit: string }>("SELECT barcode, unit FROM item_barcodes WHERE item_id = $1 ORDER BY created_at, id", [itemId]);
  return r.rows;
}

export interface PriceChangeView { oldPrice: number | null; newPrice: number; reason: string; changedBy: string; changedAt: string }

export async function itemPriceHistory(tx: Tx, ctx: Ctx, itemId: string): Promise<PriceChangeView[]> {
  requireInAnyBranch(ctx.access, "inventory.view");
  if (!z.uuid().safeParse(itemId).success) throw notFound("item");
  const r = await tx.query<{ old_price: string | null; new_price: string; reason: string; name: string; changed_at: Date }>(
    `SELECT h.old_price, h.new_price, h.reason, u.name, h.changed_at
       FROM item_price_changes h JOIN users u ON u.id = h.changed_by
      WHERE h.item_id = $1 ORDER BY h.changed_at DESC, h.id`,
    [itemId],
  );
  return r.rows.map((h) => ({
    oldPrice: h.old_price === null ? null : toMinor(h.old_price), newPrice: toMinor(h.new_price), reason: h.reason,
    changedBy: h.name, changedAt: h.changed_at.toISOString(),
  }));
}

export interface ItemView {
  id: string;
  sku: string | null;
  name: string;
  unit: string;
  kind: "stock" | "service";
  salePrice: number;
  taxBp: number;
  reorderLevel: number;
  qtyDecimals: number;
  onHand: number;
  value: number;
  /** The reference purchase price, when one was given. */
  refCost: number | null;
}

/** Items with their stock in the warehouses of the branches the member may see (the whole company only with a company-wide permission). */
export async function listItems(tx: Tx, ctx: Ctx): Promise<ItemView[]> {
  const scope = branchFilter(ctx.access, "inventory.view");
  const r = await tx.query<{ id: string; sku: string | null; name: string; unit: string; kind: "stock" | "service"; sale_price: string; tax_bp: number; reorder_level: number; qty_decimals: number; ref_cost: string | null; on_hand: number; value: string }>(
    `SELECT i.id, i.sku, i.name, i.unit, i.kind, i.sale_price, i.tax_bp, i.reorder_level, i.qty_decimals, i.ref_cost,
            COALESCE(sum(l.qty), 0) AS on_hand, COALESCE(sum(l.value), 0) AS value
       FROM items i
       LEFT JOIN (SELECT sl.item_id, sl.qty, sl.value FROM stock_levels sl JOIN warehouses w ON w.id = sl.warehouse_id
                   WHERE $1::uuid[] IS NULL OR w.branch_id = ANY ($1)) l ON l.item_id = i.id
      WHERE i.is_active
      GROUP BY i.id ORDER BY i.name`,
    [scope],
  );
  return r.rows.map((i) => ({
    id: i.id, sku: i.sku, name: i.name, unit: i.unit, kind: i.kind, salePrice: toMinor(i.sale_price),
    taxBp: i.tax_bp, reorderLevel: i.reorder_level, qtyDecimals: i.qty_decimals, onHand: i.on_hand, value: toMinor(i.value),
    refCost: i.ref_cost === null ? null : toMinor(i.ref_cost),
  }));
}

// ------------------------------------------------------------- warehouses --

export const warehouseSchema = z.object({ name: z.string().trim().min(1).max(120), branchId: z.uuid() });

export async function createWarehouse(tx: Tx, ctx: Ctx, input: z.input<typeof warehouseSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = warehouseSchema.parse(input);
  requirePermission(ctx.access, "inventory.manage", d.branchId);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO warehouses (org_id, branch_id, name) VALUES ($1, $2, $3) RETURNING id",
    [ctx.orgId, d.branchId, d.name],
  );
  await audit(tx, ctx, "warehouse.create", "warehouse", r.rows[0]!.id, { name: d.name });
  return r.rows[0]!.id;
}

export interface WarehouseView { id: string; name: string; branchId: string; branchName: string }

/** Warehouses in branches where the member may see stock. */
export async function listWarehouses(tx: Tx, ctx: Ctx): Promise<WarehouseView[]> {
  const scope = branchesFor(ctx.access, "inventory.view");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "inventory.view");
  const r = await tx.query<{ id: string; name: string; branch_id: string; branch_name: string }>(
    `SELECT w.id, w.name, w.branch_id, b.name AS branch_name
       FROM warehouses w JOIN branches b ON b.id = w.branch_id
      WHERE w.is_active AND ($1::uuid[] IS NULL OR w.branch_id = ANY($1))
      ORDER BY w.created_at`,
    [scope === "*" ? null : scope],
  );
  return r.rows.map((w) => ({ id: w.id, name: w.name, branchId: w.branch_id, branchName: w.branch_name }));
}

/** The branch a warehouse belongs to (to check permissions against). */
export async function warehouseBranch(tx: Tx, warehouseId: string): Promise<string> {
  const r = await tx.query<{ branch_id: string }>("SELECT branch_id FROM warehouses WHERE id = $1 AND is_active", [warehouseId]);
  if (!r.rows[0]) throw notFound("warehouse");
  return r.rows[0].branch_id;
}

// ------------------------------------------------------- stock primitives --

interface Level { qty: number; value: number; reserved: number }

async function lockLevel(tx: Tx, orgId: string, itemId: string, warehouseId: string): Promise<Level> {
  lockOrder(tx, "stock", `${itemId}:${warehouseId}`);
  await tx.query(
    "INSERT INTO stock_levels (org_id, item_id, warehouse_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
    [orgId, itemId, warehouseId],
  );
  const r = await tx.query<{ qty: number; value: string; reserved: number }>(
    "SELECT qty, value, reserved FROM stock_levels WHERE item_id = $1 AND warehouse_id = $2 FOR UPDATE",
    [itemId, warehouseId],
  );
  const l = r.rows[0]!;
  return { qty: l.qty, value: toMinor(l.value), reserved: l.reserved };
}

export interface MoveRef {
  kind: "receipt" | "delivery" | "transfer" | "adjustment" | "pos" | "consume" | "produce" | "maintenance" | "return";
  refType?: string;
  refId?: string;
  note?: string;
}

async function writeMove(tx: Tx, ctx: Ctx, itemId: string, warehouseId: string, qty: number, value: number, ref: MoveRef) {
  await tx.query(
    `INSERT INTO stock_moves (org_id, item_id, warehouse_id, qty, value, kind, ref_type, ref_id, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [ctx.orgId, itemId, warehouseId, qty, value, ref.kind, ref.refType ?? null, ref.refId ?? null, ref.note ?? "", ctx.userId],
  );
}

/** How many decimals a quantity of this item may have (0 = whole units). */
export async function itemDecimals(tx: Tx, itemId: string): Promise<number> {
  const r = await tx.query<{ qty_decimals: number }>("SELECT qty_decimals FROM items WHERE id = $1", [itemId]);
  if (!r.rows[0]) throw notFound("item");
  return r.rows[0].qty_decimals;
}

/** Refuses a quantity that is zero, negative, or has more decimals than the item allows. */
export async function checkItemQty(tx: Tx, itemId: string, qty: number, opts: { allowZero?: boolean } = {}): Promise<void> {
  assertQty(qty, await itemDecimals(tx, itemId), opts);
}

async function requireStockItem(tx: Tx, itemId: string, qty?: number): Promise<void> {
  const r = await tx.query<{ kind: string; qty_decimals: number }>("SELECT kind, qty_decimals FROM items WHERE id = $1", [itemId]);
  if (!r.rows[0]) throw notFound("item");
  if (r.rows[0].kind !== "stock") throw invalid("a service item has no stock");
  if (qty !== undefined) assertQty(qty, r.rows[0].qty_decimals);
}

/** Adds stock at a known total cost. Callers check permissions. */
/**
 * Locks the stock levels a step is about to move, all of them, in ascending item:warehouse order,
 * before moving any (the lock-order contract, kernel/lock-order.ts): two documents that move the
 * same items listed in different orders then wait for each other instead of deadlocking.
 */
export async function lockStockLevels(tx: Tx, orgId: string, levels: { itemId: string; warehouseId: string }[]): Promise<void> {
  const keys = ascending(levels.map((l) => `${l.itemId}:${l.warehouseId}`));
  for (const k of keys) { const [itemId, warehouseId] = k.split(":"); await lockLevel(tx, orgId, itemId!, warehouseId!); }
}

export async function stockIn(tx: Tx, ctx: Ctx, itemId: string, warehouseId: string, qty: number, value: number, ref: MoveRef): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  if (!Number.isSafeInteger(value) || value < 0) throw invalid("bad stock value");
  await requireStockItem(tx, itemId, qty);
  await lockLevel(tx, ctx.orgId, itemId, warehouseId);
  await tx.query(
    "UPDATE stock_levels SET qty = qty + $3, value = value + $4 WHERE item_id = $1 AND warehouse_id = $2",
    [itemId, warehouseId, qty, value],
  );
  await writeMove(tx, ctx, itemId, warehouseId, qty, value, ref);
}

/**
 * Takes stock out at average cost and returns that cost. With fromReserved,
 * the quantity was reserved earlier (a confirmed sales order) and the
 * reservation is released too; otherwise only unreserved stock can leave.
 */
export async function stockOut(
  tx: Tx, ctx: Ctx, itemId: string, warehouseId: string, qty: number, ref: MoveRef, fromReserved = false,
): Promise<number> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  await requireStockItem(tx, itemId, qty);
  const l = await lockLevel(tx, ctx.orgId, itemId, warehouseId);
  const available = fromReserved ? l.qty : qtySub(l.qty, l.reserved);
  if (qtyCmp(qty, available) > 0) {
    throw new AppError(409, "insufficient_stock", `only ${available} available`);
  }
  // Exact share of the value at average cost; taking out everything takes all of it.
  const cost = shareOf(l.value, qty, l.qty);
  await tx.query(
    `UPDATE stock_levels SET qty = qty - $3, value = value - $4, reserved = reserved - $5
      WHERE item_id = $1 AND warehouse_id = $2`,
    [itemId, warehouseId, qty, cost, fromReserved ? qty : 0],
  );
  await writeMove(tx, ctx, itemId, warehouseId, -qty, -cost, ref);
  return cost;
}

/** Holds stock for a confirmed order so nobody else sells it. */
export async function reserve(tx: Tx, ctx: Ctx, itemId: string, warehouseId: string, qty: number): Promise<void> {
  await reserveForOrg(tx, ctx.orgId, itemId, warehouseId, qty);
}

/** Same as reserve, for a visitor's order in the online store (there is no signed-in member). */
export async function reserveForOrg(tx: Tx, orgId: string, itemId: string, warehouseId: string, qty: number): Promise<void> {
  const l = await lockLevel(tx, orgId, itemId, warehouseId);
  if (toMilli(qty) <= 0) throw new AppError(400, "bad_quantity", "the quantity must be more than zero");
  const free = qtySub(l.qty, l.reserved);
  if (qtyCmp(qty, free) > 0) throw new AppError(409, "insufficient_stock", `only ${free} available`);
  await tx.query("UPDATE stock_levels SET reserved = reserved + $3 WHERE item_id = $1 AND warehouse_id = $2", [itemId, warehouseId, qty]);
}

export async function release(tx: Tx, itemId: string, warehouseId: string, qty: number): Promise<void> {
  lockOrder(tx, "stock", `${itemId}:${warehouseId}`); // the row is locked by the UPDATE below (kernel/lock-order.ts)
  await tx.query(
    "UPDATE stock_levels SET reserved = greatest(reserved - $3, 0) WHERE item_id = $1 AND warehouse_id = $2",
    [itemId, warehouseId, qty],
  );
}

export async function isStockItem(tx: Tx, itemId: string): Promise<boolean> {
  const r = await tx.query<{ kind: string }>("SELECT kind FROM items WHERE id = $1", [itemId]);
  if (!r.rows[0]) throw notFound("item");
  return r.rows[0].kind === "stock";
}

// ------------------------------------------------- transfers and counting --

export const transferSchema = z.object({
  itemId: z.uuid(),
  fromWarehouseId: z.uuid(),
  toWarehouseId: z.uuid(),
  qty: z.number().positive(),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

/** Moves stock between warehouses at its average cost. The books do not change. */
export async function transferStock(tx: Tx, ctx: Ctx, input: z.input<typeof transferSchema>): Promise<{ transferId: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = transferSchema.parse(input);
  if (d.fromWarehouseId === d.toWarehouseId) throw invalid("pick two different warehouses");
  requirePermission(ctx.access, "inventory.manage", await warehouseBranch(tx, d.fromWarehouseId));
  requirePermission(ctx.access, "inventory.manage", await warehouseBranch(tx, d.toWarehouseId));
  const { idempotencyKey, ...what } = d;
  // The same key again (a double click, a retry) returns the first transfer instead of moving the stock twice.
  return once(tx, ctx, "stock_transfer", idempotencyKey, what, () => transferOnce(tx, ctx, what));
}

async function transferOnce(tx: Tx, ctx: Ctx, d: Omit<z.output<typeof transferSchema>, "idempotencyKey">): Promise<{ transferId: string }> {
  const ref = { kind: "transfer" as const, refType: "transfer", refId: randomUUID() };
  // Lock both rows in a fixed order so two opposite transfers cannot deadlock.
  for (const w of [d.fromWarehouseId, d.toWarehouseId].sort()) await lockLevel(tx, ctx.orgId, d.itemId, w);
  const cost = await stockOut(tx, ctx, d.itemId, d.fromWarehouseId, d.qty, ref);
  await stockIn(tx, ctx, d.itemId, d.toWarehouseId, d.qty, cost, ref);
  await audit(tx, ctx, "stock.transfer", "item", d.itemId, d);
  return { transferId: ref.refId };
}

export const countSchema = z.object({
  warehouseId: z.uuid(),
  reason: z.string().trim().min(1).max(300),
  lines: z.array(z.object({
    itemId: z.uuid(),
    counted: z.number().nonnegative(),
    /** Needed only when the warehouse had none of this item: the cost of each found unit. */
    unitCost: z.number().int().nonnegative().optional(),
  })).min(1),
});

/**
 * Records a stock count. Differences become adjustments at average cost and
 * one journal entry against "stock count differences".
 */
export async function countStock(tx: Tx, ctx: Ctx, input: z.input<typeof countSchema>): Promise<{ countId: string; gain: number; loss: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = countSchema.parse(input);
  // Who may count, BEFORE any stock row is locked: a member without the right is refused at once,
  // and never waits behind (or holds up) other work on the same stock.
  const branchId = await warehouseBranch(tx, d.warehouseId);
  requirePermission(ctx.access, "inventory.manage", branchId);
  await lockStockLevels(tx, ctx.orgId, d.lines.map((l) => ({ itemId: l.itemId, warehouseId: d.warehouseId })));
  const countId = randomUUID();
  const ref = { kind: "adjustment" as const, refType: "stock_count", refId: countId, note: d.reason };
  let gain = 0;
  let loss = 0;
  for (const line of d.lines) {
    await requireStockItem(tx, line.itemId);
    await checkItemQty(tx, line.itemId, line.counted, { allowZero: true });
    const l = await lockLevel(tx, ctx.orgId, line.itemId, d.warehouseId);
    const diff = qtySub(line.counted, l.qty);
    if (diff === 0) continue;
    if (qtyCmp(line.counted, l.reserved) < 0) throw new AppError(409, "reserved_stock", "the count is below what is reserved for orders");
    if (diff < 0) {
      loss += await stockOut(tx, ctx, line.itemId, d.warehouseId, -diff, ref);
    } else {
      if (l.qty <= 0 && line.unitCost === undefined) throw invalid("give the cost of the units found, since there were none before");
      // Found units are valued at the current average cost, or at the given unit cost when there were none.
      const value = l.qty > 0 ? shareOf(l.value, diff, l.qty) : lineAmount(diff, line.unitCost!);
      await stockIn(tx, ctx, line.itemId, d.warehouseId, diff, value, ref);
      gain += value;
    }
  }
  const lines: LineInput[] = [];
  if (loss > 0) lines.push({ accountCode: ACCOUNT.countDifferences, debit: loss }, { accountCode: ACCOUNT.inventory, credit: loss });
  if (gain > 0) lines.push({ accountCode: ACCOUNT.inventory, debit: gain }, { accountCode: ACCOUNT.countDifferences, credit: gain });
  if (lines.length > 0) {
    await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId, memo: `جرد: ${d.reason}`, sourceType: "stock_adjustment", sourceId: countId, lines,
    });
  }
  await audit(tx, ctx, "stock.count", "warehouse", d.warehouseId, { countId, gain, loss, reason: d.reason });
  return { countId, gain, loss };
}

// ---------------------------------------------------------------- reading --

export interface StockRow {
  itemId: string;
  itemName: string;
  unit: string;
  warehouseId: string;
  warehouseName: string;
  qty: number;
  reserved: number;
  available: number;
  value: number;
  avgCost: number;
}

export async function stockLevels(tx: Tx, ctx: Ctx): Promise<StockRow[]> {
  const scope = branchesFor(ctx.access, "inventory.view");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "inventory.view");
  const r = await tx.query<{ item_id: string; item_name: string; unit: string; warehouse_id: string; warehouse_name: string; qty: number; reserved: number; value: string }>(
    `SELECT l.item_id, i.name AS item_name, i.unit, l.warehouse_id, w.name AS warehouse_name, l.qty, l.reserved, l.value
       FROM stock_levels l JOIN items i ON i.id = l.item_id JOIN warehouses w ON w.id = l.warehouse_id
      WHERE (l.qty > 0 OR l.reserved > 0) AND ($1::uuid[] IS NULL OR w.branch_id = ANY($1))
      ORDER BY i.name, w.name`,
    [scope === "*" ? null : scope],
  );
  return r.rows.map((x) => {
    const value = toMinor(x.value);
    return {
      itemId: x.item_id, itemName: x.item_name, unit: x.unit, warehouseId: x.warehouse_id, warehouseName: x.warehouse_name,
      qty: x.qty, reserved: x.reserved, available: qtySub(x.qty, x.reserved), value, avgCost: x.qty > 0 ? shareOf(value, 1, x.qty) : 0,
    };
  });
}

export interface ReorderAlert { itemId: string; name: string; unit: string; onHand: number; reorderLevel: number }

/** Stock items at or under their reorder level, across the warehouses of the branches the member may see. */
export async function reorderAlerts(tx: Tx, ctx: Ctx): Promise<ReorderAlert[]> {
  const scope = branchFilter(ctx.access, "inventory.view");
  const r = await tx.query<{ id: string; name: string; unit: string; on_hand: number; reorder_level: number }>(
    `SELECT i.id, i.name, i.unit, COALESCE(sum(l.qty), 0) AS on_hand, i.reorder_level
       FROM items i
       LEFT JOIN (SELECT sl.item_id, sl.qty FROM stock_levels sl JOIN warehouses w ON w.id = sl.warehouse_id
                   WHERE $1::uuid[] IS NULL OR w.branch_id = ANY ($1)) l ON l.item_id = i.id
      WHERE i.is_active AND i.kind = 'stock' AND i.reorder_level > 0
      GROUP BY i.id HAVING COALESCE(sum(l.qty), 0) <= i.reorder_level
      ORDER BY i.name`,
    [scope],
  );
  return r.rows.map((x) => ({ itemId: x.id, name: x.name, unit: x.unit, onHand: x.on_hand, reorderLevel: x.reorder_level }));
}

export async function inventoryValue(tx: Tx, ctx: Ctx): Promise<number> {
  const scope = branchFilter(ctx.access, "inventory.view");
  const r = await tx.query<{ v: string }>(
    `SELECT COALESCE(sum(l.value), 0) AS v FROM stock_levels l JOIN warehouses w ON w.id = l.warehouse_id
      WHERE $1::uuid[] IS NULL OR w.branch_id = ANY ($1)`,
    [scope],
  );
  return toMinor(r.rows[0]!.v);
}

/**
 * The level at which an item counts as «قرّب يخلص» (0 = no alert). Set by whoever manages the stock;
 * it only drives the warning, it moves no stock and no money.
 */
export async function setReorderLevel(tx: Tx, ctx: Ctx, itemId: string, level: number): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requireInAnyBranch(ctx.access, "inventory.manage");
  if (!z.uuid().safeParse(itemId).success) throw notFound("item");
  const it = await tx.query<{ qty_decimals: number; reorder_level: number }>("SELECT qty_decimals, reorder_level FROM items WHERE id = $1 AND is_active FOR UPDATE", [itemId]);
  if (!it.rows[0]) throw notFound("item");
  if (!Number.isFinite(level) || level < 0) throw invalid("the alert level must be zero or more");
  assertQty(level, it.rows[0].qty_decimals, { allowZero: true });
  await tx.query("UPDATE items SET reorder_level = $2 WHERE id = $1", [itemId, level]);
  await audit(tx, ctx, "item.reorder_level", "item", itemId, { from: Number(it.rows[0].reorder_level), to: level });
}

// ------------------------------------------------------- opening stock --

export const OPENING_REASON = "رصيد أول المدة";

/**
 * The stock a shop already has of an item when it starts on LAFTA (the simple item form, the
 * stock page, later the catalog import). It is NOT a count difference and NOT income: the goods
 * were owned before the books here began. So the entry is
 *     Dr المخزون (1301)   /   Cr أرصدة افتتاحية (3102, equity)
 * and nothing reaches the income statement until the goods are sold (then: cost of goods sold).
 * No purchase, bill, payable or cash movement is made. Which equity account the balance finally
 * belongs to (capital, or a supplier balance for unpaid goods) is the accountant's call, made
 * later with one journal entry (Q-OPENING-ENTRY-01).
 *
 * Only for an item the stock place has none of: once stock exists, more of it comes from a
 * purchase or a count. The warehouse is the given one, or the only one the member may count in.
 */
export async function addOpeningStock(tx: Tx, ctx: Ctx, input: { itemId: string; qty: number; unitCost: number | null; warehouseId?: string | null }): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  if (!(input.qty > 0)) return;
  if (input.unitCost === null) throw invalid("the stock you already have needs the price you bought it for");
  if (!Number.isSafeInteger(input.unitCost) || input.unitCost < 0) throw invalid("bad unit cost");
  let warehouseId = input.warehouseId ?? null;
  if (!warehouseId) {
    const ws = await listWarehouses(tx, ctx);
    if (ws.length === 0) throw invalid("there is no stock place yet to put the opening stock in");
    if (ws.length > 1) throw invalid("choose the stock place of the opening stock");
    warehouseId = ws[0]!.id;
  }
  const branchId = await warehouseBranch(tx, warehouseId);
  requirePermission(ctx.access, "inventory.manage", branchId);
  await requireStockItem(tx, input.itemId, input.qty);
  const level = await lockLevel(tx, ctx.orgId, input.itemId, warehouseId);
  if (level.qty > 0) throw new AppError(409, "opening_exists", "opening stock is only for an item this stock place has none of");
  const openingId = randomUUID();
  const value = lineAmount(input.qty, input.unitCost);
  await stockIn(tx, ctx, input.itemId, warehouseId, input.qty, value, { kind: "adjustment", refType: "opening_stock", refId: openingId, note: OPENING_REASON });
  if (value > 0) {
    await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId, memo: OPENING_REASON, sourceType: "stock_adjustment", sourceId: openingId,
      lines: [{ accountCode: ACCOUNT.inventory, debit: value }, { accountCode: ACCOUNT.openingBalances, credit: value }],
    });
  }
  await audit(tx, ctx, "stock.opening", "item", input.itemId, { openingId, warehouseId, qty: input.qty, unitCost: input.unitCost, value });
}
