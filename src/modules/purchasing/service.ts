// Buying stock: supplier → purchase order (approved by someone with
// purchase.approve) → goods receipt (stock in, Dr inventory / Cr goods
// received not billed) → supplier bill for what was received (Dr goods
// received not billed + input VAT / Cr suppliers) → supplier payment
// (Dr suppliers / Cr cash or bank). A partial receipt leaves the order open.
import { authorize } from "@/server/kernel/authorize";
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilter, branchesFor, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { taxOf, toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { guardPayout, overdrawReason } from "@/modules/treasury/service";
import { checkItemQty, isStockItem, lockStockLevels, stockIn, warehouseBranch } from "@/modules/inventory/service";
import { lineAmount, qtyAdd, qtyCmp, qtySub } from "@/server/kernel/quantity";

// -------------------------------------------------------------- suppliers --

export const supplierSchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(30).optional().transform((v) => v || null),
  taxId: z.string().trim().max(30).optional().transform((v) => v || null),
});

export async function createSupplier(tx: Tx, ctx: Ctx, input: z.input<typeof supplierSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requireInAnyBranch(ctx.access, "purchase.manage");
  const d = supplierSchema.parse(input);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO suppliers (org_id, name, phone, tax_id) VALUES ($1, $2, $3, $4) RETURNING id",
    [ctx.orgId, d.name, d.phone, d.taxId],
  );
  await audit(tx, ctx, "supplier.create", "supplier", r.rows[0]!.id, { name: d.name });
  return r.rows[0]!.id;
}

/** Suppliers (shared by the company) with what is still owed to each on the bills of the branches the member may see. */
export async function listSuppliers(tx: Tx, ctx: Ctx) {
  const scope = branchFilter(ctx.access, "purchase.manage");
  const r = await tx.query<{ id: string; name: string; phone: string | null; due: string }>(
    `SELECT s.id, s.name, s.phone, COALESCE((SELECT sum(total - paid) FROM vendor_bills b
                                    WHERE b.supplier_id = s.id AND ($1::uuid[] IS NULL OR b.branch_id = ANY ($1))), 0) AS due
       FROM suppliers s WHERE s.is_active ORDER BY s.name`,
    [scope],
  );
  return r.rows.map((s) => ({ id: s.id, name: s.name, phone: s.phone, due: toMinor(s.due) }));
}

// -------------------------------------------------------- purchase orders --

export type PoStatus = "draft" | "approved" | "partially_received" | "received" | "cancelled";

export const poSchema = z.object({
  supplierId: z.uuid(),
  warehouseId: z.uuid(),
  expectedDate: z.iso.date().nullable().default(null),
  notes: z.string().max(1000).default(""),
  lines: z.array(z.object({
    itemId: z.uuid(),
    qty: z.number().positive(),
    unitCost: z.number().int().nonnegative(),
    taxBp: z.number().int().min(0).max(10000).optional(),
  })).min(1),
});

