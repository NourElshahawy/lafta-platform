// Manufacturing. A recipe (BOM) says what goes into a product; a new
// version replaces the old one, which is kept. A manufacturing order copies
// the components when it is created, so changing the recipe later never
// changes an order. Starting the order takes the components out of stock at
// average cost into work in progress (once: a second start is refused).
// Completing it puts the good units into stock at the material cost; the
// share of scrapped units goes to "manufacturing scrap".
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilter, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { isStockItem, lockStockLevels, stockIn, stockOut, warehouseBranch } from "@/modules/inventory/service";

export const bomSchema = z.object({
  itemId: z.uuid(),
  outputQty: z.number().int().positive().default(1),
  lines: z.array(z.object({ itemId: z.uuid(), qty: z.number().int().positive() })).min(1),
});

/** Saves a new recipe version for the product; earlier versions are archived. */
export async function createBom(tx: Tx, ctx: Ctx, input: z.input<typeof bomSchema>): Promise<{ id: string; version: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requireInAnyBranch(ctx.access, "manufacturing.manage");
  const d = bomSchema.parse(input);
  if (!(await isStockItem(tx, d.itemId))) throw invalid("the product must be a stock item");
  const seen = new Set<string>();
  for (const l of d.lines) {
    if (l.itemId === d.itemId) throw invalid("a product cannot be its own component");
    if (seen.has(l.itemId)) throw invalid("each component once");
    seen.add(l.itemId);
    if (!(await isStockItem(tx, l.itemId))) throw invalid("components must be stock items");
  }
  await tx.query("SELECT 1 FROM items WHERE id = $1 FOR UPDATE", [d.itemId]); // one new version at a time
  const v = await tx.query<{ v: number }>("SELECT COALESCE(max(version), 0)::int + 1 AS v FROM boms WHERE item_id = $1", [d.itemId]);
  const version = v.rows[0]!.v;
  await tx.query("UPDATE boms SET status = 'archived' WHERE item_id = $1 AND status = 'active'", [d.itemId]);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO boms (org_id, item_id, version, output_qty, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [ctx.orgId, d.itemId, version, d.outputQty, ctx.userId],
  );
  const id = r.rows[0]!.id;
  for (const l of d.lines) {
    await tx.query("INSERT INTO bom_lines (org_id, bom_id, item_id, qty) VALUES ($1, $2, $3, $4)", [ctx.orgId, id, l.itemId, l.qty]);
  }
  await audit(tx, ctx, "bom.create", "bom", id, { itemId: d.itemId, version });
  return { id, version };
}

export interface BomView { id: string; itemId: string; itemName: string; version: number; outputQty: number; lines: { itemName: string; qty: number }[] }

export async function listBoms(tx: Tx, ctx: Ctx): Promise<BomView[]> {
  requireInAnyBranch(ctx.access, "manufacturing.manage");
  const r = await tx.query<{ id: string; item_id: string; name: string; version: number; output_qty: number }>(
    "SELECT b.id, b.item_id, i.name, b.version, b.output_qty FROM boms b JOIN items i ON i.id = b.item_id WHERE b.status = 'active' ORDER BY i.name",
  );
  const l = await tx.query<{ bom_id: string; name: string; qty: number }>(
    "SELECT l.bom_id, i.name, l.qty FROM bom_lines l JOIN items i ON i.id = l.item_id WHERE l.bom_id = ANY($1) ORDER BY i.name",
    [r.rows.map((b) => b.id)],
  );
  return r.rows.map((b) => ({
    id: b.id, itemId: b.item_id, itemName: b.name, version: b.version, outputQty: b.output_qty,
    lines: l.rows.filter((x) => x.bom_id === b.id).map((x) => ({ itemName: x.name, qty: x.qty })),
  }));
}

export const moSchema = z.object({ bomId: z.uuid(), warehouseId: z.uuid(), qty: z.number().int().positive() });

