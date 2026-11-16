// Returns from a cashier sale, from an invoiced sales order, and to a
// supplier. A return is always linked to its original document and moves
// draft → pending_review → approved → posted (or rejected / cancelled).
//
// - Nobody can return more than was sold (or billed by the supplier), even
//   with two requests at the same moment: the original document is locked
//   and every open return counts against it.
// - Approving is separate from posting, and both are separate from paying
//   the refund (its own permission; by default not the approver).
// - A return of a sale that is still owed settles that debt first (ERP phase 2, slice E): the
//   credit note is put on its invoice for as much as is owed, and only the rest is owed back to
//   the customer. That rest is refunded by someone who may refund, or kept as purchase credit
//   when the customer agrees; it is never turned into store credit without their word, and a
//   refund the law requires stays possible here. The invoice, its payments and the receipt are
//   never edited: each step is its own linked record.
// - Money owed back leaves the place it came into (after the third report): the refund is broken
//   down by what was really collected for the sale, newest first, and each part goes back the
//   way it came in. Whoever pays it does not pick a way: a sale collected by card is never paid
//   back out of a cash drawer, cash never becomes a «transfer», a card part is refused whole (the
//   card provider is not called from here), and a transfer back is recorded only on the person's
//   confirmation that they made it, with the bank's reference. This is the SAME code a correction
//   of an invoice runs (billing/money-back.ts); returns have no rule of their own.
// - Posting is OFF until the company's return policy is approved
//   (return_settings.posting_enabled). The window, refund method, cost of
//   returned goods and tax treatment are open decisions. The treatment used
//   when posting is switched on is the proposal documented in the README:
//   the original price, discount, tax and cost, in proportion, as new
//   reversing entries. Posted entries are never edited.
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor, can, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, forbidden, invalid, notFound } from "@/server/kernel/errors";
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { taxOf, toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { lineAmount, qtyAdd, qtyCmp, qtySub, shareOf } from "@/server/kernel/quantity";
import { docParties, type DocSnapshot } from "@/server/kernel/document";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { guardPayout, overdrawReason } from "@/modules/treasury/service";
import { checkItemQty, isStockItem, lockStockLevels, stockIn, stockOut } from "@/modules/inventory/service";
import { lockOrder } from "@/server/kernel/lock-order";
import { lockCredit } from "@/modules/collections/credit";
import { hasUntracedBack, moneySources, planMoneyBack, recordBankTransfer, sumOf, wayOf, type BackWay, type Origin, type PaidBy, type PlanPart, type Way } from "@/modules/billing/money-back";

export type ReturnKind = "pos_sale" | "sales_order" | "supplier";
export type ReturnStatus = "draft" | "pending_review" | "approved" | "posted" | "rejected" | "cancelled";
export type Condition = "sellable" | "inspect" | "damaged";

const OPEN: ReturnStatus[] = ["draft", "pending_review", "approved", "posted"];

// ---------------------------------------------------------------- settings --

export interface ReturnSettings {
  /** Posting is really possible: the company switched it on AND the platform recorded the policy approval. */
  postingEnabled: boolean;
  /** The company's own switch (stays off while the policy is not approved). */
  postingSwitch: boolean;
  /** The return policy approval (founder + accountant) is recorded by the LAFTA platform for this company. */
  policyApproved: boolean;
  windowDays: number | null;
  refundNeedsSecondPerson: boolean;
}

export async function getReturnSettings(tx: Tx): Promise<ReturnSettings> {
  const r = await tx.query<{ posting_enabled: boolean; window_days: number | null; refund_needs_second_person: boolean }>(
    "SELECT posting_enabled, window_days, refund_needs_second_person FROM return_settings WHERE org_id = app_current_org()",
  );
  const approved = (await tx.query<{ ok: boolean }>("SELECT app_policy_approved('returns.posting', app_current_org()) AS ok")).rows[0]!.ok;
  const s = r.rows[0];
  // The careful default: nothing posts, no window is enforced, the approver does not pay.
  const postingSwitch = s?.posting_enabled ?? false;
  return {
    postingEnabled: postingSwitch && approved,
    postingSwitch,
    policyApproved: approved,
    windowDays: s?.window_days ?? null,
    refundNeedsSecondPerson: s?.refund_needs_second_person ?? true,
  };
}

export const settingsSchema = z.object({
  postingEnabled: z.boolean(),
  windowDays: z.number().int().positive().max(3650).nullable(),
  refundNeedsSecondPerson: z.boolean(),
});

/**
 * Company return settings (org.manage, audited). Switching posting on is
 * refused until the LAFTA platform has recorded the approval of the return
 * policy (founder and accountant) for this company: holding org.manage is
 * not enough (audit P0-2). The database refuses it too.
 */
export async function updateReturnSettings(tx: Tx, ctx: Ctx, input: z.input<typeof settingsSchema>): Promise<ReturnSettings> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "org.manage");
  const d = settingsSchema.parse(input);
  const before = await getReturnSettings(tx);
  if (d.postingEnabled && !before.policyApproved) {
    throw new AppError(409, "policy_not_approved", "returns posting stays off until the return policy approval is recorded by the platform");
  }
  await tx.query(
    `INSERT INTO return_settings (org_id, posting_enabled, window_days, refund_needs_second_person, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (org_id) DO UPDATE SET posting_enabled = $2, window_days = $3, refund_needs_second_person = $4, updated_by = $5, updated_at = now()`,
    [ctx.orgId, d.postingEnabled, d.windowDays, d.refundNeedsSecondPerson, ctx.userId],
  );
  const after = await getReturnSettings(tx);
  await audit(tx, ctx, "returns.settings", "organization", ctx.orgId, {
    before: { postingEnabled: before.postingSwitch, windowDays: before.windowDays, refundNeedsSecondPerson: before.refundNeedsSecondPerson },
    after: d,
  });
  return after;
}

// ------------------------------------------------------------ the sources --

interface SourceLine {
  id: string;
  itemId: string;
  name: string;
  unit: string;
  /** Sold (customer) or billed by the supplier: the most that can come back. */
  qty: number;
  unitPrice: number;
  taxBp: number;
  /** Customer lines: the line's net amount, tax and cost, to return in proportion. */
  net: number;
  tax: number;
  cost: number;
}

interface Source {
  kind: ReturnKind;
  id: string;
  number: string;
  /** "إيصال بيع", "فاتورة" or "أمر شراء", for the note. */
  label: string;
  branchId: string;
  warehouseId: string;
  date: Date;
  customerId: string | null;
  supplierId: string | null;
  invoiceId: string | null;
  lines: SourceLine[];
}

const CREATE_PERMISSION = { pos_sale: "pos.sell", sales_order: "sales.manage", supplier: "purchase.manage" } as const;