export async function createPurchaseOrder(tx: Tx, ctx: Ctx, input: z.input<typeof poSchema>): Promise<{ id: string; number: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = poSchema.parse(input);
  const branchId = await warehouseBranch(tx, d.warehouseId);
  requirePermission(ctx.access, "purchase.manage", branchId);
  const s = await tx.query("SELECT 1 FROM suppliers WHERE id = $1 AND is_active", [d.supplierId]);
  if (!s.rowCount) throw notFound("supplier");
  for (const l of d.lines) {
    if (!(await isStockItem(tx, l.itemId))) throw invalid("only stock items can be bought on a purchase order");
    await checkItemQty(tx, l.itemId, l.qty);
  }

  const number = await nextNumber(tx, ctx.orgId, "PO", await orgToday(tx));
  const r = await tx.query<{ id: string }>(
    `INSERT INTO purchase_orders (org_id, branch_id, number, supplier_id, warehouse_id, expected_date, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, branchId, number, d.supplierId, d.warehouseId, d.expectedDate, d.notes, ctx.userId],
  );
  const id = r.rows[0]!.id;
  for (const l of d.lines) {
    const taxBp = l.taxBp ?? (await tx.query<{ tax_bp: number }>("SELECT tax_bp FROM items WHERE id = $1", [l.itemId])).rows[0]!.tax_bp;
    await tx.query(
      `INSERT INTO purchase_order_lines (org_id, po_id, item_id, qty, unit_cost, tax_bp) VALUES ($1, $2, $3, $4, $5, $6)`,
      [ctx.orgId, id, l.itemId, l.qty, l.unitCost, taxBp],
    );
  }
  await audit(tx, ctx, "po.create", "purchase_order", id, { number });
  return { id, number };
}

async function lockPo(tx: Tx, id: string) {
  const r = await tx.query<{ status: PoStatus; branch_id: string; warehouse_id: string; supplier_id: string; number: string }>(
    "SELECT status, branch_id, warehouse_id, supplier_id, number FROM purchase_orders WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!r.rows[0]) throw notFound("purchase order");
  return r.rows[0];
}

export async function approvePurchaseOrder(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const po = await lockPo(tx, id);
  requirePermission(ctx.access, "purchase.approve", po.branch_id);
  if (po.status !== "draft") throw new AppError(409, "bad_transition", `a ${po.status} order cannot be approved`);
  await tx.query("UPDATE purchase_orders SET status = 'approved', approved_by = $2, approved_at = now() WHERE id = $1", [id, ctx.userId]);
  await audit(tx, ctx, "po.approve", "purchase_order", id);
}

export async function cancelPurchaseOrder(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const po = await lockPo(tx, id);
  requirePermission(ctx.access, "purchase.manage", po.branch_id);
  if (po.status !== "draft" && po.status !== "approved") {
    throw new AppError(409, "bad_transition", "an order that received goods cannot be cancelled");
  }
  await tx.query("UPDATE purchase_orders SET status = 'cancelled' WHERE id = $1", [id]);
  await audit(tx, ctx, "po.cancel", "purchase_order", id);
}

export const receiveSchema = z.object({
  lines: z.array(z.object({ lineId: z.uuid(), qty: z.number().nonnegative() })).min(1),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

/** Receives goods against an approved order. Quantities over what is still due are refused. */
export async function receivePurchaseOrder(
  tx: Tx, ctx: Ctx, poId: string, input: z.input<typeof receiveSchema>,
): Promise<{ receiptId: string; number: string; value: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = receiveSchema.parse(input);
  const hash = requestHash({ poId, lines: d.lines });
  if (d.idempotencyKey) {
    await lockKey(tx, "goods_receipt", d.idempotencyKey);
    const prior = await tx.query<{ id: string; number: string; value: string; request_hash: string | null }>(
      "SELECT id, number, value, request_hash FROM goods_receipts WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    if (prior.rows[0]) {
      assertSameRequest(prior.rows[0].request_hash, hash);
      return { receiptId: prior.rows[0].id, number: prior.rows[0].number, value: toMinor(prior.rows[0].value) };
    }
  }
  const po = await lockPo(tx, poId);
  requirePermission(ctx.access, "purchase.manage", po.branch_id);
  if (po.status !== "approved" && po.status !== "partially_received") {
    throw new AppError(409, "bad_transition", `a ${po.status} order cannot receive goods`);
  }
  const lines = d.lines.filter((l) => l.qty > 0);
  if (lines.length === 0) throw invalid("nothing to receive");

  const today = await orgToday(tx);
  // The stock rows first, ascending, then the number (kernel/lock-order.ts: numbers are locked last).
  const items = await tx.query<{ item_id: string }>("SELECT item_id FROM purchase_order_lines WHERE po_id = $1 AND id = ANY ($2)", [poId, lines.map((l) => l.lineId)]);
  await lockStockLevels(tx, ctx.orgId, items.rows.map((x) => ({ itemId: x.item_id, warehouseId: po.warehouse_id })));
  const number = await nextNumber(tx, ctx.orgId, "GRN", today);
  const rc = await tx.query<{ id: string }>(
    `INSERT INTO goods_receipts (org_id, po_id, number, value, idempotency_key, created_by, request_hash)
     VALUES ($1, $2, $3, 0, $4, $5, $6) RETURNING id`,
    [ctx.orgId, poId, number, d.idempotencyKey ?? null, ctx.userId, d.idempotencyKey ? hash : null],
  );
  const receiptId = rc.rows[0]!.id;
  let total = 0;
  for (const l of lines) {
    const pl = await tx.query<{ item_id: string; qty: number; received_qty: number; unit_cost: string }>(
      "SELECT item_id, qty, received_qty, unit_cost FROM purchase_order_lines WHERE id = $1 AND po_id = $2 FOR UPDATE",
      [l.lineId, poId],
    );
    const line = pl.rows[0];
    if (!line) throw notFound("order line");
    const due = qtySub(line.qty, line.received_qty);
    if (qtyCmp(l.qty, due) > 0) throw invalid(`only ${due} still due on this line`);
    // Valued as the difference of the rounded running totals, so several partial
    // receipts add up to exactly qty × cost and match the supplier bill to the piaster.
    const cost = toMinor(line.unit_cost);
    const value = lineAmount(qtyAdd(line.received_qty, l.qty), cost) - lineAmount(line.received_qty, cost);
    await stockIn(tx, ctx, line.item_id, po.warehouse_id, l.qty, value, { kind: "receipt", refType: "goods_receipt", refId: receiptId });
    await tx.query("UPDATE purchase_order_lines SET received_qty = received_qty + $2 WHERE id = $1", [l.lineId, l.qty]);
    await tx.query(
      "INSERT INTO goods_receipt_lines (org_id, receipt_id, po_line_id, qty, value) VALUES ($1, $2, $3, $4, $5)",
      [ctx.orgId, receiptId, l.lineId, l.qty, value],
    );
    total += value;
  }
  await tx.query("UPDATE goods_receipts SET value = $2 WHERE id = $1", [receiptId, total]);
  if (total > 0) {
    const entryId = await postSystemEntry(tx, ctx, {
      date: today, branchId: po.branch_id, memo: `استلام ${number} على ${po.number}`, sourceType: "goods_receipt", sourceId: receiptId,
      lines: [
        { accountCode: ACCOUNT.inventory, debit: total },
        { accountCode: ACCOUNT.receivedNotBilled, credit: total },
      ],
    });
    await tx.query("UPDATE goods_receipts SET journal_entry_id = $2 WHERE id = $1", [receiptId, entryId]);
  }
  const left = await tx.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM purchase_order_lines WHERE po_id = $1 AND received_qty < qty", [poId],
  );
  await tx.query("UPDATE purchase_orders SET status = $2 WHERE id = $1", [poId, left.rows[0]!.n === 0 ? "received" : "partially_received"]);
  await audit(tx, ctx, "po.receive", "purchase_order", poId, { receiptId, number, value: total });
  return { receiptId, number, value: total };
}

export interface PoView {
  id: string;
  number: string;
  status: PoStatus;
  supplierId: string;
  supplierName: string;
  warehouseName: string;
  createdAt: string;
  total: number;
  lines: { id: string; itemId: string; itemName: string; qty: number; receivedQty: number; billedQty: number; unitCost: number; taxBp: number }[];
}

export async function listPurchaseOrders(tx: Tx, ctx: Ctx, opts: { open?: boolean } = {}): Promise<PoView[]> {
  requireInAnyBranch(ctx.access, "purchase.manage");
  const scope = branchesFor(ctx.access, "purchase.manage");
  const r = await tx.query<{ id: string; number: string; status: PoStatus; supplier_id: string; supplier: string; warehouse: string; created_at: Date }>(
    `SELECT p.id, p.number, p.status, p.supplier_id, s.name AS supplier, w.name AS warehouse, p.created_at
       FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id JOIN warehouses w ON w.id = p.warehouse_id
      WHERE ($2::uuid[] IS NULL OR p.branch_id = ANY($2))
        AND (NOT $1 OR p.status <> 'cancelled' AND (p.status <> 'received'
            OR EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.po_id = p.id AND l.billed_qty < l.received_qty)))
      ORDER BY p.created_at DESC LIMIT 100`,
    [opts.open ?? false, scope === "*" ? null : scope],
  );
  const ids = r.rows.map((p) => p.id);
  const lines = await tx.query<{ id: string; po_id: string; item_id: string; item: string; qty: number; received_qty: number; billed_qty: number; unit_cost: string; tax_bp: number }>(
    `SELECT l.id, l.po_id, l.item_id, i.name AS item, l.qty, l.received_qty, l.billed_qty, l.unit_cost, l.tax_bp
       FROM purchase_order_lines l JOIN items i ON i.id = l.item_id WHERE l.po_id = ANY($1) ORDER BY i.name`,
    [ids],
  );
  return r.rows.map((p) => {
    const ls = lines.rows.filter((l) => l.po_id === p.id).map((l) => ({
      id: l.id, itemId: l.item_id, itemName: l.item, qty: l.qty, receivedQty: l.received_qty, billedQty: l.billed_qty,
      unitCost: toMinor(l.unit_cost), taxBp: l.tax_bp,
    }));
    return {
      id: p.id, number: p.number, status: p.status, supplierId: p.supplier_id, supplierName: p.supplier, warehouseName: p.warehouse,
      createdAt: p.created_at.toISOString(), total: ls.reduce((s, l) => s + lineAmount(l.qty, l.unitCost), 0), lines: ls,
    };
  });
}

// ---------------------------------------------------------- supplier bills --

export const billSchema = z.object({
  supplierRef: z.string().trim().min(1).max(60),
  billDate: z.iso.date().optional(),
  /** Defaults to everything received and not billed yet. */
  lines: z.array(z.object({ lineId: z.uuid(), qty: z.number().positive() })).optional(),
});

/** A supplier invoice number without spaces, in capitals (same as app_norm_ref in the database). */
export const normRef = (ref: string) => ref.replace(/\s/g, "").toUpperCase();

/** Records the supplier's invoice for goods already received, at the order's prices. */
export async function createVendorBill(tx: Tx, ctx: Ctx, poId: string, input: z.input<typeof billSchema>): Promise<{ id: string; total: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = billSchema.parse(input);
  const po = await lockPo(tx, poId);
  requirePermission(ctx.access, "purchase.manage", po.branch_id);
  const pl = await tx.query<{ id: string; received_qty: number; billed_qty: number; unit_cost: string; tax_bp: number }>(
    "SELECT id, received_qty, billed_qty, unit_cost, tax_bp FROM purchase_order_lines WHERE po_id = $1 FOR UPDATE",
    [poId],
  );
  const wanted = d.lines ?? pl.rows.filter((l) => qtyCmp(l.received_qty, l.billed_qty) > 0).map((l) => ({ lineId: l.id, qty: qtySub(l.received_qty, l.billed_qty) }));
  if (wanted.length === 0) throw new AppError(409, "nothing_to_bill", "nothing received that is not billed yet");

  // The same supplier invoice number, ignoring letter case and spaces, is the same bill.
  // Locked so two people entering it at the same moment cannot both pass.
  await lockKey(tx, "vendor_bill", `${po.supplier_id}:${normRef(d.supplierRef)}`);
  const dup = await tx.query("SELECT 1 FROM vendor_bills WHERE supplier_id = $1 AND app_norm_ref(supplier_ref) = app_norm_ref($2)", [po.supplier_id, d.supplierRef]);
  if (dup.rowCount) throw new AppError(409, "duplicate_bill", "this supplier invoice number is already entered");

  if (new Set(wanted.map((w) => w.lineId)).size !== wanted.length) throw invalid("each order line once per bill");
  let subtotal = 0;
  let tax = 0;
  const priced = wanted.map((w) => {
    const line = pl.rows.find((l) => l.id === w.lineId);
    if (!line) throw notFound("order line");
    if (qtyCmp(w.qty, qtySub(line.received_qty, line.billed_qty)) > 0) throw invalid("you can only bill what was received and not billed");
    const unit = toMinor(line.unit_cost);
    // Same running-total rounding as the receipts, so billing everything clears "received, not billed" exactly.
    const sub = lineAmount(qtyAdd(line.billed_qty, w.qty), unit) - lineAmount(line.billed_qty, unit);
    const t = taxOf(sub, line.tax_bp);
    subtotal += sub;
    tax += t;
    return { ...w, unit, taxBp: line.tax_bp, sub, t };
  });
  const total = subtotal + tax;
  const billDate = d.billDate ?? (await orgToday(tx));
  const b = await tx.query<{ id: string }>(
    `INSERT INTO vendor_bills (org_id, branch_id, supplier_id, po_id, supplier_ref, bill_date, subtotal, tax, total, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $9::bigint = 0 THEN 'paid' ELSE 'open' END, $10) RETURNING id`,
    [ctx.orgId, po.branch_id, po.supplier_id, poId, d.supplierRef, billDate, subtotal, tax, total, ctx.userId],
  );
  const billId = b.rows[0]!.id;
  for (const p of priced) {
    await tx.query(
      `INSERT INTO vendor_bill_lines (org_id, bill_id, po_line_id, qty, unit_cost, tax_bp, subtotal, tax)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [ctx.orgId, billId, p.lineId, p.qty, p.unit, p.taxBp, p.sub, p.t],
    );
    await tx.query("UPDATE purchase_order_lines SET billed_qty = billed_qty + $2 WHERE id = $1", [p.lineId, p.qty]);
  }
  if (total > 0) {
    const lines: LineInput[] = [{ accountCode: ACCOUNT.payable, credit: total }];
    if (subtotal > 0) lines.push({ accountCode: ACCOUNT.receivedNotBilled, debit: subtotal });
    if (tax > 0) lines.push({ accountCode: ACCOUNT.vatReceivable, debit: tax });
    const entryId = await postSystemEntry(tx, ctx, {
      date: billDate, branchId: po.branch_id, memo: `فاتورة مورد ${d.supplierRef} على ${po.number}`, sourceType: "vendor_bill", sourceId: billId, lines,
    });
    await tx.query("UPDATE vendor_bills SET journal_entry_id = $2 WHERE id = $1", [billId, entryId]);
  }
  await audit(tx, ctx, "bill.create", "vendor_bill", billId, { poId, supplierRef: d.supplierRef, total });
  return { id: billId, total };
}