export async function createManufacturingOrder(tx: Tx, ctx: Ctx, input: z.input<typeof moSchema>): Promise<{ id: string; number: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = moSchema.parse(input);
  const branchId = await warehouseBranch(tx, d.warehouseId);
  requirePermission(ctx.access, "manufacturing.manage", branchId);
  const b = await tx.query<{ item_id: string; output_qty: number; status: string }>("SELECT item_id, output_qty, status FROM boms WHERE id = $1", [d.bomId]);
  const bom = b.rows[0];
  if (!bom) throw notFound("recipe");
  if (bom.status !== "active") throw invalid("use the current recipe version");
  if (d.qty % bom.output_qty !== 0) throw invalid(`the quantity must be a multiple of ${bom.output_qty}`);
  const batches = d.qty / bom.output_qty;

  const number = await nextNumber(tx, ctx.orgId, "MO", await orgToday(tx));
  const r = await tx.query<{ id: string }>(
    `INSERT INTO manufacturing_orders (org_id, branch_id, number, bom_id, item_id, warehouse_id, planned_qty, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, branchId, number, d.bomId, bom.item_id, d.warehouseId, d.qty, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await tx.query(
    `INSERT INTO manufacturing_order_components (org_id, mo_id, item_id, qty)
     SELECT $1, $2, item_id, qty * $3 FROM bom_lines WHERE bom_id = $4`,
    [ctx.orgId, id, batches, d.bomId],
  );
  await audit(tx, ctx, "mo.create", "manufacturing_order", id, { number, qty: d.qty });
  return { id, number };
}

async function lockMo(tx: Tx, id: string) {
  const r = await tx.query<{ status: string; branch_id: string; warehouse_id: string; item_id: string; number: string; material_cost: string }>(
    "SELECT status, branch_id, warehouse_id, item_id, number, material_cost FROM manufacturing_orders WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!r.rows[0]) throw notFound("manufacturing order");
  return r.rows[0];
}

/** Takes the components out of stock into work in progress. */
export async function startManufacturingOrder(tx: Tx, ctx: Ctx, id: string): Promise<{ materialCost: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const mo = await lockMo(tx, id);
  requirePermission(ctx.access, "manufacturing.manage", mo.branch_id);
  if (mo.status !== "draft") throw new AppError(409, "bad_transition", `a ${mo.status} order cannot start`);
  const comps = await tx.query<{ id: string; item_id: string; qty: number }>(
    "SELECT id, item_id, qty FROM manufacturing_order_components WHERE mo_id = $1 ORDER BY item_id",
    [id],
  );
  let total = 0;
  await lockStockLevels(tx, ctx.orgId, [...comps.rows.map((c) => ({ itemId: c.item_id, warehouseId: mo.warehouse_id })), { itemId: mo.item_id, warehouseId: mo.warehouse_id }]);
  for (const c of comps.rows) {
    const cost = await stockOut(tx, ctx, c.item_id, mo.warehouse_id, c.qty, { kind: "consume", refType: "manufacturing_order", refId: id });
    await tx.query("UPDATE manufacturing_order_components SET cost = $2 WHERE id = $1", [c.id, cost]);
    total += cost;
  }
  let entryId: string | null = null;
  if (total > 0) {
    entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: mo.branch_id, memo: `صرف خامات ${mo.number}`, sourceType: "mo_start", sourceId: id,
      lines: [{ accountCode: ACCOUNT.workInProgress, debit: total }, { accountCode: ACCOUNT.inventory, credit: total }],
    });
  }
  await tx.query(
    "UPDATE manufacturing_orders SET status = 'in_progress', material_cost = $2, start_entry_id = $3, started_at = now() WHERE id = $1",
    [id, total, entryId],
  );
  await audit(tx, ctx, "mo.start", "manufacturing_order", id, { materialCost: total });
  return { materialCost: total };
}

export const completeSchema = z.object({ producedQty: z.number().int().nonnegative(), scrapQty: z.number().int().nonnegative().default(0) });

export async function completeManufacturingOrder(
  tx: Tx, ctx: Ctx, id: string, input: z.input<typeof completeSchema>,
): Promise<{ goodValue: number; scrapValue: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = completeSchema.parse(input);
  if (d.producedQty + d.scrapQty === 0) throw invalid("enter what was produced or scrapped");
  const mo = await lockMo(tx, id);
  requirePermission(ctx.access, "manufacturing.manage", mo.branch_id);
  if (mo.status !== "in_progress") throw new AppError(409, "bad_transition", `a ${mo.status} order cannot be completed`);
  const material = toMinor(mo.material_cost);
  const goodValue = d.producedQty === 0 ? 0 : Math.round((material * d.producedQty) / (d.producedQty + d.scrapQty));
  const scrapValue = material - goodValue;
  if (d.producedQty > 0) {
    await stockIn(tx, ctx, mo.item_id, mo.warehouse_id, d.producedQty, goodValue, { kind: "produce", refType: "manufacturing_order", refId: id });
  }
  const lines: LineInput[] = [];
  if (goodValue > 0) lines.push({ accountCode: ACCOUNT.inventory, debit: goodValue });
  if (scrapValue > 0) lines.push({ accountCode: ACCOUNT.scrap, debit: scrapValue });
  let entryId: string | null = null;
  if (material > 0) {
    lines.push({ accountCode: ACCOUNT.workInProgress, credit: material });
    entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: mo.branch_id, memo: `إنتاج ${mo.number}`, sourceType: "mo_complete", sourceId: id, lines,
    });
  }
  await tx.query(
    `UPDATE manufacturing_orders SET status = 'done', produced_qty = $2, scrap_qty = $3, complete_entry_id = $4, completed_at = now()
      WHERE id = $1`,
    [id, d.producedQty, d.scrapQty, entryId],
  );
  await audit(tx, ctx, "mo.complete", "manufacturing_order", id, { ...d, goodValue, scrapValue });
  return { goodValue, scrapValue };
}

export async function cancelManufacturingOrder(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const mo = await lockMo(tx, id);
  requirePermission(ctx.access, "manufacturing.manage", mo.branch_id);
  if (mo.status !== "draft") throw new AppError(409, "bad_transition", "only an order that has not started can be cancelled");
  await tx.query("UPDATE manufacturing_orders SET status = 'cancelled' WHERE id = $1", [id]);
  await audit(tx, ctx, "mo.cancel", "manufacturing_order", id);
}

export interface MoView {
  id: string; number: string; itemName: string; status: string; plannedQty: number; producedQty: number | null; scrapQty: number | null;
  materialCost: number; warehouseName: string; components: { itemName: string; qty: number }[];
}

export async function listManufacturingOrders(tx: Tx, ctx: Ctx): Promise<MoView[]> {
  const scope = branchFilter(ctx.access, "manufacturing.manage");
  const r = await tx.query<{ id: string; number: string; name: string; status: string; planned_qty: number; produced_qty: number | null; scrap_qty: number | null; material_cost: string; warehouse: string }>(
    `SELECT m.id, m.number, i.name, m.status, m.planned_qty, m.produced_qty, m.scrap_qty, m.material_cost, w.name AS warehouse
       FROM manufacturing_orders m JOIN items i ON i.id = m.item_id JOIN warehouses w ON w.id = m.warehouse_id
      WHERE $1::uuid[] IS NULL OR m.branch_id = ANY ($1)
      ORDER BY m.created_at DESC LIMIT 50`,
    [scope],
  );
  const c = await tx.query<{ mo_id: string; name: string; qty: number }>(
    "SELECT c.mo_id, i.name, c.qty FROM manufacturing_order_components c JOIN items i ON i.id = c.item_id WHERE c.mo_id = ANY($1) ORDER BY i.name",
    [r.rows.map((m) => m.id)],
  );
  return r.rows.map((m) => ({
    id: m.id, number: m.number, itemName: m.name, status: m.status, plannedQty: m.planned_qty, producedQty: m.produced_qty,
    scrapQty: m.scrap_qty, materialCost: toMinor(m.material_cost), warehouseName: m.warehouse,
    components: c.rows.filter((x) => x.mo_id === m.id).map((x) => ({ itemName: x.name, qty: x.qty })),
  }));
}