async function loadSource(tx: Tx, kind: ReturnKind, id: string): Promise<Source> {
  if (!z.uuid().safeParse(id).success) throw notFound("document");
  if (kind === "pos_sale") {
    const r = await tx.query<{ number: string; created_at: Date; customer_id: string | null; branch_id: string; warehouse_id: string; invoice_id: string | null }>(
      `SELECT p.number, p.created_at, p.customer_id, g.branch_id, g.warehouse_id, i.id AS invoice_id
         FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id JOIN pos_registers g ON g.id = s.register_id
         LEFT JOIN invoices i ON i.pos_sale_id = p.id WHERE p.id = $1`,
      [id],
    );
    const p = r.rows[0];
    if (!p) throw notFound("sale");
    const ls = await tx.query<{ id: string; item_id: string; name: string; unit: string; qty: number; unit_price: string; discount: string; tax_bp: number; tax: string; cost: string }>(
      `SELECT l.id, l.item_id, i.name, i.unit, l.qty, l.unit_price, l.discount, l.tax_bp, l.tax, l.cost
         FROM pos_sale_lines l JOIN items i ON i.id = l.item_id WHERE l.sale_id = $1 ORDER BY l.id`,
      [id],
    );
    return {
      kind, id, number: p.number, label: "إيصال بيع", branchId: p.branch_id, warehouseId: p.warehouse_id, date: p.created_at,
      // A sale on credit has an invoice: its return settles what is owed on it before anything is refunded.
      customerId: p.customer_id, supplierId: null, invoiceId: p.invoice_id,
      lines: ls.rows.map((l) => ({
        id: l.id, itemId: l.item_id, name: l.name, unit: l.unit, qty: l.qty, unitPrice: toMinor(l.unit_price), taxBp: l.tax_bp,
        net: lineAmount(l.qty, toMinor(l.unit_price)) - toMinor(l.discount), tax: toMinor(l.tax), cost: toMinor(l.cost),
      })),
    };
  }
  if (kind === "sales_order") {
    const r = await tx.query<{ status: string; branch_id: string; warehouse_id: string; customer_id: string; inv_id: string | null; inv_number: string | null; inv_at: Date | null }>(
      `SELECT s.status, s.branch_id, s.warehouse_id, s.customer_id, i.id AS inv_id, i.number AS inv_number, i.created_at AS inv_at
         FROM sales_orders s LEFT JOIN invoices i ON i.sales_order_id = s.id WHERE s.id = $1`,
      [id],
    );
    const so = r.rows[0];
    if (!so) throw notFound("sales order");
    if (so.status !== "invoiced" || !so.inv_id) throw new AppError(409, "not_returnable", "only an invoiced order can be returned");
    const ls = await tx.query<{ id: string; item_id: string; name: string; unit: string; qty: number; unit_price: string; tax_bp: number }>(
      `SELECT l.id, l.item_id, i.name, i.unit, l.qty, l.unit_price, l.tax_bp
         FROM sales_order_lines l JOIN items i ON i.id = l.item_id WHERE l.so_id = $1 ORDER BY l.id`,
      [id],
    );
    // The cost that left the warehouse for each item of this order, shared over its lines by quantity.
    const mv = await tx.query<{ item_id: string; qty: number; value: string }>(
      "SELECT item_id, -sum(qty) AS qty, -sum(value) AS value FROM stock_moves WHERE ref_type = 'sales_order' AND ref_id = $1 GROUP BY item_id",
      [id],
    );
    return {
      kind, id, number: so.inv_number!, label: "فاتورة", branchId: so.branch_id, warehouseId: so.warehouse_id, date: so.inv_at!,
      customerId: so.customer_id, supplierId: null, invoiceId: so.inv_id,
      lines: ls.rows.map((l) => {
        const net = lineAmount(l.qty, toMinor(l.unit_price));
        const m = mv.rows.find((x) => x.item_id === l.item_id);
        return {
          id: l.id, itemId: l.item_id, name: l.name, unit: l.unit, qty: l.qty, unitPrice: toMinor(l.unit_price), taxBp: l.tax_bp,
          net, tax: taxOf(net, l.tax_bp), cost: m && m.qty > 0 ? shareOf(toMinor(m.value), Math.min(l.qty, m.qty), m.qty) : 0,
        };
      }),
    };
  }
  const r = await tx.query<{ number: string; status: string; branch_id: string; warehouse_id: string; supplier_id: string; created_at: Date }>(
    "SELECT number, status, branch_id, warehouse_id, supplier_id, created_at FROM purchase_orders WHERE id = $1",
    [id],
  );
  const po = r.rows[0];
  if (!po) throw notFound("purchase order");
  if (po.status !== "received" && po.status !== "partially_received") throw new AppError(409, "not_returnable", "nothing was received on this order");
  const ls = await tx.query<{ id: string; item_id: string; name: string; unit: string; billed_qty: number; unit_cost: string; tax_bp: number }>(
    `SELECT l.id, l.item_id, i.name, i.unit, l.billed_qty, l.unit_cost, l.tax_bp
       FROM purchase_order_lines l JOIN items i ON i.id = l.item_id WHERE l.po_id = $1 ORDER BY l.id`,
    [id],
  );
  return {
    kind, id, number: po.number, label: "أمر شراء", branchId: po.branch_id, warehouseId: po.warehouse_id, date: po.created_at,
    customerId: null, supplierId: po.supplier_id, invoiceId: null,
    // Only what the supplier billed can go back on a debit note; unbilled goods are corrected on the order.
    lines: ls.rows.filter((l) => l.billed_qty > 0).map((l) => ({
      id: l.id, itemId: l.item_id, name: l.name, unit: l.unit, qty: l.billed_qty, unitPrice: toMinor(l.unit_cost), taxBp: l.tax_bp,
      net: 0, tax: 0, cost: 0,
    })),
  };
}

/** Quantity per original line already in returns that are open or posted (optionally only posted, and not counting one return). */
async function returnedQty(tx: Tx, lineIds: string[], opts: { postedOnly?: boolean; except?: string } = {}): Promise<Map<string, number>> {
  const r = await tx.query<{ source_line_id: string; qty: number }>(
    `SELECT l.source_line_id, sum(l.qty) AS qty FROM return_lines l JOIN return_documents d ON d.id = l.return_id
      WHERE l.source_line_id = ANY($1) AND d.status = ANY($2) AND ($3::uuid IS NULL OR d.id <> $3)
      GROUP BY l.source_line_id`,
    [lineIds, opts.postedOnly ? ["posted"] : OPEN, opts.except ?? null],
  );
  return new Map(r.rows.map((x) => [x.source_line_id, x.qty]));
}

/**
 * The amounts of returning `qty` of a line when `before` of it was already
 * posted back: the difference of rounded running shares, so returning a line
 * in pieces adds up exactly to the whole line.
 */