export const supplierPaymentSchema = z.object({
  billId: z.uuid(),
  amount: z.number().int().positive(),
  method: z.enum(["cash", "transfer"]),
  idempotencyKey: z.string().min(8).max(100).optional(),
  overdrawReason,
});

export async function paySupplier(tx: Tx, ctx: Ctx, input: z.input<typeof supplierPaymentSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = supplierPaymentSchema.parse(input);
  const hash = requestHash({ billId: d.billId, amount: d.amount, method: d.method });
  if (d.idempotencyKey) {
    await lockKey(tx, "supplier_payment", d.idempotencyKey);
    const prior = await tx.query<{ id: string; request_hash: string | null }>(
      "SELECT id, request_hash FROM supplier_payments WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    if (prior.rows[0]) {
      assertSameRequest(prior.rows[0].request_hash, hash);
      return prior.rows[0].id;
    }
  }
  const r = await tx.query<{ branch_id: string; total: string; paid: string; supplier_ref: string }>(
    "SELECT branch_id, total, paid, supplier_ref FROM vendor_bills WHERE id = $1 FOR UPDATE", [d.billId],
  );
  const bill = r.rows[0];
  if (!bill) throw notFound("bill");
  requirePermission(ctx.access, "purchase.manage", bill.branch_id);
  const due = toMinor(bill.total) - toMinor(bill.paid);
  if (due <= 0) throw new AppError(409, "already_paid", "this bill is fully paid");
  if (d.amount > due) throw invalid(`amount is more than what is due (${due})`);

  const p = await tx.query<{ id: string }>(
    `INSERT INTO supplier_payments (org_id, branch_id, bill_id, amount, method, idempotency_key, created_by, request_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, bill.branch_id, d.billId, d.amount, d.method, d.idempotencyKey ?? null, ctx.userId, d.idempotencyKey ? hash : null],
  );
  const paymentId = p.rows[0]!.id;
  await guardPayout(tx, ctx, { method: d.method, amount: d.amount, branchId: bill.branch_id, sourceType: "supplier_payment", sourceId: paymentId, overdrawReason: d.overdrawReason });
  const entryId = await postSystemEntry(tx, ctx, {
    date: await orgToday(tx), branchId: bill.branch_id, memo: `سداد للمورد ${bill.supplier_ref}`, sourceType: "supplier_payment", sourceId: paymentId,
    lines: [
      { accountCode: ACCOUNT.payable, debit: d.amount },
      { accountCode: d.method === "cash" ? ACCOUNT.cash : ACCOUNT.bank, credit: d.amount },
    ],
  });
  await tx.query("UPDATE supplier_payments SET journal_entry_id = $2 WHERE id = $1", [paymentId, entryId]);
  await tx.query(
    "UPDATE vendor_bills SET paid = paid + $2, status = CASE WHEN paid + $2 = total THEN 'paid' ELSE 'open' END WHERE id = $1",
    [d.billId, d.amount],
  );
  await audit(tx, ctx, "bill.pay", "vendor_bill", d.billId, { amount: d.amount, method: d.method });
  return paymentId;
}

export interface BillView {
  id: string; supplierId: string; supplierName: string; supplierRef: string; poNumber: string; billDate: string;
  total: number; paid: number; status: "open" | "paid";
}

export async function listBills(tx: Tx, ctx: Ctx, opts: { open?: boolean } = {}): Promise<BillView[]> {
  requireInAnyBranch(ctx.access, "purchase.manage");
  const scope = branchesFor(ctx.access, "purchase.manage");
  const r = await tx.query<{ id: string; supplier_id: string; supplier: string; supplier_ref: string; po_number: string; bill_date: string; total: string; paid: string; status: "open" | "paid" }>(
    `SELECT b.id, b.supplier_id, s.name AS supplier, b.supplier_ref, p.number AS po_number,
            to_char(b.bill_date, 'YYYY-MM-DD') AS bill_date, b.total, b.paid, b.status
       FROM vendor_bills b JOIN suppliers s ON s.id = b.supplier_id JOIN purchase_orders p ON p.id = b.po_id
      WHERE ($2::uuid[] IS NULL OR b.branch_id = ANY($2)) AND (NOT $1 OR b.status = 'open')
      ORDER BY b.bill_date DESC, b.created_at DESC LIMIT 100`,
    [opts.open ?? false, scope === "*" ? null : scope],
  );
  return r.rows.map((b) => ({
    id: b.id, supplierId: b.supplier_id, supplierName: b.supplier, supplierRef: b.supplier_ref, poNumber: b.po_number,
    billDate: b.bill_date, total: toMinor(b.total), paid: toMinor(b.paid), status: b.status,
  }));
}