function priceShare(kind: ReturnKind, l: SourceLine, before: number, qty: number) {
  const after = qtyAdd(before, qty);
  if (kind === "supplier") {
    const subtotal = lineAmount(after, l.unitPrice) - lineAmount(before, l.unitPrice);
    return { subtotal, tax: taxOf(subtotal, l.taxBp), cost: 0 };
  }
  const share = (v: number) => shareOf(v, after, l.qty) - shareOf(v, before, l.qty);
  return { subtotal: share(l.net), tax: share(l.tax), cost: share(l.cost) };
}

/** Lock order: every change to the returns of one original document waits for the others. */
/**
 * An invoice that was corrected or cancelled without goods coming back (billing/adjustments) is
 * not also returned: the return would credit the original prices again. Both take the same lock
 * on the sale, so one always sees the other. The case goes to the accountant.
 */
async function refuseCorrectedInvoice(tx: Tx, invoiceId: string | null | undefined): Promise<void> {
  if (!invoiceId) return;
  const r = await tx.query("SELECT 1 FROM invoice_adjustments WHERE invoice_id = $1 LIMIT 1", [invoiceId]);
  if (r.rowCount) throw new AppError(409, "return_after_adjustment", "this sale's invoice was corrected or cancelled; a return of it needs the accountant");
}

const lockSource = (tx: Tx, kind: ReturnKind, id: string) => lockKey(tx, "return_source", `${kind}:${id}`);

export interface ReturnableLine { sourceLineId: string; itemId: string; name: string; unit: string; qty: number; returned: number; returnable: number; unitPrice: number }

/** What can still come back from an original document. */
export async function returnableLines(tx: Tx, ctx: Ctx, kind: ReturnKind, sourceId: string): Promise<{ number: string; label: string; lines: ReturnableLine[] }> {
  const src = await loadSource(tx, kind, sourceId);
  requirePermission(ctx.access, CREATE_PERMISSION[kind], src.branchId);
  const done = await returnedQty(tx, src.lines.map((l) => l.id));
  return {
    number: src.number, label: src.label,
    lines: src.lines.map((l) => {
      const returned = done.get(l.id) ?? 0;
      return { sourceLineId: l.id, itemId: l.itemId, name: l.name, unit: l.unit, qty: l.qty, returned, returnable: qtySub(l.qty, returned), unitPrice: l.unitPrice };
    }),
  };
}

// ------------------------------------------------------------------ create --

export const createReturnSchema = z.object({
  kind: z.enum(["pos_sale", "sales_order", "supplier"]),
  sourceId: z.uuid(),
  reason: z.string().trim().min(3).max(500),
  lines: z.array(z.object({
    sourceLineId: z.uuid(),
    qty: z.number().positive(),
    /** Customer returns only. Until someone checks the item, "inspect". */
    condition: z.enum(["sellable", "inspect", "damaged"]).optional(),
  })).min(1),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export async function createReturn(tx: Tx, ctx: Ctx, input: z.input<typeof createReturnSchema>): Promise<{ id: string; number: string; total: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = createReturnSchema.parse(input);
  const hash = requestHash({ kind: d.kind, sourceId: d.sourceId, reason: d.reason, lines: d.lines });
  if (d.idempotencyKey) {
    await lockKey(tx, "return", d.idempotencyKey);
    const prior = await tx.query<{ id: string; number: string; total: string; request_hash: string | null }>(
      "SELECT id, number, total, request_hash FROM return_documents WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    if (prior.rows[0]) {
      assertSameRequest(prior.rows[0].request_hash, hash);
      return { id: prior.rows[0].id, number: prior.rows[0].number, total: toMinor(prior.rows[0].total) };
    }
  }
  await lockSource(tx, d.kind, d.sourceId);
  const src = await loadSource(tx, d.kind, d.sourceId);
  requirePermission(ctx.access, CREATE_PERMISSION[d.kind], src.branchId);
  await refuseCorrectedInvoice(tx, src.invoiceId);

  const settings = await getReturnSettings(tx);
  if (settings.windowDays !== null && d.kind !== "supplier") {
    const age = (Date.now() - src.date.getTime()) / 86400000;
    if (age > settings.windowDays) throw new AppError(409, "return_window", `the return window of ${settings.windowDays} days has passed`);
  }

  const seen = new Set<string>();
  const done = await returnedQty(tx, src.lines.map((l) => l.id));
  const posted = await returnedQty(tx, src.lines.map((l) => l.id), { postedOnly: true });
  const priced = [];
  for (const w of d.lines) {
    const l = src.lines.find((x) => x.id === w.sourceLineId);
    if (!l) throw notFound("line");
    if (seen.has(l.id)) throw invalid("each original line once per return");
    seen.add(l.id);
    await checkItemQty(tx, l.itemId, w.qty);
    const left = qtySub(l.qty, done.get(l.id) ?? 0);
    if (qtyCmp(w.qty, left) > 0) throw new AppError(409, "over_return", `only ${left} of this line can still come back`);
    priced.push({ w, l, ...priceShare(d.kind, l, posted.get(l.id) ?? 0, w.qty) });
  }
  const subtotal = priced.reduce((a, p) => a + p.subtotal, 0);
  const tax = priced.reduce((a, p) => a + p.tax, 0);

  const number = await nextNumber(tx, ctx.orgId, d.kind === "supplier" ? "PRT" : "RET", await orgToday(tx));
  const r = await tx.query<{ id: string }>(
    `INSERT INTO return_documents (org_id, branch_id, warehouse_id, number, kind, pos_sale_id, sales_order_id, invoice_id, po_id,
       customer_id, supplier_id, reason, subtotal, tax, total, idempotency_key, request_hash, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
    [ctx.orgId, src.branchId, src.warehouseId, number, d.kind,
      d.kind === "pos_sale" ? src.id : null, d.kind === "sales_order" ? src.id : null, src.invoiceId, d.kind === "supplier" ? src.id : null,
      src.customerId, src.supplierId, d.reason, subtotal, tax, subtotal + tax, d.idempotencyKey ?? null, d.idempotencyKey ? hash : null, ctx.userId],
  );
  const id = r.rows[0]!.id;
  for (const p of priced) {
    await tx.query(
      `INSERT INTO return_lines (org_id, return_id, source_line_id, item_id, qty, unit_price, tax_bp, subtotal, tax, condition)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [ctx.orgId, id, p.l.id, p.l.itemId, p.w.qty, p.l.unitPrice, p.l.taxBp, p.subtotal, p.tax,
        d.kind === "supplier" ? null : (p.w.condition ?? "inspect")],
    );
  }
  await audit(tx, ctx, "return.create", "return", id, { number, kind: d.kind, source: src.number, total: subtotal + tax });
  return { id, number, total: subtotal + tax };
}

// ------------------------------------------------------------- the steps --

async function lockReturn(tx: Tx, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("return");
  const r = await tx.query<{ id: string; kind: ReturnKind; status: ReturnStatus; branch_id: string; created_by: string; approved_by: string | null; pos_sale_id: string | null; sales_order_id: string | null; po_id: string | null }>(
    "SELECT id, kind, status, branch_id, created_by, approved_by, pos_sale_id, sales_order_id, po_id FROM return_documents WHERE id = $1",
    [id],
  );
  const x = r.rows[0];
  if (!x) throw notFound("return");
  const sourceId = (x.pos_sale_id ?? x.sales_order_id ?? x.po_id)!;
  // Same order as createReturn: the original document first, then the return row.
  await lockSource(tx, x.kind, sourceId);
  const again = await tx.query<{ status: ReturnStatus; refunded: string; total: string; approved_by: string | null; settled: string; credited: string; customer_id: string | null; invoice_id: string | null }>(
    "SELECT status, refunded, total, approved_by, settled, credited, customer_id, invoice_id FROM return_documents WHERE id = $1 FOR UPDATE", [id],
  );
  return { ...x, ...again.rows[0]!, sourceId };
}

function step(from: ReturnStatus[], to: string, status: ReturnStatus) {
  if (!from.includes(status)) throw new AppError(409, "bad_transition", `a ${status} return cannot be ${to}`);
}

/** The person who made the return sends it for review. */
export async function submitReturn(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const x = await lockReturn(tx, id);
  requirePermission(ctx.access, CREATE_PERMISSION[x.kind], x.branch_id);
  step(["draft"], "submitted", x.status);
  await tx.query("UPDATE return_documents SET status = 'pending_review', submitted_at = now() WHERE id = $1", [id]);
  await audit(tx, ctx, "return.submit", "return", id);
}

export async function approveReturn(tx: Tx, ctx: Ctx, id: string, note = ""): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const x = await lockReturn(tx, id);
  requirePermission(ctx.access, "return.approve", x.branch_id);
  step(["pending_review"], "approved", x.status);
  await tx.query("UPDATE return_documents SET status = 'approved', approved_by = $2, approved_at = now(), review_note = $3 WHERE id = $1", [id, ctx.userId, note || null]);
  await audit(tx, ctx, "return.approve", "return", id, { note });
}

export async function rejectReturn(tx: Tx, ctx: Ctx, id: string, note: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const x = await lockReturn(tx, id);
  requirePermission(ctx.access, "return.approve", x.branch_id);
  step(["pending_review", "approved"], "rejected", x.status);
  if (note.trim().length < 3) throw new AppError(400, "reject_reason", "write why the return is rejected");
  await tx.query("UPDATE return_documents SET status = 'rejected', review_note = $2 WHERE id = $1", [id, note.trim()]);
  await audit(tx, ctx, "return.reject", "return", id, { note });
}

/** The maker withdraws a return that was not approved yet. */
export async function cancelReturn(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const x = await lockReturn(tx, id);
  if (x.created_by !== ctx.userId) requirePermission(ctx.access, "return.approve", x.branch_id);
  else requirePermission(ctx.access, CREATE_PERMISSION[x.kind], x.branch_id);
  step(["draft", "pending_review"], "cancelled", x.status);
  await tx.query("UPDATE return_documents SET status = 'cancelled' WHERE id = $1", [id]);
  await audit(tx, ctx, "return.cancel", "return", id);
}

/** After checking an item: sellable goes back to stock, damaged does not. */
export async function setLineCondition(tx: Tx, ctx: Ctx, id: string, lineId: string, condition: Condition): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const x = await lockReturn(tx, id);
  requirePermission(ctx.access, "return.approve", x.branch_id);
  if (x.kind === "supplier") throw invalid("supplier returns have no item condition");
  step(["draft", "pending_review", "approved"], "changed", x.status);
  if (!["sellable", "inspect", "damaged"].includes(condition)) throw invalid("unknown condition");
  const r = await tx.query("UPDATE return_lines SET condition = $3 WHERE id = $2 AND return_id = $1", [id, lineId, condition]);
  if (!r.rowCount) throw notFound("line");
  await audit(tx, ctx, "return.condition", "return", id, { lineId, condition });
}

/**
 * Posts an approved return: stock and new reversing entries, and the credit
 * note (customer) or debit note (supplier). Refused while the company's
 * return policy has posting switched off.
 */
export async function postReturn(tx: Tx, ctx: Ctx, id: string): Promise<{ noteNumber: string; total: number; cost: number; /** The part that settled what was still owed on the invoice. */ settled: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const x = await lockReturn(tx, id);
  requirePermission(ctx.access, "return.approve", x.branch_id);
  const settings = await getReturnSettings(tx);
  if (!settings.postingEnabled) {
    throw new AppError(409, "posting_disabled", "posting returns is off until the company's return policy is approved");
  }
  step(["approved"], "posted", x.status);
  const src = await loadSource(tx, x.kind, x.sourceId);
  await refuseCorrectedInvoice(tx, src.invoiceId);
  const head = await tx.query<{ reason: string; warehouse_id: string; number: string }>("SELECT reason, warehouse_id, number FROM return_documents WHERE id = $1", [id]);
  const h = head.rows[0]!;
  const lines = await tx.query<{ id: string; source_line_id: string; item_id: string; qty: number; condition: Condition | null }>(
    "SELECT id, source_line_id, item_id, qty, condition FROM return_lines WHERE return_id = $1 ORDER BY id", [id],
  );
  if (lines.rows.some((l) => l.condition === "inspect")) {
    throw new AppError(409, "needs_inspection", "check every item (sellable or damaged) before posting");
  }
  const posted = await returnedQty(tx, src.lines.map((l) => l.id), { postedOnly: true, except: id });
  const today = await orgToday(tx);
  const ref = { kind: "return" as const, refType: "return", refId: id, note: h.number };
  // The invoice before the stock (kernel/lock-order.ts), then every stock row this posting moves, ascending.
  if (x.kind !== "supplier" && src.invoiceId) {
    lockOrder(tx, "invoice", src.invoiceId);
    await tx.query("SELECT 1 FROM invoices WHERE id = $1 FOR UPDATE", [src.invoiceId]);
  }
  const moving: { itemId: string; warehouseId: string }[] = [];
  for (const rl of lines.rows) {
    const l = src.lines.find((s) => s.id === rl.source_line_id);
    if (l && (x.kind === "supplier" || (rl.condition === "sellable" && (await isStockItem(tx, l.itemId))))) moving.push({ itemId: l.itemId, warehouseId: h.warehouse_id });
  }
  await lockStockLevels(tx, ctx.orgId, moving);

  let subtotal = 0, tax = 0, cost = 0, backToStock = 0, damaged = 0;
  const docLines = [];
  for (const rl of lines.rows) {
    const l = src.lines.find((s) => s.id === rl.source_line_id)!;
    const before = posted.get(l.id) ?? 0;
    // The original line may not have been returned more than once over, even counting other posted returns.
    if (qtyCmp(qtyAdd(before, rl.qty), l.qty) > 0) throw new AppError(409, "over_return", "this line was already returned");
    const p = priceShare(x.kind, l, before, rl.qty);
    let lineCost = p.cost;
    if (x.kind === "supplier") {
      lineCost = await stockOut(tx, ctx, l.itemId, h.warehouse_id, rl.qty, ref);
    } else if (await isStockItem(tx, l.itemId)) {
      if (rl.condition === "sellable") {
        // Back into the original warehouse at the cost it left with.
        await stockIn(tx, ctx, l.itemId, h.warehouse_id, rl.qty, lineCost, ref);
        backToStock += lineCost;
      } else {
        damaged += lineCost;
      }
    } else {
      lineCost = 0;
    }
    await tx.query("UPDATE return_lines SET subtotal = $2, tax = $3, cost = $4 WHERE id = $1", [rl.id, p.subtotal, p.tax, lineCost]);
    subtotal += p.subtotal; tax += p.tax; cost += lineCost;
    docLines.push({ description: l.name, sku: null, unit: l.unit, qty: rl.qty, unitPrice: l.unitPrice, discount: 0, taxBp: l.taxBp, tax: p.tax, total: p.subtotal + p.tax });
  }
  const total = subtotal + tax;

  // What is still owed on the invoice of this sale takes the credit note first. The invoice is
  // locked, so a payment being collected at the same moment and this return cannot both count
  // the same debt. Only the rest is money owed back to the customer.
  let settled = 0;
  if (x.kind !== "supplier" && src.invoiceId && total > 0) {
    const inv = await tx.query<{ total: string; paid: string }>("SELECT total, paid FROM invoices WHERE id = $1 FOR UPDATE", [src.invoiceId]);
    const due = inv.rows[0] ? toMinor(inv.rows[0].total) - toMinor(inv.rows[0].paid) : 0;
    settled = Math.min(total, Math.max(0, due));
  }

  const entry: LineInput[] = [];
  if (x.kind === "supplier") {
    // The supplier owes the purchase price back; stock leaves at average cost; the gap is a price difference.
    if (total > 0) entry.push({ accountCode: ACCOUNT.payable, debit: total });
    if (tax > 0) entry.push({ accountCode: ACCOUNT.vatReceivable, credit: tax });
    if (cost > 0) entry.push({ accountCode: ACCOUNT.inventory, credit: cost });
    const diff = subtotal - cost;
    if (diff > 0) entry.push({ accountCode: ACCOUNT.purchaseReturnDiff, credit: diff });
    if (diff < 0) entry.push({ accountCode: ACCOUNT.purchaseReturnDiff, debit: -diff });
  } else {
    if (subtotal > 0) entry.push({ accountCode: ACCOUNT.salesReturns, debit: subtotal });
    if (tax > 0) entry.push({ accountCode: ACCOUNT.vatPayable, debit: tax });
    if (settled > 0) entry.push({ accountCode: ACCOUNT.receivable, credit: settled });
    if (total - settled > 0) entry.push({ accountCode: ACCOUNT.refundsPayable, credit: total - settled });
    if (backToStock > 0) entry.push({ accountCode: ACCOUNT.inventory, debit: backToStock });
    if (damaged > 0) entry.push({ accountCode: ACCOUNT.damagedReturns, debit: damaged });
    if (backToStock + damaged > 0) entry.push({ accountCode: ACCOUNT.costOfSales, credit: backToStock + damaged });
  }
  const noteNumber = await nextNumber(tx, ctx.orgId, x.kind === "supplier" ? "DN" : "CN", today);
  let entryId: string | null = null;
  if (entry.length >= 2) {
    entryId = await postSystemEntry(tx, ctx, {
      date: today, branchId: x.branch_id, memo: `${x.kind === "supplier" ? "إشعار مدين" : "إشعار دائن"} ${noteNumber} عن ${src.number}`,
      sourceType: "return", sourceId: id, lines: entry,
    });
  }
  const now = (await tx.query<{ t: Date }>("SELECT now() AS t")).rows[0]!.t;
  const parties = await docParties(tx, x.branch_id, src.customerId);
  const supplier = src.supplierId
    ? { name: (await tx.query<{ name: string }>("SELECT name FROM suppliers WHERE id = $1", [src.supplierId])).rows[0]?.name ?? "" }
    : null;
  const snapshot: DocSnapshot = {
    version: 1, kind: x.kind === "supplier" ? "debit_note" : "credit_note", number: noteNumber, issuedAt: now.toISOString(), date: today,
    ...parties, supplier, method: null, source: src.number, sourceLabel: src.label, reason: h.reason,
    lines: docLines, subtotal, discount: 0, tax, total,
  };
  await tx.query(
    `UPDATE return_documents SET status = 'posted', posted_by = $2, posted_at = now(), subtotal = $3, tax = $4, total = $5, cost = $6,
            note_number = $7, snapshot = $8, journal_entry_id = $9, settled = $10 WHERE id = $1`,
    [id, ctx.userId, subtotal, tax, total, cost, noteNumber, JSON.stringify(snapshot), entryId, settled],
  );
  if (settled > 0) {
    // The credit note on the invoice: a settlement row of its own (no money), pointing at the return's entry.
    await tx.query(
      "INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, journal_entry_id, created_by) VALUES ($1, $2, $3, $4, 'return', $5, $6)",
      [ctx.orgId, x.branch_id, src.invoiceId, settled, entryId, ctx.userId],
    );
    await tx.query("UPDATE invoices SET paid = paid + $2, status = CASE WHEN paid + $2 = total THEN 'paid' ELSE 'issued' END WHERE id = $1", [src.invoiceId, settled]);
  }
  await audit(tx, ctx, "return.post", "return", id, { noteNumber, total, cost, settledOnInvoice: settled, owedBack: x.kind === "supplier" ? 0 : total - settled });
  return { noteNumber, total, cost, settled };
}

// ----------------------------------------------------------------- refunds --

export const refundSchema = z.object({
  amount: z.number().int().positive(),
  /**
   * A supplier's return (money RECEIVED from the supplier): how it was received; required.
   * A customer's return: not a choice. The money goes back the way it was collected; a way named
   * here is accepted only when it is exactly how every part came in, and never changes one.
   */
  method: z.enum(["cash", "card", "transfer"]).optional(),
  /** With a part that goes back by transfer: the person made the transfer at the bank, says so, and writes the bank's reference. */
  transferSent: z.boolean().default(false),
  // As written: no trimming of other characters here. The database judges it (billing/money-back).
  transferRef: z.string().max(200).optional(),
  idempotencyKey: z.string().min(8).max(100).optional(),
  overdrawReason,
});

/** The shared refusals (billing/money-back), under a refund's own names. */
const BACK_CODES = { originalOnly: "refund_back_original_only", provider: "refund_back_provider", noTill: "refund_back_no_till", transferUnconfirmed: "refund_transfer_unconfirmed", review: "refund_needs_review" };

/** What was collected for the sale a customer's return is of: its invoice's payments, or the cashier sale paid in full. */
const originOf = (x: { kind: ReturnKind; invoice_id: string | null; pos_sale_id: string | null }): Origin =>
  ({ invoiceId: x.invoice_id, posSaleId: x.kind === "pos_sale" ? x.pos_sale_id : null });

async function recordParts(tx: Tx, ctx: Ctx, branchId: string, returnId: string, refundId: string | null, plan: PlanPart[]): Promise<void> {
  // The table refuses a part that is not the way its collection came in, or more than it brought in.
  for (const p of plan) {
    await tx.query(
      `INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, payment_id, pos_sale_id, method, back_as, amount, pos_session_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [ctx.orgId, branchId, returnId, refundId, p.source.paymentId, p.source.posSaleId, p.source.method, p.backAs, p.amount, p.sessionId],
    );
  }
}
const auditParts = (plan: PlanPart[]) => plan.map((p) => ({
  ...(p.source.paymentId ? { paymentId: p.source.paymentId } : { posSaleId: p.source.posSaleId }), method: p.source.method, backAs: p.backAs, amount: p.amount,
  ...(p.sessionId ? { fromDrawer: p.sessionId } : {}),
}));

/**
 * Pays the money of a posted return back to the customer, or records what a supplier paid back.
 * Its own step and permission.
 *
 * A customer's refund goes back the way the sale was collected (billing/money-back): cash to the
 * drawer of the till it was put in, a transfer by a transfer the person made and confirms, the
 * customer's own purchase credit as purchase credit. A part collected by card, or in cash outside
 * a till, refuses the whole refund before anything is written.
 */
export async function refundReturn(tx: Tx, ctx: Ctx, id: string, input: z.input<typeof refundSchema>): Promise<{ id: string; amount: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = refundSchema.parse(input);
  const hash = requestHash({ id, amount: d.amount, method: d.method ?? null, transferSent: d.transferSent, transferRef: d.transferRef ?? null });
  if (d.idempotencyKey) {
    await lockKey(tx, "refund", d.idempotencyKey);
    const prior = await tx.query<{ id: string; amount: string; request_hash: string | null }>(
      "SELECT id, amount, request_hash FROM refunds WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    if (prior.rows[0]) {
      assertSameRequest(prior.rows[0].request_hash, hash);
      return { id: prior.rows[0].id, amount: toMinor(prior.rows[0].amount) };
    }
  }
  const x = await lockReturn(tx, id);
  requirePermission(ctx.access, "return.refund", x.branch_id);
  if (x.status !== "posted") throw new AppError(409, "bad_transition", "only a posted return can be refunded");
  const settings = await getReturnSettings(tx);
  if (settings.refundNeedsSecondPerson && x.approved_by === ctx.userId) {
    throw new AppError(409, "same_person", "the person who approved the return cannot also pay it");
  }
  // What is owed back: the return, less what settled the invoice's debt, what was refunded and what was kept as credit.
  const left = toMinor(x.total) - toMinor(x.settled) - toMinor(x.refunded) - toMinor(x.credited);
  if (d.amount > left) throw invalid(`only ${left} is left to refund`);

  if (x.kind === "supplier") {
    // Money coming IN from the supplier: recorded as it was received. Nothing is paid out.
    if (!d.method) throw invalid("say how the supplier paid the money back");
    const r = await tx.query<{ id: string }>(
      "INSERT INTO refunds (org_id, return_id, amount, method, idempotency_key, request_hash, paid_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
      [ctx.orgId, id, d.amount, d.method, d.idempotencyKey ?? null, d.idempotencyKey ? hash : null, ctx.userId],
    );
    const refundId = r.rows[0]!.id;
    const entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: x.branch_id, memo: "استرداد من المورد عن مرتجع", sourceType: "refund", sourceId: refundId,
      lines: [{ accountCode: d.method === "cash" ? ACCOUNT.cash : ACCOUNT.bank, debit: d.amount }, { accountCode: ACCOUNT.payable, credit: d.amount }],
    });
    await tx.query("UPDATE refunds SET journal_entry_id = $2 WHERE id = $1", [refundId, entryId]);
    await tx.query("UPDATE return_documents SET refunded = refunded + $2 WHERE id = $1", [id, d.amount]);
    await audit(tx, ctx, "return.refund", "return", id, { refundId, amount: d.amount, method: d.method });
    return { id: refundId, amount: d.amount };
  }

  // A customer's money. The one rule for money going back: every refusal below throws before
  // anything is written, so the return, the books, the drawers and the customer's credit stay as
  // they were and no refund that did not happen is recorded.
  const origin = originOf(x);
  if (await hasUntracedBack(tx, origin)) throw new AppError(409, "refund_needs_review", "money went back on this sale before the collection it came from was kept; the accountant must handle this one");
  const plan = await planMoneyBack(tx, {
    origin, amount: d.amount, keepAsCredit: false, named: d.method ?? null, transferSent: d.transferSent, transferRef: d.transferRef, codes: BACK_CODES,
  });
  const cash = sumOf(plan, "cash"), transfer = sumOf(plan, "transfer"), credit = sumOf(plan, "customer_credit");
  const transferRef = transfer > 0 ? d.transferRef ?? "" : null;
  if (credit > 0) {
    if (!x.customer_id) throw new AppError(409, "refund_needs_review", "purchase credit was used on this sale but the return has no customer");
    await lockCredit(tx, x.customer_id);
  }
  const r = await tx.query<{ id: string }>(
    `INSERT INTO refunds (org_id, return_id, amount, method, idempotency_key, request_hash, paid_by, transfer_ref)
     VALUES ($1, $2, $3, 'original', $4, $5, $6, $7) RETURNING id`,
    [ctx.orgId, id, d.amount, d.idempotencyKey ?? null, d.idempotencyKey ? hash : null, ctx.userId, transferRef],
  );
  const refundId = r.rows[0]!.id;
  // The company's books must hold what leaves them too (the drawers were checked and locked by the plan).
  if (cash > 0) await guardPayout(tx, ctx, { method: "cash", amount: cash, branchId: x.branch_id, sourceType: "refund", sourceId: refundId, overdrawReason: d.overdrawReason });
  if (transfer > 0) await guardPayout(tx, ctx, { method: "transfer", amount: transfer, branchId: x.branch_id, sourceType: "refund", sourceId: refundId, overdrawReason: d.overdrawReason });
  const lines: LineInput[] = [{ accountCode: ACCOUNT.refundsPayable, debit: d.amount }];
  if (cash > 0) lines.push({ accountCode: ACCOUNT.cash, credit: cash });
  if (transfer > 0) lines.push({ accountCode: ACCOUNT.bank, credit: transfer });
  if (credit > 0) lines.push({ accountCode: ACCOUNT.customerCredit, credit });
  const entryId = await postSystemEntry(tx, ctx, {
    date: await orgToday(tx), branchId: x.branch_id, memo: "رد فلوس مرتجع للعميل", sourceType: "refund", sourceId: refundId, lines,
  });
  await tx.query("UPDATE refunds SET journal_entry_id = $2 WHERE id = $1", [refundId, entryId]);
  await recordParts(tx, ctx, x.branch_id, id, refundId, plan);
  // The transfer back, once: the same reference can never be recorded for another refund or correction.
  if (transferRef) await recordBankTransfer(tx, ctx, { branchId: x.branch_id, reference: transferRef, amount: transfer, refundId });
  if (credit > 0) {
    // Purchase credit that was used on the sale goes back as purchase credit: it was the customer's, no new agreement.
    await tx.query(
      `INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, return_id, journal_entry_id, created_by)
       VALUES ($1, $2, $3, $4, 'returned', $5, $6, $7)`,
      [ctx.orgId, x.branch_id, x.customer_id, credit, id, entryId, ctx.userId],
    );
  }
  await tx.query("UPDATE return_documents SET refunded = refunded + $2, credited = credited + $3 WHERE id = $1", [id, cash + transfer, credit]);
  await audit(tx, ctx, "return.refund", "return", id, {
    refundId, amount: d.amount, method: "original", backParts: auditParts(plan),
    // The platform did not move this money: the person says they made the transfer, and wrote its reference.
    ...(transferRef ? { transferConfirmedBy: ctx.userId, transferRef } : {}),
  });
  return { id: refundId, amount: d.amount };
}

/** The words a customer agrees to when money owed back from a return is kept as purchase credit. */
export const RETURN_CREDIT_CONSENT_AR = "العميل وافق إن المبلغ المستحق له عن المرتجع يفضل رصيد مشتريات عنده بدل ما يستلمه، وده اختياره مش شرط من المحل.";

/**
 * Keeps what a posted return still owes the customer as their purchase credit, instead of
 * paying it back, ONLY when the customer agrees (P2-OP-03: store credit never replaces a refund
 * without their word; the refund stays available). Same person and rules as paying the refund.
 * Dr مستحق للعملاء عن مرتجعات / Cr رصيد مشتريات للعملاء. No money moves.
 */
export async function creditReturnToCustomer(tx: Tx, ctx: Ctx, id: string, input: { amount: number; customerAgreed: boolean }): Promise<{ amount: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const amount = z.number().int().positive().parse(input.amount);
  const x = await lockReturn(tx, id);
  requirePermission(ctx.access, "return.refund", x.branch_id);
  if (x.kind === "supplier" || !x.customer_id) throw invalid("only a customer's return can become their purchase credit");
  if (x.status !== "posted") throw new AppError(409, "bad_transition", "only a posted return can be settled");
  if (input.customerAgreed !== true) throw new AppError(400, "credit_needs_consent", "purchase credit needs the customer's agreement");
  const settings = await getReturnSettings(tx);
  if (settings.refundNeedsSecondPerson && x.approved_by === ctx.userId) throw new AppError(409, "same_person", "the person who approved the return cannot also settle it");
  const chosen = await tx.query("SELECT 1 FROM customer_credit_moves WHERE return_id = $1 AND consent IS NOT NULL LIMIT 1", [id]);
  if (chosen.rowCount) throw new AppError(409, "duplicate", "this return already has its purchase credit");
  const left = toMinor(x.total) - toMinor(x.settled) - toMinor(x.refunded) - toMinor(x.credited);
  if (amount > left) throw invalid(`only ${left} is left to settle`);
  // Which collections it is kept from: the same breakdown a refund would use, newest first, so the
  // same money is never also paid back later. Nothing leaves a drawer or the bank.
  const origin = originOf(x);
  if (await hasUntracedBack(tx, origin)) throw new AppError(409, "refund_needs_review", "money went back on this sale before the collection it came from was kept; the accountant must handle this one");
  const plan = await planMoneyBack(tx, { origin, amount, keepAsCredit: true, transferSent: false, codes: BACK_CODES });
  await lockCredit(tx, x.customer_id);
  const entryId = await postSystemEntry(tx, ctx, {
    date: await orgToday(tx), branchId: x.branch_id, memo: "مرتجع: رصيد مشتريات للعميل بموافقته", sourceType: "refund", sourceId: id,
    lines: [{ accountCode: ACCOUNT.refundsPayable, debit: amount }, { accountCode: ACCOUNT.customerCredit, credit: amount }],
  });
  const consent = { agreed: true, statement: RETURN_CREDIT_CONSENT_AR, recordedBy: ctx.userId, recordedAt: new Date().toISOString(), amount };
  await tx.query(
    `INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, return_id, journal_entry_id, created_by, consent)
     VALUES ($1, $2, $3, $4, 'returned', $5, $6, $7, $8)`,
    [ctx.orgId, x.branch_id, x.customer_id, amount, id, entryId, ctx.userId, JSON.stringify(consent)],
  );
  await recordParts(tx, ctx, x.branch_id, id, null, plan);
  await tx.query("UPDATE return_documents SET credited = credited + $2 WHERE id = $1", [id, amount]);
  await audit(tx, ctx, "return.credit", "return", id, { amount, consent, backParts: auditParts(plan) });
  return { amount };
}

// ----------------------------------------------------------------- reading --

const VIEW_PERMISSIONS = ["pos.sell", "sales.manage", "purchase.manage", "return.approve", "return.refund", "journal.view"] as const;

function canSee(ctx: Ctx, branchId: string): boolean {
  return VIEW_PERMISSIONS.some((p) => can(ctx.access, p, branchId));
}

export interface ReturnView {
  id: string; number: string; kind: ReturnKind; status: ReturnStatus; reason: string; reviewNote: string | null;
  sourceNumber: string; partyName: string | null; createdAt: string; createdBy: string;
  subtotal: number; tax: number; total: number; cost: number; refunded: number; noteNumber: string | null;
  /** Settled what was owed on the invoice; kept as the customer's purchase credit; and what is still owed back. */
  settled: number; credited: number; owedBack: number;
}

type ReturnRow = { id: string; number: string; kind: ReturnKind; status: ReturnStatus; reason: string; review_note: string | null; src: string; party: string | null; created_at: Date; maker: string; subtotal: string; tax: string; total: string; cost: string; refunded: string; note_number: string | null ; settled: string; credited: string };

/** Returns with their original document's number and the customer or supplier; `where` filters on d. */
async function selectReturns(tx: Tx, where: string, params: unknown[]): Promise<ReturnView[]> {
  const r = await tx.query<ReturnRow>(
    `SELECT d.id, d.number, d.kind, d.status, d.reason, d.review_note,
            COALESCE(p.number, i.number, po.number) AS src, COALESCE(c.name, s.name) AS party, d.created_at, u.name AS maker,
            d.subtotal, d.tax, d.total, d.cost, d.refunded, d.note_number, d.settled, d.credited
       FROM return_documents d JOIN users u ON u.id = d.created_by
       LEFT JOIN pos_sales p ON p.id = d.pos_sale_id LEFT JOIN invoices i ON i.id = d.invoice_id LEFT JOIN purchase_orders po ON po.id = d.po_id
       LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN suppliers s ON s.id = d.supplier_id
      WHERE ${where}
      ORDER BY d.created_at DESC LIMIT 100`,
    params,
  );
  return r.rows.map((x) => ({
    id: x.id, number: x.number, kind: x.kind, status: x.status, reason: x.reason, reviewNote: x.review_note, sourceNumber: x.src,
    partyName: x.party, createdAt: x.created_at.toISOString(), createdBy: x.maker, subtotal: toMinor(x.subtotal), tax: toMinor(x.tax),
    total: toMinor(x.total), cost: toMinor(x.cost), refunded: toMinor(x.refunded), noteNumber: x.note_number,
    settled: toMinor(x.settled), credited: toMinor(x.credited),
    owedBack: x.status === "posted" && x.kind !== "supplier" ? toMinor(x.total) - toMinor(x.settled) - toMinor(x.refunded) - toMinor(x.credited) : 0,
  }));
}

/** Returns in the branches this person works with. */
export async function listReturns(tx: Tx, ctx: Ctx): Promise<ReturnView[]> {
  const scopes = VIEW_PERMISSIONS.map((p) => branchesFor(ctx.access, p));
  const all = scopes.some((sc) => sc === "*");
  const ids = [...new Set(scopes.flatMap((sc) => (sc === "*" ? [] : sc)))];
  if (!all && ids.length === 0) return [];
  return selectReturns(tx, "($1::uuid[] IS NULL OR d.branch_id = ANY($1))", [all ? null : ids]);
}

export interface ReturnDetail extends ReturnView {
  branchId: string;
  sourceId: string;
  lines: { id: string; itemName: string; unit: string; qty: number; unitPrice: number; subtotal: number; tax: number; condition: Condition | null; cost: number }[];
  /** `original`: given back the way it was collected (see parts). Rows from before that rule, and a supplier's, carry one method. */
  refunds: { amount: number; method: string; paidBy: string; paidAt: string; transferRef: string | null; parts: BackPartView[] }[];
  /** Purchase credit the customer chose to keep, by the collection it was kept from. */
  keptParts: BackPartView[];
  /** A customer's posted return that still owes money: how all of it would go back now, newest collection first. */
  backPlan: { method: PaidBy; way: Way; amount: number; till: string | null }[];
  snapshot: DocSnapshot | null;
  approvedBy: string | null;
  postingEnabled: boolean;
  can: { review: boolean; refund: boolean; edit: boolean };
}

export interface BackPartView { method: PaidBy; backAs: BackWay; amount: number; till: string | null }

export async function getReturn(tx: Tx, ctx: Ctx, id: string): Promise<ReturnDetail> {
  if (!z.uuid().safeParse(id).success) throw notFound("return");
  const r = await tx.query<{ branch_id: string; created_by: string; approved: string | null; snapshot: DocSnapshot | null; pos_sale_id: string | null; sales_order_id: string | null; po_id: string | null; invoice_id: string | null }>(
    `SELECT d.branch_id, d.created_by, a.name AS approved, d.snapshot, d.pos_sale_id, d.sales_order_id, d.po_id, d.invoice_id
       FROM return_documents d LEFT JOIN users a ON a.id = d.approved_by WHERE d.id = $1`,
    [id],
  );
  const h = r.rows[0];
  if (!h) throw notFound("return");
  if (!canSee(ctx, h.branch_id)) throw forbidden("return.approve");
  const view = (await selectReturns(tx, "d.id = $1", [id]))[0]!;
  const ls = await tx.query<{ id: string; name: string; unit: string; qty: number; unit_price: string; subtotal: string; tax: string; condition: Condition | null; cost: string }>(
    `SELECT l.id, i.name, i.unit, l.qty, l.unit_price, l.subtotal, l.tax, l.condition, l.cost
       FROM return_lines l JOIN items i ON i.id = l.item_id WHERE l.return_id = $1 ORDER BY l.id`,
    [id],
  );
  const rf = await tx.query<{ id: string; amount: string; method: string; name: string; paid_at: Date; transfer_ref: string | null }>(
    "SELECT f.id, f.amount, f.method, u.name, f.paid_at, f.transfer_ref FROM refunds f JOIN users u ON u.id = f.paid_by WHERE f.return_id = $1 ORDER BY f.paid_at",
    [id],
  );
  const pr = await tx.query<{ refund_id: string | null; method: PaidBy; back_as: BackWay; amount: string; till: string | null }>(
    `SELECT f.refund_id, f.method, f.back_as, f.amount, g.name AS till
       FROM return_refund_parts f LEFT JOIN pos_sessions s ON s.id = f.pos_session_id LEFT JOIN pos_registers g ON g.id = s.register_id
      WHERE f.return_id = $1 ORDER BY f.created_at, f.method, f.id`,
    [id],
  );
  const partsOf = (refundId: string | null): BackPartView[] => pr.rows.filter((f) => f.refund_id === refundId)
    .map((f) => ({ method: f.method, backAs: f.back_as, amount: toMinor(f.amount), till: f.till }));
  // How everything still owed would go back now: the same breakdown the refund itself will make.
  const backPlan: ReturnDetail["backPlan"] = [];
  if (view.owedBack > 0) {
    let need = view.owedBack;
    for (const src of await moneySources(tx, originOf({ kind: view.kind, invoice_id: h.invoice_id, pos_sale_id: h.pos_sale_id }))) {
      if (need === 0) break;
      const take = Math.min(src.left, need);
      backPlan.push({ method: src.method, way: wayOf(src), amount: take, till: src.till });
      need -= take;
    }
  }
  return {
    ...view, branchId: h.branch_id, sourceId: (h.pos_sale_id ?? h.sales_order_id ?? h.po_id)!,
    lines: ls.rows.map((l) => ({ id: l.id, itemName: l.name, unit: l.unit, qty: l.qty, unitPrice: toMinor(l.unit_price), subtotal: toMinor(l.subtotal), tax: toMinor(l.tax), condition: l.condition, cost: toMinor(l.cost) })),
    refunds: rf.rows.map((f) => ({ amount: toMinor(f.amount), method: f.method, paidBy: f.name, paidAt: f.paid_at.toISOString(), transferRef: f.transfer_ref, parts: partsOf(f.id) })),
    keptParts: partsOf(null), backPlan,
    snapshot: h.snapshot, approvedBy: h.approved,
    postingEnabled: (await getReturnSettings(tx)).postingEnabled,
    can: {
      review: can(ctx.access, "return.approve", h.branch_id),
      refund: can(ctx.access, "return.refund", h.branch_id),
      edit: can(ctx.access, CREATE_PERMISSION[view.kind], h.branch_id),
    },
  };
}
